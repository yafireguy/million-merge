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

const prints = (run, line) => {
  assert.equal(run.status, 0);
  assert.equal(run.stdout, `${line}\n`);
};

test("--agent counts only that agent's calls", () => {
  prints(logbook("count", SMALL, "--agent", "janitor"), "3 calls: 1 allowed, 2 denied");
});

test("--agent with different capitals matches nothing", () => {
  prints(logbook("count", SMALL, "--agent", "Janitor"), "0 calls: 0 allowed, 0 denied");
});

test("an agent that is not in the log is not an error", () => {
  const run = logbook("count", SMALL, "--agent", "courier");
  prints(run, "0 calls: 0 allowed, 0 denied");
  assert.equal(run.stderr, "");
});

test("a flag with no value prints the usage and fails", () => {
  usageError(logbook("count", SMALL, "--agent"));
  usageError(logbook("count", SMALL, "--since"));
});

test("a flag that does not exist prints the usage and fails", () => {
  usageError(logbook("count", SMALL, "--loud"));
  usageError(logbook("count", SMALL, "--agent", "janitor", "--until", "2026-11-02T09:15:20Z"));
});

test("count with no flags is unchanged", () => {
  prints(logbook("count", SMALL), "12 calls: 9 allowed, 3 denied");
});

test("--since counts the calls from that time on, and the time itself is included", () => {
  prints(logbook("count", SMALL, "--since", "2026-11-02T09:15:22Z"), "6 calls: 5 allowed, 1 denied");
  prints(logbook("count", SMALL, "--since", "2026-11-02T09:15:23Z"), "5 calls: 4 allowed, 1 denied");
});

test("--since after the last call is not an error", () => {
  prints(logbook("count", SMALL, "--since", "2026-11-03T00:00:00Z"), "0 calls: 0 allowed, 0 denied");
});

test("both flags together, in either order", () => {
  prints(logbook("count", SMALL, "--agent", "janitor", "--since", "2026-11-02T09:15:22Z"), "2 calls: 1 allowed, 1 denied");
  prints(logbook("count", SMALL, "--since", "2026-11-02T09:15:22Z", "--agent", "janitor"), "2 calls: 1 allowed, 1 denied");
});

test("a --since value that is not a time is an error that names the value", () => {
  for (const value of ["yesterday", "2026-13-02T09:15:22Z"]) {
    const run = logbook("count", SMALL, "--since", value);
    assert.equal(run.status, 1, value);
    assert.equal(run.stdout, "", value);
    assert.ok(run.stderr.includes(value), value);
  }
});

test("a date alone, or a time without the Z, is the same error", () => {
  for (const value of ["2026-11-02", "2026-11-02T09:15:22"]) {
    const run = logbook("count", SMALL, "--since", value);
    assert.equal(run.status, 1, value);
    assert.equal(run.stdout, "", value);
    assert.ok(run.stderr.includes(value), value);
  }
});
