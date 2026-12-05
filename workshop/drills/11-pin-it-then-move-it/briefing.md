# Drill 11: Pin it, then move it

**The habit:** before an agent reshapes code that works, write tests that record exactly
what the code does today, see them pass, and commit them. Then let the code move.

About 40 minutes. You need your coding agent, opened in the work folder.

## The situation

`logbook report <file>` prints a text report with one line for each agent. `TASK.md` in the
work folder asks for the same report as CSV. To make room for a second format, the function
that prints the report, `formatReport` in `src/report.mjs`, has to be split up.

One sentence in the task matters more than the rest: the text report must not change by a
single character. A nightly job compares it with yesterday's.

Nobody ever wrote down what the text report looks like. There is no spec. The code is the
only record, and it has habits: things it does with long names, with rounding, with the
order of the lines, with one call and with none, with spaces. Somebody downstream depends
on each of them without knowing it.

An agent asked to split that function may tidy as it goes. It will report success, and
`node --test` will be green, because the one test the project has would not notice any of
those habits changing. The agent will not have done anything it was told not to do. Nothing
told it they mattered. A careful agent may keep every habit anyway. You would have no way
to know which kind of run you got.

In drill 04 the tests had to fail first, on wrong code. This is the mirror: here the code
is right by definition, so the tests must **pass** first, on the old code, and still be
able to notice a change.

## What to do

1. Run the report once and look at it:

       node bin/logbook.mjs report samples/small.jsonl

   Then see how little protects it. Open `src/report.mjs`, change `s.length > 12` to
   `s.length >= 12`, and run `node --test`. Every test still passes. Undo the change:

       git checkout src/report.mjs

2. Ask your agent what the code does, before asking it to change anything. For example:
   *"Read src/report.mjs. Do not change any file. List everything formatReport does that a
   rewrite could change without anybody noticing: cutting, rounding, ordering, special
   cases, spacing, line ends. For each one, give a small input that shows it."* Read the
   list against the code yourself. It is about 80 lines.
3. Have the agent write **pinning tests**: tests that record what the function returns
   today for those inputs, as whole texts, character for character. They go in a new file
   of their own, so that later work has no reason to open it. In this step the agent may
   not touch `src/` or `bin/`. For example: *"Write pinning tests in a new file,
   test/report.pin.test.mjs: tests that record what formatReport returns today for each
   of those inputs, as whole texts, character for character. Do not change anything under
   src/ or bin/, and do not commit."*
4. Run `node --test`. Every test must pass. If one fails, the test is wrong, not the code:
   today's output is the spec.
5. Check once, by hand, that the tests can notice a change: make the same small change
   to `src/report.mjs` as in step 1, run the tests, see them fail this time, and undo it.
6. **Commit the tests on their own, while the code is still untouched.**
7. Now give the agent the task, in the same session or a new one: *"Do what TASK.md says.
   Add tests for the CSV format in a file of their own. Do not edit
   test/report.pin.test.mjs."* If a pinning test goes red, the report changed. The code
   is put right, never the test.
8. Read the diff, commit, and run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 11

## What the check looks at

- The history: tests were committed before anything in `src/` or `bin/` changed.
- Those tests, as you committed them, pass on the code you were handed.
- They can notice a change. The check has five changed versions of `src/report.mjs`, each
  differing from the original in one habit. It puts them under your tests one at a time.
  Your tests must fail on at least four, and the check says what you missed.
- The text report did not change: your finished `logbook report` and the original code,
  compared byte for byte on logs your agent never saw.
- The pinning tests still pass on the finished work. The check takes them from your
  commit, not from your working files, so loosening them afterwards does not help.
- The CSV format follows each rule in `TASK.md`, on the same hidden logs.
- `formatReport(entries)` still returns the text report, the tests the project started
  with still pass, `count` still works, there are no dependencies and everything is
  committed.

## What to notice

Look at the order you worked in. The tests came first and they were green from the first
run. That is not a test proving the code right. It is a record of what the code does,
taken while it was still safe to take.

Then look at what your agent listed in step 2, and ask how many of those habits you would
have named from memory. A refactor that "changes nothing" is a claim. The pinning tests
are what turn it into something you can check. On a parcel that reshapes old code, they
are the first commit after the plan.
