//! End-to-end tests of `Kernel::syscall`: who gets through, who does not,
//! and what is written down about it.

use std::cell::RefCell;
use std::rc::Rc;

use keep_kernel::{
    AgentId, Approver, Capability, CapabilitySet, Decision, Hook, HookVerdict, Kernel, MemFs,
    Outcome, Policy, Syscall, SyscallError, SyscallOutput,
};

const SECRET: &str = "sk-live-0123456789";

/// A kernel with a small filesystem and one agent that may read `/work`
/// and write `/work/out`. Returns an outside handle on the files as well.
fn setup() -> (Kernel, keep_kernel::Token, MemFs) {
    let fs = MemFs::new()
        .with_file("/work/notes.txt", "remember the milk")
        .with_file("/workspace/other.txt", "not yours")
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
    let token = kernel.spawn_agent("worker", caps);
    (kernel, token, fs)
}

fn read(path: &str) -> Syscall {
    Syscall::FsRead { path: path.into() }
}

fn write(path: &str, data: &str) -> Syscall {
    Syscall::FsWrite {
        path: path.into(),
        data: data.as_bytes().to_vec(),
    }
}

fn is_denied(result: &Result<SyscallOutput, SyscallError>) -> bool {
    matches!(result, Err(SyscallError::Denied { .. }))
}

#[test]
fn a_granted_call_is_executed_and_audited() {
    let (mut kernel, token, _fs) = setup();
    let result = kernel.syscall(&token, read("/work/notes.txt"));
    assert_eq!(
        result,
        Ok(SyscallOutput::FsRead {
            data: b"remember the milk".to_vec()
        })
    );
    let entries = kernel.audit().entries();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].agent, token.agent());
    assert_eq!(entries[0].call, "fs.read");
    assert_eq!(entries[0].outcome, Outcome::Allowed);
}

#[test]
fn a_denied_call_is_blocked_and_still_audited() {
    let (mut kernel, token, _fs) = setup();
    let result = kernel.syscall(&token, read("/secrets/api-key.txt"));
    match &result {
        Err(SyscallError::Denied { reason }) => assert!(reason.contains("FsRead"), "{reason}"),
        other => panic!("expected a denial, got {other:?}"),
    }
    let entries = kernel.audit().entries();
    assert_eq!(entries.len(), 1);
    assert!(entries[0].summary.contains("/secrets/api-key.txt"));
    assert!(matches!(entries[0].outcome, Outcome::Denied { .. }));
}

#[test]
fn a_prefix_does_not_cover_a_sibling_with_a_longer_name() {
    let (mut kernel, token, _fs) = setup();
    assert!(is_denied(
        &kernel.syscall(&token, read("/workspace/other.txt"))
    ));
    assert!(is_denied(&kernel.syscall(
        &token,
        Syscall::FsList {
            path: "/workspace".into()
        }
    )));
}

#[test]
fn traversal_and_other_unclean_paths_are_denied() {
    let (mut kernel, token, fs) = setup();
    let paths = [
        "/work/../secrets/api-key.txt",
        "/work/out/../../secrets/api-key.txt",
        "/work/./notes.txt",
        "/work//notes.txt",
        "/work/notes.txt/",
        "work/notes.txt",
        "../secrets/api-key.txt",
        "",
        "/work/notes.txt\0",
        "/secrets/api-key.txt\0/work/notes.txt",
    ];
    for path in paths {
        let result = kernel.syscall(&token, read(path));
        assert!(is_denied(&result), "read of {path:?} gave {result:?}");
    }
    for path in ["/work/out/../../secrets/x", "work/out/x", "/work/out//x"] {
        let result = kernel.syscall(&token, write(path, "x"));
        assert!(is_denied(&result), "write to {path:?} gave {result:?}");
    }
    // Nothing was created, and every attempt is on record.
    assert_eq!(fs.paths().len(), 3);
    assert_eq!(kernel.audit().entries().len(), paths.len() + 3);
    assert!(kernel.audit().verify().is_ok());
}

#[test]
fn read_access_does_not_allow_writing() {
    let (mut kernel, token, fs) = setup();
    let result = kernel.syscall(&token, write("/work/notes.txt", "overwritten"));
    assert!(is_denied(&result));
    assert_eq!(
        fs.read("/work/notes.txt"),
        Some(b"remember the milk".to_vec())
    );
}

