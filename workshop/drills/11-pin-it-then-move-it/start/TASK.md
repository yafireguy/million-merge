# Task

`logbook report <file>` prints a report with one line for each agent. Priya wants the same
numbers in a spreadsheet.

Add `logbook report <file> --format csv`.

## What must not change

The text report must not change by a single character, for any log. A nightly job compares
today's report with yesterday's and raises an alarm when they differ.

Nothing describes the text report except the code that prints it, `src/report.mjs`.

Other scripts import `formatReport` from `src/report.mjs` and call it with one argument,
the entries. Called that way, it must go on returning the text report.

## Make room first

`formatReport` does everything in one function. Split it, so that each format is its own
small function and neither one repeats the counting and the ordering.

## The CSV format

- The first line is the header: `agent,calls,denied,percent`
- Then one line for each agent, in the same order as the text report.
- `agent` is the name in full, however long it is.
- `calls` and `denied` are whole numbers. `percent` is the same whole number the text
  report shows for that agent.
- A name that holds a comma or a double quote is wrapped in double quotes, and each double
  quote inside it is written twice. The name `a "b", c` becomes `"a ""b"", c"`.
- An empty log gives the header line alone.
- Every line ends with `\n`, the last one too. Nothing else is printed.

`--format text` prints the text report, and it is what you get with no `--format` at all.
Any other format is an error: a message on standard error and exit code 1.
