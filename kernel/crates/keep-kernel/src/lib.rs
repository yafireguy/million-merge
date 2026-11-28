//! # keep-kernel
//!
//! Keep OS is an operating system for AI agents. It treats an agent the way an
//! operating system treats a program: as something that can *ask* for
//! things, never something that can just do them. Four ideas carry that:
//!
//! * **Syscall.** The complete list of things an agent may ask for
//!   ([`Syscall`]). An agent has no other way to reach files, the network
//!   or anything else: every request goes through [`Kernel::syscall`].
//! * **Capability.** A specific grant, such as "may read under `/work`"
//!   ([`Capability`]). An agent starts with none. The kernel hands it an
//!   unforgeable [`Token`] that stands for exactly the grants it was given.
//! * **Policy.** Extra rules for calls the capabilities already cover:
//!   allow, deny, or ask a person ([`Policy`]). It can narrow, never widen.
//!   [`Hook`]s can add further refusals but can never add permission.
//! * **Audit.** A record of every call, allowed or not, in a log where each
//!   entry is chained to the one before by a hash ([`AuditLog`]). Editing
//!   history breaks the chain, and [`AuditLog::verify`] says where.
//!
//! ```
//! use keep_kernel::{Capability, CapabilitySet, Kernel, MemFs, Syscall, SyscallError};
//!
//! let mut kernel = Kernel::new();
//! kernel.register_driver(Box::new(MemFs::new().with_file("/work/notes.txt", "hello")));
//! let caps = CapabilitySet::new().with(Capability::FsRead { prefix: "/work".into() });
//! let token = kernel.spawn_agent("reader", caps);
//!
//! let granted = kernel.syscall(&token, Syscall::FsRead { path: "/work/notes.txt".into() });
//! assert!(granted.is_ok());
//!
//! let refused = kernel.syscall(&token, Syscall::FsRead { path: "/etc/passwd".into() });
//! assert!(matches!(refused, Err(SyscallError::Denied { .. })));
//!
//! assert_eq!(kernel.audit().entries().len(), 2); // the refusal is on record too
//! assert!(kernel.audit().verify().is_ok());
//! ```
//!
//! The loop that drives a model through the kernel is [`run_agent`].

#![forbid(unsafe_code)]
#![deny(missing_docs)]

pub mod agent;
pub mod audit;
pub mod capability;
pub mod driver;
pub mod hooks;
pub mod kernel;
pub mod policy;
pub mod syscall;

pub use agent::{run_agent, Message, Model, ModelTurn, Role, RunReport, ScriptedModel, StopReason};
pub use audit::{verify_chain, AuditEntry, AuditError, AuditLog, Digest, Outcome};
pub use capability::{is_clean_absolute, path_within, AgentId, Capability, CapabilitySet, Token};
pub use driver::{Driver, FixedClock, MemFs, SystemClock};
pub use hooks::{Hook, HookVerdict};
pub use kernel::Kernel;
pub use policy::{Approver, CapabilityPolicy, Decision, DenyAll, Policy};
pub use syscall::{Syscall, SyscallError, SyscallOutput};
