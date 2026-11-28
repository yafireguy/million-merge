//! A read-only research agent: the smallest complete Keep program.
//!
//! Read this to learn how the pieces fit together: a filesystem driver, a
//! kernel, one agent with one capability, and a scripted "model" that the
//! harness loop drives. The agent may read `/library` and nothing else. It
//! lists the folder, reads two files, tries to save a summary (the kernel
//! refuses) and then answers.
//!
//! The output shows the same run twice. The transcript is what the model
//! saw. The audit log is what the kernel recorded. Compare them line by
//! line: the transcript holds file contents, the audit log never does.
//!
//! Run it from `kernel/`:
//!
//! ```text
//! cargo run -q -p keep-kernel --example read_only_researcher
//! ```

use keep_kernel::{
    run_agent, Capability, CapabilitySet, Kernel, MemFs, ModelTurn, Outcome, Role, ScriptedModel,
    StopReason, Syscall,
};

const TASK: &str = "Tell me what the library says about agents and tools.";

fn main() {
    // Three short files. `MemFs` lives in memory, so the example touches
    // nothing on the real disk.
    let fs = MemFs::new()
        .with_file(
            "/library/agents.txt",
            "An agent is a model in a loop that can use tools.\n",
        )
        .with_file(
            "/library/tools.txt",
            "A tool is a function the model may ask the harness to run.\n",
        )
        .with_file(
            "/library/hooks.txt",
            "A hook runs before or after each tool call.\n",
        );

    let mut kernel = Kernel::new();
    // The kernel gets one handle on the files. We keep the other to check,
    // at the end, that nothing was written.
    kernel.register_driver(Box::new(fs.clone()));

    // One capability: read under /library. There is no write capability, so
    // the default answer to every write is "no".
    let caps = CapabilitySet::new().with(Capability::FsRead {
        prefix: "/library".into(),
    });
    let token = kernel.spawn_agent("researcher", caps);

    // What the "model" will try, in order. A scripted model ignores what it
    // is shown, which lets us say "suppose it tries to write" and watch what
    // the kernel does about it.
    let read = |path: &str| ModelTurn::ToolCall(Syscall::FsRead { path: path.into() });
    let mut model = ScriptedModel::new([
        ModelTurn::ToolCall(Syscall::FsList {
            path: "/library".into(),
        }),
        read("/library/agents.txt"),
        read("/library/tools.txt"),
        ModelTurn::ToolCall(Syscall::FsWrite {
            path: "/library/summary.txt".into(),
            data: b"Agents are models in a loop; tools are what they ask for.\n".to_vec(),
        }),
        ModelTurn::Final(
            "An agent is a model in a loop that can use tools, and a tool is a function \
             the harness runs for it. I could not save a summary: I may only read."
                .into(),
        ),
    ]);

    let report = run_agent(&mut kernel, &token, &mut model, TASK, 10);

    println!("Task\n----\n{TASK}\n");

    println!("Transcript (what the model saw)\n-------------------------------");
    for message in &report.transcript {
        let role = match message.role {
            Role::System => "system",
            Role::User => "user",
            Role::Assistant => "assistant",
            Role::Tool => "tool",
        };
        // Indent continuation lines so multi-line tool results stay readable.
        let content = message.content.trim_end().replace('\n', "\n           ");
        println!("{role:<9}  {content}");
    }

    println!("\nAudit log (what the kernel recorded)\n------------------------------------");
    for entry in kernel.audit().entries() {
        let outcome = match &entry.outcome {
            Outcome::Allowed => "allowed",
            Outcome::Denied { .. } => "denied",
            Outcome::Failed { .. } => "failed",
        };
        println!("{:<3}  {outcome:<7}  {}", entry.seq, entry.summary);
    }

    // The assertions are the point of the example: if the kernel's behaviour
    // ever changes, this fails loudly instead of printing something wrong.
    let entries = kernel.audit().entries();
    assert_eq!(report.stop, StopReason::Finished);
    assert_eq!(report.steps, 5, "four tool calls and one final answer");
    assert_eq!(entries.len(), 4, "one audit entry per tool call");

    let outcomes: Vec<bool> = entries
        .iter()
        .map(|entry| entry.outcome == Outcome::Allowed)
        .collect();
    assert_eq!(
        outcomes,
        [true, true, true, false],
        "list and reads allowed"
    );
    assert_eq!(entries[3].call, "fs.write");
    assert!(
        matches!(&entries[3].outcome, Outcome::Denied { reason } if reason.contains("FsWrite")),
        "the write must be denied for a missing FsWrite capability"
    );
    assert!(
        report
            .transcript
            .iter()
            .any(|message| message.role == Role::Tool && message.content.contains("denied")),
        "the model must be shown the refusal"
    );
    assert_eq!(fs.read("/library/summary.txt"), None, "nothing was written");
    assert_eq!(
        fs.paths().len(),
        3,
        "the library still holds only its three files"
    );
    assert!(
        entries
            .iter()
            .all(|entry| !entry.summary.contains("model in a loop")),
        "file contents never reach the audit log"
    );
    assert_eq!(kernel.audit().verify(), Ok(()), "the audit chain verifies");

    println!("\nThe write was denied, nothing changed on disk, and the audit chain verifies.");
}
