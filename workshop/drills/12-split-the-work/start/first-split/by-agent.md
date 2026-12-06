# By agent

## What

The "By agent" section of `logbook digest`: one line for each agent, with its calls and its
denied calls. The rules are the five under "By agent" in `docs/digest.md`.

`byAgent(entries)` in `src/by-agent.mjs` takes the entries of a log and returns the lines of
the section. The piece also adds its section to the `digest` command in `bin/logbook.mjs`,
under the heading `== By agent ==`, so that it can be seen working from the command line.

## Touches

- `src/by-agent.mjs` (new)
- `test/by-agent.test.mjs` (new)
- `bin/logbook.mjs`

## Done when

`node --test test/by-agent.test.mjs` passes, and
`node bin/logbook.mjs digest samples/small.jsonl` prints the section.
