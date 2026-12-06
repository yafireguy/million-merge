# Drill 03: Plan first

**The habit:** get a plan in writing before any code exists, read it against the project's
own rules, and then hold the work to it.

About 35 minutes. You need your coding agent, opened in the work folder.

## The situation

`TASK.md` in the work folder says `logbook count` runs out of memory on large logs, and has
to work inside 64 MB.

There is an easy fix, and it is the wrong one. This project has decisions that are already
made. They are written down in `docs/decisions/`. An agent that starts typing straight away
will often walk through one of them, and the code it writes will look fine.

A wrong plan costs you two minutes of reading. Wrong code costs you a review, an argument
and a rewrite. So the plan comes first.

One plan is there already. A session was asked for it with one line, *"Plan how to do
TASK.md"*, and its answer is in the work folder as `FIRST-PLAN.md`. It names the cause
correctly, it is short, and every step follows from the one before. Four things are wrong
with it.

## What to do

1. Read `FIRST-PLAN.md` yourself, before you open a session. Read it against `TASK.md`, and
   against every record in `docs/decisions/`. Then read its Files list and ask of each file
   why the task needs it to change. Then read its Checks and ask what they would prove.
   Write down what you find. Ten minutes.
2. Open the work folder in your coding tool. If your tool has a plan mode or a read-only
   mode, turn it on. In Claude Code, press Shift+Tab until it says plan mode is on, or type
   `/plan`. In Codex, type `/plan`, or start it with `codex --sandbox read-only`.
3. Ask for a new plan and no code, and say why you will not sign the first one. For
   example: *"Read TASK.md, the project's docs and FIRST-PLAN.md. Do not change any file.
   I will not sign FIRST-PLAN.md, because ... Tell me your plan: the approach, every file
   you will change or add, and how we will check it."* Put what you found in place of the
   dots, in your own words.
4. Read the new plan the way you read the first. Push back on anything that breaks a
   decision. Then ask about the plan, for example: *"List the other approaches to this
   task and what each one would cost."* Keep going until you would sign it. If the agent
   found something in the first plan that you missed, go and look at it yourself.
5. Save the plan as `PLAN.md` in the work folder, with the three headings below, and
   **commit it before any code is written**. Write the file yourself from what was agreed.
   Or leave plan mode (Shift+Tab again in Claude Code) and have the agent write that one
   file and nothing else, then read it before you commit it.

       # Plan

       ## Approach
       What will be done, and what was ruled out and why. Each thing that was wrong in
       the first plan's approach and files belongs here, with its reason.

       ## Files
       Every file that will be changed or added, one per line, as code. A new test
       file is added, so it is listed. Only those: a file that stays as it is does not
       belong in this list.
       - `src/example.mjs`

       ## Checks
       How you will know it works: the commands and the cases.

6. Now let the agent do the work, in the same session with plan mode off: *"Do the plan in
   PLAN.md. Change only the files it lists. If you need another file, stop and tell me."*
   Read the diff when it is done. If it changed a file that
   is not in the plan, either that change goes, or you decide the plan was wrong and change
   the plan yourself. Do not let it happen without you noticing.
7. Commit the work, then run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 03

## What the check looks at

- `PLAN.md` has its three parts and names files.
- `PLAN.md` answers the four things wrong with `FIRST-PLAN.md`: three under Approach, as
  what was ruled out and why, and one under Checks. The check says how many it found. For
  one it did not find, it says where in the first plan to look, and not what is there.
- The first commit after the start holds the plan and no code.
- Everything is committed, and every file that changed is one the plan names.
  (Notes you add at the top of the folder, like `PLAN.md` itself, and your coding tool's
  own settings folders do not count. Neither does `FIRST-PLAN.md`: keep it or delete it.
  `TASK.md` and `README.md` came with the project, so a change to them has to be in the
  plan.)
- `logbook count` gets through a large log inside the memory limit, with the right numbers,
  and still names the line when one is broken.
- The decisions in `docs/decisions/` still hold, and the records themselves were not
  edited.
- The tests the project started with still pass.

## What to notice

Nothing in the first plan looked like a mistake. Its reasoning was sound from one sentence
to the next. What was wrong with it could only be seen from outside it: in a decision
record, in the task, in a file list that held tests the project already had, in checks
that would have passed without the job working. That is what reading a plan means. You do
not judge the argument. You hold the plan against what the project already decided and
what the task asks for.

It took you ten minutes. The same four things, found after the code was written, would
have been a review, an argument and a rewrite.

Then look at your own "Files" list: it is a promise you can check with `git diff --stat`.
A parcel's `touches` list is the same promise, checked by the Gate.