#[test]
fn written_contents_never_reach_the_audit_log() {
    let (mut kernel, token, fs) = setup();
    let payload = "TOP-SECRET-PAYLOAD-7f3a";
    // One write that succeeds and one that is denied: neither may leak.
    assert!(kernel
        .syscall(&token, write("/work/out/a.txt", payload))
        .is_ok());
    assert!(is_denied(
        &kernel.syscall(&token, write("/etc/a.txt", payload))
    ));
    assert_eq!(
        fs.read("/work/out/a.txt"),
        Some(payload.as_bytes().to_vec())
    );

    for entry in kernel.audit().entries() {
        assert!(!entry.summary.contains(payload));
        assert!(!format!("{:?}", entry.outcome).contains(payload));
    }
    let exported = kernel.audit().to_json_lines().unwrap();
    assert!(!exported.contains(payload));
    assert!(exported.contains("bytes=23"));
}

#[test]
fn read_contents_never_reach_the_audit_log() {
    let (mut kernel, token, _fs) = setup();
    assert!(kernel.syscall(&token, read("/work/notes.txt")).is_ok());
    let exported = kernel.audit().to_json_lines().unwrap();
    assert!(!exported.contains("remember the milk"));
}

/// A hook that records every event it sees, and vetoes calls whose name
/// matches `veto`.
struct Recorder {
    label: &'static str,
    veto: Option<&'static str>,
    events: Rc<RefCell<Vec<String>>>,
}

impl Hook for Recorder {
    fn pre_syscall(&self, _agent: AgentId, call: &Syscall) -> HookVerdict {
        self.events
            .borrow_mut()
            .push(format!("{} pre {}", self.label, call.name()));
        if self.veto == Some(call.name()) {
            HookVerdict::Veto {
                reason: format!("{} says no", self.label),
            }
        } else {
            HookVerdict::Continue
        }
    }

    fn post_syscall(
        &self,
        _agent: AgentId,
        call: &Syscall,
        result: &Result<SyscallOutput, SyscallError>,
    ) {
        let how = if result.is_ok() { "ok" } else { "err" };
        self.events
            .borrow_mut()
            .push(format!("{} post {} {how}", self.label, call.name()));
    }
}

fn recorder(
    label: &'static str,
    veto: Option<&'static str>,
    events: &Rc<RefCell<Vec<String>>>,
) -> Box<Recorder> {
    Box::new(Recorder {
        label,
        veto,
        events: Rc::clone(events),
    })
}

#[test]
fn a_hook_veto_denies_a_call_the_policy_would_allow() {
    let (mut kernel, token, fs) = setup();
    let events = Rc::new(RefCell::new(Vec::new()));
    kernel.add_hook(recorder("guard", Some("fs.write"), &events));

    let result = kernel.syscall(&token, write("/work/out/a.txt", "data"));
    match &result {
        Err(SyscallError::Denied { reason }) => {
            assert!(reason.contains("guard says no"), "{reason}")
        }
        other => panic!("expected a veto, got {other:?}"),
    }
    assert_eq!(fs.read("/work/out/a.txt"), None, "the driver must not run");
    match &kernel.audit().entries()[0].outcome {
        Outcome::Denied { reason } => assert!(reason.contains("guard says no")),
        other => panic!("expected a denied entry, got {other:?}"),
    }

    // The same hook has no objection to reads, so they still work.
    assert!(kernel.syscall(&token, read("/work/notes.txt")).is_ok());
}

#[test]
fn hooks_run_in_order_and_the_first_veto_stops_the_rest() {
    let (mut kernel, token, _fs) = setup();
    let events = Rc::new(RefCell::new(Vec::new()));
    kernel.add_hook(recorder("first", None, &events));
    kernel.add_hook(recorder("second", Some("fs.read"), &events));
    kernel.add_hook(recorder("third", None, &events));

    assert!(is_denied(&kernel.syscall(&token, read("/work/notes.txt"))));
    assert_eq!(
        *events.borrow(),
        [
            "first pre fs.read",
            "second pre fs.read",
            // "third pre" is absent: the veto ended the pre-hook phase.
            "first post fs.read err",
            "second post fs.read err",
            "third post fs.read err",
        ]
    );
}

