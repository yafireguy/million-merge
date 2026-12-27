//! Every guard that has been built is right on every case, and none can open a door.

use std::fs;
use std::path::Path;

use keep_guards::cases::{self, Which};
use keep_guards::{guards, GuardHook};
use keep_kernel::{Capability, CapabilitySet, Kernel, MemFs, Syscall, SyscallError};

fn names_in(folder: &str) -> Vec<String> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join(folder);
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.unwrap().file_name().into_string().ok())
        .filter_map(|f| f.strip_suffix(".txt").map(str::to_string))
        .collect();
    names.sort();
    names
}

#[test]
fn every_guard_is_right_on_all_its_cases() {
    assert!(!guards().is_empty());
    for (name, check) in guards() {
        for which in [Which::Open, Which::Held] {
            let file = cases::load(name, which).unwrap();
            let file = file.unwrap_or_else(|| panic!("{name} has no {which:?} cases"));
            for case in &file.cases {
                let mistake = cases::mistake(*check, case);
                assert!(mistake.is_none(), "{name}: {}: {mistake:?}", case.text);
            }
        }
    }
}

#[test]
fn every_built_guard_has_cases_that_would_notice_a_wrong_one() {
    for (name, _) in guards() {
        let open = cases::load(name, Which::Open).unwrap().unwrap();
        let held = cases::load(name, Which::Held).unwrap().unwrap();
        assert_eq!(
            cases::weaknesses(&open, &held),
            Vec::<String>::new(),
            "{name}"
        );
    }
}

#[test]
fn every_case_file_can_be_read_and_none_contradicts_another() {
    for name in names_in("cases").iter().chain(&names_in("held")) {
        let open = cases::load(name, Which::Open).unwrap().unwrap_or_default();
        let held = cases::load(name, Which::Held).unwrap();
        let held = held.unwrap_or_else(|| panic!("{name} has open cases and no held-back ones"));
        assert!(!held.cases.is_empty(), "{name}");
        for case in &open.cases {
            for twin in held.cases.iter().filter(|h| h.call == case.call) {
                assert_eq!(twin.block, case.block, "{name}: {}", case.text);
            }
        }
    }
}

#[test]
fn a_guard_stops_a_call_the_agent_was_granted_and_says_why() {
    let mut kernel = Kernel::new();
    kernel.add_hook(Box::new(GuardHook));
    let caps = CapabilitySet::new().with(Capability::ProcSpawn {
        program: "git".into(),
    });
    let token = kernel.spawn_agent("coder", caps);
    let push = |args: &[&str]| Syscall::ProcSpawn {
        program: "git".into(),
        args: args.iter().map(|a| a.to_string()).collect(),
    };

    let refused = kernel.syscall(&token, push(&["push", "--force"]));
    match refused {
        Err(SyscallError::Denied { reason }) => {
            assert!(reason.contains("guard force-push"), "{reason}")
        }
        other => panic!("expected a denial, got {other:?}"),
    }
    // An ordinary push gets past the guards. There is no driver for programs yet.
    let ordinary = kernel.syscall(&token, push(&["push"]));
    assert!(matches!(ordinary, Err(SyscallError::NoDriver { .. })));
    assert_eq!(kernel.audit().entries().len(), 2);
    assert!(kernel.audit().verify().is_ok());
}

#[test]
fn guards_never_open_a_door() {
    let mut kernel = Kernel::new();
    kernel.register_driver(Box::new(MemFs::new().with_file("/work/a.txt", "a")));
    kernel.add_hook(Box::new(GuardHook));
    let token = kernel.spawn_agent("nobody", CapabilitySet::new());
    let read = Syscall::FsRead {
        path: "/work/a.txt".into(),
    };
    // No guard objects to this, and the agent has no grant for it. It stays refused.
    assert!(matches!(
        kernel.syscall(&token, read),
        Err(SyscallError::Denied { .. })
    ));
}
