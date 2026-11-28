# 0002. `readEntries` keeps its shape

- Status: Accepted

## Decision

`readEntries(path)` in `src/read.mjs` stays as it is: it takes a path, reads the whole file,
and returns an array of entries. It is not made asynchronous and it does not return an
iterator or a stream.

## Why

Three other teams import it in scripts we cannot see or change. They call it on small files
and index into the array it returns.

## Consequences

Anything that needs to read a log differently is a new function beside it. `readEntries`
itself is not touched.
