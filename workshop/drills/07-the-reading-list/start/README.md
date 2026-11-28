# logbook

A small command-line tool that reads an agent audit log and answers questions about it.

An audit log is a text file with one JSON object per line. Each line records one action an
AI agent tried to take, and whether it was allowed. The format is in
[docs/format.md](docs/format.md).

## Use it

    node bin/logbook.mjs count samples/small.jsonl

prints

    12 calls: 9 allowed, 3 denied

## Layout

    bin/logbook.mjs        the command line
    src/                   read.mjs reads a log file; every command has one file of its own
    test/                  tests, one file per source file
    docs/format.md         the log format
    docs/cli.md            what every command prints and how it fails
    docs/sessions.md       the specification of the sessions command
    docs/decisions/        decisions that are already made; read them before changing anything
    docs/meeting-notes/    notes from the team's meetings
    docs/history.md        every release since the first one
    samples/               logs to try things on, a small one and a whole month

## Test it

    node --test

There are no dependencies and nothing to install. Node 20 or newer.
