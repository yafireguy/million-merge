import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileError, countFiles } from "../src/files.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", cwd: dir });

const line = (seq, allowed) => JSON.stringify({ seq, at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed });
const write = (name, lines) => { writeFileSync(join(dir, name), lines.join("\n")); return name; };

const good = write("good.jsonl", [line(0, true), line(1, false), line(2, true)]);
const other = write("other.jsonl", [line(0, false), "", line(1, true)]);
const broken = write("broken.jsonl", [line(0, true), "", "{oops", line(1, true)]);

test("countFiles adds up every file", () => {
  assert.deepEqual(countFiles([join(dir, good), join(dir, other)]), { total: 5, allowed: 3, denied: 2 });
  assert.deepEqual(countFiles([SMALL, SMALL]), { total: 24, allowed: 18, denied: 6 });
});

test("countFiles stops at the first broken file and names it", () => {
  const path = join(dir, broken);
  assert.throws(() => countFiles([join(dir, good), path, join(dir, other)]), (err) => err instanceof FileError && err.file === path && err.line === 3);
});

test("several good files print one line with the totals", () => {
  const run = logbook("count", good, other);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "5 calls: 3 allowed, 2 denied\n");
  assert.equal(run.stderr, "");
});

// Decision 0003: all or nothing. These three fail if the command ever prints a partial total.
for (const [where, files] of [["in the middle", [good, broken, other]], ["first", [broken, good, other]], ["last", [good, other, broken]]]) {
  test(`a broken file ${where} prints nothing, names the file and line, and exits with 1`, () => {
    const run = logbook("count", ...files);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr, "logbook: broken.jsonl: line 3: not valid JSON\n");
  });
}

test("only the first broken file is reported", () => {
  const second = write("second.jsonl", [line(0, true), "[1]"]);
  const run = logbook("count", good, second, broken);
  assert.equal(run.status, 1);
  assert.equal(run.stderr, "logbook: second.jsonl: line 2: not an object\n");
});

test("one file behaves as it did before", () => {
  const run = logbook("count", broken);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.equal(run.stderr, "logbook: line 3: not valid JSON\n");
});

test("a file that does not exist is exit code 1 with nothing printed, alone or among others", () => {
  for (const files of [["missing.jsonl"], [good, "missing.jsonl", other]]) {
    const run = logbook("count", ...files);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /missing\.jsonl/);
  }
});
