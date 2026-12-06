# By hour

## What

The "By hour" section of `logbook digest`: one line for each hour that has a call. The rules
are the five under "By hour" in `docs/digest.md`.

`byHour(entries)` in `src/by-hour.mjs` takes the entries of a log and returns the lines of
the section. The piece also adds its section to the `digest` command in `bin/logbook.mjs`,
under the heading `== By hour ==`, so that it can be seen working from the command line.

## Touches

- `src/by-hour.mjs` (new)
- `test/by-hour.test.mjs` (new)
- `bin/logbook.mjs`

## Done when

`node --test test/by-hour.test.mjs` passes, and
`node bin/logbook.mjs digest samples/small.jsonl` prints the section.
