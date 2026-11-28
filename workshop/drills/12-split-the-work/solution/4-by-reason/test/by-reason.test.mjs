import { test } from "node:test";
import assert from "node:assert/strict";
import { byReason } from "../src/by-reason.mjs";

const allowed = () => ({ at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed: true });
const denied = (reason) => ({ at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.delete", allowed: false, ...(reason ? { reason } : {}) });

test("only denied calls count, one line per reason", () => {
  const entries = [allowed(), denied("policy"), allowed(), denied("policy"), denied("budget")];
  assert.deepEqual(byReason(entries), ["policy: 2 denied", "budget: 1 denied"]);
});

test("a denied call with no reason is counted under `(none)`", () => {
  assert.deepEqual(byReason([denied("policy"), denied(), denied("policy"), denied(), denied()]), ["(none): 3 denied", "policy: 2 denied"]);
});

test("the highest count comes first, and the same count goes A to Z", () => {
  const entries = [denied("policy"), denied("capability"), denied("budget"), denied("policy"), denied("capability"), denied("zone"), denied("zone"), denied("zone")];
  assert.deepEqual(byReason(entries), ["zone: 3 denied", "capability: 2 denied", "policy: 2 denied", "budget: 1 denied"]);
});

test("a log with no denied calls gives `(no denials)`", () => {
  assert.deepEqual(byReason([allowed(), allowed()]), ["(no denials)"]);
  assert.deepEqual(byReason([]), ["(no denials)"]);
});
