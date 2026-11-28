// `level.mjs` is the accept command that fails until a new level is there.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { levelProblems, solutionPath } from "./level.mjs";

const SCRIPT = fileURLToPath(new URL("./level.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

test("level.mjs: a level is there when it is in the list and has a solution", () => {
  const ids = [1, 2, 14];
  const hasSolution = (n) => n !== 14;
  assert.deepEqual(levelProblems(2, { ids, hasSolution }), []);
  const unlisted = levelProblems(11, { ids, hasSolution });
  assert.equal(unlisted.length, 1);
  assert.match(unlisted[0], /Level 11 is not in the level list yet/);
  assert.match(levelProblems(14, { ids, hasSolution })[0], /no reference solution yet.*tools\/yard\/solutions\/14\.js/);
  assert.equal(levelProblems(15, { ids, hasSolution: () => false }).length, 2);
  assert.match(levelProblems(NaN, { ids, hasSolution })[0], /by its number/);
  assert.equal(solutionPath(3), "tools/yard/solutions/03.js");
});

test("level.mjs: the command passes for a level that exists and fails, in plain words, for one that does not", () => {
  const there = run("1");
  assert.equal(there.status, 0, there.stderr);
  assert.match(there.stdout, /Level 1 is in the list and has a reference solution/);
  const missing = run("9999");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Level 9999 is not in the level list yet/);
  assert.doesNotMatch(missing.stderr, /\n\s+at /, "no stack trace");
  assert.equal(run().status, 1);
  assert.equal(run("eleven").status, 1);
});
