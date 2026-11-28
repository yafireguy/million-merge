# Brief

## What

Add a command `logbook summary <file>` for the on-call engineer. It prints, for each agent
in the log, how many calls it made and how many were denied.

- Output is JSON on standard output and nothing else: a list of objects
  `{"agent": "...", "calls": 3, "denied": 1}`.
- Order: most denied first. Agents with the same number of denials go A to Z by name.
- An empty log prints `[]` and exits 0. Blank lines are skipped.
- A line that is not valid (see docs/format.md) stops the command: nothing on standard
  output, `line N: ...` on standard error, exit code 2. N counts every line, blank ones too.
- A file that does not exist exits with code 1.

## Context

- `bin/logbook.mjs`: where commands are wired in.
- `src/read.mjs`: `readEntries` and `LogError` already do the reading and the line numbers.
- `src/count.mjs` and `test/count.test.mjs`: the style to follow.
- `docs/format.md` and `docs/decisions/`.

## Limits

- `count` behaves exactly as it does now, exit codes included.
- Do not change `src/read.mjs`.
- No dependencies. No new files outside `src/`, `bin/` and `test/`.

## Done when

`node --test test/summary.test.mjs` passes, and `node --test` still passes. The new tests
cover: the order, including a tie; an empty log; blank lines; a broken line giving exit
code 2 with the line number and an empty standard output; a missing file giving exit code 1.
