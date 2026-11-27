# Instructions for AI coding agents

You are helping a player complete one parcel of The Million Merge. A parcel is a small, specified unit of work with tests. Follow these rules exactly; the CI ("the Gate") enforces most of them.

## Before you change anything

1. Read the parcel file the player names: `parcels/P-NNNNNN.yaml`.
2. Read every file listed under `context`, then every file listed under `touches`. Do not read the rest of the repository unless one of those files requires it.
3. Tell the player your plan and wait for their go-ahead.

## Hard rules

- Change **only** the paths listed under `touches`. If the work cannot be done within them, stop and tell the player. Do not widen the scope yourself.
- In the parcel file itself, change only `state` (to `merged`) and `builder` (to the player's GitHub handle). Nothing else in `parcels/`, `epics/` or `map/`.
- Do not add dependencies unless the parcel's spec says to.
- Never delete, skip, loosen or rewrite an existing test, lint rule or CI check to make something pass. If a test looks wrong, stop and tell the player.
- Never add `unsafe` code. Kernel crates forbid it.
- Do not edit `.github/`, `tools/`, `MAINTAINERS`, `LICENSE` or `docs/adr/` unless the parcel lists them under `touches`.
- Stay within the size limit: S is at most 100 added lines, M at most 300.

## Security rules that come from the ADRs

These hold everywhere in `kernel/`. A change that breaks one will be rejected even if tests pass.

- Every action goes through `Kernel::syscall`. Do not add another path to a driver.
- Default deny. Never make a missing rule mean "allow".
- Hooks may veto. They may never turn a denial into an allow.
- Capabilities are a floor. The kernel checks them before the policy runs; a policy may narrow or ask, never widen.
- Paths are rejected, not normalised: relative paths and any `.` or `..` component are denied.
- Never write file contents, secrets or tokens into the audit log.
- Tokens are issued only by the kernel. Do not add a public constructor, `Clone`, or serialisation for them.

## Rust conventions

- Stable Rust, edition 2021. Public items have doc comments that explain why, not what.
- Errors are typed (`thiserror`); no `unwrap` or `expect` outside tests.
- Before you finish, all of these pass from `kernel/`:

  ```
  cargo fmt --all --check
  cargo clippy --workspace --all-targets -- -D warnings
  cargo test --workspace
  ```

## Finishing

1. Run every command under the parcel's `accept`, and the full checks above.
2. Summarise for the player what you changed and why, file by file, and point out anything you were unsure about. They must be able to explain this work in review.
3. Commits are signed off by the player (`git commit -s`). The pull request title is `P-NNNNNN: <parcel title>`.
