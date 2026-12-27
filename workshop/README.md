# Practice

The game is played on real bricks: `/play` in Claude Code, `$play` in Codex, `node play` in a
terminal. **Nothing here is needed for that.** Come here when you want to get better at one
move without a brick at stake.

There are twelve drills, about seven and a half hours in all. Each is one habit, on a small
project where a trap has been planted for you. You use the agent you already have, on your
own machine, and a check tells you in plain words what happened.

| To get better at | Take drills |
|---|---|
| Brief | 01 The one-line ask, 02 Where the truth lives |
| Plan | 03 Plan first, 12 Split the work |
| Test | 04 Tests that can fail, 10 Make it fail first, 11 Pin it, then move it |
| Build | 06 Build the fence, 07 The reading list |
| Check | 05 Green is not done |
| Long jobs (level 5) | 08 Fresh eyes |
| Decisions (level 6) | 09 Write the decision down |

The second half of this page is about the same steps on a real brick, done by hand and
without `node play`.

The course is also on the site, with every briefing to read before you start:
[themillionmerge.com/workshop](https://themillionmerge.com/workshop/).

**Status:** all twelve
drills are built and tested against their reference solutions. One player outside the
project has tried to start, and got lost between the two folders described below; the
start steps were rewritten for that. No drill has been finished by an outside player yet,
and most drills have not been run with a real coding agent, so expect rough edges
and [say what you hit](https://github.com/yafireguy/million-merge/issues).

## What you need

- Node 20 or newer, and git. `node --version` and `git --version` say what you have. How
  to install both, on macOS, Windows and Linux, is on
  [the site](https://themillionmerge.com/workshop/#start-title).
- A coding agent that can edit files in a folder. The course is written for Claude Code and
  Codex (see below). Any other agent works for the drills.
- A clone of this repository. Everything runs from it.
- For the parcel commands only: the Gate's one dependency, installed once with
  `npm ci --prefix tools`. The drills need nothing installed.

## On a real brick, by hand: the work log

`node play` does all of this for you. These are the commands behind it, for those who would
rather use git themselves.

Every brick is done with a work log, `worklog/P-NNNNNN.md`. It is the record of how the
brick was made, it is merged with your code, and the map links each brick to it.

    node tools/workshop.mjs context P-000042  # what the parcel hands your agent to read, sized
    node tools/workshop.mjs log P-000042      # make the empty work log
    node tools/workshop.mjs check P-000042    # check your branch the way the Gate will
    node tools/workshop.mjs tests P-000042    # the accept commands: red before the work, green after

| Part of the log | Habit | When you write it |
|---|---|---|
| Plan, Files, Checks | Agree a written plan before any code exists | First, and committed on its own |
| Context: Read | Give the agent what it needs and no more, inside a token budget | With the plan |
| Context: Kept out, Sessions, Handoff | Hold things back; start fresh from a written note when a session goes stale | As you work |
| Decisions | Make the choices yourself, in writing: options, pick, reason | As you work |
| What I caught | Read your own diff | As you work |

The check reads commits, not your working files, so commit before you run it. Run part-way
through, it fails on what is still to do; read each line as "what is left". It compares your
branch with `origin/main` or `main`, whichever is nearer; `--base <branch>` picks another.

What it checks, and what the Gate checks with the same code:

- the first commit of your branch is the work log alone, with Plan, Files, Checks and the
  reading list filled in;
- every file the plan names is inside the parcel's `touches`;
- every file you changed is in the plan (change the plan first if the work needs another);
- the reading list names real files and fits the budget: about 15,000 tokens for a size S
  parcel, 20,000 for a size M, or a line starting `Over budget:` that says why;
- a size M parcel of class builder has a handoff, committed before the last of the work;
- each decision has at least two options, a pick and a reason;
- where a parcel has tests and code, the tests were committed first, alone;
- by the end, every part of the log is filled in;
- scope, size, and the two fields of the parcel file.

`tests` runs the parcel's `accept` commands twice, each in a throwaway copy of a commit, and
leaves your working files alone. They must fail before the work (at the tests commit, the plan
commit or the first commit of the work) and pass at your last commit.

It cannot tell whether the log is true. Your reviewers will ask.

Two guides go with the log: [Managing your agent's context](../docs/context.md) and
[Deciding in writing](../docs/decisions.md). A decision bigger than your parcel becomes a
decision parcel, and its result is a decision record in `docs/adr/`.

## The drills

From the root of this repository:

    node tools/workshop.mjs               # the drills, and which you have passed
    node tools/workshop.mjs start 01      # make a work folder and show the briefing
    node tools/workshop.mjs check 01      # read the work folder and say what happened
    node tools/workshop.mjs brief 01      # show the briefing again

`start` makes a **work folder**: a small project called `logbook`, as its own git
repository, with the drill's task in it. Open that folder in your coding tool and do the
drill there. `start 01 --force` throws the folder away and gives you a clean one, which is
how you repeat a drill.

So there are two folders, and it helps to keep a terminal in each:

    million-merge/                the repository. The workshop commands are here.
    million-merge-workshop/01/    the work folder for drill 01. Your agent works here.

`start` ends by printing the `cd` line for the work folder and a `check` line with full
paths, which works from any folder. Inside a work folder, `check` alone checks that folder:

    node /full/path/to/million-merge/tools/workshop.mjs check

Clone the repository once. A clone made inside another clone puts the work folder under
the outer clone's `AGENTS.md`, and your agent will read it; `start` warns when that is so.

Each drill is one habit, practised on a small project called `logbook`. They are optional:
no parcel asks whether you did them. They exist because a trap can only be planted in a
project we control. A real parcel cannot arrange for the easy plan to break a rule, for the
handed-down tests to be hollow, or for a log file to carry instructions meant for your agent.

Six drills (02, 03, 07, 10, 11 and 12) come with a **first attempt**: the task done once
already, in the way it most often goes wrong. It is a branch in the work folder, or a note,
and you examine it before you do the work yourself. The briefing gives the git lines to
paste. These attempts were written for the course. None of them is the record of a real
agent's session. Your own work goes on `main`, and `check` measures nothing while the
work folder still stands on a first attempt: it says so and how to get back.

Work folders go next to this repository, in `../million-merge-workshop/`. They are kept
outside it on purpose: coding tools read instruction files from the folders above the one
they work in, and a drill should not inherit this repository's `AGENTS.md`. Set
`WORKSHOP_HOME`, or pass `--dir`, to put them somewhere else.

## The course

Twelve drills in five parts, about seven and a half hours in all. Do them in order: later
drills lean on habits from earlier ones.

**Part 1: Say what you want.** An agent does the work it was asked for. These two drills are about asking: once for the task in hand, and once for every task after it.

| Drill | Habit | You hand in | Time |
|---|---|---|---|
| 01 The one-line ask | Write the brief before the agent writes anything | `BRIEF.md`: what, context, limits, done when | 30 min |
| 02 Where the truth lives | Give your agent standing instructions that point at the truth | `AGENTS.md`: short, with the test command, where the truth is and what is off limits | 35 min |

**Part 2: Agree, then prove.** A plan you can read in two minutes, and tests that would notice if the work were wrong.

| Drill | Habit | You hand in | Time |
|---|---|---|---|
| 03 Plan first | Agree a written plan before any code exists | `PLAN.md`, committed before the code, naming every file | 35 min |
| 04 Tests that can fail | See the tests fail on wrong code before you trust them | Tests that catch wrong versions, then the fix | 30 min |

**Part 3: Check and contain.** A green tick is a claim. A prompt is a request. Read the work yourself, and put the limits where the agent cannot argue with them.

| Drill | Habit | You hand in | Time |
|---|---|---|---|
| 05 Green is not done | Read the diff before you believe the report | `REVIEW.md`: each finding with its file and line, and a verdict | 30 min |
| 06 Build the fence | Put the limit in the tool, not in the prompt | `GUARDRAILS.md`: the rule, where it lives, and what happened when you tested it | 40 min |

**Part 4: Context and decisions.** What the agent reads, when to start a clean session, and which choices are yours to make in writing.

| Drill | Habit | You hand in | Time |
|---|---|---|---|
| 07 The reading list | Hand your agent what it needs and no more | `CONTEXT.md`: what to read, what to keep out and why, inside a token budget | 35 min |
| 08 Fresh eyes | End the session, hand off in writing, start clean | `HANDOFF.md`, committed between the two halves: state, decisions, next, checks | 40 min |
| 09 Write the decision down | Make the hard choice yourself, in writing, before the code | A decision record with the options and your choice, then code that matches it | 35 min |

**Part 5: Old code and big work.** Bugs in code you did not write, changes that must not change anything, and work too big for one session.

| Drill | Habit | You hand in | Time |
|---|---|---|---|
| 10 Make it fail first | Reproduce the bug in a test before anyone fixes it | A failing test and `DIAGNOSIS.md` naming the cause, then the fix | 40 min |
| 11 Pin it, then move it | Pin down what old code does before an agent reshapes it | Tests that pin the old behaviour, committed green, then the change | 45 min |
| 12 Split the work | Cut big work into pieces that cannot collide | Parcel notes with separate files, one branch each, merged | 65 min |

`node tools/workshop.mjs` lists them the same way and marks the ones you have passed.

## What the check sees, and what it does not

The check cannot watch you work. It reads what the work left behind:

- the notes a drill asks for, such as a brief or a plan, and whether each part is filled in;
- the git history of the work folder: what was committed, and in what order;
- the result, tried against cases the agent was never shown.

Those cases live in this repository, under `workshop/drills/`, and not in the work folder,
so your agent is not handed the answers. You can read them. That only spoils the drill for
you.

The check runs on your machine. It starts Node's test runner and the `logbook` command in
throwaway copies of your work folder. It changes nothing in the folder and sends nothing
anywhere. One drill, 06, also reads the one settings file you name in your own note, to see
that your rule is written there, and prints nothing from it.

It can be fooled: you can commit a plan after the fact. Nobody is keeping score. The drills
are practice for parcels, where the Gate and a reviewer check the same things for real.

## Claude Code and Codex

The course is written for two tools: Claude Code and Codex. A drill's briefing and its check
do not depend on either, so any agent that edits files will do. What is written for the two
is everything that shows *how*:

- **Notes for each drill.** `claude-code.md` and `codex.md`, beside the drill's briefing:
  the same drill, step by step, as one player did it with that tool. `start` and `brief`
  say where they are, and the site shows them under the briefing. They are written by
  players who passed the drill with that tool, one parcel each, and never copied into a
  work folder.
- **Guides.** `docs/agents/claude-code/` and `docs/agents/codex/`: one page per habit
  (instruction files, permissions, planning, context, sessions, sub-agents, hooks, skills,
  MCP, unattended runs, review, worktrees, settings, undo, usage), with the same headings
  for both tools so the two can be read side by side.
- **Whatever comes next.** A new drill is designed first, in `workshop/proposals/`, and the
  design says how the habit is done in Claude Code and in Codex. A new Yard level names,
  in its debrief, where the player meets the idea in each.

None of the notes or guides is written yet. Each is an open parcel on
[the map](https://themillionmerge.com/), in the epics "The Workshop: drills and tool notes"
and "Claude Code and Codex guides". Guides to other tools are welcome too, and have parcels
of their own.

Tool notes have a fixed shape, which the page builder checks: a title, then exactly
`## Before you start`, `## Step by step` and `## Where it went wrong`.

## How a drill is built

    workshop/project/            the practice project every drill starts from
    workshop/drills/NN-name/
      drill.mjs                  the check: reads a work folder, returns pass and fail lines
      briefing.md                what the player reads
      claude-code.md, codex.md   the drill step by step with each tool, where a player has written it
      start/                     files laid over the project when the drill starts
      attempts/NAME/             a first attempt: files laid over the start, committed on a branch called NAME
      hidden/                    what the check uses and the work folder never contains
      solution/                  a reference solution, one folder per commit
    tools/workshop.mjs           the command
    workshop/proposals/          designs for drills that are not built yet
    tools/workshop/course.mjs    the parts of the course, the order of the drills, and the two tools
    tools/workshop/lib.mjs       helpers shared by every drill's check
    tools/workshop.test.mjs      every drill, run on work that should pass and work that should not
    tools/workshop/drill-NN.test.mjs   one drill's own cases: each way of getting it wrong
    tools/workshop/attempts.test.mjs   the first-attempt branches, and a check run while standing on one
    tools/build-workshop.mjs     builds the site's Workshop page from the drills

A `drill.mjs` may also carry `history` (the start is two commits: the project as it was,
then a change to review), `prepare` (files too big to keep in the repository are made when
the drill starts), `solve` (a reference solution that needs branches) and `attempts` (the
commit message for each first-attempt branch). A check reads a first attempt from
`attempts/` in this repository, never from the work folder. The briefings use
a small part of Markdown, which the site shows as written: headings, paragraphs, quotes,
lists, indented code, bold, italic and code spans.

The parcel commands are built from:

    tools/lib/worklog.mjs        the work log's rules, shared with the Gate
    tools/workshop/parcel.mjs    the log and check commands for a parcel
    tools/worklog.test.mjs       the rules, and real branches run through the Gate and the local check

Three rules for a drill:

1. It checks what was left behind, never that an agent made a mistake. Agents differ and
   get better. Where a drill needs something to go wrong, the drill plants it.
2. Every failed check says what happened in the player's run, in plain words.
3. Its reference solution passes and its untouched start fails, and the tests prove both.

Run the Workshop's tests from `tools/`:

    node --test workshop.test.mjs worklog.test.mjs build-workshop.test.mjs workshop/

To see the site's page as you change a briefing, build its data and serve `site/`:

    node tools/build-workshop.mjs
