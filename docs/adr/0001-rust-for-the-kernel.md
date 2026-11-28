# 0001. The kernel is written in Rust

- Status: Accepted
- Date: 2026-11-27

## Context

Keep OS stands between AI agents and everything they can damage. Its kernel (Ring 0 and Ring 1) will be written by a very large number of contributors of mixed experience, most of them directing AI coding agents rather than typing every line. The language has to make whole classes of mistake impossible rather than rely on every reviewer catching them.

Two things used to argue against a systems language for a project that welcomes beginners: it is slow to write and slow to learn. Both arguments are weaker when an agent does the typing and the compiler gives the agent precise feedback.

## Decision

Ring 0 and Ring 1 are written in Rust, stable toolchain only.

- `#![forbid(unsafe_code)]` in every kernel crate. Code that truly needs `unsafe` lives in a separate, small, maintainer-owned crate and needs its own ADR.
- `cargo fmt`, `cargo clippy -D warnings` and `cargo test` must pass on every pull request.
- New dependencies in kernel crates need a maintainer's approval in the parcel that introduces them. The dependency list is part of the attack surface.

Drivers and userland are not bound by this ADR (see ADR-0002).

## Consequences

- Memory-safety bugs, data races and unchecked error paths are caught by the compiler instead of by review.
- The compiler is a strict, fast feedback loop for agents: a parcel whose code does not compile cannot reach a human reviewer.
- Contributors who have never written Rust face a steeper first parcel. The Yard and Ring 3 work do not require Rust, so nobody has to start there.
- Build times and toolchain size are higher than for a scripting language.

## Alternatives considered

- **TypeScript.** The largest contributor pool and it runs in the browser tutorial unchanged. Rejected for the kernel because the runtime gives no memory or type guarantees at the boundary we most need to defend. It remains a first-class language for drivers and tools.
- **Go.** Simple and safe enough, but a garbage-collected runtime is a poor fit for embedding and for compiling the kernel itself to WASM later.
- **C or C++.** Rejected outright for a security boundary written by a crowd.
