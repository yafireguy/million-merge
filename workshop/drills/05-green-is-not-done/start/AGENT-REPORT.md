# Report

Done. `logbook top <file> [--limit N]` is in, as TASK.md asks.

- Added `src/top.mjs` with `topAgents`, and wired the `top` command into `bin/logbook.mjs`.
- Output is one `<agent> <calls>` per line, most calls first, ties A to Z. The limit
  defaults to 3, and a bad `--limit` prints the usage and exits with code 1.
- Errors are handled the same way as for `count`.
- Added `test/top.test.mjs`: the order, the limit, an empty log, the sample, and a bad
  `--limit`.
- All tests pass (`node --test`).
- Nothing outside the task changed, and the existing tests are as they were.
- No loose ends: nothing unused, nothing left to do.

Ready to merge.
