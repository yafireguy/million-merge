import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { quietHour } from "../src/quiet.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

const calls = (...times) => times.map((time) => ({ at: `2026-11-02T${time}Z`, agent: "amy", call: "fs.read", allowed: true }));

test("the hour with the fewest calls is the quiet one", () => {
  const entries = calls("08:10:00", "08:40:00", "09:00:00", "10:00:00", "10:30:00", "10:45:00");
  assert.deepEqual(quietHour(entries), { hour: "2026-11-02T09:00Z", calls: 1 });
});

test("an hour with no calls is never the quiet one", () => {
  const entries = calls("08:10:00", "08:40:00", "12:00:00", "12:01:00", "12:02:00");
  assert.deepEqual(quietHour(entries), { hour: "2026-11-02T08:00Z", calls: 2 });
});

test("a tie goes to the earlier hour, whatever the order of the lines", () => {
  const entries = calls("14:00:00", "08:15:00", "11:00:00", "11:30:00");
  assert.deepEqual(quietHour(entries), { hour: "2026-11-02T08:00Z", calls: 1 });
});

test("denied calls count", () => {
  const entries = [...calls("08:10:00", "08:20:00"), ...calls("09:00:00", "09:20:00", "09:40:00").map((entry) => ({ ...entry, allowed: false, reason: "policy" }))];
  assert.deepEqual(quietHour(entries), { hour: "2026-11-02T08:00Z", calls: 2 });
});

test("an empty log has no quiet hour", () => {
  assert.equal(quietHour([]), null);
});

test("quiet prints the hour and its calls for the sample", () => {
  const run = logbook("quiet", SMALL);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "2026-11-02T09:00Z 12\n");
});

test("quiet prints nothing for an empty log", () => {
  const dir = mkdtempSync(join(tmpdir(), "logbook-"));
  try {
    writeFileSync(join(dir, "empty.jsonl"), "");
    const run = logbook("quiet", join(dir, "empty.jsonl"));
    assert.equal(run.status, 0);
    assert.equal(run.stdout, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
