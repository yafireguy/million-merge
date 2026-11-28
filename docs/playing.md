# How to play

This page takes you from zero to your first lit brick.

## Before you start

- A GitHub account.
- Git, and for kernel parcels the Rust toolchain ([rustup.rs](https://rustup.rs)). Docs and translation parcels need only Node 22.
- An AI coding agent of your choice. Any of them works. A free tier or a local model is enough for Ring 3 parcels. The Workshop and the tool guides are written for Claude Code and Codex first.
- Finish the Yard first. It takes about an hour and it is where the ideas behind every rule below are taught.
- Then take [the Workshop](https://themillionmerge.com/workshop/), or as much of it as you want: twelve drills that practise, on a small project with your own agent, the habits the steps below ask for. It is optional, and nothing below depends on it.

## 1. Pick a parcel

Open [the map](https://themillionmerge.com/) and look for open bricks, or browse [`parcels/`](../parcels) for files with `state: open`. Check that:

- its `ring` is one you may work in (see [Rings](#rings))
- nobody has an open pull request for it (search pull requests for the parcel id)
- it is not waiting for something. A parcel with an `after` list can be merged only once every parcel on that list is merged and every decision record on it is accepted

Read the whole parcel file. The `spec` is the definition of done. If it is unclear, that is a defect in the parcel: open an issue rather than guessing.

## 2. Plan it with your agent

This is the skill the game exists to teach. Fork the repository, create a branch, and start the parcel's **work log**:

```bash
cd tools && npm ci && cd ..
node tools/workshop.mjs log P-000042
```

That makes `worklog/P-000042.md`: the record of how you make this brick. It travels with your pull request and stays in the repository afterwards.

A parcel is a brief that can be tested, and it gives you the three things an agent needs:

- **What to do:** the `spec`.
- **What to read:** the files under `context`. Give your agent these and the files under `touches`. Resist loading the whole repository; a focused context produces better work.
- **How to know it is done:** the commands under `accept`.

A good first prompt looks like this:

> Read `parcels/P-000042.yaml`, then read every file it lists under `context` and `touches`. Explain your plan before changing anything. You may only change the files listed under `touches`. When you are done, the commands under `accept` must pass.

Read the plan it gives you and argue with it. Ask what it ruled out. Ask what would make the plan wrong. If the plan is wrong, the code will be too, and this is the cheapest moment to find out.

Then write the first three parts of the work log **in your own words**:

- **Plan:** what will be done and how, and what was ruled out.
- **Files:** every file that will be added or changed. All of them must be inside `touches`.
- **Checks:** how you will know it works.
- **Context, Read:** the files you handed the agent. Ask for the parcel's own list with sizes, and copy what you used:

  ```bash
  node tools/workshop.mjs context P-000042
  ```

  The list has a budget: about 15,000 tokens for a size S parcel and 20,000 for a size M. If you need more, say why on a line that starts `Over budget:`.

## 3. Claim it

Commit the work log **on its own, before any code**, and push:

```bash
git add worklog/P-000042.md
git commit -s -m "P-000042: plan"
```

Open a **draft pull request** whose title starts with the parcel id:

```
P-000042: Persist the audit log to a file
```

The first open pull request for a parcel holds the claim. The brick turns blue on the map. A claim with no activity for 48 hours may be released, so claim what you intend to do now.

The first commit of your branch is the plan and nothing else. The Gate checks this, so do not squash your branch later.

## 4. Do the work

Let the agent write, and keep the work log as you go. Do not fill it in from memory at the end.

- **Context:** under **Kept out**, what you held back from the agent and why. Under **Sessions**, where you ended one session and began a fresh one. A long session fills up with dead ends and the agent gets worse. When that happens, write a **Handoff** in the log, commit it, start a new session, and give it only the parcel and the log. A size M parcel of class builder must have a handoff, committed before the last of the work.
- **Decisions:** each choice that came up, as a question with its options, the one you picked, and why. Agents make choices without saying so; ask yours which ones it made. Write "None" if there were none. A choice bigger than your parcel is not yours to make here: stop and open a Decision issue.
- **What I caught:** what the agent got wrong, or tried and you stopped, and how you noticed.

If your parcel has both tests and code under `touches`, **commit the tests first, on their own**, straight after the plan. They must fail: a test that passes before the code exists proves nothing. Every parcel's `accept` commands must fail somewhere before the work and pass after it. See both ends at once:

```bash
node tools/workshop.mjs tests P-000042
```

If the work needs a file the plan did not name, change the plan first, then the code. The rest:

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

- Sign your commits: `git commit -s`. The Gate refuses a commit without a sign-off. To sign a branch you forgot to sign, in the same order: `git rebase --signoff main`.
- Read the diff yourself, line by line, before you ask anyone else to. You are the author.
- Check your branch the way the Gate will, before you push:

  ```bash
  node tools/workshop.mjs check P-000042
  ```

## 5. Pass the Gate

Mark the pull request ready for review. The brick turns amber. The Gate checks:

| Check | What it means |
|---|---|
| Sign-off | Every commit carries a `Signed-off-by:` line from the person who made it (`git commit -s`) |
| Scope | You changed only paths in `touches`, plus the two fields of your parcel file and your work log |
| Work log | The plan was committed first and alone, it stays inside `touches`, the work stays inside the plan, and every part of the log is filled in |
| Context | The reading list names real files and fits the budget, and a size M code parcel has a written handoff |
| Decisions | Each decision has its options, a pick and a reason |
| Tests first | Where a parcel has tests and code, the tests were committed before the code |
| Size | Added lines are within the parcel's size (S: 100, M: 300) |
| Ring | You have enough merged parcels for this ring |
| After | Everything the parcel lists under `after` is merged or accepted |
| Accept | The parcel's `accept` commands pass |
| Red before green | The same commands failed before the work was done |
| Suite | Formatting, lints and the full test suite pass |

If the Gate fails, read the log, fix it, and push again. Do not change tests to make them pass.

## 6. Get reviewed

Two other players review your pull request. They read your work log as well as your diff. Expect questions; answer them yourself. A review counts when the reviewer has merged parcels of their own (1 for Ring 3, 3 for Ring 2) and approved your latest commit, so a push after an approval sets it aside until they look again. Ring 1 and Ring 0 also need a maintainer, and a maintainer reads every player's first parcel. When the reviews are in and a maintainer merges, the brick lights up with your handle on it. Your merges are counted on the [builders page](https://themillionmerge.com/builders/), where every player has a page showing their rank, the rings they have unlocked and each brick they laid.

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
| Warden | Attacks Keep OS and turns each successful attack into a regression test |
| Judge | Writes eval cases that measure whether agents under Keep OS still get work done |
| Scribe | Writes documentation, translations and ADRs |
| Architect | Splits an epic into new parcels for others to build |

## Rules

1. One open claim per player at a time until you have three merged parcels.
2. Do not touch files outside your parcel. If the parcel cannot be done within its `touches`, say so in the pull request; the parcel will be fixed.
3. No new dependencies unless the parcel says so.
4. Never weaken or delete a test, a lint, or a security check to get through the Gate.
5. Found a way to break Keep OS? Read [SECURITY.md](../SECURITY.md) before posting it in public.
6. Be decent to each other. See the [code of conduct](../CODE_OF_CONDUCT.md).
7. Review as carefully as you build. The playbook is [reviewing.md](reviewing.md), and [ADR 0006](adr/0006-player-reviews.md) decides whose reviews count.
8. Every parcel carries a work log, and its plan is committed before any code. You write it; your agent does not. The reasons, and what the rule cannot prove, are in [ADR 0007](adr/0007-work-log.md). To practise the habits on a small project first, take [the Workshop](https://themillionmerge.com/workshop/) ([in the repository](../workshop/README.md)).
9. What your agent reads is a budget, and you spend it. Keep a reading list, hold things back, and start a fresh session from a written handoff when one goes stale. How: [Managing your agent's context](context.md).
10. Do not let a design question be settled in code. Small choices go in your work log. A choice that binds other parcels becomes a Decision issue, then a decision parcel, then a record in `docs/adr/`. How: [Deciding in writing](decisions.md).
