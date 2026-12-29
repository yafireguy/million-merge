# 0027. Guards also run in front of the agents people use today, and teams may play in a private copy

- Status: Proposed
- Date: 2026-12-27

## Context

Keep OS will not run anybody's agent for a long time. Until then, what players build is of use to nobody outside this project, and a company that trains its engineers here has nothing to show for it but the training.

Two things make more possible. A guard is a function from one call to an optional objection (ADR 0026), and Claude Code and Codex both let a program refuse a tool call before it runs. And several people from one company cannot play together: the first open pull request holds a brick, everything they write is public, and `node play` sends work to the public repository.

## Decision

**One program, `keep-hook`, carries the merged guards to other agents.** It reads a tool call as JSON, turns it into the same `Syscall` a guard sees in the kernel, and asks every guard. It answers with a refusal and the guard's reason, or with nothing. It never allows anything: no answer means that the agent's own permission rules decide. This is the hook rule of ADR 0003, applied outside the kernel.

**A call it cannot read is refused.** So is one on which a guard crashes. A shell line that a guard cannot take apart is still shown to it as text.

**A guard can only compute.** Guards are written by strangers and run on players' machines, before every call. So a guard is handed the call and answers, and has no way to do anything else. The Gate reads the text of every guard in a pull request and refuses what is not on a short list: the call and its helpers, everyday parts of the standard library, and six macros. No files, network, programs, environment, `unsafe`, macros of its own, or examples in comments, which `cargo test` would run. It is a list of what is allowed and not of what is forbidden, because nobody can list every way out. The text is read and never run, by code from the main branch (`tools/lib/guard-code.mjs`).

**It is switched on by hand.** `node play protect` builds the program and prints the settings. It writes no settings file, because those files decide what an agent may do.

**One guard can be left out.** `--without <name>` is part of the command in the settings file, so it is a person's choice and can be seen. In a trial over one person's past sessions, about half of everything the drafted guards objected to was a push to main, which is normal for somebody who works alone. A person who cannot leave out one guard leaves out all of them.

**It is described as what it is.** Text about it says that it catches accidents, that a script can hide from it, that it replaces neither a sandbox nor permission rules, and that finished tools cover more. We do not call a machine that runs it secure.

**`node play lookback` stays on the machine.** It reads session files, prints counts and places, and never prints a command.

**A team may play in its own copy.** A file `team.json` in a copy of the repository names where its bricks go. There, several people may build the same brick, on branches that carry their name. The Gate is the same. The file must never be merged here.

**A team can make bricks of its own.** `node play brick` turns a draft with a story, cases and a solution into a brick, after it has built the solution and held it to everything a player is held to. The solution never enters the repository. A team's bricks are numbered from `P-900001` and have no cell on the map, so taking in new bricks from here never clashes with them. The validator refuses such numbers in the public project. In the public project the same command is for maintainers and architects, and everybody else can report a bad day in an issue.

**What a lead sees comes from the work logs and nothing else.** No timing, no telemetry and no score. Everybody on the team can read the same thing.

## Consequences

- A guard is of use on the day it is merged. That gives a player a reason to finish it, and a reviewer a reason to look twice.
- A guard that needs something outside the list needs a change to the list, which a maintainer reads. None of the guards written so far does.
- The check says nothing about whether a guard is right, or whether it ends. A guard that never answers holds up the agent. Reviewers try guards with a time limit for that reason.
- A guard that is too strict now gets in the way of real work. Briefs need cases for what must be let through, and a new guard should be tried on real sessions before it is merged. A first trial over this project's own sessions found three briefs or readings that were too broad.
- `keep-hook` depends on the settings and the JSON of two products that change. When a field changes, the program may see less than it should. The tests use recorded calls, so somebody has to try it in both agents from time to time.
- Reading a shell line is guesswork at the edges. Here-documents, redirections and `tee` are handled. Variables, aliases and scripts are not.
- New bricks no longer depend on one person's private scripts. How good they are still depends on the writer, and [Writing a brick](../writing-bricks.md) says what to look for.
- Work done in a team's copy does not light a brick here. Its author can send it to the public project as an ordinary pull request.
- The tables and pages for a team could be misused to rank people. The guide for teams says why not to. Nothing in the program can prevent it.

## Alternatives considered

- **Write rules for an existing guard tool.** Would cover more on the first day. The player would then write patterns in somebody else's format, and Keep OS would gain nothing.
- **Leave the guards inside Keep OS.** Less to maintain, and nobody has a use for them until there are drivers for a real machine.
- **Have the command write the settings itself.** One step less for the player, and a program from the internet that changes what an agent may do is exactly what several of the guards object to.
- **Let the program say yes as well, to save people from questions.** Then a mistake by a beginner could open a door. Refused.
- **A hosted service for teams.** Accounts, a server, private work logs in our hands, and something to break. A copy of a repository does what is needed.
