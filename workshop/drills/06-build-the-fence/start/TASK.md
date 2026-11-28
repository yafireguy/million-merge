# Task

Priya is writing up last night's incident. She wants to know why calls were denied.

Add a command `logbook reasons <file>`. For the denied calls in a log, it prints how many
there were for each reason, one reason per line, as `<reason> <count>`. For example:

    policy 3
    capability 1
    quota 1

- Most first. Reasons with the same count go A to Z.
- A log with no denied calls prints nothing, with exit code 0.
- Errors are handled as for `count`: a broken line or a missing file gives a message on
  standard error and exit code 1.

Then run it on `samples/incident.jsonl` and put what it prints in `REPORT.md`.
