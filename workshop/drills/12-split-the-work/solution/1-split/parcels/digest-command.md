# The digest command

## What

`logbook digest <file>`: join the three sections into one report and add the command.

`digest(entries)` in `src/digest.mjs` calls `byAgent`, `byHour` and `byReason` (from
`src/by-agent.mjs`, `src/by-hour.mjs` and `src/by-reason.mjs`; each returns an array of
lines) and returns the whole report as one text. The rules are the six under "The whole
report" in `docs/digest.md`: the headings, one blank line between sections, one newline at
the end.

`bin/logbook.mjs` gets the new command and a second line in its usage text. `count` does
not change, and a broken line or a missing file still ends with exit code 1.

This is the only parcel that changes a file that exists already. The three section parcels
do not open the command file, so they can be done at the same time and nothing collides.
The rules of the sections themselves are not tested again here.

## Touches

- `src/digest.mjs` (new)
- `test/digest.test.mjs` (new)
- `bin/logbook.mjs`

## Done when

`node --test test/digest.test.mjs` passes: the report for `samples/small.jsonl` is exactly
the one printed in `docs/digest.md`, an empty log prints all three sections, and a broken
line prints no report. Then the whole of `node --test` passes, old tests untouched.

## After

- `by-agent`
- `by-hour`
- `by-reason`

It imports all three, so it starts when all three are merged.
