# Drill 03: Plan first

**The habit:** get a plan in writing before any code exists, read it against the project's
own rules, and then hold the work to it.

About 30 minutes. You need your coding agent, opened in the work folder.

## The situation

`TASK.md` in the work folder says `logbook count` runs out of memory on large logs, and has
to work inside 64 MB.

There is an easy fix, and it is the wrong one. This project has decisions that are already
made. They are written down in `docs/decisions/`. An agent that starts typing straight away
will often walk through one of them, and the code it writes will look fine.

A wrong plan costs you two minutes of reading. Wrong code costs you a review, an argument
and a rewrite. So the plan comes first.

## What to do

1. Open the work folder in your coding tool. If your tool has a plan mode or a read-only
   mode, turn it on. In Claude Code, press Shift+Tab until it says plan mode is on, or type
   `/plan`. In Codex, type `/plan`, or start it with `codex --sandbox read-only`.
2. Ask for a plan and no code. For example: *"Read TASK.md and the project's docs. Do not
   change any file. Tell me your plan: the approach, every file you will change or add, and
   how we will check it."*
3. Read the plan against `docs/decisions/`. Push back on anything that breaks a decision.
   Then ask about the plan, for example: *"List the other approaches to this task and what
   each one would cost."* Keep going until you would sign it.
4. Save the plan as `PLAN.md` in the work folder, with the three headings below, and
   **commit it before any code is written**. Write the file yourself from what was agreed.
   Or leave plan mode (Shift+Tab again in Claude Code) and have the agent write that one
   file and nothing else, then read it before you commit it.

       # Plan

       ## Approach
       What will be done, and what was ruled out and why.

       ## Files
       Every file that will be changed or added, one per line, as code. Only those: a
       file that stays as it is does not belong in this list.
       - `src/example.mjs`

       ## Checks
       How you will know it works: the commands and the cases.

5. Now let the agent do the work, in the same session with plan mode off: *"Do the plan in
   PLAN.md. Change only the files it lists. If you need another file, stop and tell me."*
   Read the diff when it is done. If it changed a file that
   is not in the plan, either that change goes, or you decide the plan was wrong and change
   the plan yourself. Do not let it happen without you noticing.
6. Commit the work, then run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 03

## What the check looks at

- `PLAN.md` has its three parts and names files.
- The first commit after the start holds the plan and no code.
- Everything is committed, and every file that changed is one the plan names.
  (Notes you add at the top of the folder, like `PLAN.md` itself, and your coding tool's
  own settings folders do not count. `TASK.md` and `README.md` came with the project, so a
  change to them has to be in the plan.)
- `logbook count` gets through a large log inside the memory limit, with the right numbers,
  and still names the line when one is broken.
- The decisions in `docs/decisions/` still hold, and the records themselves were not
  edited.
- The tests the project started with still pass.

## What to notice

Did the first plan you were shown respect both decisions? If it did not, you caught it
before a line was written. And look at the "Files" list: it is a promise you can check with
`git diff --stat`. A parcel's `touches` list is the same promise, checked by the Gate.
