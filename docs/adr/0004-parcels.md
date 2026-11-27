# 0004. Work is split into parcels

- Status: Accepted
- Date: 2026-11-27

## Context

The goal is one million merged contributions from people who have never met, most of them using AI agents that produce code faster than anyone can review it. Open contribution without structure would bury the maintainers in large, overlapping, unverifiable pull requests, and a public counter would reward trivial ones.

## Decision

The unit of work is a **parcel**: one YAML file in `parcels/`, written before the work starts.

```yaml
id: P-000001              # also the file name
title: Short imperative title
epic: E-0003              # the epic this belongs to
ring: 0                   # must equal the epic's ring
class: builder            # builder | warden | judge | scribe | architect
act: 5                    # curriculum act this practises (1-10)
size: S                   # S: up to 100 added lines, M: up to 300
state: open               # open | merged
builder: null             # GitHub handle, set by the completing pull request
touches:                  # the only paths the pull request may change
  - kernel/crates/keep-kernel/src/audit.rs
context:                  # what to read first: ADRs, interfaces, nothing else
  - docs/adr/0003-everything-is-a-syscall.md
accept:                   # commands that must succeed
  - cargo test -p keep-kernel audit
spec: |
  What to build and how we will know it is right. One page at most.
```

Rules:

1. **You cannot invent your own brick.** Only parcels that exist on `main` count. Parcels are written by Architects and maintainers and reviewed like code.
2. **A claim is a draft pull request** whose title starts with the parcel id (`P-000001: ...`). The first open pull request holds the claim. A claim with no activity for 48 hours may be released by a maintainer.
3. **The completing pull request changes only** the paths in `touches`, plus two fields of its own parcel file: `state: merged` and `builder: <your handle>`. The Gate (CI) enforces this.
4. **The Gate must pass**: scope, size, the parcel's `accept` commands, and the full test suite. An `accept` command must start with `cargo`, `node` or `npm` and contain no shell syntax. `cargo` commands run in `kernel/`; the others run at the repository root.
5. **Two reviews.** Review is its own activity and is credited.
6. **Rings gate trust.** Ring 3 is open to everyone. Ring 2 needs 3 merged parcels, Ring 1 needs 10, Ring 0 is maintainers only. The Gate counts your merged parcels from the files on `main`.
7. **Reverts unlight the brick.** If merged work is reverted, the parcel returns to `open`.

Epics (`epics/*.yaml`) reserve a number of bricks for an area of work. Splitting an epic into parcels is itself work, done by Architects.

**Positions on the map are permanent.** `map/allocations.json` records which blocks belong to each epic and which cell belongs to each parcel. It is append-only: the tooling adds entries and never moves one.

State lives in git. There is no database: the map is rebuilt from these files and from the list of open pull requests.

## Consequences

- Every pull request is small, has a written definition of done, and can be checked mostly by machine.
- The counter measures completed, specified work, so it cannot be inflated with noise.
- Parallel work rarely conflicts, because parcels declare the files they touch up front.
- Writing good parcels becomes the bottleneck. That is intended: decomposition is the senior skill this project teaches, and Architects are how the supply of parcels scales.
- Work that does not fit a parcel (refactors across many files, emergency fixes) needs a maintainer and does not light a brick.

## Alternatives considered

- **Ordinary issues and free-form pull requests.** Familiar, but unbounded in size and scope, and impossible to count honestly.
- **A hosted backend for claims and state.** Easier to build features on, but adds a service to run, secure and pay for. Git and pull requests already give us history, identity and review.
- **Hidden acceptance tests.** Stronger against agents that overfit to visible tests. Planned, but it needs infrastructure outside the public repository, so it is not part of this decision.
