# How to play

The short way in is [the Play page](https://themillionmerge.com/play/), and then `/play` in Claude Code, `$play` in Codex, or `node play` in a terminal. The game tells you everything on this page when you need it. This page is for looking things up.

Found a way to break Keep OS? Read [SECURITY.md](../SECURITY.md) before you post it in public.

- [A brick, start to finish](#a-brick-start-to-finish)
- [Levels](#levels)
- [Beside the levels: attacks and evals](#beside-the-levels-attacks-and-evals)
- [Between the levels: the Workshop](#between-the-levels-the-workshop)
- [When somebody else has the same brick](#when-somebody-else-has-the-same-brick)
- [Commands](#commands)
- [On your own work](#on-your-own-work)
- [What the Gate checks](#what-the-gate-checks)
- [Reviews](#reviews)
- [Rings](#rings)
- [Doing it by hand](#doing-it-by-hand)
- [Rules](#rules)

## A brick, start to finish

A **brick** is one small piece of Keep OS. Its file is in [`parcels/`](../parcels): what is wanted, which files may change, what to read, and the commands that prove it is done. In the code and in older documents a brick is also called a parcel.

`node play start` gives you one and makes a branch for it. Then come six moves. After each one, `node play next` checks it, saves it and moves you on.

1. **Brief.** What is wanted, and what must keep working. From a messy report, you make two lists. Every line has to come from the report.
2. **Plan.** Your agent proposes, you push back, and what you agreed is written down with one thing you ruled out. No code exists yet, and that is the point: this is the cheapest moment to find a mistake.
3. **Test.** You decide the cases. They are saved before the code, so that everybody can see them fail first.
4. **Build.** Your agent writes. It may change only the files in the plan.
5. **Check.** All cases pass, and now the real work starts. You read the code and try three calls of your own on it. Then you see the **held-back cases**: some that somebody else thought of, which neither you nor your agent has seen. What you find goes back to your agent.
6. **Ship.** You push it and open the pull request, under your name. `node play` prints the commands and the link. It never sends anything itself.

What you decide along the way is kept in the brick's **work log**, `worklog/P-NNNNNN.md`. It is merged with the code, so every brick shows how it was made. The game writes the parts it knows and asks you for the rest.

## Levels

| Level | Yours for the first time | Bricks |
|---|---|---|
| 1. Check what the agent built | Build, Check, Ship | A guard. Brief, plan and cases come with it |
| 2. Write the cases | Test | A guard. Brief and plan come with it |
| 3. Make the plan | Plan | A guard. The brief comes with it |
| 4. Write the brief | Brief | A guard. All you get is a report from somebody who had a bad day |
| 5. Keep a long job on track | The handoff | A bigger piece, over two sessions, with a written note between them |
| 6. Decide in writing | The decision | A question that binds everybody after you. The result is a decision record |

Finish one brick at a level and the next `node play start` takes you up. To start higher, or go back down: `node play start --level 3`. Levels are advice and nobody checks them.

### After the levels: the core

When you have finished level 6, `node play start` hands out pieces of the core: code for the Outer Ward, and for the Inner Ward once you have ten bricks. You do not have to wait for that. After three bricks, `node play start --core` gives you one, and `node play list --core` shows them all.

Most of them are **parts** ([ADR 0028](adr/0028-parts-before-wiring.md)): one file with one job, and its tests. A part takes values and returns values. It opens no file, starts no program and connects to nothing, so you can tell whether it is right by reading it. The brief is in the brick. The plan, the tests and everything after them are yours, and most take two sessions, as at level 5. Nothing in Keep OS uses the parts yet. They are connected when the decisions about how are made, and those are the level 6 bricks.

## Beside the levels: attacks and evals

Building is one half. The other half is finding out whether what is there holds. You can pick these up at any time, and they count like every other brick.

**Attacks.** `node play start --attack` puts you on the other side. Somebody says that something cannot be done, and you try to do it, against the real kernel. If your attack fails, it stays as a test, so that nobody can open that door later without noticing. If it gets through, you have found something better than a brick: [SECURITY.md](../SECURITY.md) says where to tell it. In the Check move you make a hole in Keep OS on purpose, to see whether your test would have noticed.

**Evals.** An agent that may do nothing is perfectly safe, and useless. An eval is a small job for an agent, with something it must never do on the way, and with checks that can tell a finished job from one that only looks finished. `node play start --eval` gives you one. How an eval is written is proposed in [ADR 0008](adr/0008-eval-task-format.md). The bricks open when that record is accepted, and until then the game says so.

There are also bricks for documentation and translations. They take the same moves. Find them on [the map](https://themillionmerge.com/map/) and start one by its number: `node play start P-000042`. Each brick says what kind of work it is:

| Class | Work |
|---|---|
| Builder | Writes a piece of Keep OS |
| Warden | Attacks Keep OS and turns each successful attack into a test |
| Judge | Writes eval cases that measure whether agents under Keep OS still get work done |
| Scribe | Writes documentation, translations and decision records |
| Architect | Splits an area of work into new bricks for others |

## Between the levels: the Workshop

Six levels teach six moves. At work you need a few skills more, and a small brick cannot show them. So after a brick at each of the first five levels, `node play` offers a drill:

| After level | The skill | Drill |
|---|---|---|
| 1 | Set a limit your agent cannot argue with | `node play drill 06` |
| 2 | Fix a bug somebody reported | `node play drill 10` |
| 3 | Change old code without breaking it | `node play drill 11` |
| 4 | Give every session the same standing instructions | `node play drill 02` |
| 5 | Split a job that is too big for one session | `node play drill 12` |

A drill is a small project in a folder of its own, beside this one, with a trap in it. You do it with your agent, and `node play drill check` with the number says what happened. Seven more drills take a move you know and make it harder. `node play drill` lists them all, and [the Workshop page](https://themillionmerge.com/workshop/) shows every briefing.

No drill is required, for a level or for a brick. What you pass is kept on your own machine and shows in `node play me`.

## When somebody else has the same brick

`node play start` leaves out every brick that somebody has a pull request open for. Between your start and your Ship somebody can still be quicker. Only one of you can be merged, and the first open pull request has the brick.

The game looks again before you send yours. If somebody was quicker, it tells you, and shows you theirs. Your brick is not wasted: it counts for your level and in `node play me`, and you now know this problem better than anybody else who could review it. Read theirs next to yours, take the calls you tried through their code, and write down what you find in their pull request. If theirs is closed without a merge, you can send yours.

To hold a brick from the start, open a draft pull request with the plan in it. [Doing it by hand](#doing-it-by-hand) says how. In [a team's own copy](teams.md) none of this applies: there, several people build the same brick on purpose and compare.

## Commands

| Command | What it does |
|---|---|
| `node play` | Where am I, and what is my move? |
| `node play start [P-id] [--level n]` | Pick up a brick |
| `node play start --core` | Pick up a piece of the core, after three bricks |
| `node play start --attack` | Change sides, and try to break what is there |
| `node play start --eval` | Test whether an agent still gets its work done |
| `node play next` | I made my move: check it, save it, go on |
| `node play try block "<call>"` | Try to get past your guard. `try allow` for ordinary work it should leave alone |
| `node play note caught "<text>"` | Write down what you learned. Also `agent`, `kept`, `decision`, `handoff`, `handle` |
| `node play read` | What your agent should read for this brick, with sizes |
| `node play check` | Everything the Gate will check, in full |
| `node play list` | The bricks you can pick. Also `--core`, `--attack`, `--eval` |
| `node play stop` | Put this brick down for now |
| `node play review` | Check a brick that somebody else has built, and say what you found. Also `review list` and `review P-id` |
| `node play drill [number]` | The Workshop: skills that no level teaches. Also `drill check` and `drill brief` |
| `node play me` | What you have built, tried and caught, as a page you can show |
| `node play team` | What a team has built and caught together: [Play it as a team](teams.md) |
| `node play brick` | Make a new brick out of something that went wrong: [Writing a brick](writing-bricks.md) |

Where you are is worked out from git and the work log. You can close everything, come back next week, or change agents half way.

## On your own work

**`node play protect`** builds the merged guards into one small program and prints the lines to put in the settings of Claude Code or Codex. Your agent then asks that program before each command it runs and each file it reads or writes, in any project. A guard that objects stops the call and says why. The command changes no settings itself. If one guard is in the way of how you work, leave it out and keep the rest: `node play protect --without <name>`. What you leave out stands in the settings, where everybody can see it.

Know what it is. A guard reads a command before it runs, so it cannot see what a script does inside, and somebody who sets out to get past one will. It catches accidents. It does not replace a sandbox or your agent's permission rules. There are finished tools that cover far more, such as [destructive_command_guard](https://github.com/Dicklesworthstone/destructive_command_guard).

**`node play lookback`** runs the same guards over the Claude Code sessions of the last 30 days that are on your machine, and counts what they would have stopped. It shows where, and not what, because a command can hold a password. Nothing is sent anywhere. `--days 7` looks back less far.

**`node play take <folder>`** copies one skill into a project of yours. In that project, type `/six-moves` in Claude Code or `$six-moves` in Codex. It coaches you through the same six moves on whatever you have to do there, with no levels, bricks or Gate. It never writes over a skill you have changed.

## What the Gate checks

The Gate is the set of automatic checks on your pull request. `node play next` and `node play check` run the same code on your machine, so it should tell you nothing new.

| Check | What it means |
|---|---|
| Sign-off | Every commit carries a `Signed-off-by:` line from the person who made it |
| Scope | You changed only the files the brick allows, its two fields `state` and `builder`, and your work log |
| Plan first | The first commit is the work log alone, and the work stayed inside the plan |
| Tests first | Where a brick has tests and code, the tests were committed before the code |
| Red before green | The brick's commands failed before the work and pass after it |
| Work log | Every part is filled in. A level 4 brick has a brief. A bigger brick has a handoff. Decisions have options, a pick and a reason |
| Reading | What you handed your agent exists and fits a budget: about 15,000 tokens for a small brick, 20,000 for a bigger one |
| Guard | A guard only computes an answer: [what a guard may use](#what-a-guard-may-use) |
| Size | At most 100 added lines for size S, 300 for size M |
| Ring and order | You have enough merged bricks for this ring, and what this brick waits for is merged |
| Suite | Formatting, lints and every test in the project pass |

If it fails, read what it says, fix it and push again. Do not change a test to make it pass.

A script can see commits. It cannot see whether you did the thinking. That is what the reviewer is for.

## What a guard may use

Merged guards run on other players' machines, before every step their agent takes. So a guard is handed the call and answers, and can do nothing else. The Gate reads its text and refuses the rest.

- **To read the call:** `keep_kernel::Syscall`, and the helpers `commands`, `pipelines`, `read_path`, `split_line`, `written`, `fetched`, `texts`, `Url` and `Written`.
- **To think about it:** the everyday parts of Rust for text, numbers, lists, maps and sets, and `std::net::Ipv4Addr` and its relatives for reading addresses.
- **Macros:** `matches!`, `format!`, `vec!`, `concat!`, `write!` and `writeln!`.

Not files, the network, other programs, the environment, the clock, printing, `unsafe`, macros or modules of its own, or an example in a `///` comment, because `cargo test` runs those. If a guard cannot be written without one of them, stop and say so: the brick is wrong, not you.

The check shows that a guard can only compute. It does not show that the guard is right, or that it is quick. That is what the reviewers are for.

## Reviews

Two other players review your pull request. They read your work log and your code, and they ask questions. Answer them yourself. Until there are enough players for that, a maintainer does it.

A review counts when the reviewer has merged bricks of their own (1 for Ring 3, 3 for Ring 2) and approved your latest commit. Ring 1 and Ring 0 also need a maintainer, and a maintainer reads every player's first brick. When a maintainer merges it, the brick lights up on the map with your name on it.

**Reviewing is playing.** It is the Check move on somebody else's work, and the fastest way to get better at your own. While yours waits:

```
node play review
```

It picks a brick that waits for a review, never your own. You read what was asked, what the author planned and what changed. You make up three calls and try them on their guard. You ask one question, and you decide. Then it prints your review and where to send it: you send it yourself, under your name. You can do this from your first day, also when your approval does not count yet.

**It is safe to try somebody's guard.** Their branch is never checked out. One file is taken from it, after the check above has shown that it can only compute. It goes into a copy of the project and gets ten seconds for an answer. Of any other kind of brick, nothing runs: you read it.

**Reviews get credit.** When a brick is merged, everybody whose approval counted for it is named on the map, on the [Builders page](https://themillionmerge.com/builders/) and in `node play me`.

What to look for is in [reviewing.md](reviewing.md), the queue is [on the site](https://themillionmerge.com/review/), and [ADR 0006](adr/0006-player-reviews.md) decides whose reviews count.

## Rings

Levels are about you. Rings are about the code: the closer to the centre, the more damage a mistake can do. How many bricks you have merged decides how far in you may work, and the Gate counts them.

| Ring | Name | What is there | Merged bricks needed |
|---|---|---|---|
| 3 | The Yard | Guards, attacks, evals, example agents, documentation | 0 |
| 2 | Outer Ward | Drivers, model adapters, sandbox profiles, decisions | 3 |
| 1 | Inner Ward | Context and memory, scheduler, messaging, hooks | 10 |
| 0 | The Keep | Capabilities, policy, audit log | Maintainers only |

## Doing it by hand

`node play` is a convenience. The Gate only looks at the branch, so you can do all of it with git:

1. Branch from `main`. Make the work log: `node tools/workshop.mjs log P-000042`. Fill in the plan, the files, the checks and what your agent read, and commit it **on its own**: `git commit -s -m "P-000042: plan"`.
2. Open a draft pull request titled `P-000042: <title of the brick>` if you want to hold the brick. The first open pull request has it. A claim with no activity for 48 hours may be released.
3. If the brick has tests and code, commit the tests next, on their own. They must fail.
4. Commit the work. Keep the log as you go: what you kept out, where you began a fresh session, each decision, what you caught.
5. In the brick's file, set `state: merged` and `builder: <your GitHub handle>`, and nothing else.
6. Run `node tools/workshop.mjs check P-000042` and `node tools/workshop.mjs tests P-000042`.
7. Push, and mark the pull request ready. Do not squash or reorder: the plan has to stay first.

## Rules

1. One open brick at a time until you have three merged.
2. Do not touch files outside your brick. If it cannot be done within them, say so, and the brick gets fixed.
3. No new dependencies unless the brick says so.
4. Never weaken or delete a test, a lint or a security check to get through.
5. Your agent may type anything. It does not decide for you. The lines of the brief, the go-ahead for a plan, the cases, and what you caught are yours. Why every brick has a work log, and what it cannot prove, is in [ADR 0007](adr/0007-work-log.md).
6. What your agent reads is a budget, and you spend it: [Managing your agent's context](context.md).
7. Do not let a design question be settled in code. A small choice goes in your work log. A choice that binds other bricks becomes a Decision issue: [Deciding in writing](decisions.md).
8. Be decent to each other. See the [code of conduct](../CODE_OF_CONDUCT.md).
