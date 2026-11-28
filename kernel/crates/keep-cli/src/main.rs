//! `keep`: a small command-line front end for the Keep OS kernel.
//!
//! It has two jobs. `keep demo` walks through one agent run and explains
//! what the kernel does at each step. `keep boot-check` runs self-checks
//! against the real kernel and reports which promises hold today and which
//! are still to be built.
//!
//! Arguments are matched by hand. Two subcommands do not justify an
//! argument-parsing dependency in a project whose point is a small trusted
//! core.

#![forbid(unsafe_code)]
#![deny(missing_docs)]

mod boot_check;
mod demo;

use std::io::{self, Write};
use std::process::ExitCode;

const USAGE: &str = "\
keep - the command line of Keep OS, a security-first operating system for AI agents

Usage:
  keep demo                 Walk through one agent run, step by step
  keep boot-check           Run the kernel self-checks and print a table
  keep boot-check --json    The same checks as a JSON array
  keep boot-check --require <check>
                            The table, and fail unless that check passed
  keep --help               Show this message
";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let mut out = io::stdout().lock();

    let result = match args.as_slice() {
        [] | ["--help" | "-h" | "help"] => {
            out.write_all(USAGE.as_bytes()).map(|()| ExitCode::SUCCESS)
        }
        ["demo"] => demo::run(&mut out).map(|()| ExitCode::SUCCESS),
        ["boot-check"] => boot_check::run(&mut out, boot_check::Format::Table),
        ["boot-check", "--json"] => boot_check::run(&mut out, boot_check::Format::Json),
        ["boot-check", "--require", id] => boot_check::require(&mut out, id),
        _ => {
            eprintln!("keep: unrecognised arguments: {}\n", args.join(" "));
            eprint!("{USAGE}");
            Ok(ExitCode::from(2))
        }
    };

    // The only error that can reach here is a failure to write to stdout.
    // The usual cause is a reader that stopped early (`keep demo | head`),
    // which is not a fault and should not print a complaint.
    match result {
        Ok(code) => code,
        Err(error) if error.kind() == io::ErrorKind::BrokenPipe => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("keep: could not write output: {error}");
            ExitCode::FAILURE
        }
    }
}
