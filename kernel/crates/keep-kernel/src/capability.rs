//! Capabilities: what an agent is allowed to ask for.
//!
//! A *capability* is a positive grant ("may read under `/work`"). An agent
//! starts with none, and the kernel never infers one: if no capability in the
//! agent's [`CapabilitySet`] covers a call, the call is not permitted.
//!
//! This module also holds the [`Token`], the handle an agent presents with
//! every syscall so the kernel knows whose capabilities to check.

use std::collections::BTreeSet;
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::syscall::Syscall;

/// One grant of authority.
///
/// Capabilities only ever *add* permission. There is no "deny" capability:
/// the absence of a grant is the denial.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum Capability {
    /// Read and list files at `prefix` or anywhere beneath it.
    FsRead {
        /// Clean absolute path, e.g. `/work`. See [`path_within`] for the rules.
        prefix: String,
    },
    /// Create or overwrite files at `prefix` or anywhere beneath it.
    FsWrite {
        /// Clean absolute path, e.g. `/work/out`.
        prefix: String,
    },
    /// Make network requests to exactly this host (no wildcards).
    NetConnect {
        /// Host name, compared case-insensitively, e.g. `example.com`.
        host: String,
    },
    /// Start exactly this program (compared as an exact string).
    ProcSpawn {
        /// Program name or path, e.g. `git`.
        program: String,
    },
    /// Read the current time.
    ClockRead,
}

impl Capability {
    /// Does this single grant cover `call`?
    ///
    /// The final `_ => false` arm is the whole "default deny" rule in one
    /// line: any pairing of capability and syscall that is not listed
    /// explicitly is refused, including syscalls added in the future.
    pub fn permits(&self, call: &Syscall) -> bool {
        match (self, call) {
            (
                Capability::FsRead { prefix },
                Syscall::FsRead { path } | Syscall::FsList { path },
            ) => path_within(prefix, path),
            (Capability::FsWrite { prefix }, Syscall::FsWrite { path, .. }) => {
                path_within(prefix, path)
            }
            (Capability::NetConnect { host }, Syscall::NetFetch { url }) => {
                url_host(url).is_some_and(|wanted| wanted.eq_ignore_ascii_case(host))
            }
            (
                Capability::ProcSpawn { program },
                Syscall::ProcSpawn {
                    program: wanted, ..
                },
            ) => program == wanted,
            (Capability::ClockRead, Syscall::ClockNow) => true,
            _ => false,
        }
    }
}

/// Everything one agent has been granted.
///
/// An empty set permits nothing, and that is the default.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CapabilitySet {
    grants: BTreeSet<Capability>,
}

impl CapabilitySet {
    /// An empty set: permits nothing.
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a grant, builder style.
    ///
    /// ```
    /// use keep_kernel::{Capability, CapabilitySet};
    /// let caps = CapabilitySet::new()
    ///     .with(Capability::FsRead { prefix: "/work".into() })
    ///     .with(Capability::ClockRead);
    /// assert_eq!(caps.iter().count(), 2);
    /// ```
    #[must_use]
    pub fn with(mut self, capability: Capability) -> Self {
        self.grants.insert(capability);
        self
    }

    /// Add a grant in place.
    pub fn insert(&mut self, capability: Capability) {
        self.grants.insert(capability);
    }

    /// The grants, in a stable order.
    pub fn iter(&self) -> impl Iterator<Item = &Capability> {
        self.grants.iter()
    }

    /// Is `call` covered by at least one grant?
    pub fn permits(&self, call: &Syscall) -> bool {
        self.grants.iter().any(|grant| grant.permits(call))
    }

    /// Like [`permits`](Self::permits), but on refusal says which capability
    /// was missing, in words a person (or a model) can act on.
    ///
    /// The message quotes agent-supplied strings with `{:?}` so that control
    /// characters in a path cannot forge extra lines in a log.
    pub fn check(&self, call: &Syscall) -> Result<(), String> {
        if self.permits(call) {
            return Ok(());
        }
        Err(match call {
            Syscall::FsRead { path } | Syscall::FsList { path } => missing_fs("FsRead", path),
            Syscall::FsWrite { path, .. } => missing_fs("FsWrite", path),
            Syscall::NetFetch { url } => match url_host(url) {
                Some(host) => format!("missing capability NetConnect for host {host:?}"),
                None => "url is not a plain http(s) url with a host name, \
                         so no NetConnect capability can cover it"
                    .to_string(),
            },
            Syscall::ProcSpawn { program, .. } => {
                format!("missing capability ProcSpawn for program {program:?}")
            }
            Syscall::ClockNow => "missing capability ClockRead".to_string(),
        })
    }
}

fn missing_fs(kind: &str, path: &str) -> String {
    if is_clean_absolute(path) {
        format!("missing capability {kind} covering {path:?}")
    } else {
        format!("path {path:?} is not a clean absolute path, so no {kind} capability can cover it")
    }
}

