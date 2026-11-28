# The command line

What every `logbook` command does, so that scripts can rely on it.

- Status: Accepted
- Date: 2026-10-20

## Output

- The result goes to standard output, and nothing else does: no headings, no totals, no
  progress messages.
- A command that prints a list prints one item per line, with one space between fields.
- Times are printed exactly as they are written in the log. They are not reformatted.
- A list with nothing in it prints nothing: no empty line, and no message saying so.

## Errors

- An error is one line on standard error: `logbook: <message>`.
- The exit code is 1 for every error: a file that cannot be read, a line that is not valid,
  a command that does not exist. It is 0 otherwise.
- When there is an error, nothing is printed on standard output. Read the whole log before
  printing any of the result.
- A line that is not valid is reported the way `readEntries` reports it, with its line
  number.

## Code

- One command has one source file and one test file: `src/<command>.mjs` and
  `test/<command>.test.mjs`.
- `bin/logbook.mjs` reads the arguments, calls the function and prints. The work is done
  in the source file, where a test can call it. Add each new command to the usage text.
- Tests run with `node --test`.
- The decisions in `docs/decisions/` hold for every command.
