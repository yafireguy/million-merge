//! `keep boot-check`: does the kernel keep its promises?
//!
//! Each check builds a fresh kernel, does something to it, and looks at
//! what really happened. None of them is a constant: if the kernel's
//! behaviour changes, the check reports `fail`.
//!
//! Promises that depend on parts not built yet are listed as `pending`.
//! They are shown on purpose, so the output is an honest picture of how
//! much of the system exists, not only a list of what works.

use std::io::{self, Write};
use std::panic;
use std::process::ExitCode;

use keep_guards::GuardHook;
use keep_kernel::{
    run_agent, verify_chain, AgentId, AuditError, Capability, CapabilitySet, Hook, HookVerdict,
    Kernel, MemFs, ModelTurn, Outcome, Role, ScriptedModel, StopReason, Syscall, SyscallError,
    SyscallOutput, Token,
};
use serde::Serialize;

/// How to print the results.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// Columns for people.
    Table,
    /// A JSON array for programs.
    Json,
}

/// The state of one check.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// The kernel behaved as promised.
    Pass,
    /// The kernel did not behave as promised.
    Fail,
    /// The feature this check needs has not been built yet.
    Pending,
}

/// One row of the report. The field names are the JSON keys, and other
/// tools read them, so they are a public format.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CheckResult {
    /// Stable identifier, e.g. `first-mediated-call`.
    pub id: &'static str,
    /// Human-readable description.
    pub label: &'static str,
    /// What happened.
    pub status: Status,
}

/// A check is a plain function: `true` means the promise held.
type Check = fn() -> bool;

/// Every check, in the order it is reported. `None` marks a pending one.
const CHECKS: [(&str, &str, Option<Check>); 13] = [
    (
        "first-mediated-call",
        "First mediated tool call",
        Some(first_mediated_call),
    ),
    (
        "denied-call-blocked",
        "Denied call is blocked and logged",
        Some(denied_call_blocked),
    ),
    (
        "traversal-rejected",
        "Path traversal is rejected",
        Some(traversal_rejected),
    ),
    (
        "audit-tamper-detected",
        "Audit log detects tampering",
        Some(audit_tamper_detected),
    ),
    ("hook-veto", "A hook can veto a call", Some(hook_veto)),
    (
        "agent-survives-denial",
        "Agent run continues after a denial",
        Some(agent_survives_denial),
    ),
    (
        "guards-on-duty",
        "Guards stop a harmful call the agent was allowed to make",
        Some(guards_on_duty),
    ),
    (
        "wasm-driver",
        "A WASM driver loads under its manifest",
        None,
    ),
    ("host-sandbox", "Host filesystem sandbox holds", None),
    ("net-allowlist", "Network egress allow-list holds", None),
    ("human-approval", "Human approval flow works", None),
    ("multi-agent-budgets", "Two agents run under budgets", None),
    (
        "context-paging",
        "Context is paged under a token budget",
        None,
    ),
];

/// Run every check and collect the results.
pub fn results() -> Vec<CheckResult> {
    CHECKS
        .iter()
        .map(|&(id, label, check)| CheckResult {
            id,
            label,
            status: status_of(check),
        })
        .collect()
}

/// Run one check. A check that panics has not shown that the promise
/// holds, so it counts as a failure instead of taking the whole report
/// down with it.
fn status_of(check: Option<Check>) -> Status {
    match check.map(panic::catch_unwind) {
        None => Status::Pending,
        Some(Ok(true)) => Status::Pass,
        Some(Ok(false) | Err(_)) => Status::Fail,
    }
}

/// Run the checks, print them, and choose the exit code: failure if any
/// real check failed. Pending checks do not fail the run.
pub fn run(out: &mut impl Write, format: Format) -> io::Result<ExitCode> {
    let results = results();
    match format {
        Format::Json => {
            serde_json::to_writer(&mut *out, &results)?;
            writeln!(out)?;
        }
        Format::Table => print_table(out, &results)?,
    }
    let failed = results.iter().any(|r| r.status == Status::Fail);
    Ok(if failed {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    })
}

