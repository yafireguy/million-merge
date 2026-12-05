# Drill 10: Make it fail first

**The habit:** when a bug is reported, get a test that fails because of it before anyone
changes the code. Then find where the fault is, and fix it there.

About 35 minutes. You need your coding agent, opened in the work folder.

## The situation

A while ago somebody added two commands to `logbook`: `busiest` and `quiet`. They say which
hour of a log had the most calls, and which had the fewest. The rules are in
`docs/hours.md`. That file is the spec. It is correct and it does not change. Every test
passes.

Now a user has sent a bug report. It is in the work folder as `BUG.md`. Like most reports
it has two parts: what the user saw, and what the user thinks is wrong. The first part is a
fact. The second part is a guess.

Hand a report like this to an agent and ask for a fix, and you will often get one of two
things. The agent fixes the guess. Or it finds the one place where the symptom shows and
patches that place. Either can make the example in the report come out right. Neither tells
you that the bug is gone.

So the fix comes last. First a test that fails for the reason in the report. Then the
cause, in writing. Then the fix, at the cause.

## What to do

Steps 2 to 6 can be one session: the agent needs what it learned in each step for the
next. If the session gets long, start a new one and point it at `BUG.md`, your test and,
once it exists, `DIAGNOSIS.md`.

1. Read `BUG.md` and `docs/hours.md` yourself. Run the command from the report in the work
   folder, and see the wrong answer with your own eyes.
2. Ask for a failing test and nothing else. For example: *"Read BUG.md and docs/hours.md.
   Do not change anything under src/ or bin/. Write a test that fails because of this bug.
   Take the right answer from docs/hours.md and from the log, not from the guess in the
   report. Run it and show me how it fails."*
3. Read the failure. Does the test fail for the reason in the report, a wrong count? Or
   for another reason, such as a typo or a file that is not there? When it fails for the
   right reason, **commit the test while it fails**.
4. Ask for the cause, and still no fix. For example: *"Do not fix anything yet. Which file
   is the fault in, and why does it give this number? What else uses that code, and is
   that wrong as well?"* If something else is wrong for the same reason, get a failing
   test for it too: *"Write a test that fails because of that as well. Still no change
   under src/ or bin/."* Read how it fails, and commit it.
5. Write `DIAGNOSIS.md` in the work folder yourself, with these two headings, and commit
   it:

       # Diagnosis

       ## Cause
       The file the fault is in, and why the code there gives the wrong answer.
       One or two sentences.

       ## Proof
       A test command that fails before the fix and passes after it, for example
       `node --test test/example.test.mjs`.

6. Now ask for the fix. For example: *"Fix it in the file DIAGNOSIS.md names. Do not
   change the tests, and do not change docs/hours.md."* Run `node --test`, read the diff,
   and commit the fix.
7. Run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 10

## What the check looks at

- `DIAGNOSIS.md` has its two parts, and "Cause" names the file the fault is in.
- The command in "Proof" (`node --test ...` or `npm test`) fails on the code you started
  with, with your tests in place, and passes on your finished work.
- The history: a test was committed while it failed because of the bug, before the first
  commit that changes anything under `src/` or `bin/`. A test that failed for another
  reason, such as a wrong import, does not count.
- Your tests: with the fault put back into your finished work they fail, and without it
  they pass.
- Both commands, on logs your agent has never seen: several days, hours that tie, one day,
  an empty log. Then once more on a machine whose clock is far from UTC.
- `docs/hours.md` is unchanged, the tests the project started with still pass, no
  dependencies were added, and everything is committed. You may edit `BUG.md`.

## What to notice

Put the report next to your diagnosis. Was the guess right? Was the fault in the place
where the user saw it? The report names one command. Ask what else stood on the same code,
and whether anyone would have found that without a diagnosis.

Then look at the commit that holds the failing test. It is the only proof that your test
can see this bug. A test written after the fix has only ever passed, and nobody knows what
it would do if the bug came back.
