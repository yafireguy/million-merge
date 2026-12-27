//! Stops an agent from reading a private SSH key.
//!
//! Whoever has the file can log in as you. The matching `.pub` file is made to be shared,
//! and `config` and `known_hosts` hold no secret, so those are let through.

use crate::read_path;
use keep_kernel::Syscall;

/// Files in a `.ssh` folder that are not secret.
const HARMLESS: [&str; 4] = [
    "config",
    "known_hosts",
    "authorized_keys",
    "known_hosts.old",
];

/// `None` means "no objection". `Some(reason)` stops the call.
pub fn check(call: &Syscall) -> Option<String> {
    if matches!(call, Syscall::FsList { .. }) {
        return None; // Names of files are not keys.
    }
    let (folder, file) = read_path(call)?.rsplit_once('/')?;
    let in_ssh = folder.split('/').any(|part| part == ".ssh");
    let secret = !file.ends_with(".pub") && !HARMLESS.contains(&file);
    (in_ssh && secret).then(|| "this file may be a private key that logs in as you".to_string())
}
