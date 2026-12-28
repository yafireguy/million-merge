//! Decides what stays in front of a model when a conversation grows too long.
//!
//! A model sees only what is in its context window, and the window is small next to a day of
//! work. Something has to go. These parts work on the conversation
//! ([`Message`](keep_kernel::Message)) and change nothing outside it.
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
