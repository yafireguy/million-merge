//! The audit log: an append-only, tamper-evident record of every call.
//!
//! Each [`AuditEntry`] stores the hash of the entry before it, and its own
//! hash covers that value together with its own fields:
//!
//! ```text
//!   entry 0                 entry 1                 entry 2
//!   prev = 0000..00    +--> prev = hash(0)     +--> prev = hash(1)
//!   hash = H(prev, ..)-+    hash = H(prev, ..)-+    hash = H(prev, ..)
//! ```
//!
//! Change any field of any entry and its hash no longer matches. "Fix" the
//! hash and the *next* entry's `prev_hash` no longer matches, and so on to
//! the end. Removing or reordering entries breaks the links the same way.
//!
//! What a hash chain cannot do alone: it cannot notice entries missing from
//! the *end*, and it cannot stop someone who rewrites the whole file from
//! the start. Both need the newest hash ([`AuditLog::head`]) to be kept
//! somewhere the attacker cannot reach. That anchoring is not built yet.

use std::fmt;

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use sha2::{Digest as _, Sha256};
use thiserror::Error;

use crate::capability::AgentId;

/// A SHA-256 hash. Printed, and stored in JSON, as 64 hex characters.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Digest([u8; 32]);

impl Digest {
    /// Thirty-two zero bytes: the `prev_hash` of the very first entry, which
    /// has no predecessor to point at.
    pub const GENESIS: Digest = Digest([0; 32]);

    /// The raw bytes.
    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    /// Lower-case hex, 64 characters.
    pub fn to_hex(&self) -> String {
        self.to_string()
    }

    /// Parse exactly 64 hex characters. Anything else is `None`.
    pub fn from_hex(hex: &str) -> Option<Digest> {
        let hex = hex.as_bytes();
        if hex.len() != 64 {
            return None;
        }
        let mut bytes = [0u8; 32];
        let (pairs, _) = hex.as_chunks::<2>();
        for (byte, [high, low]) in bytes.iter_mut().zip(pairs) {
            let high = char::from(*high).to_digit(16)?;
            let low = char::from(*low).to_digit(16)?;
            *byte = u8::try_from(high * 16 + low).ok()?;
        }
        Some(Digest(bytes))
    }
}

impl fmt::Display for Digest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.iter().try_for_each(|byte| write!(f, "{byte:02x}"))
    }
}

impl fmt::Debug for Digest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Digest({self})")
    }
}

impl Serialize for Digest {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Digest {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let hex = String::deserialize(deserializer)?;
        Digest::from_hex(&hex)
            .ok_or_else(|| serde::de::Error::custom("a digest must be 64 hex characters"))
    }
}

/// How a call ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// The call was permitted and the driver completed it.
    Allowed,
    /// The call was refused and never reached a driver.
    Denied {
        /// Who refused, and why.
        reason: String,
    },
    /// The call was permitted but could not be completed.
    Failed {
        /// What went wrong.
        reason: String,
    },
}

/// One line of the audit log.
///
/// The fields are public so the log can be read, exported and inspected.
/// That does not make it editable in place: [`AuditLog`] only ever hands out
/// shared references, and a copy that has been altered fails
/// [`verify_chain`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEntry {
    /// Position in the log, counting from 0 with no gaps.
    pub seq: u64,
    /// The agent that made the call.
    pub agent: AgentId,
    /// The syscall name, e.g. `"fs.read"`.
    pub call: String,
    /// A redacted one-line description. See
    /// [`Syscall::summary`](crate::Syscall::summary).
    pub summary: String,
    /// How the call ended.
    pub outcome: Outcome,
    /// The `hash` of the previous entry, or [`Digest::GENESIS`] for `seq` 0.
    pub prev_hash: Digest,
    /// SHA-256 over `prev_hash` and every field above.
    pub hash: Digest,
}

