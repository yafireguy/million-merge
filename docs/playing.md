# How to play

This page takes you from zero to your first lit brick.

## Before you start

- A GitHub account.
- Git, and for kernel parcels the Rust toolchain ([rustup.rs](https://rustup.rs)). Docs and translation parcels need only Node 22.
- An AI coding agent of your choice. Any of them works. A free tier or a local model is enough for Ring 3 parcels.
- Finish the Yard first. It takes about an hour and it is where the ideas behind every rule below are taught.

## 1. Pick a parcel

Open [the map](https://themillionmerge.com/) and look for open bricks, or browse [`parcels/`](../parcels) for files with `state: open`. Check that:

- its `ring` is one you may work in (see [Rings](#rings))
- nobody has an open pull request for it (search pull requests for the parcel id)

Read the whole parcel file. The `spec` is the definition of done. If it is unclear, that is a defect in the parcel: open an issue rather than guessing.

## 2. Claim it

Fork the repository, create a branch, and open a **draft pull request** whose title starts with the parcel id:

```
P-000042: Persist the audit log to a file
```

The first open pull request for a parcel holds the claim. The brick turns blue on the map. A claim with no activity for 48 hours may be released, so claim what you intend to do now.

## 3. Brief your agent

This is the skill the game exists to teach. A parcel is a brief that can be tested, and it gives you the three things an agent needs:

- **What to do:** the `spec`.
- **What to read:** the files under `context`. Give your agent these and the files under `touches`. Resist loading the whole repository; a focused context produces better work.
- **How to know it is done:** the commands under `accept`.

A good first prompt looks like this:

> Read `parcels/P-000042.yaml`, then read every file it lists under `context` and `touches`. Explain your plan before changing anything. You may only change the files listed under `touches`. When you are done, the commands under `accept` must pass.

Then read the plan before you let it write code. If the plan is wrong, the code will be too.

## 4. Do the work

- Change only the paths listed in `touches`.
- Run the `accept` commands locally, and the full checks:

  ```bash
  cd kernel && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
  ```

  ```bash
  cd tools && npm ci && npm test && npm run validate
  ```

- In your parcel file, change exactly two fields:

  ```yaml
  state: merged
  builder: your-github-handle
  ```

- Sign your commits: `git commit -s`.
- Read the diff yourself, line by line, before you ask anyone else to. You are the author.

## 5. Pass the Gate

Mark the pull request ready for review. The brick turns amber. The Gate checks:

| Check | What it means |
|---|---|
| Scope | You changed only paths in `touches`, plus the two fields of your parcel file |
| Size | Added lines are within the parcel's size (S: 100, M: 300) |
| Ring | You have enough merged parcels for this ring |
| Accept | The parcel's `accept` commands pass |
| Suite | Formatting, lints and the full test suite pass |

If the Gate fails, read the log, fix it, and push again. Do not change tests to make them pass.

## 6. Get reviewed

Two other players review your pull request. Expect questions; answer them yourself. A review counts when the reviewer has merged parcels of their own (1 for Ring 3, 3 for Ring 2) and approved your latest commit, so a push after an approval sets it aside until they look again. Ring 1 and Ring 0 also need a maintainer, and a maintainer reads every player's first parcel. When the reviews are in and a maintainer merges, the brick lights up with your handle on it. Your merges are counted on the [builders page](https://themillionmerge.com/builders/), where every player has a page showing their rank, the rings they have unlocked and each brick they laid.

**Reviewing is playing.** Pick an amber brick from the [review queue](https://themillionmerge.com/review/), read the parcel first, then the diff. Check that the change does what the spec says and nothing else, that tests would fail if the code were wrong, and that nothing weakens a security rule in the ADRs. Reviewing other people's agent-written code is the fastest way to get better at directing your own. The playbook is linked under Rules below.

## Rings

Your record decides how far in you may work. The Gate counts your merged parcels from the files on `main`.

| Ring | Name | Merged parcels needed |
|---|---|---|
| 3 | The Yard | 0 |
| 2 | Outer Ward | 3 |
| 1 | Inner Ward | 10 |
| 0 | The Keep | Maintainers only |

## Classes

A parcel's `class` says what kind of work it is.

| Class | Work |
|---|---|
| Builder | Implements a parcel |
| Warden | Attacks Keep and turns each successful attack into a regression test |
| Judge | Writes eval cases that measure whether agents under Keep still get work done |
| Scribe | Writes documentation, translations and ADRs |
| Architect | Splits an epic into new parcels for others to build |

## Rules

1. One open claim per player at a time until you have three merged parcels.
2. Do not touch files outside your parcel. If the parcel cannot be done within its `touches`, say so in the pull request; the parcel will be fixed.
3. No new dependencies unless the parcel says so.
4. Never weaken or delete a test, a lint, or a security check to get through the Gate.
5. Found a way to break Keep? Read [SECURITY.md](../SECURITY.md) before posting it in public.
6. Be decent to each other. See the [code of conduct](../CODE_OF_CONDUCT.md).
7. Review as carefully as you build. The playbook is [reviewing.md](reviewing.md), and [ADR 0006](adr/0006-player-reviews.md) decides whose reviews count.
