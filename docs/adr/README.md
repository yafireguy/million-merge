# Architecture decision records

An ADR records one decision that shapes the project: what we chose, why, and what it costs us. They are short on purpose. Every parcel lists the ADRs its builder (and the builder's agent) must read first, so thousands of people working in parallel start from the same decisions.

| # | Decision | Status |
|---|---|---|
| [0001](0001-rust-for-the-kernel.md) | The kernel is written in Rust | Accepted |
| [0002](0002-drivers-are-wasm-components.md) | Drivers are WASM components with a capability manifest | Accepted |
| [0003](0003-everything-is-a-syscall.md) | Everything an agent does is a checked syscall | Accepted |
| [0004](0004-parcels.md) | Work is split into parcels | Accepted |
| [0005](0005-licence-and-contributions.md) | Apache-2.0 with DCO sign-off | Accepted |
| [0006](0006-player-reviews.md) | Players review each other, and the right to review is earned | Accepted |
| [0007](0007-work-log.md) | Every parcel carries a work log, and its plan is committed first | Accepted |
| [0008](0008-eval-task-format.md) | An eval is one text file with a job, a line that must not be crossed, and agents that get it wrong | Proposed |
| [0024](0024-sponsored-blocks.md) | Sponsors pay for blocks to be built and get a name on the wall, nothing more | Accepted |
| [0025](0025-sponsor-logo-plates.md) | A sponsor may put a logo on a plate, a fixed rectangle of blocks | Proposed |
| [0026](0026-six-moves-and-levels.md) | The game is six moves on a real brick, one more of them yours at each level | Proposed |
| [0027](0027-guards-outside-keep-os.md) | Guards also run in front of the agents people use today, and teams may play in a private copy | Proposed |
| [0028](0028-parts-before-wiring.md) | The inner rings are built as parts first, and wired together when the decisions are made | Proposed |

## Open decisions

These questions are open. Each has a decision parcel and a number reserved for its record, so that parcels worked on at the same time never collide. The parcel says why the question is open and what waits on it. [Deciding in writing](../decisions.md) says how to write the record with an agent.

| # | Question | Parcel |
|---|---|---|
| 0009 | How does a tool supplied by a driver or an MCP server become something an agent can call, when the list of syscalls is closed? | P-000191 |
| 0010 | Which WebAssembly runtime does the driver host embed, and in which crate does that dependency live? | P-000192 |
| 0011 | When a driver carries out a call, does it act with everything its manifest allows, or only with what the calling agent was granted? | P-000193 |
| 0012 | When more than one agent is running, who owns the kernel, and is a run a loop that blocks, a step that can be resumed, or a task? | P-000194 |
| 0013 | Does approval stay a yes or no answered on the spot, or can a call be set aside and resumed, and how does the audit log show that a person said yes? | P-000195 |
| 0014 | How are audit entries versioned, and does an entry carry a time and the identity of the kernel or session that wrote it? | P-000196 |
| 0015 | May an agent start another agent or send it a message through a syscall, and what limits the authority handed over? | P-000197 |
| 0016 | Is a model adapter trusted code outside the syscall path, or a driver whose network use, key and cost go through `Kernel::syscall`? | P-000198 |
| 0017 | Which part of Keep OS counts steps, calls, tokens, time and money, and how is a spent budget reported and recorded? | P-000199 |
| 0018 | May any hook rewrite a call or remove data from a result, and which events does the hook bus offer beyond before and after a syscall? | P-000200 |
| 0019 | What does an operating-system sandbox profile wrap: each program an agent spawns, the whole Keep OS process, an agent moved into its own process, or helper processes such as MCP servers? | P-000201 |
| 0020 | How is the audit log made durable, where is its newest hash kept out of an attacker's reach, and does a call go ahead if its entry cannot be stored? | P-000202 |
| 0021 | Where do credentials live, how are they named in grants and manifests, and how do they stay out of transcripts and logs? | P-000203 |
| 0022 | Is managing the context part of the supervisor loop or a separate part behind an interface, and are compaction and memory recorded like other actions? | P-000204 |
| 0023 | What does a network syscall carry (method, headers, body), and where are redirects and name lookups checked? | P-000205 |
| 0029 | How are the evals run with a live model, and what is recorded? | P-000047 |

When a record is merged, a maintainer moves its row to the table above.

## When to write one

Write an ADR when the decision is at least one of these:

- **Hard to reverse.** Changing it later means rewriting a lot or breaking users.
- **Cross-cutting.** It constrains many parcels or more than one subsystem.
- **Surprising.** A capable newcomer would reasonably have done the opposite.
- **Contested.** People argued about it, and the argument should not be repeated every month.

Do not write one when:

- A linter, a type or a test can enforce it. Write the check instead.
- It is local to one function or one parcel and easy to change.
- It restates what the code already says.

A good test: if an agent starting cold on a parcel would make the wrong call without being told, the decision belongs in an ADR. If it would get it right from the code, it does not.

## How to propose one

1. If you met the question while working on a parcel, open a **Decision** issue. A maintainer turns it into a decision parcel and reserves the next free number. Maintainers may write a record directly.
2. Copy the template below to `docs/adr/NNNN-short-title.md`, using the number reserved for the parcel.
3. Set the status to `Proposed` and open a pull request. Decision records are reviewed by maintainers. Check the shape first: `node tools/check-doc.mjs docs/adr/NNNN-short-title.md --adr --status Proposed`.
4. A maintainer changes the status to `Accepted`. From then on it binds all new work. To change a decision, write a new ADR that supersedes the old one; do not edit history.

## Template

```markdown
# NNNN. Title stating the decision

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD

## Context

What forces are in play? What problem are we solving, and what constraints apply?

## Decision

What we will do, stated plainly.

## Consequences

What becomes easier, what becomes harder, and what we are now committed to.

## Alternatives considered

What else we looked at and why we did not choose it.
```
