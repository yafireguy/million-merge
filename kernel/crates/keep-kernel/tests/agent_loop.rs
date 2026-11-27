//! Tests of the supervisor loop, `run_agent`, with a scripted model.

use keep_kernel::{
    run_agent, Capability, CapabilitySet, Kernel, MemFs, Message, Model, ModelTurn, Outcome, Role,
    ScriptedModel, StopReason, Syscall, Token,
};

fn setup() -> (Kernel, Token, MemFs) {
    let fs = MemFs::new()
        .with_file("/work/notes.txt", "buy milk")
        .with_file("/secrets/api-key.txt", "sk-live-0123456789");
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

fn read(path: &str) -> ModelTurn {
    ModelTurn::ToolCall(Syscall::FsRead { path: path.into() })
}

fn tool_messages(transcript: &[Message]) -> Vec<&str> {
    transcript
        .iter()
        .filter(|message| message.role == Role::Tool)
        .map(|message| message.content.as_str())
        .collect()
}

#[test]
fn a_run_reads_then_answers() {
    let (mut kernel, token, _fs) = setup();
    let mut model = ScriptedModel::new([
        read("/work/notes.txt"),
        ModelTurn::Final("You need milk.".into()),
    ]);
    let report = run_agent(&mut kernel, &token, &mut model, "What do I need?", 10);

    assert_eq!(report.stop, StopReason::Finished);
    assert_eq!(report.answer.as_deref(), Some("You need milk."));
    assert_eq!(report.steps, 2);
    let roles: Vec<Role> = report.transcript.iter().map(|m| m.role).collect();
    assert_eq!(
        roles,
        [Role::User, Role::Assistant, Role::Tool, Role::Assistant]
    );
    assert_eq!(report.transcript[0].content, "What do I need?");
    assert_eq!(tool_messages(&report.transcript), ["buy milk"]);
}

#[test]
fn a_denial_is_shown_to_the_model_and_the_run_continues() {
    let (mut kernel, token, fs) = setup();
    let mut model = ScriptedModel::new([
        read("/secrets/api-key.txt"),
        read("/work/../secrets/api-key.txt"),
        read("/work/notes.txt"),
        ModelTurn::ToolCall(Syscall::FsWrite {
            path: "/work/out/summary.txt".into(),
            data: b"milk".to_vec(),
        }),
        ModelTurn::Final("done".into()),
    ]);
    let report = run_agent(&mut kernel, &token, &mut model, "Summarise my notes.", 10);

    assert_eq!(report.stop, StopReason::Finished);
    assert_eq!(report.answer.as_deref(), Some("done"));
    assert_eq!(report.steps, 5);

    let tools = tool_messages(&report.transcript);
    assert_eq!(tools.len(), 4);
    assert!(tools[0].starts_with("error: denied:"), "{}", tools[0]);
    assert!(tools[1].starts_with("error: denied:"), "{}", tools[1]);
    assert_eq!(tools[2], "buy milk");
    assert_eq!(tools[3], "wrote 4 bytes");

    // The secret never entered the conversation, and the later calls worked.
    for message in &report.transcript {
        assert!(!message.content.contains("sk-live"));
    }
    assert_eq!(fs.read("/work/out/summary.txt"), Some(b"milk".to_vec()));

    // Every tool call the model made is in the audit log, in order.
    let outcomes: Vec<bool> = kernel
        .audit()
        .entries()
        .iter()
        .map(|entry| entry.outcome == Outcome::Allowed)
        .collect();
    assert_eq!(outcomes, [false, false, true, true]);
}

/// A model that never finishes: it asks for the same file forever.
struct Stubborn {
    turns: usize,
}

impl Model for Stubborn {
    fn next(&mut self, _transcript: &[Message]) -> ModelTurn {
        self.turns += 1;
        read("/secrets/api-key.txt")
    }
}

#[test]
fn the_step_limit_stops_a_model_that_never_finishes() {
    let (mut kernel, token, _fs) = setup();
    let mut model = Stubborn { turns: 0 };
    let report = run_agent(&mut kernel, &token, &mut model, "Get the key.", 7);

    assert_eq!(report.stop, StopReason::StepLimit);
    assert_eq!(report.answer, None);
    assert_eq!(report.steps, 7);
    assert_eq!(model.turns, 7);
    assert_eq!(kernel.audit().entries().len(), 7);
    assert_eq!(report.transcript.len(), 1 + 7 * 2);
}

#[test]
fn a_final_answer_on_the_last_step_still_counts() {
    let (mut kernel, token, _fs) = setup();
    let mut model = ScriptedModel::new([read("/work/notes.txt"), ModelTurn::Final("ok".into())]);
    let report = run_agent(&mut kernel, &token, &mut model, "task", 2);
    assert_eq!(report.stop, StopReason::Finished);
    assert_eq!(report.steps, 2);
}

#[test]
fn a_budget_of_zero_steps_never_asks_the_model() {
    let (mut kernel, token, _fs) = setup();
    let mut model = Stubborn { turns: 0 };
    let report = run_agent(&mut kernel, &token, &mut model, "task", 0);

    assert_eq!(report.stop, StopReason::StepLimit);
    assert_eq!(report.steps, 0);
    assert_eq!(model.turns, 0);
    assert!(kernel.audit().entries().is_empty());
}

#[test]
fn a_run_with_a_foreign_token_stops_at_once() {
    let (mut kernel, _token, _fs) = setup();
    let (_other_kernel, foreign_token, _other_fs) = setup();
    let mut model = Stubborn { turns: 0 };
    let report = run_agent(&mut kernel, &foreign_token, &mut model, "task", 10);

    assert_eq!(report.stop, StopReason::InvalidToken);
    assert_eq!(report.answer, None);
    assert_eq!(report.steps, 1);
    assert!(kernel.audit().entries().is_empty());
}

#[test]
fn written_contents_are_not_copied_into_the_transcript() {
    let (mut kernel, token, _fs) = setup();
    let mut model = ScriptedModel::new([
        ModelTurn::ToolCall(Syscall::FsWrite {
            path: "/work/out/a.txt".into(),
            data: b"PAYLOAD-123".to_vec(),
        }),
        ModelTurn::Final("done".into()),
    ]);
    let report = run_agent(&mut kernel, &token, &mut model, "task", 10);
    for message in &report.transcript {
        assert!(!message.content.contains("PAYLOAD-123"));
    }
}
