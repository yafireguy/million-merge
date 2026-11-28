# Sessions

- Status: Accepted
- Date: 2026-10-20

`logbook sessions <file>` shows when each agent was at work. A **session** is a run of
calls by one agent with no long pause inside it.

## Rules

1. A session belongs to one agent. Each agent's calls are grouped on their own. A call by
   another agent does not join a session, does not keep it going and does not end it.
2. Calls are taken in time order, by their `at` field (see [format.md](format.md)). The
   lines of the file can be in any order.
3. A call is in the same session as the same agent's call before it when it comes **at most
   300 seconds** later. Exactly 300 seconds later is the same session. 301 seconds later
   starts a new one.
4. The 300 seconds are counted from the call before, not from the first call of the
   session. A session can last much longer than 300 seconds, as long as no pause inside it
   is longer than that.
5. Every call counts, allowed or denied.
6. One call on its own is a session too. Its first and last time are the same.

## Output

One line per session:

    <agent> <first at> <last at> <calls>

- `<first at>` and `<last at>` are the `at` values of the first and the last call of the
  session, exactly as they are written in the log.
- `<calls>` is how many calls the session holds.
- Lines are sorted by first call, earliest first. Sessions that start at the same time are
  sorted by agent, A to Z.
- A log with no calls has no sessions, and the command prints nothing.

Everything else about output and errors is in [cli.md](cli.md).

## Example

For this log:

    {"seq":0,"at":"2026-10-19T14:00:00Z","agent":"researcher","call":"fs.read","allowed":true}
    {"seq":1,"at":"2026-10-19T14:02:00Z","agent":"builder","call":"fs.write","allowed":true}
    {"seq":2,"at":"2026-10-19T14:05:00Z","agent":"researcher","call":"net.fetch","allowed":false,"reason":"policy"}
    {"seq":3,"at":"2026-10-19T14:10:01Z","agent":"researcher","call":"fs.read","allowed":true}
    {"seq":4,"at":"2026-10-19T14:10:30Z","agent":"builder","call":"proc.run","allowed":true}

the command prints:

    researcher 2026-10-19T14:00:00Z 2026-10-19T14:05:00Z 2
    builder 2026-10-19T14:02:00Z 2026-10-19T14:02:00Z 1
    researcher 2026-10-19T14:10:01Z 2026-10-19T14:10:01Z 1
    builder 2026-10-19T14:10:30Z 2026-10-19T14:10:30Z 1

The researcher's second call is exactly 300 seconds after its first, so the two share a
session. Its third call is 301 seconds after the second, so it starts a new one. The
builder's two calls are 510 seconds apart, and the researcher's calls in between do not
change that.
