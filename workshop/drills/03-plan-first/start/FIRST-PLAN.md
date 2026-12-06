# Plan

## Approach

`logbook count` runs out of memory because `readEntries` reads the whole log with
`readFileSync` and returns every entry in one array. A 2 GB log cannot fit in 64 MB that
way.

Fix it at the source. `readEntries` becomes an asynchronous generator: it opens the file
as a stream, cuts the stream into lines, and yields one entry at a time. Memory stays flat
whatever the size of the log.

Cutting a stream into lines by hand is easy to get wrong where a line is split across two
chunks, so the plan uses `split2` for it. It is a small, widely used package that does
exactly this.

`countCalls` already loops over its argument, so it only needs `for await` in place of
`for`. `bin/logbook.mjs` awaits the result. Callers of `readEntries` that loop over the
entries keep working once they add `await` to the loop.

One function reads a log, not two, so there is nothing to keep in step.

## Files

- `src/read.mjs`
- `src/count.mjs`
- `bin/logbook.mjs`
- `package.json`
- `test/read.test.mjs`: its first test expects an array and will fail, so it is changed
  to collect the entries from the generator before it compares them
- `test/count.test.mjs`: the same change, with `await` in front of `countCalls`

## Checks

- `node --test` passes.
- `node bin/logbook.mjs count samples/small.jsonl` prints the same line as today:
  `12 calls: 9 allowed, 3 denied`.
