import { test } from "node:test";
import assert from "node:assert/strict";
import { findBursts } from "../src/burst.mjs";

const at = (seconds) => new Date(Date.UTC(2026, 10, 2, 10, 0, 0) + seconds * 1000).toISOString().replace(".000Z", "Z");
const calls = (agent, seconds, allowed = true) => seconds.map((s) => ({ at: at(s), agent, call: "fs.read", allowed }));
const minute = (limit) => ({ windowSeconds: 60, limit });

test("more than the limit in one window is a burst", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 10, 20, 30]), minute(3)), ["amy"]);
});

test("exactly the limit is not a burst", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 10, 20]), minute(3)), []);
});

test("a call exactly one window later is outside the window", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 30, 60]), minute(2)), []);
});

test("a call one second before the end is inside the window", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 30, 59]), minute(2)), ["amy"]);
});

test("a window can start anywhere, so a burst late in the log is found", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 500, 1000, 1010, 1020]), minute(2)), ["amy"]);
});

test("denied calls count", () => {
  assert.deepEqual(findBursts(calls("amy", [0, 1, 2, 3], false), minute(3)), ["amy"]);
});

test("calls by other agents do not count towards an agent", () => {
  assert.deepEqual(findBursts([...calls("amy", [0, 1]), ...calls("bob", [2, 3])], minute(3)), []);
});

test("entries in any order", () => {
  assert.deepEqual(findBursts(calls("amy", [600, 0]), minute(1)), []);
  assert.deepEqual(findBursts(calls("amy", [20, 900, 0, 10]), minute(2)), ["amy"]);
});

test("each agent once, A to Z", () => {
  const entries = [...calls("zed", [0, 1, 2, 500, 501, 502]), ...calls("amy", [10, 11, 12]), ...calls("moe", [0, 100])];
  assert.deepEqual(findBursts(entries, minute(2)), ["amy", "zed"]);
});

test("no entries, no bursts", () => {
  assert.deepEqual(findBursts([], minute(1)), []);
});
