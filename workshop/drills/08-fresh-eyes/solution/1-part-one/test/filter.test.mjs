import { test } from "node:test";
import assert from "node:assert/strict";
import { filterEntries } from "../src/filter.mjs";

const ENTRIES = [
  { agent: "builder", allowed: true },
  { agent: "Builder", allowed: false },
  { agent: "builder-2", allowed: true },
  { agent: "builder", allowed: false },
];

test("with no filter every entry is kept", () => {
  assert.deepEqual(filterEntries(ENTRIES), ENTRIES);
  assert.deepEqual(filterEntries(ENTRIES, {}), ENTRIES);
});

test("an agent filter keeps only that agent's entries", () => {
  assert.deepEqual(filterEntries(ENTRIES, { agent: "builder" }), [ENTRIES[0], ENTRIES[3]]);
});

test("the agent name is matched exactly, capitals and all", () => {
  assert.deepEqual(filterEntries(ENTRIES, { agent: "Builder" }), [ENTRIES[1]]);
  assert.deepEqual(filterEntries(ENTRIES, { agent: "BUILDER" }), []);
});

test("a part of a name is not a match", () => {
  assert.deepEqual(filterEntries(ENTRIES, { agent: "build" }), []);
  assert.deepEqual(filterEntries(ENTRIES, { agent: "builder-2" }), [ENTRIES[2]]);
});

test("an agent that is not in the log gives an empty list", () => {
  assert.deepEqual(filterEntries(ENTRIES, { agent: "courier" }), []);
});
