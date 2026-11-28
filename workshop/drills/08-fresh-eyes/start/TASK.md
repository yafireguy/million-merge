# Task

Two additions to `logbook count`, for the on-call team. They are two separate pieces of
work. Do part 1, commit it, and stop. Part 2 is done after that, on its own.

## Part 1: one agent

`logbook count <file> --agent <name>` counts only that agent's calls.

## Part 2: from a time on

`logbook count <file> --since <time>` counts only the calls since that time. It works
together with `--agent`.

## For both

`logbook count <file>` with no flags keeps working as it does today.

Questions go to Priya, who asked for this.
