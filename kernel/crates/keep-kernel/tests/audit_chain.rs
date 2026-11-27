//! Tamper tests for the audit log, run against a log the kernel produced.
//!
//! Each test plays an attacker who has a copy of the entries and tries one
//! way of rewriting history, then checks that verification notices and
//! points at the right place.

use keep_kernel::{
    verify_chain, AgentId, AuditEntry, AuditError, AuditLog, Capability, CapabilitySet, Digest,
    Kernel, MemFs, Outcome, Syscall,
};

/// Five audited calls: allowed, denied, allowed, failed, denied.
fn kernel_with_history() -> Kernel {
    let mut kernel = Kernel::new();
    kernel.register_driver(Box::new(MemFs::new().with_file("/work/a.txt", "a")));
    let caps = CapabilitySet::new()
        .with(Capability::FsRead {
            prefix: "/work".into(),
        })
        .with(Capability::FsWrite {
            prefix: "/work".into(),
        });
    let token = kernel.spawn_agent("worker", caps);
    let read = |path: &str| Syscall::FsRead { path: path.into() };
    let _ = kernel.syscall(&token, read("/work/a.txt"));
    let _ = kernel.syscall(&token, read("/secrets/key"));
    let _ = kernel.syscall(
        &token,
        Syscall::FsWrite {
            path: "/work/b.txt".into(),
            data: b"b".to_vec(),
        },
    );
    let _ = kernel.syscall(&token, read("/work/missing.txt"));
    let _ = kernel.syscall(&token, Syscall::ClockNow);
    kernel
}

fn history() -> Vec<AuditEntry> {
    kernel_with_history().audit().entries().to_vec()
}

fn broken_at(entries: &[AuditEntry]) -> u64 {
    match verify_chain(entries) {
        Err(AuditError::Broken { seq, .. }) => seq,
        other => panic!("expected a broken chain, got {other:?}"),
    }
}

#[test]
fn an_untouched_log_verifies() {
    let kernel = kernel_with_history();
    assert_eq!(kernel.audit().entries().len(), 5);
    assert_eq!(kernel.audit().verify(), Ok(()));
    assert_eq!(verify_chain(&history()), Ok(()));
}

#[test]
fn the_first_entry_points_at_the_genesis_hash() {
    assert_eq!(history()[0].prev_hash, Digest::GENESIS);
}

#[test]
fn editing_any_field_of_an_entry_is_detected() {
    type Edit = fn(&mut AuditEntry);
    let edits: [Edit; 6] = [
        |e| e.summary = e.summary.replace("/secrets/key", "/work/a.txt"),
        |e| e.outcome = Outcome::Allowed,
        |e| e.agent = AgentId(99),
        |e| e.call = "clock.now".into(),
        |e| e.prev_hash = Digest::GENESIS,
        |e| e.hash = Digest::GENESIS,
    ];
    for (index, edit) in edits.iter().enumerate() {
        let mut entries = history();
        edit(&mut entries[1]);
        assert_eq!(broken_at(&entries), 1, "edit number {index}");
    }
}

#[test]
fn recomputing_the_hash_after_an_edit_only_moves_the_break() {
    // A careful attacker edits entry 1 and then fixes its hash to match.
    let mut entries = history();
    entries[1].outcome = Outcome::Allowed;
    entries[1].hash = entries[1].expected_hash();
    // Entry 1 is now self-consistent, but entry 2 still points at the old hash.
    assert_eq!(broken_at(&entries), 2);
}

#[test]
fn removing_an_entry_is_detected() {
    let mut middle_removed = history();
    middle_removed.remove(2);
    assert_eq!(broken_at(&middle_removed), 2);

    let mut first_removed = history();
    first_removed.remove(0);
    assert_eq!(broken_at(&first_removed), 0);
}

#[test]
fn renumbering_after_a_removal_does_not_hide_it() {
    let mut entries = history();
    entries.remove(1);
    for (position, entry) in entries.iter_mut().enumerate() {
        entry.seq = position as u64;
    }
    assert_eq!(broken_at(&entries), 1);
}

#[test]
fn swapping_two_entries_is_detected() {
    let mut neighbours = history();
    neighbours.swap(1, 2);
    assert_eq!(broken_at(&neighbours), 1);

    let mut far_apart = history();
    far_apart.swap(0, 4);
    assert_eq!(broken_at(&far_apart), 0);
}

#[test]
fn duplicating_or_inserting_an_entry_is_detected() {
    let mut entries = history();
    let copy = entries[3].clone();
    entries.insert(3, copy);
    assert_eq!(broken_at(&entries), 4);
}

#[test]
fn cutting_off_the_tail_needs_the_saved_head_to_detect() {
    // This is the known limit of a bare hash chain: a shorter prefix of a
    // valid chain is itself a valid chain. The defence is to keep the head
    // hash somewhere else and compare.
    let kernel = kernel_with_history();
    let saved_head = kernel.audit().head();

    let mut entries = history();
    entries.truncate(3);
    assert_eq!(verify_chain(&entries), Ok(()));
    assert_ne!(entries[2].hash, saved_head);
}

#[test]
fn a_log_survives_export_and_import() {
    let kernel = kernel_with_history();
    let text = kernel.audit().to_json_lines().unwrap();
    assert_eq!(text.lines().count(), 5);
    let restored = AuditLog::from_json_lines(&text).unwrap();
    assert_eq!(&restored, kernel.audit());
    assert_eq!(restored.head(), kernel.audit().head());
}

#[test]
fn an_edited_export_is_refused_on_import() {
    let text = kernel_with_history().audit().to_json_lines().unwrap();
    let edited = text.replace("/secrets/key", "/work/key");
    assert_ne!(text, edited);
    assert!(matches!(
        AuditLog::from_json_lines(&edited),
        Err(AuditError::Broken { seq: 1, .. })
    ));

    let mut lines: Vec<&str> = text.lines().collect();
    lines.remove(3);
    assert!(matches!(
        AuditLog::from_json_lines(&lines.join("\n")),
        Err(AuditError::Broken { seq: 3, .. })
    ));
}
