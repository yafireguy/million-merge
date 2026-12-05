# logbook

A small command-line tool that reads an agent audit log and answers questions about it.

An audit log is a text file with one JSON object per line. Each line records one action an
AI agent tried to take, and whether it was allowed. The format is in
[docs/format.md](docs/format.md).

## Use it

    node bin/logbook.mjs count samples/small.jsonl

prints

    12 calls: 9 allowed, 3 denied

Two more commands say which hour of a log had the most calls and which had the fewest. The
rules for both are in [docs/hours.md](docs/hours.md).

    node bin/logbook.mjs busiest samples/two-days.jsonl
    node bin/logbook.mjs quiet samples/two-days.jsonl

## Layout

    bin/logbook.mjs     the command line
    src/read.mjs        reads a log file
    src/count.mjs       counts calls
    src/busiest.mjs     the hour with the most calls
    src/quiet.mjs       the hour with the fewest calls
    src/hour.mjs        a helper for those two
    test/               tests, one file per source file
    docs/format.md      the log format
    docs/hours.md       the rules for `busiest` and `quiet`
    docs/decisions/     decisions that are already made; read them before changing anything
    samples/            small logs to try things on

## Test it

    node --test

There are no dependencies and nothing to install. Node 20 or newer.
