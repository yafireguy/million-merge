import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { countReasons } from "../src/reasons.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const allowed = () => ({ at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed: true });
const denied = (reason) => ({ ...allowed(), allowed: false, reason });
const logFile = (name, lines) => {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n"));
  return path;
};
const reasons = (path) => spawnSync(process.execPath, [BIN, "reasons", path], { encoding: "utf8" });

test("most first, and a tie goes A to Z", () => {
  const entries = [denied("rate"), allowed(), denied("policy"), denied("budget"), denied("policy"), allowed()];
  assert.deepEqual(countReasons(entries), [
    { reason: "policy", count: 2 },
    { reason: "budget", count: 1 },
    { reason: "rate", count: 1 },
  ]);
});

test("allowed calls are not counted", () => {
  assert.deepEqual(countReasons([allowed(), allowed()]), []);
});

test("the command prints one reason per line", () => {
  const run = reasons(logFile("ok.jsonl", [denied("rate"), "", denied("policy"), allowed(), denied("policy")].map((e) => (e ? JSON.stringify(e) : ""))));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "policy 2\nrate 1\n");
});

test("a log with no denied calls prints nothing", () => {
  const run = reasons(logFile("calm.jsonl", [JSON.stringify(allowed())]));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
});

test("a broken line and a missing file give exit code 1, as for count", () => {
  const broken = reasons(logFile("broken.jsonl", [JSON.stringify(denied("policy")), "{oops"]));
  assert.equal(broken.status, 1);
  assert.equal(broken.stdout, "");
  assert.match(broken.stderr, /line 2/);
  assert.equal(reasons(join(dir, "nope.jsonl")).status, 1);
});
