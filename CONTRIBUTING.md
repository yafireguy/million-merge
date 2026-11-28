# Contributing

The way to contribute is to play. [docs/playing.md](docs/playing.md) walks you through claiming a parcel, passing the Gate and getting merged.

## The short version

- Work is done in **parcels** (`parcels/*.yaml`). Pick an open one; you cannot invent your own.
- Plan it with your agent, and write the plan in the parcel's work log: `node tools/workshop.mjs log P-NNNNNN`.
- Claim it: commit the work log on its own, before any code, and open a draft pull request titled `P-NNNNNN: <title>`.
- Change only the paths the parcel lists under `touches`. If the parcel has tests and code, commit the tests first. Keep the work log as you go: what you gave the agent to read ([Managing your agent's context](docs/context.md)), the choices that came up ([Deciding in writing](docs/decisions.md)), what you caught. Why every parcel has one is in [ADR 0007](docs/adr/0007-work-log.md).
- Before you push, run `node tools/workshop.mjs check P-NNNNNN` and `node tools/workshop.mjs tests P-NNNNNN`. They run the Gate's branch checks on your machine.
- Sign your commits: `git commit -s`. This certifies the [Developer Certificate of Origin](https://developercertificate.org/): you wrote the change or have the right to submit it under Apache-2.0. The Gate checks every commit of a pull request for it.
- AI assistance is expected. You are the author and must be able to explain every line.

## Things that are not parcels

- **A bug in Keep OS.** Open an issue, unless it is a security problem: then follow [SECURITY.md](SECURITY.md).
- **A defect in a parcel** (unclear spec, wrong `touches`, broken `accept` command). Open an issue naming the parcel.
- **An idea for new work.** Open an issue. Architects and maintainers turn accepted ideas into epics and parcels.
- **A design decision.** Propose an ADR. See [docs/adr](docs/adr/README.md) for when one is warranted.

Pull requests that are not tied to a parcel need a maintainer and do not light a brick.

## Reviewing

Anyone may review. Read the parcel before the diff. Approve only what you would be willing to maintain.

Your approval counts toward the merge once you have merged parcels of your own: 1 for Ring 3, 3 for Ring 2. Two counting reviews make a parcel in those rings ready to merge; Ring 1 and Ring 0 also need a maintainer. The rules and the reasons are in [ADR 0006](docs/adr/0006-player-reviews.md).

- **What to look for, and how to write the review:** [docs/reviewing.md](docs/reviewing.md).
- **What is waiting for a reviewer:** the [review queue](https://themillionmerge.com/review/).
- **Check a count yourself:** `node tools/reviews.mjs 42` prints which reviews of pull request 42 count, and why the others do not.
