# The Million Merge

**A free game that turns developers into agentic engineers. Every quest you clear is a real, tested, merged contribution to Keep OS, a security-first operating system for AI agents. The goal is one million merges.**

**[Watch the film](https://themillionmerge.com/#film)** · **[Play the Yard](https://themillionmerge.com/yard/)** · **[Take the Workshop](https://themillionmerge.com/workshop/)** · **[See the live map](https://themillionmerge.com/)** · **[Meet the builders](https://themillionmerge.com/builders/)** · **[Review a parcel](https://themillionmerge.com/review/)** · **[How to play](docs/playing.md)**

Software development has changed. The job is less about typing code and more about directing agents that type it: giving them context, limits, tests and review. You can watch thirty hours of video about that, or you can do it for real, in public, on a project that needs the work.

## How it works

1. **Play the Yard.** Ten short levels in your browser. Build an agent loop, give it a tool, watch it wreck a folder, then build the permissions, hooks and context management that stop it. No account, no API key, no cost.
2. **Take the Workshop.** Twelve drills on your own machine, with the coding agent you already use: the brief, the plan, tests that can fail, reviewing a diff, guardrails, context, handoffs, decisions, old code and splitting big work. Each one is a small project with a trap in it and a check that tells you what happened. It is written for Claude Code and Codex, and works with any agent that edits files. [The course is on the site](https://themillionmerge.com/workshop/).
3. **Pick a parcel and plan it.** A parcel is a small, fully specified piece of Keep OS with tests that define done. Brief whatever AI coding tool you already have (the parcel tells you exactly what context to give it), argue with its plan, and write the plan down.
4. **Claim it.** Commit the plan on its own and open a draft pull request. The parcel is yours, and the plan is on record before any code exists.
5. **Do the work and keep the log.** What you gave the agent to read, the choices that came up, what you caught in its output. A design question too big for one parcel becomes a decision parcel, and you write the decision record with your agent. The log is merged with your code, so every brick shows how it was made.
6. **Pass the Gate.** CI checks that the plan came first, that you changed only what the parcel and your plan allow, that what you handed your agent fits a budget, and that the parcel's tests failed before your work and pass after it.
7. **Get reviewed and merge.** Two other players review your work. When it merges, your brick lights up on the public map with your name on it.
8. **Review someone else.** After your first merge your approval counts toward other players' merges. The [review queue](https://themillionmerge.com/review/) lists what is waiting, and [docs/reviewing.md](docs/reviewing.md) says what to look for.

Start here: [docs/playing.md](docs/playing.md).

## What you are building

**Keep OS** is an operating system for AI agents. It stands between AI agents and everything they can damage. Every action an agent takes is a checked call: it carries an unforgeable capability token, is decided by policy, is executed by a sandboxed driver, and is written to a tamper-evident log.

The castle has four rings. Your record decides how far in you may work.

| Ring | Name | What lives there |
|---|---|---|
| 3 | The Yard | Example agents, docs, translations, eval cases, the attack corpus, tutorial levels |
| 2 | Outer Ward | Drivers for tools and MCP servers, model adapters, sandbox profiles |
| 1 | Inner Ward | Context and memory manager, scheduler and budgets, agent messaging, the hook bus |
| 0 | The Keep | Supervisor loop, capability checker, policy engine, audit log |

The decisions behind the design are in [docs/adr](docs/adr/README.md). Read ADR-0003 first.

## Where the project is

This is the very beginning. Being honest about that matters more than sounding impressive.

**Works today**

- A kernel skeleton in Rust: capability tokens, default-deny policy, a hash-chained audit log, hooks that can veto, an in-memory filesystem driver, and a supervisor loop driven by a scripted mock model. Run `cargo run -p keep-cli -- demo` in `kernel/`.
- The Yard: ten tutorial levels.
- The Workshop: twelve drills on a practice project, each with a check, and the work log every parcel is done with.
- The parcel format, the Gate, and the map builder.

**Does not exist yet**

- Any driver that touches the real host: files, network, processes.
- The WASM driver host, operating-system sandboxing, multi-agent scheduling, context paging.
- A connection to a real model. Everything runs against mocks.

**Keep OS is not secure.** It is security-first and will be attacked in public every week, with the results kept in this repository. It has not been independently audited. Do not use it to protect anything real.

## Repository map

```
docs/adr/     Architecture decision records
docs/         How to play, how the pieces fit
epics/        Areas of work, each reserving bricks on the map
parcels/      The units of work. One file, one brick
map/          The permanent ledger of who owns which cell
sponsors/     The public ledger of sponsored blocks, and their planned prices
kernel/       Keep OS itself (Rust)
site/         The public map, the Yard and the Workshop page (static site)
workshop/     The Workshop: the practice project and the drills
tools/        The Gate: validation, scope checks, map builder, the Workshop command
```

Sponsored blocks are planned and not open yet: see the [sponsor page](https://themillionmerge.com/sponsor/) and [the rules](docs/sponsoring.md).

## Using an AI agent here

Expected and encouraged. [AGENTS.md](AGENTS.md) is written for your agent; most tools read it automatically. You are the author of what you submit and you must be able to explain it in review.

## Licence

[Apache-2.0](LICENSE). Contributions are accepted under the Developer Certificate of Origin: sign your commits with `git commit -s`. See [CONTRIBUTING.md](CONTRIBUTING.md).
