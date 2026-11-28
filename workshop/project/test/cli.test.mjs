import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

test("count prints one line for the sample", () => {
  const run = logbook("count", SMALL);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "12 calls: 9 allowed, 3 denied\n");
});

test("no command prints the usage and fails", () => {
  const run = logbook();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /usage: logbook/);
});
