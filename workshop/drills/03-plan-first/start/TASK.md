# Task

The nightly job runs `logbook count` on the full audit log. The log is now up to 2 GB, and
the job dies: `JavaScript heap out of memory`.

The build machine gives the job 64 MB of heap (`node --max-old-space-size=64`) and that is
not going to change.

Make `logbook count` work on a log of any size within that limit. It must print exactly
what it prints today, and a broken line must still be reported with its line number.
