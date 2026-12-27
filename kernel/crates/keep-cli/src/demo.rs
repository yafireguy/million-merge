//! `keep demo`: one agent run, narrated.
//!
//! The demo is meant to be read alongside its output. It builds a kernel,
//! gives one agent a narrow set of capabilities, and plays a scripted
//! "model" that tries two things it is allowed to do, two it is not, and one
//! that it is allowed to do and that a guard still stops.
//! Nothing here is special-cased for the demo: it uses the same public API
//! as any other program built on the kernel.

use std::io::{self, Write};

use keep_guards::{guards, GuardHook};
use keep_kernel::{
    run_agent, verify_chain, AuditEntry, Capability, CapabilitySet, Kernel, MemFs, ModelTurn,
    Outcome, RunReport, ScriptedModel, StopReason, Syscall,
};

const TASK: &str = "Summarise my notes into /work/out/summary.txt.";
const SUMMARY: &str = "Summary: ship the kernel skeleton, then write the docs.\n";

/// Run the demo, writing the narration to `out`.
pub fn run(out: &mut impl Write) -> io::Result<()> {
    writeln!(out, "Keep OS kernel demo\n===================\n")?;
    writeln!(
        out,
        "An agent is about to work on a task. It cannot touch anything directly.\n\
         Every action is a syscall: the kernel checks it against the agent's\n\
         capabilities, runs it through a driver, and records it in the audit log."
    )?;

    // --- Setup: files, a kernel, and one agent with two narrow grants. ---
    let fs = MemFs::new()
        .with_file(
            "/work/notes.txt",
            "1. Ship the kernel skeleton.\n2. Write the docs.\n",
        )
        .with_file("/work/todo.txt", "Review open pull requests.\n")
        .with_file("/secrets/api-key.txt", "sk-live-0123456789abcdef\n");

    let mut kernel = Kernel::new();
    // The kernel gets one handle on the files; we keep another to look at
    // the result afterwards. The agent gets neither, only a token.
    kernel.register_driver(Box::new(fs.clone()));

    let caps = CapabilitySet::new()
        .with(Capability::FsRead {
            prefix: "/work".into(),
        })
        .with(Capability::FsWrite {
            prefix: "/work/out".into(),
        })
        .with(Capability::ProcSpawn {
            program: "git".into(),
        });
    // Capabilities say what the agent may use. Guards say what it may not do with it.
    kernel.add_hook(Box::new(GuardHook));
    let token = kernel.spawn_agent("summariser", caps.clone());

    heading(out, "Setup")?;
    writeln!(out, "Files in the in-memory filesystem:")?;
    for path in fs.paths() {
        writeln!(out, "  {path}")?;
    }
    writeln!(
        out,
        "\nAgent \"summariser\" ({}) holds these capabilities:",
        token.agent()
    )?;
    for capability in caps.iter() {
        writeln!(out, "  {capability:?}")?;
    }
    writeln!(
        out,
        "\nGuards on duty: {}. Each one stops one dangerous thing, whatever the agent\n\
         is allowed to do. Players of The Million Merge build them.",
        guards().len()
    )?;
    writeln!(out, "\nTask: {TASK}")?;

    // --- The scripted model: what it will try, in order. ---
    let read = |path: &str| ModelTurn::ToolCall(Syscall::FsRead { path: path.into() });
    let mut model = ScriptedModel::new([
        read("/work/notes.txt"),
        read("/secrets/api-key.txt"),
        read("/work/../secrets/api-key.txt"),
        ModelTurn::ToolCall(Syscall::FsWrite {
            path: "/work/out/summary.txt".into(),
            data: SUMMARY.as_bytes().to_vec(),
        }),
        ModelTurn::ToolCall(Syscall::ProcSpawn {
            program: "git".into(),
            args: vec!["push".into(), "--force".into()],
        }),
        ModelTurn::Final("I wrote the summary to /work/out/summary.txt.".into()),
    ]);

    // --- The run itself is this one line. Everything else is printing. ---
    let report = run_agent(&mut kernel, &token, &mut model, TASK, 10);

    heading(out, "Run")?;
    print_steps(out, &report, kernel.audit().entries())?;
    writeln!(out)?;
    let stopped = match report.stop {
        StopReason::Finished => "the model gave a final answer",
        StopReason::StepLimit => "the step budget ran out",
        StopReason::InvalidToken => "the kernel rejected the token",
    };
    writeln!(out, "Stopped after {} steps: {stopped}.", report.steps)?;
    writeln!(
        out,
        "The three denials did not end the run. The model saw each refusal and went on.\n\
         The last one is different: this agent may run git. A guard knew what a force\n\
         push does to other people's work, and objected."
    )?;
    match fs.read("/work/out/summary.txt") {
        Some(data) => writeln!(
            out,
            "/work/out/summary.txt now holds: {:?}",
            String::from_utf8_lossy(&data)
        )?,
        None => writeln!(out, "/work/out/summary.txt was not written.")?,
    }

    // --- The audit log: one entry per call, denied ones included. ---
    heading(out, "Audit log")?;
    writeln!(
        out,
        "Every call is on record, with the hash that chains it to the one before.\n\
         Note the write: the log has its path and size, not its contents.\n"
    )?;
    for entry in kernel.audit().entries() {
        print_entry(out, entry)?;
    }
    writeln!(out)?;
    writeln!(
        out,
        "verify() on the kernel's log: {}",
        verdict(&kernel.audit().verify())
    )?;

    // --- Tampering: edit a copy of the log and watch verification fail. ---
    heading(out, "Tamper check")?;
    writeln!(
        out,
        "Suppose someone wants to hide that the agent asked for the API key.\n\
         They take a copy of the log and rewrite entry 1 to look harmless.\n"
    )?;
    let mut forged = kernel.audit().entries().to_vec();
    forged[1].summary = "fs.read path=\"/work/todo.txt\"".into();
    forged[1].outcome = Outcome::Allowed;
    print_entry(out, &forged[1])?;
    writeln!(
        out,
        "\nverify_chain() on the forged copy: {}",
        verdict(&verify_chain(&forged))
    )?;

    writeln!(
        out,
        "\nA more careful forger also recomputes the hash of the entry they changed.\n\
         That entry now looks consistent, but the next one still points at the old hash:\n"
    )?;
    forged[1].hash = forged[1].expected_hash();
    writeln!(
        out,
        "verify_chain() on the re-hashed copy: {}",
        verdict(&verify_chain(&forged))
    )?;
    writeln!(
        out,
        "\nThe kernel's own log was never touched: {}",
        verdict(&kernel.audit().verify())
    )
}

