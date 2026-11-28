# The Workshop

The Yard teaches how an agent works inside. The Workshop teaches how to work with one.

It has two parts. **On a real parcel**, you keep a work log and a check reads your branch
the way the Gate will. **In the warm-up drills**, you practise one habit at a time on a
small project where a trap has been planted for you. Both run on your own machine, with the
agent you already use, and both tell you in plain words what happened.

**Status:** the work log is built and required by the Gate (ADR 0007, proposed). The first
three drills are being play-tested.

## What you need

- Node 20 or newer, and git.
- A coding agent that can edit files in a folder. Any of them works.
- A clone of this repository. Everything runs from it.
- For the parcel commands only: the Gate's one dependency, installed once with
  `npm ci --prefix tools`. The drills need nothing installed.

## On a real parcel: the work log

Every parcel is done with a work log, `worklog/P-NNNNNN.md`. It is the record of how the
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

## Warm-up drills

From the root of this repository:

    node tools/workshop.mjs               # the drills, and which you have passed
    node tools/workshop.mjs start 01      # make a work folder and show the briefing
    node tools/workshop.mjs check 01      # read the work folder and say what happened
    node tools/workshop.mjs brief 01      # show the briefing again

`start` makes a **work folder**: a small project called `logbook`, as its own git
repository, with the drill's task in it. Open that folder in your coding tool and do the
drill there. `start 01 --force` throws the folder away and gives you a clean one, which is
how you repeat a drill.

Each drill is one habit, practised on a small project called `logbook`. They are optional.
They exist because a trap can only be planted in a project we control: a real parcel
cannot arrange for the easy plan to break a rule, or for the handed-down tests to be hollow.

Work folders go next to this repository, in `../million-merge-workshop/`. They are kept
outside it on purpose: coding tools read instruction files from the folders above the one
they work in, and a drill should not inherit this repository's `AGENTS.md`. Set
`WORKSHOP_HOME`, or pass `--dir`, to put them somewhere else.

## The drills

| Drill | Habit | You hand in |
|---|---|---|
| 01 The one-line ask | Write the brief before the agent writes anything | `BRIEF.md`: what, context, limits, done when |
| 03 Plan first | Agree a written plan before any code exists | `PLAN.md`, committed before the code, naming every file |
| 04 Tests that can fail | See the tests fail on wrong code before you trust them | Tests that catch wrong versions, then the fix |

Do them in order. Each takes about half an hour.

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
anywhere. It can be fooled: you can commit a plan after the fact. Nobody is keeping score.
The drills are practice for parcels, where the Gate and a reviewer check the same things
for real.

## How a drill is built

    workshop/project/            the practice project every drill starts from
    workshop/drills/NN-name/
      drill.mjs                  the check: reads a work folder, returns pass and fail lines
      briefing.md                what the player reads
      start/                     files laid over the project when the drill starts
      hidden/                    what the check uses and the work folder never contains
      solution/                  a reference solution, one folder per commit
    tools/workshop.mjs           the command
    tools/workshop/lib.mjs       helpers shared by every drill's check
    tools/workshop.test.mjs      every drill, run on work that should pass and work that should not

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

    node --test workshop.test.mjs worklog.test.mjs
