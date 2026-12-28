//! Everything that has to be right before a program starts and after it stops.
//!
//! Starting a program is the most powerful thing an agent can ask for. These parts prepare
//! the start and read the result. **None of them starts a program**, and a brick here must
//! not use `std::process`: that comes with the sandbox around it (ADR 0002).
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
