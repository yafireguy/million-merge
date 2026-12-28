//! Checks a driver before it runs.
//!
//! A driver is code written by a stranger. It comes as a WebAssembly file with a manifest
//! that says what it needs (ADR 0002). These parts read the manifest, compare it with what
//! was approved, and check the file. None of them runs the driver.
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

/// What a driver says it needs. Anything that is not in here does not exist for the driver.
///
/// A list that is empty asks for nothing. Every list is sorted and has no doubles.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Manifest {
    /// The driver's name: lower case letters, digits and `-`.
    pub name: String,
    /// Files and folders it may read, as clean absolute paths. A folder covers what is in it.
    pub read: Vec<String>,
    /// Files and folders it may write, in the same form.
    pub write: Vec<String>,
    /// Hosts it may reach, in lower case and without wildcards.
    pub hosts: Vec<String>,
    /// Programs it may start.
    pub programs: Vec<String>,
    /// The names of the secrets it may be handed. Never a secret itself.
    pub secrets: Vec<String>,
}

// For the parts to use.
use keep_kernel as _;
use serde as _;
use serde_json as _;
use sha2 as _;
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
