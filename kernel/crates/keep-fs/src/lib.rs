//! Filesystems made out of other filesystems.
//!
//! Each one is a [`Driver`](keep_kernel::Driver) around another driver, so they can be stacked.
//! They work with [`MemFs`](keep_kernel::MemFs) today. No brick here may touch the real disk:
//! that waits for the driver host (ADR 0002).
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

// For the parts to use.
use keep_kernel as _;
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
