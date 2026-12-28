//! Reads what a model provider sends back over the network.
//!
//! Providers differ in details and agree on the shape: an answer comes in pieces, a tool call
//! is spread over several of them, and now and then the answer is "try again later". These
//! parts work on text and bytes. None of them makes a request.
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

// For the parts to use.
use serde_json as _;
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
