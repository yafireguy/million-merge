# Keep OS kernel

Keep OS is a security-first operating system for AI agents. This directory holds
its kernel: the small, trusted core that every agent action has to pass
through.

The rule it enforces is short. An agent cannot read a file, open a
connection or start a program by itself. It can only make a **syscall**: a
request, carrying a token, that the kernel checks against the agent's
**capabilities**, decides with a **policy**, hands to a **driver** if it is
allowed, and writes to an **audit log** either way.

This is a first skeleton and is also meant to be read. If you want to learn
what an "agent harness" is, start with `crates/keep-kernel/src/lib.rs`, then
`kernel.rs`, then `agent.rs`. No real language model and no network are
involved anywhere: the "model" in the tests and the demo is a fixed script.

## Layout

```
kernel/
  crates/keep-kernel/   the library
  crates/keep-cli/      the `keep` command (demo and self-checks)
  crates/keep-guards/   small rules that each stop one dangerous thing
  crates/keep-hook/     the same guards in front of Claude Code and Codex
  crates/keep-evals/    small jobs that show whether an agent still gets its work done
  crates/keep-*/        parts of the inner rings that nothing calls yet (ADR 0028)
  parts.rs              finds the parts, so that a new one is one new file
```

Modules in `keep-kernel`:

| Module          | What it holds |
|-----------------|---------------|
| `syscall.rs`    | The closed list of things an agent can ask for, their results and errors. |
| `capability.rs` | Grants (`FsRead`, `FsWrite`, ...), the strict path rules, and the unforgeable `Token`. |
| `policy.rs`     | Allow, deny or ask: the decision for one call that the capabilities already cover. |
| `hooks.rs`      | Extra checks around each call. A hook can veto, never permit. |
| `driver.rs`     | The code that carries out a permitted call: an in-memory filesystem and clocks. |
| `audit.rs`      | The append-only, hash-chained log and its verifier. |
| `kernel.rs`     | `Kernel::syscall`, where the pieces above are applied in a fixed order. |
| `agent.rs`      | The supervisor loop (`run_agent`) that drives a model through the kernel. |

## Try it

All commands run from this directory.

```sh
cargo run -q -p keep-cli -- demo                # one agent run, narrated step by step
cargo run -q -p keep-cli -- boot-check          # self-checks as a table
cargo run -q -p keep-cli -- boot-check --json   # the same checks as JSON
```

`boot-check` runs real checks against the kernel and exits non-zero if one
fails. Checks for features that do not exist yet are reported as `pending`,
so the output shows how much of the system is built, not only what works.

`boot-check --require <check>` prints the same table and also exits non-zero
unless the named check passed. A pending check fails it. A parcel that builds
one of the pending checks names this as its accept command, so the command
fails before the work and passes after it.

## Test

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

All three must pass with no warnings before a change is merged.

## Rules that hold everywhere in this directory

- Every action goes through `Kernel::syscall`. There is no other path to a driver.
- Default deny. A missing rule never means "allow".
- Hooks may veto. They can never turn a denial into an allow.
- Paths are rejected, not normalised: relative paths and any `.` or `..` component are denied.
- File contents, secrets and tokens are never written to the audit log.
- Tokens are issued only by the kernel. They have no public constructor, no `Clone`, no serialisation.
- No `unsafe` code.

## What is not here yet

This skeleton proves the shape. It does not yet protect a real machine.

- **No real filesystem, network or process drivers.** Files live in memory.
  A permitted `net.fetch` or `proc.spawn` returns `NoDriver`.
- **No sandbox for untrusted code.** A `Token` is unforgeable for safe Rust
  code in the same process. Isolating drivers or agents that are not
  trusted (WASM, separate processes) is still to be built.
- **No real model.** `Model` is a trait with one scripted implementation.
- **No human approval flow.** `Decision::Ask` exists, but the only approver
  is `DenyAll`.
- **No budgets.** `SyscallError::BudgetExhausted` is reserved and nothing
  returns it. There are no per-agent limits on calls, bytes or time.
- **No context management.** The transcript grows without limit; nothing is
  paged or summarised.
- **The audit log is not anchored.** It lives in memory, is not written to
  disk, and is not signed. The hash chain detects edits, removals and
  reordering, but not a log cut short at the end or rewritten from the
  start, unless the head hash is kept somewhere else and compared.
- **Calls with an invalid token are rejected but not logged**, because there
  is no agent to attribute them to.
- **No revocation.** An agent and its capabilities live as long as the kernel.
- **A custom `Policy` is trusted code.** The kernel checks capabilities
  itself before it asks the policy, so a policy cannot widen a grant. It can
  still allow everything a grant covers without asking anyone.
- **Single-threaded.** The kernel takes `&mut self` and its plug-in traits
  do not require `Send`.
