import { test } from "node:test";
import assert from "node:assert/strict";
import { findBursts } from "../src/burst.mjs";

const call = (agent, at, allowed = true) => ({ at, agent, call: "fs.read", allowed });
const options = { windowSeconds: 60, limit: 3 };

test("returns a list", () => {
  assert.ok(Array.isArray(findBursts([call("amy", "2026-11-02T10:00:00Z")], options)));
});

test("finds an agent that bursts", () => {
  const entries = [];
  for (let second = 0; second < 10; second++) entries.push(call("amy", `2026-11-02T10:00:0${second}Z`));
  assert.ok(findBursts(entries, options).includes("amy"));
});

test("a quiet agent is not reported", () => {
  const entries = [call("amy", "2026-11-02T10:00:00Z"), call("amy", "2026-11-02T11:00:00Z"), call("amy", "2026-11-02T12:00:00Z")];
  assert.deepEqual(findBursts(entries, options), []);
});

test("an empty log has no bursts", () => {
  assert.deepEqual(findBursts([], options), []);
});

test("denied calls are handled", () => {
  const entries = [call("amy", "2026-11-02T10:00:00Z", false), call("amy", "2026-11-02T10:00:01Z", false)];
  assert.ok(findBursts(entries, options));
});

test("the window has an end", () => {
  const entries = [call("amy", "2026-11-02T10:00:00Z"), call("amy", "2026-11-02T10:01:01Z")];
  assert.deepEqual(findBursts(entries, { windowSeconds: 60, limit: 2 }), []);
});

test("several agents", () => {
  const entries = [call("amy", "2026-11-02T10:00:00Z"), call("bob", "2026-11-02T10:00:01Z")];
  assert.equal(findBursts(entries, options).length, 0);
});
