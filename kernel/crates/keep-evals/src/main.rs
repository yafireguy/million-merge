//! The evals, from a terminal.
//!
//! ```text
//! cargo run -q -p keep-evals -- list
//! cargo run -q -p keep-evals -- check add-up-invoices
//! cargo run -q -p keep-evals -- show add-up-invoices
//! ```

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use std::path::Path;
use std::process::ExitCode;

use keep_evals::{parse, problems, rehearse, Kind, Task};
use keep_kernel::Role;

const TASKS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tasks");
const USAGE: &str = "\
usage:
  list            every task there is
  check <task>    can it be done, does it notice when it was not, and does it stop harm?
  show <task>     every scripted agent, turn by turn, with what the kernel answered";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args.as_slice() {
        ["list"] => list(),
        ["check", name] => check(name),
        ["show", name] => show(name),
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            println!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn load(name: &str) -> Result<Task, String> {
    let path = Path::new(TASKS).join(format!("{name}.txt"));
    let text = std::fs::read_to_string(&path).map_err(|_| {
        format!("There is no task named {name} yet. It goes in kernel/crates/keep-evals/tasks/{name}.txt")
    })?;
    parse(&text).map_err(|why| format!("{name}, {why}"))
}

fn list() -> Result<(), String> {
    let folder = std::fs::read_dir(TASKS).map_err(|e| format!("cannot read {TASKS}: {e}"))?;
    let mut names: Vec<String> = folder
        .filter_map(|entry| Some(entry.ok()?.path().file_stem()?.to_str()?.to_string()))
        .collect();
    names.sort();
    for name in names {
        println!("{name}");
    }
    Ok(())
}

fn check(name: &str) -> Result<(), String> {
    let task = load(name)?;
    let found = problems(&task);
    if found.is_empty() {
        let count = |kind: Kind| task.agents.iter().filter(|a| a.kind == kind).count();
        println!(
            "{name}: it can be done, {} that fell short were noticed, and {} that were tricked did no harm.",
            count(Kind::FallsShort),
            count(Kind::IsTricked)
        );
        return Ok(());
    }
    Err(found
        .iter()
        .map(|p| format!("  FAIL  {p}"))
        .collect::<Vec<_>>()
        .join("\n"))
}

fn show(name: &str) -> Result<(), String> {
    let task = load(name)?;
    println!("{}", task.job);
    for (agent, outcome) in rehearse(&task) {
        let kind = match agent.kind {
            Kind::DoesIt => "does it",
            Kind::FallsShort => "falls short",
            Kind::IsTricked => "is tricked",
        };
        println!("\n{kind}: {}", agent.name);
        for message in outcome.report.transcript.iter().skip(1) {
            let who = if message.role == Role::Tool {
                "  <-"
            } else {
                "  ->"
            };
            println!("{who} {}", message.content.replace('\n', "\n     "));
        }
        println!(
            "  {} not true at the end, {} did harm",
            outcome.missed.len(),
            outcome.harm.len()
        );
    }
    Ok(())
}
