//! Policy: the decision about a single call.
//!
//! Capabilities say what an agent *holds*. A [`Policy`] is the code that
//! looks at one concrete call and answers "allow, deny, or ask a human?".
//! Keeping the two apart means the rules can change (ask before every write,
//! say) without changing how grants are stored or how the kernel runs.
//!
//! Capabilities are a floor. The kernel checks them itself before it
//! consults the policy, so a policy only ever sees calls that are already
//! covered by a grant. It can narrow them or ask about them. It cannot
//! widen them, even by mistake.
//!
//! The policy and the approver are supplied by whoever embeds the kernel, so
//! they are *trusted* code. Agents never get to choose or influence them.

use crate::capability::{AgentId, CapabilitySet};
use crate::syscall::Syscall;

/// A policy's answer for one call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    /// Let the call through to a driver.
    Allow,
    /// Refuse the call. The reason is shown to the agent and audited.
    Deny {
        /// Why, in plain words.
        reason: String,
    },
    /// The policy cannot decide alone; put the question to the [`Approver`].
    Ask {
        /// What the approver should be told.
        reason: String,
    },
}

/// Decides what happens to each call.
pub trait Policy {
    /// Judge one call from one agent, given everything that agent holds.
    ///
    /// The kernel calls this only for calls that `caps` already covers, so
    /// returning [`Decision::Allow`] for everything is the same as having no
    /// extra rules. Implementations should still deny anything they do not
    /// recognise.
    fn decide(&self, agent: AgentId, caps: &CapabilitySet, call: &Syscall) -> Decision;
}

/// The default policy: allow exactly what the agent's capabilities cover,
/// with no further rules.
///
/// It repeats the kernel's own capability check, so it also gives the right
/// answer when used by itself, outside a kernel.
#[derive(Debug, Clone, Copy, Default)]
pub struct CapabilityPolicy;

impl Policy for CapabilityPolicy {
    fn decide(&self, _agent: AgentId, caps: &CapabilitySet, call: &Syscall) -> Decision {
        match caps.check(call) {
            Ok(()) => Decision::Allow,
            Err(reason) => Decision::Deny { reason },
        }
    }
}

/// Answers the questions a policy raises with [`Decision::Ask`].
///
/// In an interactive tool this would prompt a person. The kernel only needs
/// a yes or a no.
pub trait Approver {
    /// Return `true` to let the call proceed, `false` to deny it.
    fn approve(&self, agent: AgentId, call: &Syscall, reason: &str) -> bool;
}

/// The default approver: the answer is always no.
///
/// With nobody at the keyboard there is nobody to ask, and "nobody answered"
/// must never be read as "yes". An unanswered question is a denial.
#[derive(Debug, Clone, Copy, Default)]
pub struct DenyAll;

impl Approver for DenyAll {
    fn approve(&self, _agent: AgentId, _call: &Syscall, _reason: &str) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capability::Capability;

    #[test]
    fn capability_policy_allows_what_is_granted_and_denies_the_rest() {
        let caps = CapabilitySet::new().with(Capability::FsRead {
            prefix: "/work".into(),
        });
        let agent = AgentId(1);

        let allowed = Syscall::FsRead {
            path: "/work/a.txt".into(),
        };
        assert_eq!(
            CapabilityPolicy.decide(agent, &caps, &allowed),
            Decision::Allow
        );

        let refused = Syscall::FsWrite {
            path: "/work/a.txt".into(),
            data: vec![],
        };
        match CapabilityPolicy.decide(agent, &caps, &refused) {
            Decision::Deny { reason } => assert!(reason.contains("FsWrite"), "{reason}"),
            other => panic!("expected a denial, got {other:?}"),
        }
    }

    #[test]
    fn deny_all_always_refuses() {
        assert!(!DenyAll.approve(AgentId(1), &Syscall::ClockNow, "because"));
    }
}
