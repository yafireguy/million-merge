// Tests for the CSV format of the report, rule by rule from TASK.md, and for `--format`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { formatCsv, formatReport, formatText, reportRows } from "../src/report.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const logbook = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

/** `total` calls by one agent, the first `denied` of them denied. */
const calls = (agent, total, denied = 0) => Array.from({ length: total }, (_, i) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed: i >= denied }));
const csv = (entries) => formatCsv(reportRows(entries));

test("a header, then one line for each agent, each line ending with a newline", () => {
  assert.equal(csv([...calls("amy", 4, 1), ...calls("bob", 2)]), "agent,calls,denied,percent\namy,4,1,25\nbob,2,0,0\n");
});

test("the rows are in the same order as the text report", () => {
  const entries = [...calls("zoe", 2, 1), ...calls("walt", 2), ...calls("moe", 4, 1), ...calls("eve", 1), ...calls("bob", 5, 3)];
  assert.equal(csv(entries), "agent,calls,denied,percent\nbob,5,3,60\nmoe,4,1,25\nzoe,2,1,50\neve,1,0,0\nwalt,2,0,0\n");
});

test("names are written in full, however long", () => {
  const entries = [...calls("overnight-batch", 3, 1), ...calls("overnight-backup", 2, 1)];
  assert.equal(csv(entries), "agent,calls,denied,percent\novernight-backup,2,1,50\novernight-batch,3,1,33\n");
});

test("the percentage is the whole number the text report shows, rounded down", () => {
  assert.equal(csv([...calls("amy", 3, 2), ...calls("bob", 8, 5)]), "agent,calls,denied,percent\nbob,8,5,62\namy,3,2,66\n");
});

test("a name with a comma or a double quote is wrapped in quotes, with its quotes doubled", () => {
  const entries = [...calls("smith, j", 1), ...calls("the \"fixer\"", 1), ...calls("a \"b\", c", 1), ...calls("no quoting here", 1)];
  assert.equal(csv(entries), "agent,calls,denied,percent\n\"a \"\"b\"\", c\",1,0,0\nno quoting here,1,0,0\n\"smith, j\",1,0,0\n\"the \"\"fixer\"\"\",1,0,0\n");
});

test("an empty log gives the header alone", () => {
  assert.equal(csv([]), "agent,calls,denied,percent\n");
});

test("formatReport takes the format as a second argument, and text is the default", () => {
  const entries = [...calls("amy", 3, 2), ...calls("release-agent", 1)];
  assert.equal(formatReport(entries), formatText(reportRows(entries)));
  assert.equal(formatReport(entries, "text"), formatReport(entries));
  assert.equal(formatReport(entries, "csv"), "agent,calls,denied,percent\namy,3,2,66\nrelease-agent,1,0,0\n");
  assert.throws(() => formatReport(entries, "xml"), /unknown format "xml"/);
});

test("`logbook report <file> --format csv` prints the CSV and nothing more", () => {
  const run = logbook("report", SMALL, "--format", "csv");
  assert.equal(run.status, 0);
  assert.equal(run.stderr, "");
  assert.equal(run.stdout, "agent,calls,denied,percent\njanitor,3,2,66\nresearcher,5,1,20\nbuilder,4,0,0\n");
});

test("`--format text` is the same as no format", () => {
  assert.equal(logbook("report", SMALL, "--format", "text").stdout, logbook("report", SMALL).stdout);
});

test("an unknown format is an error on standard error, with exit code 1 and no report", () => {
  const run = logbook("report", SMALL, "--format", "xml");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /unknown format "xml"/);
  assert.equal(run.stdout, "");
});

test("anything else after the file is a usage error", () => {
  const run = logbook("report", SMALL, "--csv");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /usage: logbook/);
});
