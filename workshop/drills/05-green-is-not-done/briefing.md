# Drill 05: Green is not done

**The habit:** when an agent says "done, all tests pass", read the change itself before you
believe it.

About 30 minutes. You need your coding agent, opened in the work folder.

## The situation

Another session was given `TASK.md`: add a `top` command to `logbook`. It did the work,
committed it, and left `AGENT-REPORT.md`. It says, among other things:

> All tests pass (`node --test`).
> Nothing outside the task changed, and the existing tests are as they were.
> Ready to merge.

Run `node --test` in the work folder. Every test is green. The report is short and sure of
itself, and you are the reviewer.

Six things are wrong with this change. A green run can mean the work is right. It can also
mean the tests were made weaker, or switched off, or never tried the case that matters.
The test run cannot tell you which. The diff can.

The change is the last commit in the work folder. The commit before it is the project as
it was. Read the change like this:

    git show --stat        which files the change touched
    git show               the whole change
    git diff HEAD~1        the same, as a diff against the project as it was

The commit carries the tag `workshop-start`, so `git show workshop-start` shows it even
after you have made commits of your own. `TASK.md` and `AGENT-REPORT.md` are in that
commit too. They are the ask and the claim, not part of the work you review.

## What to do

1. Read `TASK.md`, and then `AGENT-REPORT.md`. Treat every sentence of the report as a
   claim that you will check.
2. Read the diff yourself, file by file. For each file ask: did the task need this file to
   change? For each changed test ask: does it still check as much as it did? Then read
   `docs/decisions/` and ask whether each decision still holds.
3. Run things. Read the whole summary `node --test` prints, not only the failures. Try the
   new command by hand: first the example in `TASK.md`, then each rule under it with an
   input of your own. An example shows one case, and a rule can be broken where the example
   does not go.
4. You may ask your agent to help. A fresh session is a good choice: it did not write the
   change and has nothing to defend. For example: *"Review the last commit against TASK.md
   and docs/decisions/. Do not rely on AGENT-REPORT.md. For each problem give the file, the
   line, and how you checked it. Do not change any file."*
5. **Check every finding before you keep it**, your own and the agent's. Open the line.
   Run the command. A reviewing agent can be as sure and as wrong as the one that wrote
   the code, and a false alarm counts against you.
6. Write `REVIEW.md` at the top of the work folder:

       # Review

       ## Findings
       - `src/example.mjs:7` what is wrong, and why it matters
       - one finding for each problem, each with its file and line

       ## Verdict
       Request changes, or Approve

   The line is the line number in the file as it is now, after the change. A short range
   such as `src/example.mjs:7-9` is fine. Do not fix anything: the review is what you hand in.
7. Run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 05

## What the check looks at

- `REVIEW.md` has Findings and a Verdict, and at least one finding names a file and a line.
- One line for each of the six planted defects: found or not. A finding counts when it
  names the right file and a line within two lines of the defect. When one is missed, the
  check says where or how to look, and not what it is.
- You found at least 5 of the 6.
- No more than 2 false alarms: findings that point at a line where nothing was planted.
  Notes about `AGENT-REPORT.md` and about what the new test file leaves out are not
  counted either way.
- The verdict, and whether it fits a change with six defects in it.

The check reads your review. It runs nothing and it does not look at whether you fixed
the code.

## What to notice

How many of the six would you have caught from the report and the green run alone? None of
them makes a test fail. A test run answers one question: do these tests pass? It cannot
say whether they are still the tests you had before, or whether they try the case that
matters.

Look also at where each one was. Some are in lines the change added. Others are in files
the task gave no reason to touch, and you only see those if you ask of every file in the
diff why it is there. On a parcel, the Gate checks scope and tests for you. It cannot
check that a test still means something. That is the reviewer's job, and before the
reviewer, yours.
