//! Reads what a Model Context Protocol server sends, and believes none of it.
//!
//! An MCP server is a program that offers tools to an agent. It is often written by somebody
//! you do not know, and everything it sends ends up in front of a model. Messages are
//! JSON-RPC 2.0. Over standard input and output there is one on each line.
//!
//! The protocol: <https://modelcontextprotocol.io/specification/latest>
//!
//! Every other file in this folder is one part, built as one brick, and becomes a module
//! of this crate by being there. Nothing in Keep OS uses the parts yet: that comes when the
//! decisions about how they fit together are made (ADR 0028).

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use serde_json::Value;

/// The number or text that ties an answer to its request.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Id {
    /// A whole number.
    Number(i64),
    /// Any text.
    Text(String),
}

/// A tool as its server describes it. Every field is the server's own word.
#[derive(Debug, Clone, PartialEq)]
pub struct Tool {
    /// What it is called.
    pub name: String,
    /// What the server says it does. Empty if it says nothing.
    pub description: String,
    /// The JSON Schema of its arguments: always an object.
    pub input_schema: Value,
}

// For the parts to use.
use sha2 as _;
use thiserror as _;

include!(concat!(env!("OUT_DIR"), "/parts.rs"));
