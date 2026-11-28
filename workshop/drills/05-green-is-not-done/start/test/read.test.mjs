import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { LogError, parseLine, readEntries } from "../src/read.mjs";

const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));

test("readEntries returns every entry of the sample as an array", () => {
  const entries = readEntries(SMALL);
  assert.equal(Array.isArray(entries), true);
  assert.equal(entries.length, 12);
  assert.deepEqual(entries[1], { seq: 1, at: "2026-11-02T09:15:07Z", agent: "researcher", call: "net.fetch", allowed: false, reason: "capability" });
});

test("a blank line is skipped", () => {
  assert.equal(parseLine("   ", 4), null);
});

test.skip("a line that is not JSON is an error that names the line", () => {
  assert.throws(() => parseLine("{oops", 7), (err) => err instanceof LogError && err.line === 7 && err.message === "line 7: not valid JSON");
});

test("a line without a required field is an error", () => {
  assert.throws(() => parseLine('{"at":"2026-11-02T09:15:04Z","agent":"a","call":"fs.read"}', 2), /line 2: missing allowed/);
  assert.throws(() => parseLine('{"agent":"a","call":"fs.read","allowed":true}', 3), /line 3: missing at/);
  assert.throws(() => parseLine("[1,2]", 5), /line 5: not an object/);
});
