# By reason

## What

The "By reason" section of `logbook digest`, as one function and its tests. No command.

`byReason(entries)` in `src/by-reason.mjs` takes the entries of a log, as `readEntries`
returns them, and returns the lines of the section as an array of strings. The heading is
not part of it. A log with no denied calls gives `["(no denials)"]`.

The rules are the five under "By reason" in `docs/digest.md`. Read that part and
`docs/format.md`. Two things are often missed: a denied call can come without a `reason`,
and reasons with the same count go A to Z.

This parcel does not print anything and does not add the command. The command file belongs
to the digest-command parcel.

## Touches

- `src/by-reason.mjs` (new)
- `test/by-reason.test.mjs` (new)

## Done when

`node --test test/by-reason.test.mjs` passes, with at least one test for each of the five
rules. The test for the order has two reasons with the same count that arrive in the log
in the wrong order.
