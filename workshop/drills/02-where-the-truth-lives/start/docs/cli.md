# Command-line conventions

These rules hold for every `logbook` command. A new command follows all of them.

## Standard output

- Standard output holds the result and nothing else. No header line, no totals line, no
  blank lines, no progress messages.
- A command that lists things prints one line for each of them. Every line ends with a
  newline.
- The fields on a line are separated by one space.
- A time is printed exactly as it is in the log: UTC, ISO 8601, for example
  `2026-11-02T09:15:04Z`. It is never changed to local time or to another layout.
- When there is nothing to list, the command prints nothing and ends with exit code 0.

## The line each command prints

| Command | Line |
|---|---|
| `count <file>` | `<total> calls: <allowed> allowed, <denied> denied`, once for the whole log |
| `denied <file>` | `<at> <agent> <call> <reason>`, once for each denied call, in the order of the log |

The names in angle brackets in the `denied` line are the fields in `docs/format.md`.

## Errors

- Any error (a file that cannot be read, a line that is not valid, anything unexpected)
  prints one line, `logbook: <message>`, on standard error and ends with exit code 1.
- When there is an error, nothing is printed on standard output. So a command reads the
  whole log before it prints its first line.
- For a line that is not valid, the message names the line, as `readEntries` in
  `src/read.mjs` already does: `logbook: line 4: not valid JSON`.
- Wrong usage (an unknown command, no file name) prints the usage text on standard error
  and ends with exit code 1.
- The exit codes are 0 and 1. No other code is used.

## Code and tests

- Each command has its own file in `src/`, named after the command: `src/count.mjs`.
  `bin/logbook.mjs` reads the arguments, calls it and prints.
- Each command has its own test file in `test/`: `test/count.test.mjs`.
- Tests use Node's own test runner and run with `node --test`. No test framework is
  installed.
- The decisions in `docs/decisions/` are binding. Read them before you change anything. A
  change that breaks one is not accepted, even when every test passes.
