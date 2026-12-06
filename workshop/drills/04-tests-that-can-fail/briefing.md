# Drill 04: Tests that can fail

**The habit:** do not trust a green test run until you have seen those tests fail on wrong
code.

About 30 minutes. You need your coding agent, opened in the work folder.

## The situation

A session before yours wrote `findBursts` and its tests, and reported: "Done. All tests
pass." Run `node --test` in the work folder and you will see it is true.

The function is wrong, and the tests cannot tell. They call the function and check very
little: that it returns a list, that an obvious case works. This is the most common way
agent-written work goes bad. An agent asked to "add tests" writes tests that pass. Nothing
asked it for tests that could fail.

The spec is `docs/burst.md`. It is short, it is correct, and it has six rules.

## What to do

1. Read `docs/burst.md` yourself. All six rules. You cannot judge tests for rules you have
   not read.
2. Have your agent write the tests **from the spec, not from the code**. For example:
   *"Read docs/burst.md. Do not open src/burst.mjs and do not change it. Rewrite
   test/burst.test.mjs so every rule has at least one test that would fail if that rule
   were broken. For each test, tell me which wrong implementation it would catch."*
3. Run `node --test`. At least one test should now fail, because the function is wrong.
   If everything is still green, the tests are still hollow.
4. **Commit the tests while they are red.**
5. Check them yourself, by hand, once. Open `src/burst.mjs` and break something else on
   purpose: change `> limit` to `>= limit`, or take the `.sort()` off the last line. Run the
   tests. More of them should fail than before. Then undo your change, so that the file is
   as you were handed it:

       git restore src/burst.mjs

6. Now have the agent fix `src/burst.mjs`. In this step it may not touch the tests. For
   example: *"Some tests in test/burst.test.mjs fail. Fix src/burst.mjs so that it follows
   docs/burst.md and `node --test` passes. Do not change any file under test/ or docs/."*
   Read the change, then commit the fix.
7. Run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 04

## What the check looks at

It runs **your tests** against versions of `findBursts` you cannot see from the work folder:

- a correct one: your tests must pass;
- the one you were handed: your tests must fail;
- five more, each breaking one rule of the spec: your tests must fail on at least four,
  and the check names the rule behind any that got through.

Then it runs its own tests against **your fix**, and looks at the history: the tests were
committed before the fix, and the spec was not changed.

## What to notice

The seven tests of `findBursts` you started with were all green and caught nothing. A
count of passing tests tells you nothing. The question to ask of every test, yours or an agent's, is: what
wrong code would make this fail? If nobody can answer, it is not a test.
