//! Turns what an agent may do into the settings of the operating system's own sandboxes.
//!
//! Keep OS checks every call. A sandbox is the second wall, for the day the first one has a
//! hole. These parts only write the settings, from the same
//! [`CapabilitySet`](keep_kernel::CapabilitySet) the kernel checks. None of them starts
//! anything.
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

/// The settings for one sandbox, and what a person should know about them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Settings {
    /// Arguments or lines, in the order the sandbox wants them.
    pub lines: Vec<String>,
    /// Where the sandbox cannot do exactly what the capabilities say, one sentence each.
    pub notes: Vec<String>,
}

// For the parts to use.
use keep_kernel as _;
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
