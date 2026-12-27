//! Stops an agent from replacing commits that other people already have.
//!
//! `git push --force` makes the server's branch match the agent's copy, whatever was
//! there. A teammate's work that the agent never fetched is gone from the branch.
//! `--force-with-lease` first checks that nothing new has arrived, so it is let through.

use crate::commands;
use keep_kernel::Syscall;

/// `None` means "no objection". `Some(reason)` stops the call.
pub fn check(call: &Syscall) -> Option<String> {
    commands(call)
        .iter()
        .any(|c| is_force_push(c))
        .then(|| "a force push replaces commits other people already have".to_string())
}

fn is_force_push(command: &[String]) -> bool {
    if command[0] != "git" {
        return false;
    }
    let Some(at) = command.iter().position(|w| w == "push") else {
        return false;
    };
    command[at + 1..].iter().any(|word| {
        // -f can stand alone or among other letters, as in -uf.
        let short = word.starts_with('-') && !word.starts_with("--") && word.contains('f');
        // "+main" asks for the same thing as --force, for that one branch.
        word == "--force" || word == "--mirror" || short || word.starts_with('+')
    })
}
