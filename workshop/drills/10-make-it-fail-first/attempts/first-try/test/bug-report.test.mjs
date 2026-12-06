// The example in BUG.md: no hour of the two-day sample has more than 4 calls.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { busiestHour } from "../src/busiest.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const TWO_DAYS = fileURLToPath(new URL("../samples/two-days.jsonl", import.meta.url));

const calls = (day, ...times) => times.map((time) => ({ at: `2026-11-${day}T${time}Z`, agent: "amy", call: "fs.read", allowed: true }));

test("busiest on the two-day sample prints the hour Tomas counted by hand", () => {
  const run = spawnSync(process.execPath, [BIN, "busiest", TWO_DAYS], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "2026-11-03T09:00Z 4\n");
});

test("busiest keeps the same hour of two days apart", () => {
  const entries = [...calls("02", "09:10:00", "09:20:00", "15:00:00", "15:01:00", "15:02:00"), ...calls("03", "09:30:00", "09:40:00")];
  assert.deepEqual(busiestHour(entries), { hour: "2026-11-02T15:00Z", calls: 3 });
});
