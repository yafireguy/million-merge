//! `keep-hook`: ask the guards before an agent acts.
//!
//! ```text
//! keep-hook                   read one tool call on standard input, as Claude Code and Codex send it
//! keep-hook settings claude   the lines for .claude/settings.json
//! keep-hook settings codex    the lines for .codex/hooks.json
//! keep-hook list              the guards in this build
//!
//! keep-hook --without a,b     the same as keep-hook, without asking the guards a and b
//! keep-hook settings claude --without a,b
//!
//! keep-hook look <file>...    past Claude Code sessions: which calls would a guard have stopped?
//! ```

#![forbid(unsafe_code)]

use std::collections::HashSet;
use std::fs::File;
use std::io::{BufReader, Read};
use std::process::ExitCode;

use keep_hook::{answer, deny_json, look_back, settings, Answer};

/// Both agents read this exit code as "do not make this call".
const BLOCK: u8 = 2;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        [] => hook(&[]),
        ["--without", names] => hook(&names.split(',').collect::<Vec<_>>()),
        ["list"] => {
            for (name, _) in keep_guards::guards() {
                println!("{name}");
            }
            ExitCode::SUCCESS
        }
        ["look", files @ ..] => look(files),
        ["settings", agent] => print_settings(agent, &[]),
        ["settings", agent, "--without", names] => {
            print_settings(agent, &names.split(',').collect::<Vec<_>>())
        }
        _ => usage(),
    }
}

fn print_settings(agent: &str, without: &[&str]) -> ExitCode {
    if let Some(name) = without
        .iter()
        .find(|name| keep_guards::guard(name).is_none())
    {
        eprintln!("there is no guard named \"{name}\"");
        return ExitCode::FAILURE;
    }
    let program = std::env::current_exe().map(|p| p.display().to_string());
    match settings(agent, program.as_deref().unwrap_or("keep-hook"), without) {
        Some(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        None => usage(),
    }
}

fn hook(without: &[&str]) -> ExitCode {
    let mut event = String::new();
    if let Err(e) = std::io::stdin().read_to_string(&mut event) {
        eprintln!("keep-hook could not read the call: {e}");
        return ExitCode::from(BLOCK);
    }
    let home = std::env::var("HOME").unwrap_or_else(|_| "/root".to_string());
    // A guard that crashes has not said yes.
    let said = std::panic::catch_unwind(|| answer(&event, &home, without))
        .unwrap_or_else(|_| Answer::Unreadable("a guard crashed on it".to_string()));
    match said {
        Answer::Silent => ExitCode::SUCCESS,
        Answer::Deny(reason) => {
            println!("{}", deny_json(&reason));
            ExitCode::SUCCESS
        }
        Answer::Unreadable(why) => {
            eprintln!("keep-hook could not judge this call, so it does not go ahead: {why}");
            ExitCode::from(BLOCK)
        }
    }
}

/// One line for each call a guard objects to, and a last line with what was looked at.
/// Never the call itself: it can hold a password.
fn look(files: &[&str]) -> ExitCode {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/root".to_string());
    let (mut sessions, mut calls, mut known) = (0, 0, HashSet::new());
    for path in files {
        let Ok(file) = File::open(path) else { continue };
        let (seen, hits) = look_back(BufReader::new(file), &home, &mut known);
        sessions += 1;
        calls += seen;
        for hit in hits {
            println!("hit\t{}\t{}\t{path}:{}", hit.guard, hit.when, hit.line);
        }
    }
    println!("looked\t{sessions}\t{calls}");
    ExitCode::SUCCESS
}

fn usage() -> ExitCode {
    eprintln!(
        "usage: keep-hook | keep-hook list | keep-hook look <file>... | keep-hook settings claude | keep-hook settings codex"
    );
    ExitCode::from(1)
}
