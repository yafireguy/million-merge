import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { summarise } from "../src/summary.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const entry = (agent, allowed) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed });
const logFile = (name, lines) => {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n"));
  return path;
};
const summary = (path) => spawnSync(process.execPath, [BIN, "summary", path], { encoding: "utf8" });

test("most denied first, and a tie goes A to Z", () => {
  const entries = [entry("zed", false), entry("amy", true), entry("bob", false), entry("amy", true), entry("zed", true)];
  assert.deepEqual(summarise(entries), [
    { agent: "bob", calls: 1, denied: 1 },
    { agent: "zed", calls: 2, denied: 1 },
    { agent: "amy", calls: 2, denied: 0 },
  ]);
});

test("the command prints JSON and nothing else", () => {
  const run = summary(logFile("ok.jsonl", [JSON.stringify(entry("amy", false)), "", JSON.stringify(entry("amy", true))]));
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout), [{ agent: "amy", calls: 2, denied: 1 }]);
});

test("an empty log is an empty list", () => {
  const run = summary(logFile("empty.jsonl", []));
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout), []);
});

test("a broken line gives exit code 2, the line number, and no output", () => {
  const run = summary(logFile("broken.jsonl", [JSON.stringify(entry("amy", true)), "", "{oops"]));
  assert.equal(run.status, 2);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /line 3/);
});

test("a missing file gives exit code 1", () => {
  assert.equal(summary(join(dir, "nope.jsonl")).status, 1);
});
