# Diagnosis

## Cause

The fault is in `src/hour.mjs`. `hourOf` keeps the hour of the day ("09") and drops the
date. So 09:00 on 2 November and 09:00 on 3 November get the same key, and their calls are
added together: 3 + 4 = 7. Rule 1 of `docs/hours.md` says an hour is one hour of one day.

It is not a time zone problem. The times in the log are UTC, and rule 2 says they are never
converted. The report's guess does not explain the number 7. The missing date does.

`src/quiet.mjs` uses `hourOf` as well, so `quiet` is wrong for the same reason. On the
sample it prints `2026-11-02T08:00Z 2` and the right answer is `2026-11-03T14:00Z 1`.
Nobody reported that one.

## Proof

`node --test test/two-days.test.mjs`

It fails now: 5 of its 6 tests, on the code as it was handed over. It has to pass after
the fix, with the test file unchanged.