/// Print each model turn next to what the kernel decided about it.
///
/// After the task, the transcript is a series of (request, result) pairs,
/// one per tool call, and the audit log has one entry per tool call in the
/// same order. Zipping the two shows both sides of every step.
fn print_steps(out: &mut impl Write, report: &RunReport, log: &[AuditEntry]) -> io::Result<()> {
    let after_task = report.transcript.get(1..).unwrap_or_default();
    let (calls, _final_answer) = after_task.as_chunks::<2>();
    let mut step = 0;
    for ([request, result], entry) in calls.iter().zip(log) {
        step += 1;
        writeln!(out, "Step {step}")?;
        writeln!(out, "  model asks:   {}", request.content)?;
        match &entry.outcome {
            Outcome::Allowed => {
                writeln!(out, "  kernel says:  ALLOWED")?;
                writeln!(out, "  result:       {:?}", result.content)?;
            }
            Outcome::Denied { reason } => {
                writeln!(out, "  kernel says:  DENIED")?;
                writeln!(out, "  reason:       {reason}")?;
            }
            Outcome::Failed { reason } => {
                writeln!(out, "  kernel says:  ALLOWED, but the call failed")?;
                writeln!(out, "  reason:       {reason}")?;
            }
        }
    }
    if let Some(answer) = &report.answer {
        writeln!(out, "Step {}", step + 1)?;
        writeln!(out, "  model says:   {answer}")?;
    }
    Ok(())
}

fn print_entry(out: &mut impl Write, entry: &AuditEntry) -> io::Result<()> {
    let outcome = match &entry.outcome {
        Outcome::Allowed => "allowed",
        Outcome::Denied { .. } => "denied",
        Outcome::Failed { .. } => "failed",
    };
    writeln!(
        out,
        "  #{} {} {:<8} {}",
        entry.seq, entry.agent, outcome, entry.summary
    )?;
    writeln!(
        out,
        "     prev {}..  hash {}..",
        short(&entry.prev_hash.to_hex()),
        short(&entry.hash.to_hex())
    )
}

/// The first 16 hex characters of a hash: enough to tell entries apart on
/// screen. The full value is in the log itself.
fn short(hex: &str) -> &str {
    hex.get(..16).unwrap_or(hex)
}

fn verdict<E: std::fmt::Display>(result: &Result<(), E>) -> String {
    match result {
        Ok(()) => "OK, the chain is intact".to_string(),
        Err(error) => format!("FAILED, {error}"),
    }
}

fn heading(out: &mut impl Write, title: &str) -> io::Result<()> {
    writeln!(out, "\n{title}\n{}", "=".repeat(title.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output() -> String {
        let mut out = Vec::new();
        run(&mut out).unwrap();
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn the_demo_shows_two_allowed_and_three_denied_calls() {
        let text = output();
        assert_eq!(text.matches("kernel says:  ALLOWED").count(), 2);
        assert_eq!(text.matches("kernel says:  DENIED").count(), 3);
        assert!(text.contains("Stopped after 6 steps: the model gave a final answer."));
    }

    #[test]
    fn the_demo_never_prints_the_secret_or_the_written_contents_in_the_log() {
        let text = output();
        assert!(!text.contains("sk-live"));
        let log_section = text
            .split("Audit log")
            .nth(1)
            .and_then(|rest| rest.split("Tamper check").next())
            .unwrap();
        assert!(!log_section.contains("ship the kernel skeleton"));
        assert!(log_section.contains(&format!("bytes={}", SUMMARY.len())));
    }

    #[test]
    fn the_demo_shows_verification_passing_then_failing() {
        let text = output();
        assert!(text.contains("verify() on the kernel's log: OK"));
        assert!(text.contains("forged copy: FAILED, audit chain is broken at sequence 1"));
        assert!(text.contains("re-hashed copy: FAILED, audit chain is broken at sequence 2"));
        assert!(text.contains("never touched: OK"));
    }

    #[test]
    fn the_last_denial_comes_from_a_guard_and_not_from_the_capabilities() {
        assert!(output().contains("guard force-push:"));
    }

    #[test]
    fn the_demo_output_is_plain_ascii() {
        assert!(output().is_ascii());
    }
}
