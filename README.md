# The Million Merge

**Learn to direct coding agents by building a real operating system.**

You steer the agent. It writes the code. One small piece at a time, in six moves, from brief to merge. That is the training. What you merge is **Keep OS**, a security-first operating system that stands between AI agents and the damage they can do.

**[Play your first brick in the browser](https://themillionmerge.com/)**: about three minutes, nothing to install. Two more follow it, if you want them: [write the cases](https://themillionmerge.com/#write-the-cases) and [write the brief](https://themillionmerge.com/#write-the-brief).

## Play

You need git, Node 20 or newer, Rust, and a coding agent such as Claude Code or Codex. [The Play page](https://themillionmerge.com/play/) shows how to install each one.

```bash
git clone https://github.com/yafireguy/million-merge
cd million-merge
```

Then start your agent in that folder and type:

| Your agent | Type |
|---|---|
| Claude Code | `/play` |
| Codex | `$play` |
| Another one, or none yet | `node play` in a terminal |

The game gives you a brick, tells you which move is yours, and checks it. Whenever you are lost, type the same thing again.

## Six moves

Every piece of Keep OS is a **brick**, and every brick takes the same six moves. They are what good work with an agent looks like anywhere.

| Move | You | Your agent |
|---|---|---|
| 1. Brief | Say what is wanted, and what must keep working | Says what it would still have to guess |
| 2. Plan | Push back until the plan is right | Proposes, and changes no files |
| 3. Test | Decide the cases: what is stopped, what is let through | Types them |
| 4. Build | Hold it to the plan | Writes the code |
| 5. Check | Read the code, and try to get past it | Fixes what you find |
| 6. Ship | Send it under your name, and answer the reviewer | Stays out of it |

## Six levels

On your first brick most of the moves come done, and you learn the one that matters most: checking what an agent hands you. Each level gives you one more.

| Level | You learn to | Brief | Plan | Test | Build | Check | Ship |
|---|---|---|---|---|---|---|---|
| 1 | Check what the agent built | | | | you | you | you |
| 2 | Write the cases | | | you | you | you | you |
| 3 | Make the plan | | you | you | you | you | you |
| 4 | Write the brief | you | you | you | you | you | you |

At **level 5** you keep a longer job on track over two sessions. At **level 6** you settle a question that binds everybody after you, in a written decision and not in code.

**After the levels** you build the core: pieces of Keep OS itself, such as reading what a tool server sends, deciding what a driver may do, or keeping agents from waiting for each other for ever. It opens after three merged bricks, and its inner part after ten.

**Or change sides.** `node play start --attack` gives you a promise that Keep OS makes, and you try to break it. An attack that fails stays in the project as a test. An attack that works is worth even more.

**Or check somebody else's brick.** `node play review` hands you one that waits. You try to get past it, ask one question and decide. You can do this from your first day, and whoever helped to get a brick right is named on it.

The first four levels build **guards**: small rules that each stop an agent doing one dangerous thing, such as wiping a home folder, leaking a key, or pushing over a teammate's work. A guard can only say no, so a beginner's mistake cannot open a door.

The full rules are in [docs/playing.md](docs/playing.md).

## Use it on your own work

What is learned and built here is meant to leave this project. In its folder, type:

| Command | What you get |
|---|---|
| `node play protect` | The merged guards in front of Claude Code or Codex, in any project of yours |
| `node play lookback` | What the guards would have stopped in your past Claude Code sessions. Nothing leaves your machine |
| `node play take ../my-project` | The six moves as a skill for your agent, in a project of your own |
| `node play me` | One page with what you built, tried and caught, made from your work logs |

## Play it as a team

It is made for engineers who learn this together, too. People play in the open, or in a private copy where nothing leaves your company and several people can build the same brick. There is a plan for a first session of ninety minutes and one for four weeks: [docs/teams.md](docs/teams.md). It is free. No company has done it yet, so if yours is the first, tell us what broke.

## Had a bad day with an agent?

[Tell us what happened](https://github.com/yafireguy/million-merge/issues/new?template=bad-day.yml), and somebody else learns from it while building the guard that stops it. That is where new bricks come from. If you want to write the brick yourself: [docs/writing-bricks.md](docs/writing-bricks.md).

## What you are building

Agents read our files, run our commands and use our accounts. **Keep OS** is the layer in between. An agent can only ask. Every request is checked against what it was given, then against the guards, then against policy, and every answer goes into a log that shows when somebody has changed it.

**Works today:** a kernel in Rust with capability tokens, default-deny policy, hooks that can veto, a hash-chained audit log, and a supervisor loop driven by a scripted model. Guards run in it. Try `cargo run -p keep-cli -- demo` in `kernel/`.

**Does not exist yet:** any driver that touches the real host, the WASM driver host, operating-system sandboxing, scheduling of several agents, and a connection to a real model. Everything runs against stand-ins.

**Keep OS is not secure.** It is security-first, and that is a direction, not a result. It has not been independently audited. Do not use it to protect anything real.

[docs/architecture.md](docs/architecture.md) shows how the pieces fit, and [docs/adr](docs/adr/README.md) holds the decisions behind them.

## Around the site

- [The map](https://themillionmerge.com/map/): every brick, open or merged, on the way to a million
- [Builders](https://themillionmerge.com/builders/): who has built what
- [Review queue](https://themillionmerge.com/review/): bricks waiting for a second pair of eyes. `node play review` hands you one and takes you through it. How to review: [docs/reviewing.md](docs/reviewing.md)
- [The Workshop](https://themillionmerge.com/workshop/): twelve drills, five of them for skills that no level teaches. The game offers those after a level: `node play drill`
- [Inside an agent](https://themillionmerge.com/yard/): build a small agent in the browser and see how one works. Also optional

## What is in this repository

```
play.js       The game: node play
parcels/      The bricks. One file each
worklog/      How each brick was made, one file each
kernel/       Keep OS itself (Rust). Guards are in kernel/crates/keep-guards
take-home/    The skill that node play take copies into your own project
epics/, map/  Areas of work, and who owns which cell of the map
docs/         The rules, how the pieces fit, the decision records
site/         The website
workshop/     The drills behind node play drill
tools/        The checks, the map builder and the code behind node play
sponsors/     The public ledger of sponsored blocks
```

Sponsored blocks are planned and not open yet: see the [sponsor page](https://themillionmerge.com/sponsor/) and [the rules](docs/sponsoring.md).

## Licence

[Apache-2.0](LICENSE). Contributions are accepted under the Developer Certificate of Origin, which `node play` signs for you with `git commit -s`. See [CONTRIBUTING.md](CONTRIBUTING.md).
