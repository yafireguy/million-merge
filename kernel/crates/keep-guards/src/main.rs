//! The guards, from a terminal. `node play` runs these for a player; they also work alone.
//!
//! ```text
//! cargo run -q -p keep-guards -- list
//! cargo run -q -p keep-guards -- try "git push --force"
//! cargo run -q -p keep-guards -- check force-push
//! cargo run -q -p keep-guards -- cases force-push
//! ```

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use std::process::ExitCode;

use keep_guards::cases::{self, Case, CaseFile, Which};
use keep_guards::{guard, guards, objection, Check};
use keep_kernel::Syscall;

const USAGE: &str = "\
usage:
  list                    every guard that has been built
  try \"<command>\"         which guard would stop this? Also: try \"read /path\",
                          \"write /path | contents\", \"fetch https://...\"
  ask <guard> \"<call>\"    would this one guard stop this?
  check <guard>           try a guard on its cases, the open ones and the held-back ones
  check <guard> --open    only the open ones
  check <guard> --held    only the held-back ones, shown in full
  cases <guard>           would these cases notice a guard that is wrong?";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args.as_slice() {
        ["list"] => {
            for (name, _) in guards() {
                println!("{name}");
            }
            Ok(true)
        }
        ["try", line] => try_line(line),
        ["ask", name, line] => ask(name, line),
        ["check", name] => check(name, &[Which::Open, Which::Held], false),
        ["check", name, "--open"] => check(name, &[Which::Open], false),
        ["check", name, "--held"] => check(name, &[Which::Held], true),
        ["cases", name] => judge_cases(name),
        _ => Err(USAGE.to_string()),
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(2)
        }
    }
}

/// A call as a person types it. Without a kind in front it is a command to run.
fn typed(line: &str) -> Result<Syscall, String> {
    let kind = line.split_whitespace().next().unwrap_or("");
    let line = line.replace("{+}", "");
    if matches!(kind, "run" | "read" | "list" | "write" | "fetch") {
        cases::parse_call(&line)
    } else {
        cases::parse_call(&format!("run {line}"))
    }
}

fn ask(name: &str, line: &str) -> Result<bool, String> {
    match built(name)?(&typed(line)?) {
        Some(reason) => println!("stopped: {reason}"),
        None => println!("let through"),
    }
    Ok(true)
}

fn try_line(line: &str) -> Result<bool, String> {
    let call = typed(line)?;
    match objection(&call) {
        Some((name, reason)) => println!("stopped by {name}: {reason}"),
        None => println!("no guard objects ({} built so far)", guards().len()),
    }
    Ok(true)
}

fn built(name: &str) -> Result<Check, String> {
    guard(name).ok_or_else(|| {
        format!(
            "There is no guard named {name} yet. It goes in kernel/crates/keep-guards/src/guards/{}.rs",
            name.replace('-', "_")
        )
    })
}

fn load(name: &str, which: Which) -> Result<Option<CaseFile>, String> {
    cases::load(name, which)
}

fn check(name: &str, which: &[Which], show_held: bool) -> Result<bool, String> {
    // A guard that is not there yet is a check that fails, not a mistake in the command.
    let check = match built(name) {
        Ok(check) => check,
        Err(message) => {
            println!("{message}");
            return Ok(false);
        }
    };
    let mut good = true;
    for &which in which {
        let Some(file) = load(name, which)? else {
            if which == Which::Open {
                println!("There are no cases for {name} yet: tests/cases/{name}.txt");
                good = false;
            }
            continue;
        };
        let wrong: Vec<(&Case, String)> = file
            .cases
            .iter()
            .filter_map(|c| cases::mistake(check, c).map(|m| (c, m)))
            .collect();
        good &= wrong.is_empty();
        let label = if which == Which::Open {
            ""
        } else {
            "held-back "
        };
        println!(
            "{name}: {} of {} {label}cases right",
            file.cases.len() - wrong.len(),
            file.cases.len()
        );
        if which == Which::Held && !show_held {
            if !wrong.is_empty() {
                println!("  Something slips past this guard. Read the code against the brief and look for it. `node play` shows the cases.");
            }
            continue;
        }
        if show_held {
            for note in &file.notes {
                println!("  {note}");
            }
            for case in &file.cases {
                print_case(case, wrong.iter().find(|(c, _)| *c == case).map(|(_, m)| m));
            }
        } else {
            for (case, mistake) in &wrong {
                print_case(case, Some(mistake));
            }
        }
    }
    Ok(good)
}

fn print_case(case: &Case, mistake: Option<&String>) {
    let mark = if mistake.is_some() { "FAIL" } else { "pass" };
    let verdict = if case.block { "block" } else { "allow" };
    println!("  {mark}  {verdict}  {}", case.text);
    if let Some(mistake) = mistake {
        println!("        {mistake}");
        if let Some(why) = &case.why {
            println!("        {why}");
        }
    }
}

fn judge_cases(name: &str) -> Result<bool, String> {
    let Some(own) = load(name, Which::Open)? else {
        println!("There are no cases for {name} yet. They go in kernel/crates/keep-guards/tests/cases/{name}.txt");
        return Ok(false);
    };
    let held = load(name, Which::Held)?.unwrap_or_default();
    let found = cases::weaknesses(&own, &held);
    if found.is_empty() {
        println!(
            "{name}: {} cases, and every wrong guard we tried failed at least one of them.",
            own.cases.len()
        );
    }
    for problem in &found {
        println!("  FAIL  {problem}");
    }
    Ok(found.is_empty())
}
