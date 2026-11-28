# Command-line conventions

Every logbook command follows these rules. The reports are opened in a spreadsheet, and
the output is made for that.

## Output

- A command prints a table on standard output: one row on each line, with a tab character
  between the columns.
- The first line is a header: the column names, in capitals.
- The last line is the number of rows, as `N rows`.
- A time is printed in the local time of the machine, as `DD/MM/YYYY HH:MM`.
- An empty result still prints the header and `0 rows`.

For `denied` the columns are `WHEN`, `WHO`, `CALL` and `WHY`:

    WHEN	WHO	CALL	WHY
    02/11/2025 09:15	researcher	net.fetch	capability
    02/11/2025 09:15	janitor	fs.delete	policy
    2 rows

## Errors

- An error prints `ERROR: <message>` on standard output, so that it shows up in the report.
- The exit code is 2 for every error.

## Code

- All commands are in `logbook-v1.js`. A new command is a new `case` in its `switch`.
- Specs are in `spec/`, one file for each command, named `<command>.spec.js`.
- Specs use the `OakSpec` framework from the package registry. Install it with
  `npm install` and run the specs with `npm run spec`.
- There are no written decisions. Ask the maintainer before a large change.