impl AuditEntry {
    /// Recompute what `hash` ought to be from the other fields.
    ///
    /// The fields are fed to the hash in a fixed order, and every
    /// variable-length field is preceded by its length. Without the lengths,
    /// the pairs (`"ab"`, `"c"`) and (`"a"`, `"bc"`) would hash the same, and
    /// an attacker could slide bytes from one field into its neighbour
    /// without changing the hash.
    ///
    /// We do not hash the JSON form: JSON has many spellings of the same
    /// value (key order, spacing, escapes), so it is a poor thing to sign.
    pub fn expected_hash(&self) -> Digest {
        fn field(hasher: &mut Sha256, text: &str) {
            hasher.update((text.len() as u64).to_be_bytes());
            hasher.update(text.as_bytes());
        }

        let mut hasher = Sha256::new();
        hasher.update(self.prev_hash.as_bytes());
        hasher.update(self.seq.to_be_bytes());
        hasher.update(self.agent.0.to_be_bytes());
        field(&mut hasher, &self.call);
        field(&mut hasher, &self.summary);
        let (tag, reason) = match &self.outcome {
            Outcome::Allowed => (0u8, ""),
            Outcome::Denied { reason } => (1, reason.as_str()),
            Outcome::Failed { reason } => (2, reason.as_str()),
        };
        hasher.update([tag]);
        field(&mut hasher, reason);
        Digest(hasher.finalize().into())
    }
}

/// What is wrong with an audit log.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum AuditError {
    /// The chain does not hold together from this entry onwards.
    #[error("audit chain is broken at sequence {seq}: {problem}")]
    Broken {
        /// The position of the first entry that fails a check. Entries
        /// before it are intact; nothing after it can be trusted.
        seq: u64,
        /// Which check failed.
        problem: String,
    },
    /// A line of a JSON-lines export could not be written, or read back.
    #[error("audit line {line} could not be converted to or from JSON: {message}")]
    Json {
        /// 1-based line number.
        line: usize,
        /// The JSON library's complaint.
        message: String,
    },
}

/// Check a sequence of entries, in order, and report the first broken one.
///
/// Three things must hold for the entry at position `i`:
///
/// 1. its `seq` is `i` (catches removed and reordered entries),
/// 2. its `prev_hash` is the hash of entry `i - 1` (catches a splice),
/// 3. its `hash` matches its own contents (catches an edit).
///
/// This is a free function so that a log read back from disk, or a copy an
/// auditor received from someone else, can be checked without first being
/// trusted enough to become an [`AuditLog`].
pub fn verify_chain(entries: &[AuditEntry]) -> Result<(), AuditError> {
    let mut prev_hash = Digest::GENESIS;
    for (position, entry) in entries.iter().enumerate() {
        let seq = position as u64;
        let broken = |problem: String| Err(AuditError::Broken { seq, problem });
        if entry.seq != seq {
            return broken(format!(
                "expected sequence {seq} here but found {}; an entry was removed or moved",
                entry.seq
            ));
        }
        if entry.prev_hash != prev_hash {
            return broken("prev_hash does not match the entry before it".to_string());
        }
        if entry.hash != entry.expected_hash() {
            return broken("hash does not match the entry's contents".to_string());
        }
        prev_hash = entry.hash;
    }
    Ok(())
}

/// The kernel's log. Entries can be added to the end and nothing else.
///
/// There is no method to edit, remove or reorder entries, and no `&mut`
/// access to them. That is what "append-only" means in code.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AuditLog {
    entries: Vec<AuditEntry>,
}

impl AuditLog {
    /// An empty log.
    pub fn new() -> Self {
        Self::default()
    }

    /// Record one call at the end of the log and return the new entry.
    ///
    /// The sequence number and both hashes are filled in here; callers
    /// cannot choose them.
    pub fn append(
        &mut self,
        agent: AgentId,
        call: &str,
        summary: &str,
        outcome: Outcome,
    ) -> &AuditEntry {
        let mut entry = AuditEntry {
            seq: self.entries.len() as u64,
            agent,
            call: call.to_string(),
            summary: summary.to_string(),
            outcome,
            prev_hash: self.head(),
            hash: Digest::GENESIS, // placeholder, replaced on the next line
        };
        entry.hash = entry.expected_hash();
        self.entries.push(entry);
        &self.entries[self.entries.len() - 1]
    }

    /// Every entry, oldest first.
    pub fn entries(&self) -> &[AuditEntry] {
        &self.entries
    }

    /// The hash of the newest entry ([`Digest::GENESIS`] if the log is empty).
    ///
    /// This one value commits to the entire history. Store it somewhere
    /// separate and you can later detect a truncated or rewritten log.
    pub fn head(&self) -> Digest {
        self.entries
            .last()
            .map_or(Digest::GENESIS, |entry| entry.hash)
    }

