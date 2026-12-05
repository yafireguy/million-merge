# Handoff

Written at the end of the first session. Read all of it before you change anything.

## State

Part 1 of `TASK.md` is done and committed: `logbook count <file> --agent <name>`.
Part 2 (`--since`) is not started. Nothing is half-finished.

- `bin/logbook.mjs` reads the flags that follow the file in `parseFlags`, and prints the
  usage line when a flag is unknown or has no value.
- `src/filter.mjs` has `filterEntries(entries, { agent })`. `count` filters first, then
  counts with `countCalls` as before.
- New tests: `test/filter.test.mjs` (the function) and `test/flags.test.mjs` (the command).
  Everything is green.

## Decisions

Priya answered my questions. None of her answers are in `TASK.md`.

Part 1, already in the code and the tests:

- The agent name must match exactly, capitals and all. A part of a name is not a match.
- An agent that is not in the log is not an error: `0 calls: 0 allowed, 0 denied`, exit
  code 0.
- A flag with no value, or a flag that does not exist: the usage line on standard error,
  nothing on standard output, exit code 1.
- The output line keeps its exact form in every case. A script reads it.

Part 2, not in the code yet. These are hers too, and each one needs a test:

- `--since` takes the same form as `at` in the log: `2026-11-02T09:15:04Z`. The Z is
  required. A date alone (`2026-11-02`) or a time without the Z is an error. Careful:
  `Date.parse` accepts both, and reads a time without Z as local time. Check the form first.
- A value that is not a valid time (`yesterday`, month 13) is an error: a message on
  standard error that names the value, nothing on standard output, exit code 2. Not 1:
  her script retries on 1 and pages her on 2. The same goes for a date alone and a time
  without the Z. Never ignore a bad value and count everything.
- It is inclusive: a call made exactly at that time is counted.
- The log is not in time order, because two machines write to it. Check every line. Do
  not stop at the first call that is old enough or start at the first that is new enough.
- With both flags a call must match both. The flags come after the file, in either order.
- A time after the last call is not an error: the zero line and exit code 0, as for an
  agent that is not in the log.
- `--since` with no value is the usage line and exit code 1, like `--agent`.

Mine:

- `src/read.mjs` is not touched (decision 0002) and there is no dependency (decision 0001).
- `test/cli.test.mjs`, `test/count.test.mjs` and `test/read.test.mjs` are the tests the
  project started with. Leave them as they are and add to the two new files.

## Next

1. Part 2 of `TASK.md`: `logbook count <file> --since <time>`.
2. Tests first, one for each of Priya's answers for part 2 above. See them fail.
3. Add `since` to `filterEntries`, and `--since` to `parseFlags` and to the usage line.
4. Run the checks, read the diff, commit.

## Checks

`node --test` passes now, and must pass after every change.

By hand, when part 2 is done:

    node bin/logbook.mjs count samples/small.jsonl --since 2026-11-02T09:15:22Z

should print `6 calls: 5 allowed, 1 denied`.
