# Hours

Two commands say when a log was busy and when it was quiet.

    logbook busiest <file>
    logbook quiet <file>

Both read a log in the format of [format.md](format.md).

## Rules

1. An **hour** is one calendar hour of one day, in UTC. `2026-11-02T09:00Z` names the hour
   that starts at 09:00:00 on 2 November 2026 and ends before 10:00:00 on the same day.
2. A call belongs to the hour its `at` field falls in, as the time is written in the log.
   Times are never converted to local time. The answer is the same on every machine.
3. Every call counts, allowed or denied.
4. `busiest` prints the hour with the most calls.
5. `quiet` prints the hour with the fewest calls, among the hours that have at least one
   call. An hour with no calls is never printed.
6. When two or more hours have the same number of calls, the earliest of them is printed.
7. The output is one line, `<YYYY-MM-DD>T<HH>:00Z <calls>`, for example
   `2026-11-02T09:00Z 12`. The exit code is 0.
8. An empty log prints nothing. The exit code is still 0.
