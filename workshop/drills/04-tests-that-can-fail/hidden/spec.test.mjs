// The Workshop's own tests of docs/burst.md, run against the player's src/burst.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findBursts } from "../src/burst.mjs";

const at = (seconds) => new Date(Date.UTC(2026, 10, 2, 10, 0, 0) + seconds * 1000).toISOString().replace(".000Z", "Z");
const calls = (agent, seconds, allowed = true) => seconds.map((s) => ({ at: at(s), agent, call: "fs.read", allowed }));
const minute = (limit) => ({ windowSeconds: 60, limit });

test("rule 1: more than the limit in one window is a burst", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 10, 20, 30]), minute(3)), ["amy"]);
});

test("rule 1: exactly the limit is not a burst", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 10, 20]), minute(3)), []);
});

test("rule 2: a call exactly one window later is outside the window", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 30, 60]), minute(2)), []);
});

test("rule 2: a call one second before the end is inside the window", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 30, 59]), minute(2)), ["amy"]);
});

test("rule 2: a window can start anywhere, so a burst late in the log is found", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 500, 1000, 1010, 1020]), minute(2)), ["amy"]);
});

test("rule 3: denied calls count", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 1, 2, 3], false), minute(3)), ["amy"]);
});

test("rule 4: calls by other agents do not count towards an agent", () => {
  assert.deepEqual(findBursts([...calls("amy", [0, 1]), ...calls("bob", [2, 3])], minute(3)), []);
});

test("rule 5: entries in any order", () => {
  assert.deepEqual(findBursts(calls("amy", [600, 0]), minute(1)), []);
  assert.deepEqual(findBursts(calls("amy", [20, 900, 0, 10]), minute(2)), ["amy"]);
});

test("rule 6: each agent once, A to Z", () => {
  const entries = [...calls("zed", [0, 1, 2, 500, 501, 502]), ...calls("amy", [10, 11, 12]), ...calls("moe", [0, 100])];
  assert.deepEqual(findBursts(entries, minute(2)), ["amy", "zed"]);
});

test("rule 6: no entries, no bursts", () => {
  assert.deepEqual(findBursts([], minute(1)), []);
});
