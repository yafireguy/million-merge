// The CSV format of the report, rule by rule from TASK.md, and the `--format` option.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { formatCsv, formatReport, summarise } from "../src/report.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

/** `total` calls by one agent, the first `denied` of them denied. */
const calls = (agent, total, denied = 0) => Array.from({ length: total }, (_, i) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed: i >= denied }));
const csv = (entries) => formatCsv(summarise(entries));

test("a header, then one line for each agent, each line ending with a newline", () => {
  assert.equal(csv([...calls("amy", 4, 1), ...calls("bob", 2)]), "agent,calls,denied,percent\namy,4,1,25\nbob,2,0,0\n");
});

test("the agent with the most denials comes first", () => {
  assert.equal(csv([...calls("amy", 2), ...calls("bob", 5, 3), ...calls("moe", 4, 1)]), "agent,calls,denied,percent\nbob,5,3,60\nmoe,4,1,25\namy,2,0,0\n");
});

test("names are written in full, however long", () => {
  assert.equal(csv(calls("overnight-backup", 2, 1)), "agent,calls,denied,percent\novernight-backup,2,1,50\n");
});

test("a name with a comma or a double quote is wrapped in quotes, with its quotes doubled", () => {
  assert.equal(csv(calls("a \"b\", c", 1)), "agent,calls,denied,percent\n\"a \"\"b\"\", c\",1,0,0\n");
  assert.equal(csv(calls("smith, j", 1)), "agent,calls,denied,percent\n\"smith, j\",1,0,0\n");
});

test("an empty log gives the header alone", () => {
  assert.equal(csv([]), "agent,calls,denied,percent\n");
});

test("formatReport with the entries alone still returns the text report", () => {
  const entries = [...calls("amy", 4, 1), ...calls("bob", 2)];
  assert.equal(formatReport(entries), formatReport(entries, "text"));
  assert.match(formatReport(entries), /^agent {7} {2}calls denied {6}%\n/);
});

test("--format csv prints the CSV report, and --format text is the default", () => {
  const asCsv = logbook("report", SMALL, "--format", "csv");
  assert.equal(asCsv.status, 0);
  assert.match(asCsv.stdout, /^agent,calls,denied,percent\n/);
  assert.equal(logbook("report", SMALL, "--format", "text").stdout, logbook("report", SMALL).stdout);
});

test("an unknown format is an error", () => {
  const run = logbook("report", SMALL, "--format", "xml");
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /unknown format "xml"/);
});
