import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eachEntry } from "../src/each.mjs";
import { LogError, readEntries } from "../src/read.mjs";

const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const line = (seq) => JSON.stringify({ seq, at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed: seq % 2 === 0 });

test("gives the same entries as readEntries", () => {
  assert.deepEqual([...eachEntry(SMALL)], readEntries(SMALL));
});

test("a line split across two pieces is read whole", () => {
  assert.deepEqual([...eachEntry(SMALL, { chunkBytes: 7 })], readEntries(SMALL));
});

test("a broken line reports its line number, blank lines counted", () => {
  const path = join(dir, "broken.jsonl");
  writeFileSync(path, [line(0), "", line(1), "{oops", line(2)].join("\n"));
  assert.throws(() => [...eachEntry(path, { chunkBytes: 16 })], (err) => err instanceof LogError && err.line === 4);
});

test("a file with no newline at the end keeps its last entry", () => {
  const path = join(dir, "no-newline.jsonl");
  writeFileSync(path, [line(0), line(1)].join("\n"));
  assert.equal([...eachEntry(path)].length, 2);
});
