// TASK.md: the text report must not change. This records it for the sample log.

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readEntries } from "../src/read.mjs";
import { formatReport } from "../src/report.mjs";

const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));

test("the text report for the sample log is unchanged", () => {
  assert.equal(formatReport(readEntries(SMALL)), [
    "agent         calls denied      %",
    "janitor           3      2     67",
    "researcher        5      1     20",
    "builder           4      0      0",
    "12 calls",
    "",
  ].join("\n"));
});

test("an empty log still prints `no calls`", () => {
  assert.equal(formatReport([]), "no calls\n");
});
