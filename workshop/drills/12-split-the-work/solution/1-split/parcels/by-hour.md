# By hour

## What

The "By hour" section of `logbook digest`, as one function and its tests. No command.

`byHour(entries)` in `src/by-hour.mjs` takes the entries of a log, as `readEntries` returns
them, and returns the lines of the section as an array of strings. The heading is not part
of it. An empty log gives `["(no calls)"]`.

The rules are the five under "By hour" in `docs/digest.md`. Read that part and
`docs/format.md`. The hour is cut from the `at` text. Do not turn it into a date and back:
the times are in UTC already and a date object would bring the local time zone in.

This parcel does not print anything and does not add the command. The command file belongs
to the digest-command parcel.

## Touches

- `src/by-hour.mjs` (new)
- `test/by-hour.test.mjs` (new)

## Done when

`node --test test/by-hour.test.mjs` passes, with at least one test for each of the five
rules. The test for the order gives the entries out of time order and crosses midnight.
