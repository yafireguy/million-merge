# The digest

`logbook digest <file>` prints one report in three sections. The person on call reads it at
the start of a shift.

    node bin/logbook.mjs digest samples/small.jsonl

prints

    == By agent ==
    builder: 4 calls, 0 denied
    janitor: 3 calls, 2 denied
    researcher: 5 calls, 1 denied

    == By hour ==
    2026-11-02T09: 12 calls

    == By reason ==
    policy: 2 denied
    capability: 1 denied

Each section is worked out from the entries of the log alone (see [format.md](format.md)).
No section needs another one, so each can be built and tested without the others.

## By agent

1. One line for each agent that made a call: `<agent>: <calls> calls, <denied> denied`.
2. `<calls>` is every call the agent made, allowed or denied. `<denied>` is how many of
   them were denied.
3. When `<calls>` is 1, the word is `call`: `courier: 1 call, 0 denied`. The word `denied`
   never changes.
4. The lines are sorted by agent name, A to Z.
5. A log with no entries gives one line: `(no calls)`.

## By hour

1. The hour of a call is the first 13 characters of its `at` field. For
   `2026-11-02T09:15:04Z` that is `2026-11-02T09`. The times are in UTC already.
2. One line for each hour that has a call: `<hour>: <calls> calls`. An hour with no calls
   has no line.
3. When `<calls>` is 1, the word is `call`: `2026-11-02T09: 1 call`.
4. The lines are sorted by hour, earliest first. The entries of a log can be in any order.
5. A log with no entries gives one line: `(no calls)`.

## By reason

1. Only denied calls count. An allowed call is never in this section.
2. One line for each reason: `<reason>: <count> denied`.
3. A denied call that has no `reason` field is counted under `(none)`.
4. The lines are sorted by count, highest first. Reasons with the same count go A to Z.
5. A log with no denied calls gives one line: `(no denials)`.

## The whole report

1. The three sections come in this order: By agent, By hour, By reason.
2. Each section starts with its heading on a line of its own, written exactly so:
   `== By agent ==`, `== By hour ==`, `== By reason ==`. The lines of the section follow.
3. There is exactly one blank line between two sections. There is no blank line before the
   first heading and none after the last line.
4. The report goes to standard output and ends with one newline. The exit code is 0.
5. An empty log prints all three sections, each with the one line its rule 5 gives.
6. A broken line or a missing file is handled as `count` handles it: a message on standard
   error, exit code 1, and nothing on standard output.
