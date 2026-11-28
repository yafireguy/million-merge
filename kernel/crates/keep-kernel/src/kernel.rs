//! The kernel: the one door between agents and the world.
//!
//! Everything else in this crate is a part; [`Kernel::syscall`] is where the
//! parts are assembled into the rule that defines Keep OS:
//!
//! > No agent action reaches the outside world except through a syscall,
//! > and every syscall is checked, then executed by a driver, then recorded.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};

use crate::audit::{AuditLog, Outcome};
use crate::capability::{AgentId, CapabilitySet, Token};
use crate::driver::Driver;
use crate::hooks::{Hook, HookVerdict};
use crate::policy::{Approver, CapabilityPolicy, Decision, DenyAll, Policy};
use crate::syscall::{Syscall, SyscallError, SyscallOutput};

/// Gives every kernel in this process a different number, so that a token
/// can remember which kernel issued it.
static NEXT_KERNEL_ID: AtomicU64 = AtomicU64::new(1);

/// What the kernel knows about one agent.
struct AgentRecord {
    name: String,
    caps: CapabilitySet,
}

/// Mediates every call an agent makes.
///
/// A new kernel is as closed as it can be: it has no drivers, so nothing
/// can be executed; it checks every call against the agent's capabilities,
/// so only granted calls are allowed; and it uses [`DenyAll`], so no
/// question is ever answered "yes"
/// by default. Opening anything up is an explicit act by the embedder.
///
/// ```
/// use keep_kernel::{Capability, CapabilitySet, FixedClock, Kernel, Syscall, SyscallOutput};
///
/// let mut kernel = Kernel::new();
/// kernel.register_driver(Box::new(FixedClock::new(42)));
/// let token = kernel.spawn_agent("timekeeper", CapabilitySet::new().with(Capability::ClockRead));
///
/// let output = kernel.syscall(&token, Syscall::ClockNow);
/// assert_eq!(output, Ok(SyscallOutput::ClockNow { unix_millis: 42 }));
/// assert_eq!(kernel.audit().entries().len(), 1);
/// ```
pub struct Kernel {
    id: u64,
    agents: BTreeMap<AgentId, AgentRecord>,
    next_agent: u64,
    drivers: Vec<Box<dyn Driver>>,
    hooks: Vec<Box<dyn Hook>>,
    policy: Box<dyn Policy>,
    approver: Box<dyn Approver>,
    audit: AuditLog,
}

impl Kernel {
    /// A kernel with no agents, no drivers, no hooks, and the default-deny
    /// policy and approver.
    pub fn new() -> Self {
        Self {
            id: NEXT_KERNEL_ID.fetch_add(1, Ordering::Relaxed),
            agents: BTreeMap::new(),
            next_agent: 1,
            drivers: Vec::new(),
            hooks: Vec::new(),
            policy: Box::new(CapabilityPolicy),
            approver: Box::new(DenyAll),
            audit: AuditLog::new(),
        }
    }

    /// Install a driver. When two drivers handle the same kind of call, the
    /// one registered first wins.
    pub fn register_driver(&mut self, driver: Box<dyn Driver>) {
        self.drivers.push(driver);
    }

    /// Install a hook. Hooks run in the order they are added.
    pub fn add_hook(&mut self, hook: Box<dyn Hook>) {
        self.hooks.push(hook);
    }

    /// Replace the policy. The default is [`CapabilityPolicy`].
    ///
    /// A policy decides among the calls an agent's capabilities already
    /// cover: it can refuse some, or send some to the approver. It cannot
    /// allow a call the capabilities do not cover, because the kernel checks
    /// those first and never shows such a call to the policy.
    pub fn set_policy(&mut self, policy: Box<dyn Policy>) {
        self.policy = policy;
    }

    /// Replace the approver. The default is [`DenyAll`].
    pub fn set_approver(&mut self, approver: Box<dyn Approver>) {
        self.approver = approver;
    }

    /// Create an agent with the given capabilities and return its token.
    ///
    /// This is the only way a [`Token`] comes into existence. The
    /// capabilities are fixed here: there is no call an agent can make to
    /// gain more.
    pub fn spawn_agent(&mut self, name: &str, caps: CapabilitySet) -> Token {
        let id = AgentId(self.next_agent);
        self.next_agent += 1;
        self.agents.insert(
            id,
            AgentRecord {
                name: name.to_string(),
                caps,
            },
        );
        Token::new(self.id, id)
    }

    /// The name an agent was spawned with, if this kernel knows the agent.
    pub fn agent_name(&self, agent: AgentId) -> Option<&str> {
        self.agents.get(&agent).map(|agent| agent.name.as_str())
    }

    /// The record of every call made so far. Read-only.
    pub fn audit(&self) -> &AuditLog {
        &self.audit
    }

