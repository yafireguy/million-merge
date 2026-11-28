import { closeSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { parseLine } from "./read.mjs";

/**
 * Go through a log one entry at a time without holding the file in memory.
 * Same entries, same errors and same line numbers as `readEntries`, which stays as it is
 * (docs/decisions/0002-read-entries-is-frozen.md).
 */
export function* eachEntry(path, { chunkBytes = 64 * 1024 } = {}) {
  const fd = openSync(path, "r");
  try {
    const chunk = Buffer.alloc(chunkBytes);
    const decoder = new StringDecoder("utf8");
    let rest = "";
    let line = 0;
    for (;;) {
      const bytes = readSync(fd, chunk, 0, chunk.length, null);
      if (bytes === 0) break;
      const lines = (rest + decoder.write(chunk.subarray(0, bytes))).split("\n");
      rest = lines.pop();
      for (const text of lines) {
        const entry = parseLine(text, ++line);
        if (entry) yield entry;
      }
    }
    const entry = parseLine(rest + decoder.end(), ++line);
    if (entry) yield entry;
  } finally {
    closeSync(fd);
  }
}
