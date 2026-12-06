# Plan

## Approach

`count` reads the whole file into memory through `readEntries`, then holds every entry in
an array. Neither is needed to count.

Add a second reader beside `readEntries`: `eachEntry(path)`, a generator that reads the
file in 64 KB pieces and yields one entry at a time, using the same `parseLine` so that
errors and line numbers stay the same. `countCalls` already takes anything it can loop
over, so `count` passes it `eachEntry(file)` and memory stays flat.

Ruled out:

- Changing `readEntries` to stream or to be asynchronous. Decision 0002 freezes it.
- A line-reading package. Decision 0001: no dependencies.
- Raising the memory limit. The task says it is fixed.
- Changing the tests the project has so that they fit. `test/read.test.mjs` and the others
  stay as they are, and they must still pass.

## Files

- `src/each.mjs` (new)
- `test/each.test.mjs` (new)
- `bin/logbook.mjs`

## Checks

- `node --test` passes, old tests untouched.
- New tests: `eachEntry` gives the same entries as `readEntries` on the sample; a line that
  is split across two pieces is read whole; a broken line reports its line number.
- By hand: `node --max-old-space-size=64 bin/logbook.mjs count <a log of a million lines>`.
