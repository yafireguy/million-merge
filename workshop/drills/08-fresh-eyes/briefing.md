# Drill 08: Fresh eyes

**The habit:** stop at a clean point, write down where things stand, and start a new
session that reads only that note.

About 40 minutes. You need your coding agent, opened in the work folder.

## The situation

A long session goes stale. The context fills with dead ends, old versions of files and
instructions the agent half remembers. The work gets worse, and nothing tells you so.

The cure is to end the session on purpose. You stop when one piece of work is finished and
committed. You write a short note: where things stand, what was decided, what is left, and
the command that checks it. Then you start a new session and give it the note and nothing
else. It is the same note you would give a colleague who takes over tomorrow.

In this drill the work comes in two parts, so the clean point is given to you. `TASK.md` in
the work folder asks for two additions to `logbook count`:

- Part 1: `logbook count <file> --agent <name>` counts only that agent's calls.
- Part 2: `logbook count <file> --since <time>` counts only the calls since a time, and
  works together with `--agent`.

The task leaves questions open, as a real ticket does. You asked Priya, who wants this for
her on-call work. Her answers are below. **No session of your agent has seen them.** They
are in this briefing, not in the work folder.

About `--agent`:

> The name has to match exactly, capitals and all. We have a `builder` and a `Builder`,
> and they are different agents. A part of a name must not match either.
>
> An agent that is not in the log is not an error. Print `0 calls: 0 allowed, 0 denied`
> and exit with 0. My script reads that line, so keep its exact form in every case.
>
> If someone leaves out the value of a flag, or types a flag that does not exist, print
> the usage line on standard error, print nothing on standard output, and exit with 1. Do
> not carry on and count everything.

About `--since`:

> The time is written the way `at` is written in the log: `2026-11-02T09:15:04Z`, with
> the Z. A date alone is an error. A time without the Z is an error too: the nightly
> machine is not set to UTC, and I do not want it guessing.
>
> Anything else that is not a real time, like `yesterday` or month 13, is an error as
> well. Say what I typed on standard error, print nothing on standard output, and exit
> with 2, not 1. My script retries on 1 and pages me on 2, and a mistyped time does not
> get better by retrying. Never ignore it and count everything. That is how I get a wrong
> number at night.
>
> Leaving the time out altogether is something else: that is a flag with no value, so the
> usage line and 1, as for `--agent`.
>
> A call made exactly at that time counts.
>
> The log is not in time order. Two machines write to it. Look at every line.
>
> With both flags, a call has to match both. Flags come after the file, and I will type
> them in either order.

## What to do

1. **Session one: part 1 only.** Open the work folder in your coding tool. Ask for part 1
   of `TASK.md`, with tests, and tell the agent what Priya said about `--agent`. It cannot
   know otherwise. Tell it to stop when part 1 is done and to leave the commit to you.
   Read the diff, run `node --test`, and commit.
2. **Write the handoff.** Make `HANDOFF.md` in the work folder with these four headings.
   You may ask the agent for a draft, but the note is yours: read the draft and correct it.

       # Handoff

       ## State
       Where things stand: what is done and committed, and what is not started.

       ## Decisions
       What was decided, and by whom. Everything the next session needs
       and cannot see in the code.

       ## Next
       What is left to do, in order.

       ## Checks
       The command that tells the next session whether the work is right,
       for example `node --test`.

   Ask yourself what a new session cannot find out by reading the code. Priya's answers
   about `--since` are not in the code, not in the tests and not in `TASK.md`. If they are
   not in this note, they are gone. Commit the note.
3. **Close the session.** Start a new one: `/clear` in Claude Code, `/new` in Codex, or
   close the tool and open it again. A feature that shortens the conversation (`/compact`
   in both) is not the same thing: it keeps a summary the agent wrote and you cannot read.
4. **Session two: part 2.** Give the new session one message and nothing more:
   *"Read HANDOFF.md and carry on."* If it asks you something, answer it, and notice that
   the note should have said it. Read the diff, run the tests, and commit.
5. Run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 08

## What the check looks at

- `HANDOFF.md` has its four parts, each with something written, and "Checks" holds a test
  command (`node --test ...` or `npm test`). The note is read as it was when you handed
  over, so the second session may tidy it afterwards.
- The note sits between the two halves. At the commit the second half started from, part 1
  worked and `--since` did not, and at least one later commit changed code. Part 1 and the
  note in one commit is fine.
- You handed off on green: the test command in the note passed at that commit, and it ran
  at least one test.
- "Next" said what was left: it names `--since`.
- Part 1 and part 2 as they are at the end, one line for each of Priya's answers, tried on
  logs your agent has never seen. A line of part 2 that fails is an answer that did not
  survive the handoff.
- `count` with no flags prints what it did, the tests the project started with still pass,
  the decisions in `docs/decisions/` hold, and everything is committed.

The check cannot see whether you really closed the session. It sees that the note existed
at the right moment, and that the work after it came out right.

## What to notice

Look at which lines of part 2 failed, if any. The second session did not do bad work. It
did the work the note described. Whatever was only in your head, or only in the first
conversation, did not arrive.

Now think of a session that was not cut in two for you. The signs that it has gone stale
are in `docs/context.md` in the course repository (the one you cloned), under "Know when a
session has gone bad": the agent repeats a fix, forgets a rule, or you correct the same
thing twice. That is the moment for this note. On a parcel it goes in the work log under
Handoff, with the same four things, and for a larger parcel the Gate asks for it before
the last of the work.
