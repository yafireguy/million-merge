import { countCalls } from "./count.mjs";
import { LogError, readEntries } from "./read.mjs";

/** A broken line in one of several log files. The message names the file as it was given. */
export class FileError extends Error {
  constructor(file, cause) {
    super(`${file}: ${cause.message}`);
    this.name = "FileError";
    this.file = file;
    this.line = cause.line;
  }
}

/**
 * Count the calls in several log files together.
 * All or nothing: the first broken line stops the count and no total is returned.
 * See docs/decisions/0003-one-broken-file-stops-the-count.md.
 */
export function countFiles(paths) {
  const sum = { total: 0, allowed: 0, denied: 0 };
  for (const path of paths) {
    let counts;
    try {
      counts = countCalls(readEntries(path));
    } catch (err) {
      if (err instanceof LogError) throw new FileError(path, err);
      throw err;
    }
    sum.total += counts.total;
    sum.allowed += counts.allowed;
    sum.denied += counts.denied;
  }
  return sum;
}
