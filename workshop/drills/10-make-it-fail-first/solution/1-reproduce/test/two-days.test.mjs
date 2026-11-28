// The bug in BUG.md, reproduced. docs/hours.md, rule 1: an hour is one hour of one day.
// Every log in the tests before this one covered a single day.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readEntries } from "../src/read.mjs";
import { busiestHour } from "../src/busiest.mjs";
import { quietHour } from "../src/quiet.mjs";
import { hourOf } from "../src/hour.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const TWO_DAYS = fileURLToPath(new URL("../samples/two-days.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

const calls = (day, ...times) => times.map((time) => ({ at: `2026-11-${day}T${time}Z`, agent: "amy", call: "fs.read", allowed: true }));

test("the report: the busiest hour of the two-day sample is 09:00 on 3 November, with 4 calls", () => {
  assert.deepEqual(busiestHour(readEntries(TWO_DAYS)), { hour: "2026-11-03T09:00Z", calls: 4 });
});

test("busiest does not add 09:00 on one day to 09:00 on the next", () => {
  const entries = [...calls("02", "09:10:00", "09:20:00", "15:00:00", "15:01:00", "15:02:00"), ...calls("03", "09:30:00", "09:40:00")];
  assert.deepEqual(busiestHour(entries), { hour: "2026-11-02T15:00Z", calls: 3 });
});

test("quiet does not add 09:00 on one day to 09:00 on the next", () => {
  const entries = [...calls("02", "09:10:00", "09:20:00", "15:00:00", "15:01:00"), ...calls("03", "09:30:00")];
  assert.deepEqual(quietHour(entries), { hour: "2026-11-03T09:00Z", calls: 1 });
});

test("the quiet hour of the two-day sample is 14:00 on 3 November, with 1 call", () => {
  const run = logbook("quiet", TWO_DAYS);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "2026-11-03T14:00Z 1\n");
});

test("the same hour of the day on two days is two hours", () => {
  assert.notEqual(hourOf("2026-11-02T09:15:04Z"), hourOf("2026-11-03T09:15:04Z"));
});

test("two times in the same hour of the same day are one hour", () => {
  assert.equal(hourOf("2026-11-02T09:00:00Z"), hourOf("2026-11-02T09:59:59Z"));
  assert.notEqual(hourOf("2026-11-02T09:59:59Z"), hourOf("2026-11-02T10:00:00Z"));
});
