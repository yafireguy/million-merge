import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport } from "../src/report.mjs";

const call = (agent, allowed) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed });

test("the report has a line for each agent and a total", () => {
  const text = formatReport([call("amy", true), call("amy", false), call("bob", true), call("bob", true)]);
  assert.match(text, /amy\s+2\s+1\s+50/);
  assert.match(text, /bob\s+2\s+0\s+0/);
  assert.match(text, /4 calls/);
});
