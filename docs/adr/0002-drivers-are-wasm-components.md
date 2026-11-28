# 0002. Drivers are WASM components with a capability manifest

- Status: Accepted (target design; see "Where we are today")
- Date: 2026-11-27

## Context

A driver is the code that actually performs a syscall: reads the file, opens the connection, spawns the process, calls the MCP server. Keep OS will need thousands of them, one per tool, and they are where most contributors will work. That makes drivers both the largest body of code and the least trusted.

If a driver runs with the kernel's own privileges, one bad driver defeats the whole system. We also do not want to force every driver author to write Rust.

## Decision

A driver is a WebAssembly component that ships with a manifest declaring exactly what it needs from the host:

- which files or directories it may read or write
- which network hosts it may reach
- which programs it may spawn
- which secrets it may be handed

The kernel instantiates the component with only those imports. Anything not in the manifest does not exist from inside the driver. The manifest is reviewed together with the code, and a change to a manifest is always a separate, visible line in a pull request.

Any language that compiles to a WASM component may be used to write a driver.

## Where we are today

The WASM host is not built yet (epic E-0008). Until it is, drivers implement the native Rust `Driver` trait in `keep-kernel` and are limited to the built-in, in-memory ones. No driver that touches the real host is accepted through the native trait. The first boot check for this ADR is `wasm-driver`.

## Consequences

- A driver bug or a malicious driver is contained by the sandbox, not by review alone.
- Drivers are language-neutral, which widens who can contribute.
- There is a performance cost at the host boundary, and a real engineering cost to build and maintain the host.
- We take a dependency on a WASM runtime. Choosing it is a separate ADR.

## Alternatives considered

- **Native plug-ins (dynamic libraries).** Fast, but a plug-in has the kernel's full privileges.
- **Separate OS processes per driver.** Good isolation and no new runtime, but heavy, platform-specific, and awkward for the browser. Process sandboxes remain the right tool for running *agents*, and are covered by the sandbox epic (E-0013).
- **Drivers in the kernel crate.** Simple, and what the skeleton does today. It does not scale to thousands of untrusted authors.
