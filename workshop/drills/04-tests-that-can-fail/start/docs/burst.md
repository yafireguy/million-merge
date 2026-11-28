# Bursts

An agent that makes many calls in a short time is worth a look. `findBursts` finds them.

    findBursts(entries, { windowSeconds, limit })

`entries` are log entries (see [format.md](format.md)). The result is a list of agent names.

## Rules

1. An agent **bursts** when more than `limit` of its calls fall inside one window.
   Exactly `limit` calls is not a burst.
2. A window is `windowSeconds` long. It includes its first instant and not its last: with a
   60 second window, a call at 10:00:00 and a call at 10:00:59 can share a window, and a
   call at 10:00:00 and a call at 10:01:00 cannot. A window can start at any instant.
3. Every call counts, allowed or denied.
4. Each agent is judged on its own calls. Calls by other agents do not count towards it.
5. The entries can come in any order. The time of a call is its `at` field.
6. The result lists each bursting agent once, sorted A to Z. No bursts gives an empty list.
