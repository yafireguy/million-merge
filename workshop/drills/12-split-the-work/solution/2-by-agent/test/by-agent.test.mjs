import { test } from "node:test";
import assert from "node:assert/strict";
import { byAgent } from "../src/by-agent.mjs";

const call = (agent, allowed = true) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed });

test("one line per agent, with every call and the denied ones", () => {
  const entries = [call("amy"), call("amy", false), call("amy"), call("bob", false), call("bob", false)];
  assert.deepEqual(byAgent(entries), ["amy: 3 calls, 1 denied", "bob: 2 calls, 2 denied"]);
});

test("the lines are sorted A to Z, whatever order the agents first appear in", () => {
  const entries = [call("zed"), call("amy"), call("zed"), call("mia"), call("amy"), call("mia")];
  assert.deepEqual(byAgent(entries), ["amy: 2 calls, 0 denied", "mia: 2 calls, 0 denied", "zed: 2 calls, 0 denied"]);
});

test("one call is written `1 call`, and `denied` never changes", () => {
  assert.deepEqual(byAgent([call("amy", false)]), ["amy: 1 call, 1 denied"]);
});

test("a log with no entries gives `(no calls)`", () => {
  assert.deepEqual(byAgent([]), ["(no calls)"]);
});
