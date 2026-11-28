# Architecture decision records

An ADR records one decision that shapes the project: what we chose, why, and what it costs us. They are short on purpose. Every parcel lists the ADRs its builder (and the builder's agent) must read first, so thousands of people working in parallel start from the same decisions.

| # | Decision | Status |
|---|---|---|
| [0001](0001-rust-for-the-kernel.md) | The kernel is written in Rust | Accepted |
| [0002](0002-drivers-are-wasm-components.md) | Drivers are WASM components with a capability manifest | Accepted |
| [0003](0003-everything-is-a-syscall.md) | Everything an agent does is a checked syscall | Accepted |
| [0004](0004-parcels.md) | Work is split into parcels | Accepted |
| [0005](0005-licence-and-contributions.md) | Apache-2.0 with DCO sign-off | Accepted |
| [0006](0006-player-reviews.md) | Players review each other, and the right to review is earned | Proposed |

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

1. Copy the template below to `docs/adr/NNNN-short-title.md` using the next free number.
2. Set the status to `Proposed` and open a pull request. ADRs are reviewed by maintainers.
3. Once merged with status `Accepted` it binds all new work. To change a decision, write a new ADR that supersedes the old one; do not edit history.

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
