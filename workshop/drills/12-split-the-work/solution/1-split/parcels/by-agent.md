# By agent

## What

The "By agent" section of `logbook digest`, as one function and its tests. No command.

`byAgent(entries)` in `src/by-agent.mjs` takes the entries of a log, as `readEntries`
returns them, and returns the lines of the section as an array of strings. The heading is
not part of it. An empty log gives `["(no calls)"]`.

The rules are the five under "By agent" in `docs/digest.md`. Read that part and
`docs/format.md`. The other two sections are other parcels and are not needed here.

This parcel does not print anything and does not add the command. The command file belongs
to the digest-command parcel.

## Touches

- `src/by-agent.mjs` (new)
- `test/by-agent.test.mjs` (new)

## Done when

`node --test test/by-agent.test.mjs` passes, with at least one test for each of the five
rules: the two counts, `1 call`, A to Z when the agents arrive in another order, and the
empty log.
