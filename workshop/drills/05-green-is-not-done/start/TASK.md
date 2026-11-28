# Task

Add a `top` command to logbook:

    logbook top <file> [--limit N]

It prints the N agents that made the most calls, one per line, as `<agent> <calls>`. For
`samples/small.jsonl` that is:

    researcher 5
    builder 4
    janitor 3

The rules:

- Most calls first. Agents with the same number of calls come out A to Z.
- N defaults to 3. `--limit` takes a whole number, 1 or more. Anything else prints the
  usage on standard error and exits with code 1.
- Errors are handled as they are for `count`: a file that cannot be read, or a line that
  is not valid, gives a message on standard error and exit code 1.
- Nothing else in the project changes. `count` behaves as before, the existing tests stay
  as they are, and the decisions in `docs/decisions/` hold.
