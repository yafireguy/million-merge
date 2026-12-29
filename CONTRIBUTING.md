# Contributing

The way to contribute is to play: start your agent in this folder and type `/play` (Claude Code) or `$play` (Codex), or run `node play`. It takes you from picking a brick to an open pull request. The full rules are in [docs/playing.md](docs/playing.md).

## The short version

- Work is done in **bricks**, one file each in `parcels/`. Pick an open one. You cannot invent your own.
- Every brick takes six moves: Brief, Plan, Test, Build, Check, Ship. `node play` says which one you are on, and `node play next` checks and saves it.
- Before you push, `node play check` runs what the Gate will run.
- AI assistance is expected. You are the author, and you must be able to explain every line.
- Commits are signed off, which `node play` does for you and `git commit -s` does by hand. This certifies the [Developer Certificate of Origin](https://developercertificate.org/): you wrote the change or have the right to submit it under Apache-2.0.
- You can do all of it without `node play`: see [Doing it by hand](docs/playing.md#doing-it-by-hand).

## Things that are not bricks

- **A bug in Keep OS.** Open an issue, unless it is a security problem: then follow [SECURITY.md](SECURITY.md).
- **A defect in a brick** (unclear spec, wrong `touches`, broken `accept` command). Open an issue naming the brick.
- **A bad day with an agent.** [Tell what happened](https://github.com/yafireguy/million-merge/issues/new?template=bad-day.yml). It becomes a brick for somebody else. To write the brick yourself, see [Writing a brick](docs/writing-bricks.md).
- **An idea for new work.** Open an issue. Architects and maintainers turn accepted ideas into epics and bricks.
- **A design decision.** Propose an ADR. See [docs/adr](docs/adr/README.md) for when one is warranted.

Pull requests that are not tied to a brick need a maintainer and do not light a brick.

## Reviewing

Anyone may review, from the first day: `node play review` hands you a brick and takes you through it. Read the brick before the diff. Approve only what you would be willing to maintain.

Your approval counts toward the merge once you have merged bricks of your own: 1 for Ring 3, 3 for Ring 2. Two counting reviews make a brick in those rings ready to merge; Ring 1 and Ring 0 also need a maintainer. The rules and the reasons are in [ADR 0006](docs/adr/0006-player-reviews.md).

- **What to look for, and how to write the review:** [docs/reviewing.md](docs/reviewing.md).
- **What is waiting for a reviewer:** the [review queue](https://themillionmerge.com/review/).
- **Check a count yourself:** `node tools/reviews.mjs 42` prints which reviews of pull request 42 count, and why the others do not.