#[test]
fn a_hook_cannot_widen_what_the_policy_allows() {
    let (mut kernel, token, _fs) = setup();
    let events = Rc::new(RefCell::new(Vec::new()));
    // This hook approves of everything. It makes no difference.
    kernel.add_hook(recorder("friendly", None, &events));

    let result = kernel.syscall(&token, read("/secrets/api-key.txt"));
    match &result {
        Err(SyscallError::Denied { reason }) => assert!(reason.contains("FsRead"), "{reason}"),
        other => panic!("expected the policy's denial, got {other:?}"),
    }
    assert_eq!(
        *events.borrow(),
        ["friendly pre fs.read", "friendly post fs.read err"]
    );
}

/// A policy that asks about every write and otherwise defers to capabilities.
struct AskBeforeWrite;

impl Policy for AskBeforeWrite {
    fn decide(&self, _agent: AgentId, caps: &CapabilitySet, call: &Syscall) -> Decision {
        match caps.check(call) {
            Err(reason) => Decision::Deny { reason },
            Ok(()) if matches!(call, Syscall::FsWrite { .. }) => Decision::Ask {
                reason: "writes need a human".into(),
            },
            Ok(()) => Decision::Allow,
        }
    }
}

struct Answer {
    yes: bool,
    asked: Rc<RefCell<u32>>,
}

impl Approver for Answer {
    fn approve(&self, _agent: AgentId, _call: &Syscall, _reason: &str) -> bool {
        *self.asked.borrow_mut() += 1;
        self.yes
    }
}

/// The most careless policy possible: yes to everything.
struct AllowEverything;

impl Policy for AllowEverything {
    fn decide(&self, _agent: AgentId, _caps: &CapabilitySet, _call: &Syscall) -> Decision {
        Decision::Allow
    }
}

#[test]
fn a_policy_cannot_widen_what_the_capabilities_allow() {
    let (mut kernel, token, fs) = setup();
    kernel.set_policy(Box::new(AllowEverything));
    kernel.set_approver(Box::new(Answer {
        yes: true,
        asked: Rc::new(RefCell::new(0)),
    }));

    // Outside the grants: still denied, although the policy said yes.
    assert!(is_denied(
        &kernel.syscall(&token, read("/secrets/api-key.txt"))
    ));
    assert!(is_denied(
        &kernel.syscall(&token, write("/work/notes.txt", "x"))
    ));
    assert!(is_denied(&kernel.syscall(&token, Syscall::ClockNow)));
    assert_eq!(
        fs.read("/work/notes.txt"),
        Some(b"remember the milk".to_vec())
    );

    // Inside the grants: allowed as usual.
    assert!(kernel.syscall(&token, read("/work/notes.txt")).is_ok());
}

#[test]
fn ask_is_a_denial_under_the_default_approver() {
    let (mut kernel, token, fs) = setup();
    kernel.set_policy(Box::new(AskBeforeWrite));

    let result = kernel.syscall(&token, write("/work/out/a.txt", "data"));
    match &result {
        Err(SyscallError::Denied { reason }) => {
            assert!(reason.contains("writes need a human"), "{reason}")
        }
        other => panic!("expected a denial, got {other:?}"),
    }
    assert_eq!(fs.read("/work/out/a.txt"), None);
    assert!(matches!(
        kernel.audit().entries()[0].outcome,
        Outcome::Denied { .. }
    ));
}

#[test]
fn ask_goes_to_the_approver_and_only_ask_does() {
    let (mut kernel, token, fs) = setup();
    let asked = Rc::new(RefCell::new(0));
    kernel.set_policy(Box::new(AskBeforeWrite));
    kernel.set_approver(Box::new(Answer {
        yes: true,
        asked: Rc::clone(&asked),
    }));

    // Allow: no question. Deny: no question, and the approver cannot rescue it.
    assert!(kernel.syscall(&token, read("/work/notes.txt")).is_ok());
    assert!(is_denied(&kernel.syscall(&token, write("/etc/x", "data"))));
    assert_eq!(*asked.borrow(), 0);

    // Ask: one question, answered yes, so the write happens.
    assert!(kernel
        .syscall(&token, write("/work/out/a.txt", "data"))
        .is_ok());
    assert_eq!(*asked.borrow(), 1);
    assert_eq!(fs.read("/work/out/a.txt"), Some(b"data".to_vec()));
}

