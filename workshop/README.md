# The Workshop

Drills in a small project of their own, with the agent you already use. Each has a trap in it,
and a check that tells you in plain words what happened.

The levels of the game teach six moves, on real bricks. At work you need a few skills more, and
five drills are for those. `node play` offers each one after its level:

| After level | The skill | Drill |
|---|---|---|
| 1 | Set a limit your agent cannot argue with | 06 Build the fence, 40 min |
| 2 | Fix a bug somebody reported | 10 Make it fail first, 40 min |
| 3 | Change old code without breaking it | 11 Pin it, then move it, 45 min |
| 4 | Give every session the same standing instructions | 02 Where the truth lives, 35 min |
| 5 | Split a job that is too big for one session | 12 Split the work, 65 min |

The other seven take a move you know from a level and make it harder:

| Level | Drill |
|---|---|
| 1 Check what the agent built | 05 Green is not done, 30 min |
| 2 Write the cases | 04 Tests that can fail, 30 min |
| 3 Make the plan | 03 Plan first, 35 min |
| 4 Write the brief | 01 The one-line ask, 30 min |
| 5 Keep a long job on track | 08 Fresh eyes, 40 min, and 07 The reading list, 35 min |
| 6 Decide in writing | 09 Write the decision down, 35 min |

A drill's number is its name and says nothing about the order. No drill is required, for a level
or for a brick. Every briefing is also on
[themillionmerge.com/workshop](https://themillionmerge.com/workshop/).

**Status:** all twelve drills are built and tested against worked solutions. One player outside
the project has tried to start, and got lost between the two folders described below; the start
steps were rewritten for that. Nobody outside the project has finished a drill yet, and most
have not been run with a real coding agent, so expect rough edges and
[say what you hit](https://github.com/yafireguy/million-merge/issues).

## Do a drill

You need git, Node 20 or newer, and a coding agent that can edit files in a folder. How to
install them, on macOS, Windows and Linux, is on [the Play page](https://themillionmerge.com/play/).
A drill does not need Rust. In the folder of this repository:

    node play drill               # the drills, and which you have passed
    node play drill 06            # make a work folder and show the briefing
    node play drill check 06      # read the work folder and say what happened
    node play drill brief 06      # show the briefing again

The first line that starts a drill makes a **work folder**: a small project called `logbook`, as
its own git repository, with the drill's task in it. Open that folder in your coding tool, in a
fresh session, and do the drill there. `node play drill 06 --force` throws the folder away and
gives you a clean one, which is how you repeat a drill.

So there are two folders, and it helps to keep a terminal in each:

    million-merge/                the game. You start and check drills here.
    million-merge-workshop/06/    the work folder for drill 06. Your agent works here.

Starting a drill ends by printing the `cd` line for the work folder and a check line with full
paths, which works from any folder. Inside a work folder, `check` needs no number:

    node /full/path/to/million-merge/play drill check

Clone the repository once. A clone made inside another clone puts the work folder under the
outer clone's `AGENTS.md`, and your agent will read it; the game warns when that is so.

Work folders go next to this repository, in `../million-merge-workshop/`. They are kept outside
it on purpose: coding tools read instruction files from the folders above the one they work in,
and a drill should not inherit this repository's `AGENTS.md`. Set `WORKSHOP_HOME`, or add
`--dir`, to put them somewhere else.

Six drills (02, 03, 07, 10, 11 and 12) come with a **first attempt**: the task done once already,
in the way it most often goes wrong. It is a branch in the work folder, or a note, and you
examine it before you do the work yourself. The briefing gives the git lines to paste. These
attempts were written for the Workshop. None of them is the record of a real agent's session.
Your own work goes on `main`, and `check` measures nothing while the work folder still stands on
a first attempt: it says so and how to get back.

## What the check sees, and what it does not

The check cannot watch you work. It reads what the work left behind:

- the notes a drill asks for, such as a brief or a plan, and whether each part is filled in;
- the git history of the work folder: what was committed, and in what order;
- the result, tried against cases the agent was never shown.

Those cases live in this repository, under `workshop/drills/`, and not in the work folder, so
your agent is not handed the answers. You can read them. That only spoils the drill for you.

The check runs on your machine. It starts Node's test runner and the `logbook` command in
throwaway copies of your work folder. It changes nothing in the folder and sends nothing
anywhere. One drill, 06, also reads the one settings file you name in your own note, to see that
your rule is written there, and prints nothing from it.

It can be fooled: you can commit a plan after the fact. Nobody is keeping score. Which drills you
have passed is kept in the folder the work folders are in, on your machine, and `node play me`
shows it.

## Claude Code and Codex

The drills are written for two tools: Claude Code and Codex. A briefing and its check do not
depend on either, so any agent that edits files will do. What is written for the two is
everything that shows *how*:

- **Notes for each drill.** `claude-code.md` and `codex.md`, beside the drill's briefing: the
  same drill, step by step, as one player did it with that tool. They are written by players who
  passed the drill with that tool, one brick each, and never copied into a work folder. The game
  says where they are, and the site shows them under the briefing.
- **Guides.** `docs/agents/claude-code/` and `docs/agents/codex/`: one page per habit, with the
  same headings for both tools so the two can be read side by side.

None of the notes or guides is written yet. Each is an open brick on
[the map](https://themillionmerge.com/map/), in the areas "The Workshop: drills and tool notes"
and "Claude Code and Codex guides".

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
    workshop/proposals/          designs for drills that are not built yet, made when there is one
    tools/workshop.mjs           the command behind node play drill
    tools/workshop/course.mjs    which drill belongs to which level, the five skills, and the two tools
    tools/workshop/lib.mjs       helpers shared by every drill's check
    tools/workshop.test.mjs      every drill, run on work that should pass and work that should not
    tools/workshop/drill-NN.test.mjs   one drill's own cases: each way of getting it wrong
    tools/workshop/attempts.test.mjs   the first-attempt branches, and a check run while standing on one
    tools/build-workshop.mjs     builds the site's Workshop page from the drills

A `drill.mjs` may also carry `history` (the start is two commits: the project as it was, then a
change to review), `prepare` (files too big to keep in the repository are made when the drill
starts), `solve` (a reference solution that needs branches) and `attempts` (the commit message
for each first-attempt branch). A check reads a first attempt from `attempts/` in this
repository, never from the work folder. The briefings use a small part of Markdown, which the
site shows as written: headings, paragraphs, quotes, lists, indented code, bold, italic and code
spans.

Three rules for a drill:

1. It checks what was left behind, never that an agent made a mistake. Agents differ and get
   better. Where a drill needs something to go wrong, the drill plants it.
2. Every failed check says what happened in the player's run, in plain words.
3. Its reference solution passes and its untouched start fails, and the tests prove both.

Run the Workshop's tests from `tools/`:

    node --test workshop.test.mjs worklog.test.mjs build-workshop.test.mjs workshop/

To see the site's page as you change a briefing, build its data and serve `site/`:

    node tools/build-workshop.mjs

## The work log, by hand

`node play` keeps the work log of a brick for you. The commands behind it are in this folder's
tool as well, for those who would rather use git themselves:

    node tools/workshop.mjs context P-000042  # what the brick hands your agent to read, sized
    node tools/workshop.mjs log P-000042      # make the empty work log
    node tools/workshop.mjs check P-000042    # check your branch the way the Gate will
    node tools/workshop.mjs tests P-000042    # the brick's commands: red before the work, green after

The steps are in [How to play](../docs/playing.md#doing-it-by-hand). What the log must hold is in
[ADR 0007](../docs/adr/0007-work-log.md), and the check says in plain words what is missing. It
reads commits, not your working files, so commit before you run it. It cannot tell whether the log
is true. Your reviewers will ask.

Two guides go with the log: [Managing your agent's context](../docs/context.md) and
[Deciding in writing](../docs/decisions.md).
