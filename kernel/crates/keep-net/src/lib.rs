//! Decides whether an address is safe to connect to.
//!
//! "Fetch this page" can also mean "fetch the page with the passwords that only this machine
//! can see". These parts look at names, addresses and headers. **None of them opens a
//! connection**, and a brick here must not.
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

// For the parts to use.
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
