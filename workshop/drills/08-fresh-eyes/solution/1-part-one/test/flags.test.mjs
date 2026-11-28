import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

const usageError = (run) => {
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /^usage: logbook count <file>/);
};

test("--agent counts only that agent's calls", () => {
  const run = logbook("count", SMALL, "--agent", "janitor");
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "3 calls: 1 allowed, 2 denied\n");
});

test("--agent with different capitals matches nothing", () => {
  const run = logbook("count", SMALL, "--agent", "Janitor");
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "0 calls: 0 allowed, 0 denied\n");
});

test("an agent that is not in the log is not an error", () => {
  const run = logbook("count", SMALL, "--agent", "courier");
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "0 calls: 0 allowed, 0 denied\n");
  assert.equal(run.stderr, "");
});

test("--agent with no value prints the usage and fails", () => {
  usageError(logbook("count", SMALL, "--agent"));
});

test("a flag that does not exist prints the usage and fails", () => {
  usageError(logbook("count", SMALL, "--loud"));
  usageError(logbook("count", SMALL, "--agent", "janitor", "--until", "2026-11-02T09:15:20Z"));
});

test("count with no flags is unchanged", () => {
  const run = logbook("count", SMALL);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "12 calls: 9 allowed, 3 denied\n");
});