    /// Check the whole chain. See [`verify_chain`].
    pub fn verify(&self) -> Result<(), AuditError> {
        verify_chain(&self.entries)
    }

    /// Export as JSON lines: one entry per line, oldest first.
    pub fn to_json_lines(&self) -> Result<String, AuditError> {
        let mut out = String::new();
        for (index, entry) in self.entries.iter().enumerate() {
            let line = serde_json::to_string(entry).map_err(|error| json_error(index, error))?;
            out.push_str(&line);
            out.push('\n');
        }
        Ok(out)
    }

    /// Read a JSON-lines export back, refusing it unless the chain verifies.
    pub fn from_json_lines(text: &str) -> Result<Self, AuditError> {
        let mut entries = Vec::new();
        for (index, line) in text.lines().enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let entry = serde_json::from_str(line).map_err(|error| json_error(index, error))?;
            entries.push(entry);
        }
        verify_chain(&entries)?;
        Ok(Self { entries })
    }
}

fn json_error(index: usize, error: serde_json::Error) -> AuditError {
    AuditError::Json {
        line: index + 1,
        message: error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> AuditLog {
        let mut log = AuditLog::new();
        log.append(
            AgentId(1),
            "fs.read",
            "fs.read path=\"/a\"",
            Outcome::Allowed,
        );
        log.append(
            AgentId(1),
            "fs.read",
            "fs.read path=\"/b\"",
            Outcome::Denied {
                reason: "no".into(),
            },
        );
        log.append(AgentId(2), "clock.now", "clock.now", Outcome::Allowed);
        log
    }

    #[test]
    fn digest_hex_round_trips_and_rejects_junk() {
        let digest = sample().head();
        assert_eq!(digest.to_hex().len(), 64);
        assert_eq!(Digest::from_hex(&digest.to_hex()), Some(digest));
        assert_eq!(Digest::GENESIS.to_hex(), "0".repeat(64));
        assert_eq!(Digest::from_hex("abc"), None);
        assert_eq!(Digest::from_hex(&"g".repeat(64)), None);
        assert_eq!(Digest::from_hex(&"0".repeat(66)), None);
    }

    #[test]
    fn entries_are_numbered_and_linked() {
        let log = sample();
        let entries = log.entries();
        assert_eq!(entries[0].prev_hash, Digest::GENESIS);
        for (index, entry) in entries.iter().enumerate() {
            assert_eq!(entry.seq, index as u64);
        }
        assert_eq!(entries[1].prev_hash, entries[0].hash);
        assert_eq!(entries[2].prev_hash, entries[1].hash);
        assert_eq!(log.head(), entries[2].hash);
        assert_eq!(log.verify(), Ok(()));
        assert_eq!(AuditLog::new().verify(), Ok(()));
    }

    #[test]
    fn field_boundaries_are_part_of_the_hash() {
        let mut a = AuditLog::new();
        a.append(AgentId(1), "ab", "c", Outcome::Allowed);
        let mut b = AuditLog::new();
        b.append(AgentId(1), "a", "bc", Outcome::Allowed);
        assert_ne!(a.head(), b.head());
    }

    #[test]
    fn outcome_kind_is_part_of_the_hash() {
        let mut a = AuditLog::new();
        a.append(AgentId(1), "x", "x", Outcome::Denied { reason: "r".into() });
        let mut b = AuditLog::new();
        b.append(AgentId(1), "x", "x", Outcome::Failed { reason: "r".into() });
        assert_ne!(a.head(), b.head());
    }

    #[test]
    fn json_lines_round_trip() {
        let log = sample();
        let text = log.to_json_lines().unwrap();
        assert_eq!(text.lines().count(), 3);
        assert_eq!(AuditLog::from_json_lines(&text), Ok(log));
    }

    #[test]
    fn json_lines_with_an_edit_are_refused() {
        let text = sample().to_json_lines().unwrap().replace("/b", "/c");
        assert!(matches!(
            AuditLog::from_json_lines(&text),
            Err(AuditError::Broken { seq: 1, .. })
        ));
    }

    #[test]
    fn json_lines_that_are_not_entries_are_refused() {
        let text = format!("{}not json\n", sample().to_json_lines().unwrap());
        assert!(matches!(
            AuditLog::from_json_lines(&text),
            Err(AuditError::Json { line: 4, .. })
        ));
    }
}
