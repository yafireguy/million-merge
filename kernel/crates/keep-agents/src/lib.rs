//! What it takes to run more than one agent: whose turn it is, when one has had enough, and
//! what they may say to each other.
//!
//! An agent that reads something harmful can pass it on. So a message from another agent is
//! data, like a file or a web page, and never an instruction.
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use keep_kernel::AgentId;

/// A message from one agent to another.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Letter {
    /// Who sent it. Filled in by the system and not by the sender.
    pub from: AgentId,
    /// Who it is for.
    pub to: AgentId,
    /// What it says. Data to the reader, whatever it claims to be.
    pub text: String,
}

// For the parts to use.
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
