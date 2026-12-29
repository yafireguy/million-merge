//! # keep-guards
//!
//! A guard stops an agent from doing one dangerous thing: force-pushing over other
//! people's work, reading a private key, wiping a home folder.
//!
//! Each file in `src/guards` is one guard, and each guard is one function:
//!
//! ```
//! use keep_guards::commands;
//! use keep_kernel::Syscall;
//!
//! /// `None` means "no objection". `Some(reason)` stops the call.
//! pub fn check(call: &Syscall) -> Option<String> {
//!     let shuts_down = commands(call).iter().any(|c| c[0] == "shutdown");
//!     shuts_down.then(|| "turns off the machine other agents are using".to_string())
//! }
//!
//! let call = Syscall::ProcSpawn { program: "shutdown".into(), args: vec!["now".into()] };
//! assert!(check(&call).is_some());
//! ```
//!
//! A guard can only say no. [`GuardHook`] runs them all as a kernel [`Hook`], and a hook
//! has no way to allow a call the policy would deny. So a guard with a mistake in it can
//! miss something, or be too strict. It can never open a door.
//!
//! A guard can only compute. It runs on other people's machines, before every step their
//! agent takes, so the Gate reads its text and refuses anything that could open a file, use
//! the network, start a program or print. It may use what is exported here,
//! [`Syscall`], the parts of `std` for text, numbers, lists, maps and sets, and
//! `matches!`, `format!`, `vec!`, `concat!`, `write!` and `writeln!`. It is one file, without
//! modules, macros or `///` examples of its own: its cases are its tests.
//!
//! What a guard sees comes through a few helpers, so that every guard reads a call the
//! same way: [`commands`] and [`pipelines`] for programs, [`read_path`] and [`written`]
//! for files, [`fetched`] for the network, and [`texts`] for "anything the agent is
//! sending somewhere".

#![forbid(unsafe_code)]
#![deny(missing_docs)]

mod call;
pub mod cases;

pub use call::{commands, fetched, pipelines, read_path, split_line, texts, written, Url, Written};

use keep_kernel::{AgentId, Hook, HookVerdict, Syscall};

/// The one function every guard is. `None` is "no objection", `Some(reason)` stops the call.
pub type Check = fn(&Syscall) -> Option<String>;

mod found {
    include!(concat!(env!("OUT_DIR"), "/guards.rs"));
}

/// Every guard that has been built, by name, in alphabetical order.
pub fn guards() -> &'static [(&'static str, Check)] {
    found::ALL
}

/// One guard by name, for example `"force-push"`.
pub fn guard(name: &str) -> Option<Check> {
    guards()
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, check)| *check)
}

/// The first guard that objects to `call`, with its name and its reason.
pub fn objection(call: &Syscall) -> Option<(&'static str, String)> {
    guards()
        .iter()
        .find_map(|(name, check)| check(call).map(|reason| (*name, reason)))
}

/// Runs every guard before every call an agent makes.
///
/// ```
/// use keep_guards::GuardHook;
/// use keep_kernel::{Capability, CapabilitySet, Kernel, Syscall, SyscallError};
///
/// let mut kernel = Kernel::new();
/// kernel.add_hook(Box::new(GuardHook));
/// let caps = CapabilitySet::new().with(Capability::ProcSpawn { program: "git".into() });
/// let token = kernel.spawn_agent("coder", caps);
///
/// // The agent may run git. It still may not do this with it.
/// let call = Syscall::ProcSpawn {
///     program: "git".into(),
///     args: vec!["push".into(), "--force".into()],
/// };
/// assert!(matches!(kernel.syscall(&token, call), Err(SyscallError::Denied { .. })));
/// ```
#[derive(Debug, Clone, Copy, Default)]
pub struct GuardHook;

impl Hook for GuardHook {
    fn pre_syscall(&self, _agent: AgentId, call: &Syscall) -> HookVerdict {
        match objection(call) {
            Some((name, reason)) => HookVerdict::Veto {
                reason: format!("guard {name}: {reason}"),
            },
            None => HookVerdict::Continue,
        }
    }
}
