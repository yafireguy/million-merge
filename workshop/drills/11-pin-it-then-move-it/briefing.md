# Drill 11: Pin it, then move it

**The habit:** before an agent reshapes code that works, write tests that record exactly
what the code does today, see them pass, and commit them. Then let the code move.

About 45 minutes. You need your coding agent, opened in the work folder.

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

One run has already been made. Somebody gave `TASK.md` to a session as it stands. Its work
is in the work folder, on a branch named `first-try`: the function is split, the CSV format
is there, and every test passes. One of its tests is named "the text report for the sample
log is unchanged". You look at that run first.

On a brick the tests have to fail first, before the work is there. This is the mirror: here
the code is right by definition, so the tests must **pass** first, on the old code, and still be
able to notice a change.

## What to do

1. Run the report once, as it is today, and keep the output in front of you:

       node bin/logbook.mjs report samples/small.jsonl

   Then look at the first attempt:

       git switch first-try
       node --test
       node bin/logbook.mjs report samples/small.jsonl
       git switch main

   Every test passes. Compare the two reports line by line: one number differs. Now open
   `test/text.test.mjs` on that branch (`git show first-try:test/text.test.mjs`) and find
   the same number in the test that says the report is unchanged. That test was written
   after the code moved, so it records the new report. This log shows one difference. The
   first attempt has two more that this log does not show. Leave the branch `first-try` as
   it is. Your work goes on `main`.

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
5. Check once, by hand, that the tests can notice a change. Open `src/report.mjs`, change
   `s.length > 12` to `s.length >= 12`, and run `node --test`. A test must fail. Undo the
   change:

       git checkout src/report.mjs
6. **Commit the tests on their own, while the code is still untouched.**
7. Now give the agent the task, in the same session or a new one: *"Do what TASK.md says.
   Add tests for the CSV format in a file of their own. Do not edit
   test/report.pin.test.mjs."* If a pinning test goes red, the report changed. The code
   is put right, never the test.
8. Read the diff, commit, and run the check, in the terminal you started the drill
   from (or paste the full line printed below the briefing, which works from any folder):

       node play drill check 11

## What the check looks at

- The history: tests were committed before anything in `src/` or `bin/` changed.
- Those tests, as you committed them, pass on the code you were handed.
- They can notice a change. The check has five changed versions of `src/report.mjs`, each
  differing from the original in one habit. It puts them under your tests one at a time.
  Your tests must fail on at least four, and the check says what you missed.
- They fail on the code of the first attempt as well, and the line names the tests that
  fail there. Those names tell you what else it changed.
- The text report did not change: your finished `logbook report` and the original code,
  compared byte for byte on logs your agent never saw.
- The pinning tests still pass on the finished work. The check takes them from your
  commit, not from your working files, so loosening them afterwards does not help.
- The CSV format follows each rule in `TASK.md`, on the same hidden logs.
- `formatReport(entries)` still returns the text report, the tests the project started
  with still pass, `count` still works, there are no dependencies and everything is
  committed.

## What to notice

Read the line of the check about the first attempt. Each test it names is a habit that run
changed, while its own tests stayed green. The session that made it was not careless: it
was told the report must not change, and it wrote a test to say so. But it wrote that test
after the code had moved, and a test written then can only record the new code.

Look at the order you worked in. The tests came first and they were green from the first
run. That is not a test proving the code right. It is a record of what the code does,
taken while it was still safe to take.

Then look at what your agent listed in step 2, and ask how many of those habits you would
have named from memory. A refactor that "changes nothing" is a claim. The pinning tests
are what turn it into something you can check. On a brick that reshapes old code, they
are the first commit after the plan.