#[test]
fn a_token_from_another_kernel_is_rejected() {
    let (mut kernel_a, token_a, _fs_a) = setup();
    let (mut kernel_b, token_b, _fs_b) = setup();
    // Both kernels call their only agent "agent 1"; the tokens still differ.
    assert_eq!(token_a.agent(), token_b.agent());

    let result = kernel_b.syscall(&token_a, read("/work/notes.txt"));
    assert_eq!(result, Err(SyscallError::InvalidToken));
    assert!(
        kernel_b.audit().entries().is_empty(),
        "a call without a valid token has no agent to attribute it to"
    );

    // Each token keeps working where it belongs.
    assert!(kernel_a.syscall(&token_a, read("/work/notes.txt")).is_ok());
    assert!(kernel_b.syscall(&token_b, read("/work/notes.txt")).is_ok());
}

#[test]
fn each_agent_is_checked_against_its_own_capabilities() {
    let (mut kernel, worker, _fs) = setup();
    let auditor = kernel.spawn_agent(
        "auditor",
        CapabilitySet::new().with(Capability::FsRead {
            prefix: "/secrets".into(),
        }),
    );
    assert!(is_denied(
        &kernel.syscall(&worker, read("/secrets/api-key.txt"))
    ));
    assert!(kernel
        .syscall(&auditor, read("/secrets/api-key.txt"))
        .is_ok());
    assert!(is_denied(
        &kernel.syscall(&auditor, read("/work/notes.txt"))
    ));

    let agents: Vec<AgentId> = kernel.audit().entries().iter().map(|e| e.agent).collect();
    assert_eq!(agents, [worker.agent(), auditor.agent(), auditor.agent()]);
}

#[test]
fn permitted_calls_without_a_driver_report_no_driver() {
    let (mut kernel, _worker, _fs) = setup();
    let token = kernel.spawn_agent(
        "networker",
        CapabilitySet::new()
            .with(Capability::NetConnect {
                host: "example.com".into(),
            })
            .with(Capability::ProcSpawn {
                program: "git".into(),
            })
            .with(Capability::ClockRead),
    );

    let fetch = kernel.syscall(
        &token,
        Syscall::NetFetch {
            url: "https://example.com/data".into(),
        },
    );
    assert_eq!(fetch, Err(SyscallError::NoDriver { call: "net.fetch" }));

    let spawn = kernel.syscall(
        &token,
        Syscall::ProcSpawn {
            program: "git".into(),
            args: vec!["status".into()],
        },
    );
    assert_eq!(spawn, Err(SyscallError::NoDriver { call: "proc.spawn" }));

    // No clock driver was registered in `setup` either.
    let clock = kernel.syscall(&token, Syscall::ClockNow);
    assert_eq!(clock, Err(SyscallError::NoDriver { call: "clock.now" }));

    for entry in kernel.audit().entries() {
        assert!(matches!(entry.outcome, Outcome::Failed { .. }), "{entry:?}");
    }
}

#[test]
fn a_call_that_is_not_permitted_is_denied_before_drivers_are_considered() {
    let (mut kernel, token, _fs) = setup();
    // No NetConnect capability and no net driver: the answer must be
    // "denied", so the agent learns nothing about which drivers exist.
    let result = kernel.syscall(
        &token,
        Syscall::NetFetch {
            url: "https://example.com/".into(),
        },
    );
    assert!(is_denied(&result), "{result:?}");
}

#[test]
fn a_driver_failure_is_audited_as_failed() {
    let (mut kernel, token, _fs) = setup();
    let result = kernel.syscall(&token, read("/work/missing.txt"));
    assert!(matches!(result, Err(SyscallError::Driver { .. })));
    assert!(matches!(
        kernel.audit().entries()[0].outcome,
        Outcome::Failed { .. }
    ));
}

#[test]
fn listing_needs_read_access_and_shows_direct_children() {
    let (mut kernel, token, _fs) = setup();
    assert!(kernel
        .syscall(&token, write("/work/out/a.txt", "data"))
        .is_ok());
    let listing = kernel.syscall(
        &token,
        Syscall::FsList {
            path: "/work".into(),
        },
    );
    assert_eq!(
        listing,
        Ok(SyscallOutput::FsList {
            entries: vec!["notes.txt".into(), "out/".into()]
        })
    );
    assert!(is_denied(
        &kernel.syscall(&token, Syscall::FsList { path: "/".into() })
    ));
}
