# 0003. One broken file stops the count

- Status: Accepted

## Context

`logbook count` now takes several files and prints one total. Nobody had said what happens
when one of those files has a broken line, and two people need different things.

Priya is on call. She wants the numbers from the good files, the bad file named, and exit
code 3 so that she knows the total is partial. Tomas runs nightly billing. For him a
partial number is a wrong number: he wants nothing printed and exit code 1.

Whatever we pick, scripts will be written around the exit code and around what is printed.
After that it is hard to change.

## Options

- `best-effort`: print the totals of the good files, name each broken file and its line on
  standard error, exit with 3. Priya gets numbers during an incident. The cost is that a
  script which reads standard output and does not look at the exit code takes a partial
  total for a full one. The billing job is such a script today.
- `all-or-nothing`: print nothing, name the first broken file and its line on standard
  error, exit with 1. A total is either complete or absent, and exit code 1 keeps the
  meaning it already has for one file. The cost is that one torn line in one file hides
  the numbers of every other file.
- A `--partial` flag that switches between the two. Ruled out for now: it is two
  behaviours to test and to explain, and nobody has asked for both on the same machine.

## Decision

Choice: all-or-nothing

When any file has a broken line, `logbook count` prints nothing on standard output, reports
the first broken file and its line on standard error, and ends with exit code 1.

A wrong bill reaches a customer. A missing total reaches only us, and it says so loudly.

## Consequences

Priya loses here. On call, with one broken file among ten, she gets no numbers at all. The
message names the file, so she can run the command again without it, but that is a second
step in the middle of an incident, and she has to remember that the new total leaves a
machine out.

Exit code 3 is not used. If on-call work needs partial totals later, that is a new record
that replaces this one, and most likely the flag.
