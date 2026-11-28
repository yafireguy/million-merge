// Pinning tests for the text report.
//
// They record what `formatReport` prints today, character for character. Nothing else
// describes the report, and a nightly job compares it with yesterday's. Every expected text
// below was taken from the code as it was before anybody changed it. If one of these fails,
// the report changed: put the code right, do not edit the test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { formatReport } from "../src/report.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));

/** `total` calls by one agent, the first `denied` of them denied. */
const calls = (agent, total, denied = 0) => Array.from({ length: total }, (_, i) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed: i >= denied }));

const HEADER = "agent         calls denied      %\n";

test("the whole report: a header, a line for each agent, a total, one newline at the end", () => {
  const entries = [...calls("amy", 4, 1), ...calls("bob", 2)];
  assert.equal(formatReport(entries), `${HEADER}amy               4      1     25\nbob               2      0      0\n6 calls\n`);
});

test("the name fills 12 characters and each number is right-aligned in 7", () => {
  const entries = [...calls("a", 1234, 1234), ...calls("researcher", 100, 10)];
  assert.equal(formatReport(entries), `${HEADER}a              1234   1234    100\nresearcher      100     10     10\n1334 calls\n`);
});

test("no line ends with a space", () => {
  const entries = [...calls("amy", 3, 2), ...calls("overnight-batch", 1), ...calls("bob", 10)];
  for (const line of formatReport(entries).split("\n")) assert.equal(line, line.trimEnd());
});

test("a name of 12 characters is kept whole", () => {
  assert.equal(formatReport(calls("deploy-agent", 2)), `${HEADER}deploy-agent      2      0      0\n2 calls\n`);
});

test("a name longer than 12 characters is cut to 11 and given a ~", () => {
  assert.equal(formatReport(calls("release-agent", 2)), `${HEADER}release-age~      2      0      0\n2 calls\n`);
  assert.equal(formatReport(calls("a-very-long-agent-name-indeed", 2)), `${HEADER}a-very-long~      2      0      0\n2 calls\n`);
});

test("the percentage is rounded down, never up", () => {
  const entries = [...calls("amy", 3, 2), ...calls("bob", 8, 5), ...calls("cat", 6, 1), ...calls("dan", 200, 199)];
  assert.equal(formatReport(entries), `${HEADER}dan             200    199     99\nbob               8      5     62\namy               3      2     66\ncat               6      1     16\n217 calls\n`);
});

test("most denials first, whatever order the log names the agents in", () => {
  const entries = [...calls("amy", 5, 1), ...calls("bob", 5, 3), ...calls("cat", 5, 2)];
  assert.equal(formatReport(entries), `${HEADER}bob               5      3     60\ncat               5      2     40\namy               5      1     20\n15 calls\n`);
});

test("agents with the same number of denials go A to Z", () => {
  const entries = [...calls("zoe", 2, 1), ...calls("moe", 4, 1), ...calls("amy", 1, 1)];
  assert.equal(formatReport(entries), `${HEADER}amy               1      1    100\nmoe               4      1     25\nzoe               2      1     50\n7 calls\n`);
});

test("agents with no denials come last, A to Z", () => {
  const entries = [...calls("walt", 2), ...calls("eve", 1), ...calls("kit", 3, 1), ...calls("bob", 9)];
  assert.equal(formatReport(entries), `${HEADER}kit               3      1     33\nbob               9      0      0\neve               1      0      0\nwalt              2      0      0\n15 calls\n`);
});

test("A to Z goes by the full name, also when two names are cut to the same text", () => {
  const entries = [...calls("overnight-batch", 3, 1), ...calls("overnight-backup", 2, 1)];
  assert.equal(formatReport(entries), `${HEADER}overnight-b~      2      1     50\novernight-b~      3      1     33\n5 calls\n`);
});

test("calls by one agent are counted together, wherever they are in the log", () => {
  const [a1, a2, a3] = calls("amy", 3, 1);
  const [b1, b2] = calls("bob", 2, 2);
  assert.equal(formatReport([a2, b1, a1, b2, a3]), `${HEADER}bob               2      2    100\namy               3      1     33\n5 calls\n`);
});

test("one call is `1 call`, not `1 calls`", () => {
  assert.equal(formatReport(calls("amy", 1)), `${HEADER}amy               1      0      0\n1 call\n`);
});

test("an empty log is the single line `no calls`, with no header", () => {
  assert.equal(formatReport([]), "no calls\n");
});

test("`logbook report` prints exactly that text for the sample, and nothing more", () => {
  const run = spawnSync(process.execPath, [BIN, "report", SMALL], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stderr, "");
  assert.equal(run.stdout, `${HEADER}janitor           3      2     66\nresearcher        5      1     20\nbuilder           4      0      0\n12 calls\n`);
});
