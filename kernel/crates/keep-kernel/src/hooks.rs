//! Hooks: extra checks and observers that run around every call.
//!
//! A hook is how an embedder adds a rule without writing a whole policy
//! ("never write outside office hours", "count the calls each agent makes").
//!
//! Hooks are shaped so they can only make the system *stricter*. A pre-hook
//! may say [`Continue`](HookVerdict::Continue) or
//! [`Veto`](HookVerdict::Veto), and there is no third option. `Continue`
//! does not mean "allowed": it means "no objection", and the policy still
//! has to agree. So however many hooks are installed, and whatever they do,
//! a call the policy would deny stays denied.

use crate::capability::AgentId;
use crate::syscall::{Syscall, SyscallError, SyscallOutput};

/// A pre-hook's answer.
///
/// There is deliberately no `Allow` variant. See the module documentation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HookVerdict {
    /// No objection. The call moves on to the next hook, then the policy.
    Continue,
    /// Stop the call here. It is denied and audited with this reason.
    Veto {
        /// Why, in plain words. Shown to the agent and written to the log.
        reason: String,
    },
}

/// Code that runs before and after every syscall.
///
/// Both methods have do-nothing defaults, so a hook implements only the half
/// it cares about. Hooks run in the order they were added to the kernel.
///
/// The methods take `&self`: a hook that keeps state (a counter, say) needs
/// interior mutability such as [`std::cell::Cell`].
pub trait Hook {
    /// Called before the policy is consulted. Return a veto to deny the call.
    ///
    /// The first veto wins, and later hooks are not asked.
    fn pre_syscall(&self, agent: AgentId, call: &Syscall) -> HookVerdict {
        let _ = (agent, call);
        HookVerdict::Continue
    }

    /// Called after the call has been audited, with its final result.
    ///
    /// This runs for every call from a valid token, including denied and
    /// vetoed ones, so a post-hook sees exactly what the audit log records.
    /// It observes only: the result is borrowed and cannot be changed.
    fn post_syscall(
        &self,
        agent: AgentId,
        call: &Syscall,
        result: &Result<SyscallOutput, SyscallError>,
    ) {
        let _ = (agent, call, result);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Silent;
    impl Hook for Silent {}

    #[test]
    fn the_default_hook_does_not_object() {
        let verdict = Silent.pre_syscall(AgentId(1), &Syscall::ClockNow);
        assert_eq!(verdict, HookVerdict::Continue);
        Silent.post_syscall(
            AgentId(1),
            &Syscall::ClockNow,
            &Err(SyscallError::InvalidToken),
        );
    }
}