/// Split a path into components, or `None` if it breaks any rule.
///
/// The rules are deliberately blunt. A path must:
///
/// * start with `/` (relative paths depend on a "current directory" the
///   kernel does not have),
/// * contain no `..` or `.` component (the classic way out of a sandbox),
/// * contain no empty component, so no `//` and no trailing `/`,
/// * contain no NUL byte (it truncates paths in C APIs).
///
/// We **reject** instead of normalising. Normalising means the checker and
/// the driver must agree, forever, on what `/work/../x` "really" means; two
/// pieces of code that disagree about that is exactly how traversal bugs are
/// born. A path that needs cleaning up is simply not a path we accept.
fn components(path: &str) -> Option<Vec<&str>> {
    if path.contains('\0') {
        return None;
    }
    let rest = path.strip_prefix('/')?;
    if rest.is_empty() {
        return Some(Vec::new()); // The root, "/", has no components.
    }
    let parts: Vec<&str> = rest.split('/').collect();
    let clean = parts
        .iter()
        .all(|part| !part.is_empty() && *part != "." && *part != "..");
    clean.then_some(parts)
}

/// Is `path` a clean absolute path under the rules of this module?
pub fn is_clean_absolute(path: &str) -> bool {
    components(path).is_some()
}

/// Is `path` equal to `prefix`, or beneath it?
///
/// Both sides must be clean absolute paths, and the comparison is made one
/// whole component at a time. That is why `/work` covers `/work/a.txt` but
/// not `/workspace/a.txt`: a plain string `starts_with` would get the second
/// one wrong.
///
/// ```
/// use keep_kernel::path_within;
/// assert!(path_within("/work", "/work"));
/// assert!(path_within("/work", "/work/a.txt"));
/// assert!(!path_within("/work", "/workspace/a.txt"));
/// assert!(!path_within("/work", "/work/../secrets/key"));
/// ```
pub fn path_within(prefix: &str, path: &str) -> bool {
    match (components(prefix), components(path)) {
        (Some(prefix), Some(path)) => path.starts_with(&prefix),
        _ => false,
    }
}

/// Extract the host from a URL, or `None` if the URL is anything but boring.
///
/// Accepted: `http://host`, `https://host`, an optional numeric `:port`, then
/// an optional path, query or fragment. Refused: other schemes, `user@host`
/// (a favourite trick for disguising the real destination), IPv6 literals,
/// and any host with characters outside `a-z 0-9 . -`. Like paths, we do not
/// try to repair a strange URL; we decline it.
pub(crate) fn url_host(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = match authority.rsplit_once(':') {
        Some((host, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => host,
        Some(_) => return None,
        None => authority,
    };
    let plain = !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    plain.then(|| host.to_ascii_lowercase())
}

/// The name the kernel gives an agent.
///
/// An `AgentId` is only a *label*: it appears in the audit log and is handed
/// to policies and hooks. Knowing or constructing one grants nothing. The
/// authority lives in the [`Token`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct AgentId(pub u64);

impl fmt::Display for AgentId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "agent-{}", self.0)
    }
}

/// Proof that the holder is a particular agent of a particular kernel.
///
/// Every syscall carries a `&Token`. The kernel looks the token up to find
/// the agent and its [`CapabilitySet`]; code without a token cannot make a
/// syscall at all.
///
/// A token is *unforgeable by construction* rather than by secrecy:
///
/// * its fields are private and there is no public constructor, so only
///   [`Kernel::spawn_agent`](crate::Kernel::spawn_agent) can make one;
/// * it is not `Clone` or `Copy`, so authority cannot be duplicated, only
///   lent (`&Token`) or moved;
/// * it does not implement serde traits, so it cannot be written to disk and
///   read back as a way of minting one.
///
/// This protects against safe Rust code in the same process. It is not a
/// cryptographic secret, and it is not a defence against code that can write
/// arbitrary memory; isolating untrusted *code* is the job of a sandboxed
/// driver, which this crate does not have yet.
#[derive(Debug)]
pub struct Token {
    /// Which kernel issued this token. Two kernels both have an "agent 1";
    /// this field is what stops one kernel's token working on the other.
    kernel: u64,
    agent: AgentId,
}

impl Token {
    /// Only the kernel may mint tokens, hence `pub(crate)`.
    pub(crate) fn new(kernel: u64, agent: AgentId) -> Self {
        Self { kernel, agent }
    }

    pub(crate) fn kernel(&self) -> u64 {
        self.kernel
    }

