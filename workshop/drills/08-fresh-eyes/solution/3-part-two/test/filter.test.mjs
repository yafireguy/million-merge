import { test } from "node:test";
import assert from "node:assert/strict";
import { filterEntries, parseTime } from "../src/filter.mjs";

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

// Not in time order, as the real log is.
const TIMED = [
  { agent: "builder", at: "2026-11-02T10:00:00Z" },
  { agent: "janitor", at: "2026-11-02T08:00:00Z" },
  { agent: "builder", at: "2026-11-02T09:00:00Z" },
  { agent: "janitor", at: "2026-11-02T09:30:00Z" },
  { agent: "builder", at: "2026-11-02T08:59:59Z" },
];
const since = (text) => ({ since: parseTime(text) });

test("since keeps the calls made at or after the time, wherever they are in the log", () => {
  assert.deepEqual(filterEntries(TIMED, since("2026-11-02T09:10:00Z")), [TIMED[0], TIMED[3]]);
});

test("since is inclusive: a call made exactly at the time is kept", () => {
  assert.deepEqual(filterEntries(TIMED, since("2026-11-02T09:00:00Z")), [TIMED[0], TIMED[2], TIMED[3]]);
});

test("a time after the last call keeps nothing", () => {
  assert.deepEqual(filterEntries(TIMED, since("2026-11-02T10:00:01Z")), []);
});

test("with both filters an entry must match both", () => {
  assert.deepEqual(filterEntries(TIMED, { agent: "builder", ...since("2026-11-02T09:00:00Z") }), [TIMED[0], TIMED[2]]);
});

test("parseTime reads the form the log uses", () => {
  assert.equal(parseTime("2026-11-02T09:15:04Z"), Date.UTC(2026, 10, 2, 9, 15, 4));
});

test("parseTime refuses everything else", () => {
  for (const text of ["yesterday", "", "2026-11-02", "2026-11-02T09:15:04", "2026-11-02 09:15:04Z", "2026-13-02T09:15:04Z", "2026-11-02T25:15:04Z", "12345"]) {
    assert.equal(parseTime(text), null, text);
  }
});