    /// Make a call on behalf of the agent that `token` belongs to.
    ///
    /// This is the only path from an agent to a driver. The steps always run
    /// in this order:
    ///
    /// ```text
    ///   agent --- syscall(token, call) ---+
    ///                                     |
    ///                                     v
    ///   1. token       issued by this kernel? -- no --> InvalidToken
    ///                                     |             (not audited)
    ///                                    yes
    ///                                     v
    ///   2. pre-hooks   does any hook veto? -- yes --> Denied ------+
    ///                                     |                        |
    ///                                     no                       |
    ///                                     v                        |
    ///   3. capability  does a grant cover it? -- no --> Denied ----+
    ///                                     |                        |
    ///                                    yes                       |
    ///                                     v                        |
    ///   4. policy      Allow, Deny or Ask? -- Deny --> Denied -----+
    ///                  (Ask: approver says no --> Denied)          |
    ///                                     |                        |
    ///                                  allowed                     |
    ///                                     v                        |
    ///   5. driver      does one handle it? -- no --> NoDriver -----+
    ///                                     |                        |
    ///                                    yes                       |
    ///                                     v                        |
    ///   6. execute     Ok(output) or Err(Driver) ------------------+
    ///                                                              |
    ///                                                              v
    ///   7. audit       one entry: Allowed, Denied or Failed <------+
    ///                                     |
    ///                                     v
    ///   8. post-hooks  see the same result the agent gets
    /// ```
    ///
    /// Why this order:
    ///
    /// * The token comes first because every later step needs to know *who*
    ///   is asking. A call with a bad token has no agent to attribute an
    ///   audit entry to, so it is rejected before anything else happens.
    /// * Hooks come first and can only veto. Passing every hook earns
    ///   nothing: the capabilities and the policy still have to say yes.
    /// * The capability check is done by the kernel itself, before the
    ///   policy is asked. A policy can narrow what the grants allow, or ask
    ///   a person, but it is never shown a call the grants do not cover, so
    ///   no policy, however it is written, can widen them.
    /// * The driver is looked up only after the call is allowed, so an agent
    ///   cannot probe which drivers exist by making calls it is not
    ///   permitted to make.
    /// * Steps 2 to 6 all funnel into step 7. There is no way out of this
    ///   function for a valid token that skips the audit entry.
    pub fn syscall(&mut self, token: &Token, call: Syscall) -> Result<SyscallOutput, SyscallError> {
        // 1. Who is asking?
        let agent = self.authenticate(token)?;

        // 2 to 6. Decide, and if allowed, do.
        let result = self.decide_and_execute(agent, &call);

        // 7. Record what happened, whatever it was.
        let outcome = match &result {
            Ok(_) => Outcome::Allowed,
            Err(SyscallError::Denied { reason }) => Outcome::Denied {
                reason: reason.clone(),
            },
            Err(error) => Outcome::Failed {
                reason: error.to_string(),
            },
        };
        self.audit
            .append(agent, call.name(), &call.summary(), outcome);

        // 8. Let observers see the result.
        for hook in &self.hooks {
            hook.post_syscall(agent, &call, &result);
        }
        result
    }

    /// Step 1: map a token to an agent, or refuse.
    fn authenticate(&self, token: &Token) -> Result<AgentId, SyscallError> {
        let agent = token.agent();
        if token.kernel() == self.id && self.agents.contains_key(&agent) {
            Ok(agent)
        } else {
            Err(SyscallError::InvalidToken)
        }
    }

    /// Steps 2 to 6. Every early `return` here is a refusal; the only way
    /// to reach a driver is to fall through all of them.
    fn decide_and_execute(
        &mut self,
        agent: AgentId,
        call: &Syscall,
    ) -> Result<SyscallOutput, SyscallError> {
        // 2. Pre-hooks: the first veto ends the call.
        for hook in &self.hooks {
            if let HookVerdict::Veto { reason } = hook.pre_syscall(agent, call) {
                return Err(SyscallError::Denied {
                    reason: format!("vetoed by hook: {reason}"),
                });
            }
        }

        // 3. Capabilities. A missing agent record cannot happen after step 1,
        //    but if it ever did, the safe answer is still "no".
        let Some(record) = self.agents.get(&agent) else {
            return Err(SyscallError::InvalidToken);
        };
        if let Err(reason) = record.caps.check(call) {
            return Err(SyscallError::Denied { reason });
        }

        // 4. Policy. It only ever sees calls the capabilities cover.
        match self.policy.decide(agent, &record.caps, call) {
            Decision::Allow => {}
            Decision::Deny { reason } => return Err(SyscallError::Denied { reason }),
            Decision::Ask { reason } => {
                if !self.approver.approve(agent, call, &reason) {
                    return Err(SyscallError::Denied {
                        reason: format!("approval was not given: {reason}"),
                    });
                }
            }
        }

        // 5. Find a driver.
        let Some(driver) = self.drivers.iter_mut().find(|driver| driver.handles(call)) else {
            return Err(SyscallError::NoDriver { call: call.name() });
        };

        // 6. Execute. The driver takes its own copy of the call; the
        //    original stays here for the audit entry and the post-hooks.
        driver.execute(call.clone())
    }
}

impl Default for Kernel {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capability::Capability;
    use crate::driver::FixedClock;

    #[test]
    fn a_new_kernel_can_do_nothing() {
        let mut kernel = Kernel::new();
        let token = kernel.spawn_agent("a", CapabilitySet::new());
        assert!(matches!(
            kernel.syscall(&token, Syscall::ClockNow),
            Err(SyscallError::Denied { .. })
        ));
    }

    #[test]
    fn agents_get_distinct_ids_and_keep_their_names() {
        let mut kernel = Kernel::new();
        let a = kernel.spawn_agent("alice", CapabilitySet::new());
        let b = kernel.spawn_agent("bob", CapabilitySet::new());
        assert_ne!(a.agent(), b.agent());
        assert_eq!(kernel.agent_name(a.agent()), Some("alice"));
        assert_eq!(kernel.agent_name(b.agent()), Some("bob"));
        assert_eq!(kernel.agent_name(AgentId(999)), None);
    }

    #[test]
    fn the_first_registered_driver_wins() {
        let mut kernel = Kernel::new();
        kernel.register_driver(Box::new(FixedClock::new(1)));
        kernel.register_driver(Box::new(FixedClock::new(2)));
        let token = kernel.spawn_agent("a", CapabilitySet::new().with(Capability::ClockRead));
        assert_eq!(
            kernel.syscall(&token, Syscall::ClockNow),
            Ok(SyscallOutput::ClockNow { unix_millis: 1 })
        );
    }
}