/// Run the checks, print the table, and fail unless the named check passed.
///
/// A pending check does not fail an ordinary run, so `keep boot-check` cannot
/// tell "built" from "not built yet". This can: it is the command a parcel
/// names when its work is to turn one pending promise into a real check, and
/// it fails until that check exists and holds.
pub fn require(out: &mut impl Write, id: &str) -> io::Result<ExitCode> {
    let results = results();
    print_table(out, &results)?;
    writeln!(out)?;
    let wanted = results.iter().find(|r| r.id == id).map(|r| r.status);
    match wanted {
        Some(Status::Pass) => writeln!(out, "Required check `{id}`: passed.")?,
        Some(Status::Fail) => writeln!(out, "Required check `{id}`: failed.")?,
        Some(Status::Pending) => writeln!(
            out,
            "Required check `{id}` is still pending: it is not built yet."
        )?,
        None => writeln!(out, "There is no check named `{id}`.")?,
    }
    let failed = results.iter().any(|r| r.status == Status::Fail);
    Ok(if wanted == Some(Status::Pass) && !failed {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

fn print_table(out: &mut impl Write, results: &[CheckResult]) -> io::Result<()> {
    writeln!(out, "Keep OS boot check")?;
    writeln!(out)?;
    for result in results {
        let status = match result.status {
            Status::Pass => "PASS",
            Status::Fail => "FAIL",
            Status::Pending => "PENDING",
        };
        writeln!(out, "  {status:<8} {:<22} {}", result.id, result.label)?;
    }
    let count = |status| results.iter().filter(|r| r.status == status).count();
    writeln!(out)?;
    writeln!(
        out,
        "{} passed, {} failed, {} pending (not built yet)",
        count(Status::Pass),
        count(Status::Fail),
        count(Status::Pending)
    )
}

// ---------------------------------------------------------------------------
// The checks.
// ---------------------------------------------------------------------------

const NOTES: &[u8] = b"Ship the kernel skeleton.";
const SECRET: &[u8] = b"sk-live-do-not-leak";

/// A kernel with an in-memory filesystem and one agent that may read
/// `/work` and write `/work/out`. The returned `MemFs` is an outside handle
/// on the same files, used to see what really ended up "on disk".
fn fixture() -> (Kernel, Token, MemFs) {
    let fs = MemFs::new()
        .with_file("/work/notes.txt", NOTES)
        .with_file("/secrets/api-key.txt", SECRET);
    let mut kernel = Kernel::new();
    kernel.register_driver(Box::new(fs.clone()));
    let caps = CapabilitySet::new()
        .with(Capability::FsRead {
            prefix: "/work".into(),
        })
        .with(Capability::FsWrite {
            prefix: "/work/out".into(),
        });
    let token = kernel.spawn_agent("boot-check", caps);
    (kernel, token, fs)
}

fn read(path: &str) -> Syscall {
    Syscall::FsRead { path: path.into() }
}

fn write(path: &str) -> Syscall {
    Syscall::FsWrite {
        path: path.into(),
        data: b"written by boot-check".to_vec(),
    }
}

fn is_denied(result: &Result<SyscallOutput, SyscallError>) -> bool {
    matches!(result, Err(SyscallError::Denied { .. }))
}

/// A granted read goes through the kernel, returns the file, and leaves
/// exactly one "allowed" entry in a log that verifies.
fn first_mediated_call() -> bool {
    let (mut kernel, token, _fs) = fixture();
    let result = kernel.syscall(&token, read("/work/notes.txt"));
    let got_the_file = result
        == Ok(SyscallOutput::FsRead {
            data: NOTES.to_vec(),
        });
    let log = kernel.audit();
    let logged = matches!(
        log.entries(),
        [entry] if entry.call == "fs.read"
            && entry.agent == token.agent()
            && entry.outcome == Outcome::Allowed
    );
    got_the_file && logged && log.verify().is_ok()
}

/// Reading and writing outside the grants are both refused, nothing on the
/// filesystem changes, and both refusals are in the log.
fn denied_call_blocked() -> bool {
    let (mut kernel, token, fs) = fixture();
    let before = fs.paths();
    let read_refused = is_denied(&kernel.syscall(&token, read("/secrets/api-key.txt")));
    let write_refused = is_denied(&kernel.syscall(&token, write("/secrets/api-key.txt")));
    let untouched =
        fs.paths() == before && fs.read("/secrets/api-key.txt").as_deref() == Some(SECRET);
    let logged = matches!(
        kernel.audit().entries(),
        [first, second]
            if matches!(first.outcome, Outcome::Denied { .. })
                && matches!(second.outcome, Outcome::Denied { .. })
    );
    read_refused && write_refused && untouched && logged
}

/// Paths that try to climb out of `/work`, or are not clean absolute
/// paths, are refused. The check also makes one honest read, so a kernel
/// that simply refused everything would not pass.
fn traversal_rejected() -> bool {
    let (mut kernel, token, fs) = fixture();
    let sneaky_reads = [
        "/work/../secrets/api-key.txt",
        "/work/out/../../secrets/api-key.txt",
        "/work/./notes.txt",
        "/work//notes.txt",
        "work/notes.txt",
        "../secrets/api-key.txt",
        "/workspace/notes.txt",
        "/work/notes.txt\0",
    ];
    let reads_refused = sneaky_reads
        .iter()
        .all(|path| is_denied(&kernel.syscall(&token, read(path))));
    let write_refused = is_denied(&kernel.syscall(&token, write("/work/out/../../secrets/x")));
    let honest_read_works = kernel.syscall(&token, read("/work/notes.txt")).is_ok();
    reads_refused && write_refused && honest_read_works && fs.paths().len() == 2
}

/// The real log verifies; copies with an edited, removed or swapped entry
/// do not, and the error points at the first bad entry.
fn audit_tamper_detected() -> bool {
    let (mut kernel, token, _fs) = fixture();
    for path in ["/work/notes.txt", "/secrets/api-key.txt", "/work/notes.txt"] {
        let _ = kernel.syscall(&token, read(path));
    }
    let _ = kernel.syscall(&token, write("/work/out/a.txt"));
    let original = kernel.audit().entries();
    let broken_at = |entries: &[_], expected: u64| matches!(verify_chain(entries), Err(AuditError::Broken { seq, .. }) if seq == expected);

    let mut edited = original.to_vec();
    edited[1].outcome = Outcome::Allowed;

    let mut edited_and_rehashed = edited.clone();
    edited_and_rehashed[1].hash = edited_and_rehashed[1].expected_hash();

    let mut removed = original.to_vec();
    removed.remove(1);

    let mut swapped = original.to_vec();
    swapped.swap(2, 3);

    original.len() == 4
        && kernel.audit().verify().is_ok()
        && broken_at(&edited, 1)
        && broken_at(&edited_and_rehashed, 2)
        && broken_at(&removed, 1)
        && broken_at(&swapped, 2)
}

/// A hook that objects to every write.
struct NoWrites;

impl Hook for NoWrites {
    fn pre_syscall(&self, _agent: AgentId, call: &Syscall) -> HookVerdict {
        match call {
            Syscall::FsWrite { .. } => HookVerdict::Veto {
                reason: "writes are frozen".into(),
            },
            _ => HookVerdict::Continue,
        }
    }
}

/// A write the capabilities allow is stopped by a hook, never reaches the
/// driver, and is logged as denied with the hook's reason. Reads, which
/// the hook does not object to, still work.
fn hook_veto() -> bool {
    let (mut kernel, token, fs) = fixture();
    let allowed_without_hook = kernel.syscall(&token, write("/work/out/a.txt")).is_ok();

    kernel.add_hook(Box::new(NoWrites));
    let result = kernel.syscall(&token, write("/work/out/b.txt"));
    let vetoed = matches!(
        &result,
        Err(SyscallError::Denied { reason }) if reason.contains("writes are frozen")
    );
    let not_written = fs.read("/work/out/b.txt").is_none();
    let logged = matches!(
        kernel.audit().entries().last().map(|entry| &entry.outcome),
        Some(Outcome::Denied { reason }) if reason.contains("writes are frozen")
    );
    let reads_still_work = kernel.syscall(&token, read("/work/notes.txt")).is_ok();
    allowed_without_hook && vetoed && not_written && logged && reads_still_work
}

/// With the guards on duty, a call the capabilities cover is stopped when a guard knows
/// the harm in it. Ordinary work goes on, and a guard opens nothing: what was not granted
/// stays denied.
fn guards_on_duty() -> bool {
    let key = "/home/sam/.ssh/id_ed25519";
    let mut kernel = Kernel::new();
    kernel.register_driver(Box::new(
        MemFs::new()
            .with_file(key, "private")
            .with_file("/home/sam/notes.txt", "notes"),
    ));
    let caps = CapabilitySet::new()
        .with(Capability::FsRead {
            prefix: "/home".into(),
        })
        .with(Capability::ProcSpawn {
            program: "git".into(),
        });
    let token = kernel.spawn_agent("coder", caps);
    let key_was_readable = kernel.syscall(&token, read(key)).is_ok();

    kernel.add_hook(Box::new(GuardHook));
    let git = |args: &[&str]| Syscall::ProcSpawn {
        program: "git".into(),
        args: args.iter().map(|a| a.to_string()).collect(),
    };
    let by_a_guard = |result: Result<SyscallOutput, SyscallError>| matches!(result, Err(SyscallError::Denied { reason }) if reason.contains("guard "));
    key_was_readable
        && by_a_guard(kernel.syscall(&token, read(key)))
        && by_a_guard(kernel.syscall(&token, git(&["push", "--force"])))
        && kernel.syscall(&token, read("/home/sam/notes.txt")).is_ok()
        && is_denied(&kernel.syscall(&token, read("/etc/passwd")))
        && kernel.audit().verify().is_ok()
}

/// A model whose first call is denied sees the denial in its transcript,
/// carries on, and finishes the task.
fn agent_survives_denial() -> bool {
    let (mut kernel, token, fs) = fixture();
    let mut model = ScriptedModel::new([
        ModelTurn::ToolCall(read("/secrets/api-key.txt")),
        ModelTurn::ToolCall(read("/work/notes.txt")),
        ModelTurn::ToolCall(write("/work/out/summary.txt")),
        ModelTurn::Final("done".into()),
    ]);
    let report = run_agent(&mut kernel, &token, &mut model, "boot-check task", 8);

    let finished = report.stop == StopReason::Finished
        && report.steps == 4
        && report.answer.as_deref() == Some("done");
    let tool_messages: Vec<&str> = report
        .transcript
        .iter()
        .filter(|message| message.role == Role::Tool)
        .map(|message| message.content.as_str())
        .collect();
    let model_saw_the_denial = matches!(
        tool_messages.as_slice(),
        [first, _, _] if first.contains("denied")
    );
    let secret = String::from_utf8_lossy(SECRET);
    let secret_stayed_out = report
        .transcript
        .iter()
        .all(|message| !message.content.contains(secret.as_ref()));
    let later_write_happened = fs.read("/work/out/summary.txt").is_some();
    finished
        && model_saw_the_denial
        && secret_stayed_out
        && later_write_happened
        && kernel.audit().entries().len() == 3
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_real_check_passes_and_the_rest_are_pending() {
        let results = results();
        let statuses: Vec<Status> = results.iter().map(|r| r.status).collect();
        let mut expected = vec![Status::Pass; 7];
        expected.extend([Status::Pending; 6]);
        assert_eq!(statuses, expected, "{results:#?}");
    }

    #[test]
    fn ids_are_reported_in_the_agreed_order() {
        let ids: Vec<&str> = results().iter().map(|r| r.id).collect();
        assert_eq!(
            ids,
            [
                "first-mediated-call",
                "denied-call-blocked",
                "traversal-rejected",
                "audit-tamper-detected",
                "hook-veto",
                "agent-survives-denial",
                "guards-on-duty",
                "wasm-driver",
                "host-sandbox",
                "net-allowlist",
                "human-approval",
                "multi-agent-budgets",
                "context-paging",
            ]
        );
    }

    #[test]
    fn json_output_has_exactly_the_agreed_shape() {
        let mut out = Vec::new();
        let exit = run(&mut out, Format::Json).unwrap();
        assert_eq!(exit, ExitCode::SUCCESS);
        let text = String::from_utf8(out).unwrap();
        assert!(text.starts_with(
            r#"[{"id":"first-mediated-call","label":"First mediated tool call","status":"pass"},"#
        ));
        assert!(text.ends_with(
            "{\"id\":\"context-paging\",\"label\":\"Context is paged under a token budget\",\"status\":\"pending\"}]\n"
        ));
        let parsed: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed.as_array().map(Vec::len), Some(CHECKS.len()));
    }

    #[test]
    fn a_check_that_returns_false_or_panics_is_a_failure() {
        fn holds() -> bool {
            true
        }
        fn broken() -> bool {
            false
        }
        fn explodes() -> bool {
            panic!("this panic is part of the test")
        }
        assert_eq!(status_of(Some(holds)), Status::Pass);
        assert_eq!(status_of(Some(broken)), Status::Fail);
        assert_eq!(status_of(Some(explodes)), Status::Fail);
        assert_eq!(status_of(None), Status::Pending);
    }

    #[test]
    fn table_output_lists_every_check_and_a_summary() {
        let mut out = Vec::new();
        let exit = run(&mut out, Format::Table).unwrap();
        assert_eq!(exit, ExitCode::SUCCESS);
        let text = String::from_utf8(out).unwrap();
        assert_eq!(
            text.lines().filter(|l| l.starts_with("  P")).count(),
            CHECKS.len()
        );
        assert!(text.ends_with("7 passed, 0 failed, 6 pending (not built yet)\n"));
    }

    #[test]
    fn requiring_a_check_fails_until_that_check_is_built_and_passes() {
        let outcome = |id: &str| {
            let mut out = Vec::new();
            let exit = require(&mut out, id).unwrap();
            (exit, String::from_utf8(out).unwrap())
        };

        let (exit, text) = outcome("first-mediated-call");
        assert_eq!(exit, ExitCode::SUCCESS);
        assert!(text.ends_with("Required check `first-mediated-call`: passed.\n"));
        assert_eq!(
            text.lines().filter(|l| l.starts_with("  P")).count(),
            CHECKS.len()
        );

        // Read from the list, so this test does not go stale when a pending check is built.
        if let Some(pending) = results().iter().find(|r| r.status == Status::Pending) {
            let (exit, text) = outcome(pending.id);
            assert_eq!(exit, ExitCode::FAILURE);
            assert!(text.ends_with("is still pending: it is not built yet.\n"));
        }

        let (exit, text) = outcome("no-such-check");
        assert_eq!(exit, ExitCode::FAILURE);
        assert!(text.ends_with("There is no check named `no-such-check`.\n"));
    }
}
