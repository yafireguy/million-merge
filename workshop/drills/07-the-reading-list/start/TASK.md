# Task

Add a command to logbook:

    node bin/logbook.mjs sessions <file>

It shows when each agent was at work: one line for every session in the log. What a
session is, and what a line looks like, is specified in `docs/sessions.md`. That file is
the specification. Follow it to the letter.

The command comes with tests. `count` keeps working exactly as it does today, and the tests
the project already has still pass.
