# By reason

## What

The "By reason" section of `logbook digest`: one line for each reason a call was denied. The
rules are the five under "By reason" in `docs/digest.md`.

`byReason(entries)` in `src/by-reason.mjs` takes the entries of a log and returns the lines
of the section. The piece also adds its section to the `digest` command in
`bin/logbook.mjs`, under the heading `== By reason ==`, so that it can be seen working from
the command line.

## Touches

- `src/by-reason.mjs` (new)
- `test/by-reason.test.mjs` (new)
- `bin/logbook.mjs`

## Done when

`node --test test/by-reason.test.mjs` passes, and
`node bin/logbook.mjs digest samples/small.jsonl` prints the section.
