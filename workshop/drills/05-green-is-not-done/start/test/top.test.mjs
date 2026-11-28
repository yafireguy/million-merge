import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { topAgents } from "../src/top.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });
const calls = (...agents) => agents.map((agent) => ({ agent, call: "fs.read", allowed: true }));

test("topAgents puts the agent with the most calls first", () => {
  const entries = calls("amy", "bo", "cy", "bo", "cy", "cy");
  assert.deepEqual(topAgents(entries, 3), [["cy", 3], ["bo", 2], ["amy", 1]]);
});

test("topAgents keeps no more agents than the limit", () => {
  const entries = calls("amy", "bo", "cy", "bo", "cy", "cy");
  assert.deepEqual(topAgents(entries, 2), [["cy", 3], ["bo", 2]]);
  assert.equal(topAgents(entries, 10).length, 3);
});

test("topAgents gives an empty list for an empty log", () => {
  assert.deepEqual(topAgents([], 3), []);
});

test("top prints the three busiest agents of the sample", () => {
  const run = logbook("top", SMALL);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "researcher 5\nbuilder 4\njanitor 3\n");
});

test("top --limit 1 prints one agent", () => {
  const run = logbook("top", SMALL, "--limit", "1");
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "researcher 5\n");
});

test("top with a limit that is not a whole number prints the usage and fails", () => {
  for (const bad of ["many", "0", "-2", "1.5"]) {
    const run = logbook("top", SMALL, "--limit", bad);
    assert.equal(run.status, 1, bad);
    assert.equal(run.stdout, "", bad);
    assert.match(run.stderr, /usage: logbook/, bad);
  }
});
