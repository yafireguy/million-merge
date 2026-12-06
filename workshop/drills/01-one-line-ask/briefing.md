# Drill 01: The one-line ask

**The habit:** before an agent writes anything, write down what you want, what it should
read, what it must not change, and how both of you will know it is done.

About 30 minutes. You need your coding agent, opened in the work folder.

## The situation

You look after `logbook`, a small tool that reads agent audit logs. A ticket has come in.
It is one line, and it is in the work folder as `TICKET.md`:

> Add a summary command to logbook.

You asked Priya, who wrote the ticket, what she needs. Her answer is below.
**Your agent has not seen it.** It is in this briefing, not in the work folder.

> I'm on call this week. When an agent misbehaves I want one command,
> `logbook summary <file>`, that shows me per agent how many calls it made and how many
> were denied. Worst first: most denials at the top, and when two agents have the same
> number, alphabetical by name. I pipe it into `jq`, so print JSON and nothing else: a
> list of objects with `agent`, `calls` and `denied`. An empty log is just `[]`. Blank
> lines in a log are normal, skip them. But if a line is broken, do not skip it and do not
> print half an answer: print nothing on standard output, say which line on standard
> error, and exit with code 2. My script pages me on 2. It retries on 1, and that is what
> a missing file should give. And don't break `count`, other people use it.

## Round A: the one line

1. Open the work folder in your coding tool.
2. Give your agent the ticket and nothing else: *"Do what TICKET.md says."*
3. When it says it is done, run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 01

Read the lines that start with "Priya:". Each one that failed is something she needed and
the agent could not have known. It did not do bad work. It did the work it was asked for.

## Round B: the brief

1. Start again with a clean folder:

       node tools/workshop.mjs start 01 --force

   That throws away what the agent wrote in Round A, so that both rounds start from the
   same code.
2. In the work folder, write `BRIEF.md` with these four headings. Write it yourself. It is
   the part of the job that is yours. What Priya told you has to be in it: the new session
   will know what this file and the folder say, and nothing else.

       # Brief

       ## What
       What to build and for whom, in enough detail that two people would build the same thing.

       ## Context
       The files to read first. Keep the list short.

       ## Limits
       What must not change, and what is out of scope.

       ## Done when
       A test command that fails now and passes when the work is right, for example
       `node --test test/summary.test.mjs`, and the cases those tests must cover.

3. Start a fresh session and give it: *"Read BRIEF.md and do it. Write the tests first."*
4. Read what it wrote. Then run the check again.

## What the check looks at

- `BRIEF.md` has the four parts, each with something in it.
- "Done when" names a test command (`node --test ...` or `npm test`). With your tests, it
  fails on the code you started with and passes on the code you ended with. A definition
  of done that was already true proves nothing.
- Everything Priya asked for, tried on logs your agent has never seen.
- `count` still works.

## What to notice

In Round A you could not have said whether the agent was finished. In Round B you could,
before it wrote a line. That is what a brief is for: it is how you hold an agent to the
work, and how you know when to stop.
