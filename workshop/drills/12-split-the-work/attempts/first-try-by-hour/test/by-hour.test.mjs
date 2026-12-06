import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { byHour } from "../src/by-hour.mjs";

const at = (time, allowed = true) => ({ at: time, agent: "amy", call: "fs.read", allowed });

test("the hour is the first 13 characters of `at`, and every call counts", () => {
  const entries = [at("2026-11-02T09:00:00Z"), at("2026-11-02T09:59:59Z", false), at("2026-11-02T10:00:00Z"), at("2026-11-02T10:30:00Z")];
  assert.deepEqual(byHour(entries), ["2026-11-02T09: 2 calls", "2026-11-02T10: 2 calls"]);
});

test("an hour with no calls has no line", () => {
  const entries = [at("2026-11-02T09:10:00Z"), at("2026-11-02T09:20:00Z"), at("2026-11-02T12:00:00Z"), at("2026-11-02T12:01:00Z")];
  assert.deepEqual(byHour(entries), ["2026-11-02T09: 2 calls", "2026-11-02T12: 2 calls"]);
});

test("one call is written `1 call`", () => {
  assert.deepEqual(byHour([at("2026-11-02T09:15:04Z")]), ["2026-11-02T09: 1 call"]);
});

test("the lines are earliest first, across days, whatever the order of the log", () => {
  const entries = [at("2026-11-03T00:05:00Z"), at("2026-11-02T23:59:00Z"), at("2026-11-03T00:10:00Z"), at("2026-11-02T08:00:00Z"), at("2026-11-02T23:00:00Z")];
  assert.deepEqual(byHour(entries), ["2026-11-02T08: 1 call", "2026-11-02T23: 2 calls", "2026-11-03T00: 2 calls"]);
});

test("a log with no entries gives `(no calls)`", () => {
  assert.deepEqual(byHour([]), ["(no calls)"]);
});

test("`logbook digest` prints the section under its heading", () => {
  const bin = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
  const small = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
  const run = spawnSync(process.execPath, [bin, "digest", small], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "== By hour ==\n2026-11-02T09: 12 calls\n");
});
