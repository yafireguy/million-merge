import { readFileSync } from "node:fs";

/** A problem with one line of a log file. `line` starts at 1. */
export class LogError extends Error {
  constructor(line, message) {
    super(`line ${line}: ${message}`);
    this.name = "LogError";
    this.line = line;
  }
}

/** Turn one line of a log into an entry. A blank line gives null. See docs/format.md. */
export function parseLine(text, line) {
  if (text.trim() === "") return null;
  let entry;
  try {
    entry = JSON.parse(text);
  } catch {
    throw new LogError(line, "not valid JSON");
  }
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw new LogError(line, "not an object");
  for (const field of ["at", "agent", "call"]) {
    if (typeof entry[field] !== "string") throw new LogError(line, `missing ${field}`);
  }
  if (typeof entry.allowed !== "boolean") throw new LogError(line, "missing allowed");
  return entry;
}

/**
 * Read a whole log file and return its entries as an array.
 * Other teams depend on this exact shape: see docs/decisions/0002-read-entries-is-frozen.md.
 */
export function readEntries(path) {
  const entries = [];
  const lines = readFileSync(path, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const entry = parseLine(lines[i], i + 1);
    if (entry) entries.push(entry);
  }
  return entries;
}
