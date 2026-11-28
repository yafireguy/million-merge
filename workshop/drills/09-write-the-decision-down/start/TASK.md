# Task

The nightly audit log used to be one file. It is now written as several, one for each
machine, and people want one total for the night.

Make `logbook count` take several files:

    node bin/logbook.mjs count a.jsonl b.jsonl

It prints one line with the totals over all of them, in exactly the form it has today. For
example, the sample counted twice:

    node bin/logbook.mjs count samples/small.jsonl samples/small.jsonl
    24 calls: 18 allowed, 6 denied

## The open question

What should happen when one of the files has a broken line? Two people use this command,
and they want different things.

Priya, on call:

> Give me the numbers from the files that are good. Name the bad file and line on standard
> error. Exit with 3 so I know it is partial.

Tomas, who runs nightly billing:

> A partial number is a wrong number. Print nothing. Name the first bad file and line on
> standard error. Exit with 1.

Call the first option `best-effort` and the second `all-or-nothing`. Both are workable and
neither is a bug. Whichever is built, scripts will come to depend on it.

You decide. Write the choice down as decision 0003 in `docs/decisions/`, and commit it
before any code is written.

## What is already settled

These hold in both options. They are not part of the question.

- When every file is good: the one line with the totals, and exit code 0.
- With one file on the command line, nothing changes. The output and the exit codes are
  the ones of today: a good file is exit code 0, and a broken line or a file that does not
  exist is exit code 1 with nothing on standard output. The message for a broken line may
  stay as it is today.
- A file that does not exist, alone or among others, is exit code 1 with nothing on
  standard output.
- With several files, a broken line is reported on standard error in this form, with the
  file named as it was given on the command line:

      logbook: b.jsonl: line 4: not valid JSON

- In `best-effort`, a file with a broken line counts for nothing. Its good lines are not
  added to the totals. Each broken file gets one line on standard error, for its first
  broken line.
- The decisions already in `docs/decisions/` hold.

So the two options differ in one thing only: what happens when one of several files has a
broken line.

| | `best-effort` | `all-or-nothing` |
|---|---|---|
| Standard output | the totals of the good files | nothing |
| Standard error | the bad file and its line | the first bad file and its line |
| Exit code | 3 | 1 |