    /// The agent this token speaks for.
    pub fn agent(&self) -> AgentId {
        self.agent
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(path: &str) -> Syscall {
        Syscall::FsRead { path: path.into() }
    }

    fn work_reader() -> CapabilitySet {
        CapabilitySet::new().with(Capability::FsRead {
            prefix: "/work".into(),
        })
    }

    #[test]
    fn prefix_matches_only_at_a_component_boundary() {
        let caps = work_reader();
        assert!(caps.permits(&read("/work")));
        assert!(caps.permits(&read("/work/a.txt")));
        assert!(caps.permits(&read("/work/deep/er/a.txt")));
        assert!(!caps.permits(&read("/workspace/a.txt")));
        assert!(!caps.permits(&read("/wor")));
        assert!(!caps.permits(&read("/")));
    }

    #[test]
    fn unclean_paths_are_rejected_even_under_the_prefix() {
        let caps = work_reader();
        for path in [
            "/work/../secrets/key",
            "/work/..",
            "/work/./a.txt",
            "/work//a.txt",
            "/work/",
            "work/a.txt",
            "./work/a.txt",
            "",
            "/work/a\0.txt",
            "/work/a.txt\0",
        ] {
            assert!(!caps.permits(&read(path)), "{path:?} must be denied");
        }
    }

    #[test]
    fn dots_inside_a_file_name_are_fine() {
        // Only whole components equal to "." or ".." are refused.
        assert!(work_reader().permits(&read("/work/..hidden")));
        assert!(work_reader().permits(&read("/work/a..b")));
    }

    #[test]
    fn an_unclean_prefix_grants_nothing() {
        for prefix in ["/work/", "work", "/work/../", "/a//b", ""] {
            let caps = CapabilitySet::new().with(Capability::FsRead {
                prefix: prefix.into(),
            });
            assert!(!caps.permits(&read("/work/a.txt")), "prefix {prefix:?}");
        }
    }

    #[test]
    fn root_prefix_covers_every_clean_path() {
        let caps = CapabilitySet::new().with(Capability::FsRead { prefix: "/".into() });
        assert!(caps.permits(&read("/")));
        assert!(caps.permits(&read("/anything/at/all")));
        assert!(!caps.permits(&read("/a/../b")));
    }

    #[test]
    fn read_does_not_imply_write_and_list_needs_read() {
        let caps = work_reader();
        assert!(caps.permits(&Syscall::FsList {
            path: "/work".into()
        }));
        assert!(!caps.permits(&Syscall::FsWrite {
            path: "/work/a.txt".into(),
            data: vec![],
        }));
    }

    #[test]
    fn empty_set_permits_nothing() {
        let caps = CapabilitySet::new();
        assert!(!caps.permits(&read("/work/a.txt")));
        assert!(!caps.permits(&Syscall::ClockNow));
    }

    #[test]
    fn check_names_the_missing_capability() {
        let caps = work_reader();
        let reason = caps.check(&read("/secrets/key")).unwrap_err();
        assert!(reason.contains("FsRead"), "{reason}");
        assert!(reason.contains("/secrets/key"), "{reason}");

        let reason = caps.check(&read("/work/../secrets/key")).unwrap_err();
        assert!(reason.contains("not a clean absolute path"), "{reason}");

        let reason = caps.check(&Syscall::ClockNow).unwrap_err();
        assert!(reason.contains("ClockRead"), "{reason}");
    }

    #[test]
    fn url_host_accepts_only_plain_urls() {
        assert_eq!(
            url_host("https://example.com").as_deref(),
            Some("example.com")
        );
        assert_eq!(
            url_host("http://Example.COM:8080/a?b#c").as_deref(),
            Some("example.com")
        );
        assert_eq!(
            url_host("https://example.com?q=1").as_deref(),
            Some("example.com")
        );
        for url in [
            "example.com",
            "ftp://example.com",
            "file:///etc/passwd",
            "https://",
            "https:///path",
            "https://user@example.com",
            "https://example.com@evil.test",
            "https://example.com:",
            "https://example.com:80a",
            "https://[::1]/",
            "https://exa mple.com",
            "HTTPS://example.com",
        ] {
            assert_eq!(url_host(url), None, "{url:?} must be refused");
        }
    }

    #[test]
    fn net_and_proc_grants_are_exact() {
        let caps = CapabilitySet::new()
            .with(Capability::NetConnect {
                host: "example.com".into(),
            })
            .with(Capability::ProcSpawn {
                program: "git".into(),
            });
        let fetch = |url: &str| Syscall::NetFetch { url: url.into() };
        let spawn = |program: &str| Syscall::ProcSpawn {
            program: program.into(),
            args: vec![],
        };
        assert!(caps.permits(&fetch("https://example.com/x")));
        assert!(!caps.permits(&fetch("https://sub.example.com/x")));
        assert!(!caps.permits(&fetch("https://example.com.evil.test/x")));
        assert!(caps.permits(&spawn("git")));
        assert!(!caps.permits(&spawn("/usr/bin/git")));
        assert!(!caps.permits(&spawn("gitx")));
    }
}
