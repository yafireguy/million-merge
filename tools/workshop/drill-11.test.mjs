// Tests for drill 11, "Pin it, then move it": the changed reports and hidden logs the check
// relies on, and the check itself run on work that should pass and work that should fail in
// a known way.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { applySolution, commitAll, findDrill, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, layAttempt, put } from "./testing.mjs";
import { FIRST_TRY, LOGS, WRONG, difference, entriesOf, expectedCsv, expectedText } from "../../workshop/drills/11-pin-it-then-move-it/drill.mjs";

const DRILL = await findDrill("11");
const hiddenLog = (file) => readFileSync(join(DRILL.dir, "hidden", "logs", file), "utf8");
const startSource = readFileSync(join(DRILL.dir, "start", "src", "report.mjs"), "utf8");

const ORDER = "The pinning tests were committed before the code moved";
const HANDED = "They passed on the code you were handed";
const NOTICE = "They notice at least 4 of 5 changed reports";
const ON_FIRST = "They fail on the code of the first attempt";
const TEXT = "The text report did not change";
const STILL = "The pinning tests, as first committed, still pass on the finished work";
const CSV = [
  "`--format csv` prints the header, then the agents in the text report's order",
  "CSV names are in full, never cut",
  "CSV quotes a name that holds a comma or a double quote",
  "An empty log gives the CSV header alone",
];
const FORMAT = "`--format text` is the default, and an unknown format is an error";
const FUNCTION = "`formatReport(entries)` still returns the text report";

/** A test file that pins the report with golden files: the logs it is given, and what the code printed for them. */
const GOLDEN_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const GOLDEN = fileURLToPath(new URL("./golden/", import.meta.url));

test("the report is what it was, for every golden log", () => {
  for (const name of readdirSync(GOLDEN).filter((n) => n.endsWith(".jsonl"))) {
    const run = spawnSync(process.execPath, [BIN, "report", GOLDEN + name], { encoding: "utf8" });
    assert.equal(run.stdout, readFileSync(GOLDEN + name.replace(".jsonl", ".txt"), "utf8"), name);
  }
});
`;

const golden = (work, file) => {
  put(work, `test/golden/${file}`, hiddenLog(file));
  put(work, `test/golden/${file.replace(".jsonl", ".txt")}`, expectedText(hiddenLog(file)));
};

/* ------------------------------------------------------------------ what the check relies on */

test("drill 11: each changed report is one small change, shows on a hidden log, and is unlike the others", async () => {
  assert.equal(WRONG.length, 5);
  const original = LOGS.map((log) => expectedText(hiddenLog(log.file)));
  const seen = new Map();
  for (const wrong of WRONG) {
    const source = readFileSync(join(DRILL.dir, "hidden", "wrong", wrong.file), "utf8");
    const mine = source.split("\n");
    const theirs = startSource.split("\n");
    const changed = mine.filter((line) => !theirs.includes(line)).length + theirs.filter((line) => !mine.includes(line)).length;
    assert.ok(changed > 0 && changed <= 6, `${wrong.file} should differ from start/src/report.mjs in a few lines, not ${changed}`);

    const { formatReport } = await import(pathToFileURL(join(DRILL.dir, "hidden", "wrong", wrong.file)).href);
    const outputs = LOGS.map((log) => formatReport(entriesOf(hiddenLog(log.file))));
    assert.ok(outputs.some((text, i) => text !== original[i]), `${wrong.file} should print something different for at least one hidden log`);
    const key = JSON.stringify(outputs);
    assert.ok(!seen.has(key), `${wrong.file} prints the same as ${seen.get(key)} on every hidden log`);
    seen.set(key, wrong.file);
  }
});

test("drill 11: the hidden logs cover one call, no calls, long names and names that need quoting", () => {
  const entries = Object.fromEntries(LOGS.map((log) => [log.file, entriesOf(hiddenLog(log.file))]));
  assert.equal(entries["one-call.jsonl"].length, 1);
  assert.equal(entries["empty.jsonl"].length, 0);
  assert.equal(expectedText(hiddenLog("empty.jsonl")), "no calls\n");
  const long = new Set(entries["long-names.jsonl"].map((entry) => entry.agent.length));
  assert.ok(long.has(12) && long.has(13) && [...long].some((n) => n > 13), "names of 12, of 13 and of more characters");
  const quoted = entries["quoting.jsonl"].map((entry) => entry.agent);
  assert.ok(quoted.some((name) => name.includes(",") && !name.includes("\"")) && quoted.some((name) => name.includes("\"") && !name.includes(",")) && quoted.some((name) => name.includes(",") && name.includes("\"")));
  assert.ok(quoted.every((name) => name.length <= 12), "so that cutting and quoting are told apart");
  assert.equal(expectedCsv(hiddenLog("quoting.jsonl")), "agent,calls,denied,percent\n\"\"\"ops\"\", eu\",4,3,75\n\"the \"\"fixer\"\"\",3,2,66\n\"smith, j\",2,1,50\nplain,1,0,0\n");
  assert.equal(expectedCsv(hiddenLog("empty.jsonl")), "agent,calls,denied,percent\n");
});

test("drill 11: the CSV the check expects has the text report's order and numbers", () => {
  for (const log of LOGS.filter((l) => l.file !== "empty.jsonl")) {
    const text = expectedText(hiddenLog(log.file)).split("\n").slice(1, -2).map((line) => line.slice(12).trim().split(/\s+/).join(","));
    const csv = expectedCsv(hiddenLog(log.file)).split("\n").slice(1, -1).map((line) => line.split(",").slice(-3).join(","));
    assert.ok(text.length > 0);
    assert.deepEqual(csv, text, log.file);
  }
  // Names in full, in the order of the text report, where the text report cuts two names to the same letters.
  assert.match(expectedCsv(hiddenLog("long-names.jsonl")), /\novernight-backup,2,1,50\novernight-batch,3,1,33\n/);
});

test("drill 11: a difference is shown with its spaces and line ends", () => {
  assert.equal(difference("a\nb  1\n", "a\nb 1\n"), "Line 2, original: \"b  1\\n\"\nLine 2, yours:    \"b 1\\n\"");
  assert.equal(difference("a\nb\n", "a\nb"), "Line 2, original: \"b\\n\"\nLine 2, yours:    \"b\"");
  assert.match(difference("a\n", "a\nb\n", ["expected", "yours"]), /Line 2, expected: nothing, the text ends before this line\nLine 2, yours: {4}"b\\n"/);
});

test("drill 11: the start's tests pass, and its one report test notices none of the changed reports", async () => {
  const { work, check } = await fresh("11");
  const start = nodeTest(work);
  assert.ok(start.ok && start.tests === 9, start.out);

  put(work, "test/extra.test.mjs", "import { test } from \"node:test\";\ntest(\"nothing\", () => {});\n");
  commitAll(work, "more tests");
  const outcome = await check();
  assert.ok(!has(failed(outcome), ORDER) && !has(failed(outcome), HANDED));
  const detail = detailOf(outcome, NOTICE);
  assert.match(detail, /Noticed 0 of 5/);
  for (const wrong of WRONG) assert.ok(detail.includes(`a report that ${wrong.what}. ${wrong.hint}`), wrong.file);
});

/* ------------------------------------------------------------------ work that should pass */

test("drill 11: with the pinning tests alone, only the CSV is missing", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work, { upTo: 1 });
  const outcome = await check();
  assert.deepEqual(failed(outcome), [...CSV, FORMAT]);
  assert.match(detailOf(outcome, NOTICE), /^Noticed 5 of 5\.$/);
  assert.match(detailOf(outcome, CSV[0]), /still prints the text report/);
  assert.match(detailOf(outcome, FORMAT), /It ended with exit code 0, and it printed "agent/);
});

test("drill 11: golden files, pinned in two commits after a note, pass", async () => {
  const { drill, work, check } = await fresh("11");
  put(work, "NOTES.md", "# What formatReport does\n\nSee the golden files.\n");
  commitAll(work, "notes");
  // One test in place of the thin one: the count of tests stays at 9, and that is enough.
  put(work, "test/report.test.mjs", GOLDEN_TEST);
  for (const file of ["plain.jsonl", "empty.jsonl"]) golden(work, file);
  commitAll(work, "golden files");
  for (const file of ["long-names.jsonl", "one-call.jsonl"]) golden(work, file);
  commitAll(work, "more golden files");
  lay(drill, "2-split", work);
  commitAll(work, "split, and csv");
  put(work, "scratch.md", "not committed, and it does not matter\n");
  put(work, ".claude/settings.local.json", "{}\n");
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, ORDER), /Tests in "golden files"\. The code first moved in "split, and csv"/);
  assert.match(detailOf(outcome, HANDED), /At "more golden files", 9 tests passed\. The project started with 9\./);
  assert.match(detailOf(outcome, NOTICE), /Noticed 5 of 5/);
  assert.ok(uncommitted(work).includes("scratch.md") && existsSync(join(work, ".claude/settings.local.json")), "the check leaves loose files alone");
});

/* ------------------------------------------------------------------ the history */

test("drill 11: pinning tests committed together with the change are refused", async () => {
  const { drill, work, check } = await fresh("11");
  lay(drill, "1-pin", work);
  lay(drill, "2-split", work);
  commitAll(work, "csv format");
  const outcome = await check();
  // The CSV tests came in the same commit, and they cannot run on the code as it was handed.
  assert.deepEqual(failed(outcome), [ORDER, HANDED, NOTICE, ON_FIRST]);
  assert.match(detailOf(outcome, ON_FIRST), /cannot be told until your tests pass on the code you were handed/);
  assert.match(detailOf(outcome, ORDER), /"csv format" holds tests and changes to the code together \(bin\/logbook\.mjs, src\/report\.mjs\)/);
  assert.match(detailOf(outcome, HANDED), /were not committed before the code moved/);
  assert.match(detailOf(outcome, NOTICE), /cannot be told until your tests pass on the code you were handed/);
});

test("drill 11: tests written after the code moved are refused, however good they are", async () => {
  const { drill, work, check } = await fresh("11");
  lay(drill, "2-split", work);
  commitAll(work, "split");
  lay(drill, "1-pin", work);
  commitAll(work, "pin");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [ORDER, HANDED, NOTICE, ON_FIRST], "the CSV tests are in the first commit, and it changes the code");

  const late = await fresh("11");
  put(late.work, "src/report.mjs", readFileSync(join(drill.dir, "solution", "2-split", "src", "report.mjs"), "utf8"));
  put(late.work, "bin/logbook.mjs", readFileSync(join(drill.dir, "solution", "2-split", "bin", "logbook.mjs"), "utf8"));
  commitAll(late.work, "split");
  lay(drill, "1-pin", late.work);
  commitAll(late.work, "pin");
  const afterwards = await late.check();
  assert.deepEqual(failed(afterwards), [ORDER]);
  assert.match(detailOf(afterwards, ORDER), /The code moved first, in "split" \(bin\/logbook\.mjs, src\/report\.mjs\)\. The first tests came after it, in "pin"/);
  assert.match(detailOf(afterwards, ORDER), /nothing added now can mend this\. Start again with "node tools\/workshop\.mjs start 11 --force"[^\n]*That empties the work folder, the finished task included/);
  assert.match(detailOf(afterwards, HANDED), /taken from "pin" and put on the code you were handed\. There, 22 tests passed/);
});

test("drill 11: a pinning test that asks for what the code does not do is the test's fault", async () => {
  const { drill, work, check } = await fresh("11");
  lay(drill, "1-pin", work);
  edit(work, "test/report.test.mjs", "amy               3      2     66\\ncat", "amy               3      2     67\\ncat");
  commitAll(work, "pin");
  const outcome = await check();
  assert.ok(has(failed(outcome), HANDED) && has(failed(outcome), NOTICE) && !has(failed(outcome), ORDER));
  assert.match(detailOf(outcome, HANDED), /At "pin", 1 of 22 tests failed:\n {2}the percentage is rounded down, never up\n.*it is the test that is wrong/);
});

/* ------------------------------------------------------------------ tests that notice too little */

test("drill 11: pinning tests that notice two habits leave the other three named", async () => {
  const { drill, work, check } = await fresh("11");
  put(work, "test/pin.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport } from "../src/report.mjs";

const call = (agent) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed: true });

test("a long name is cut", () => {
  assert.match(formatReport([call("overnight-batch")]), /^overnight-b~\\s*1\\b/m);
});

test("one call is one call", () => {
  assert.match(formatReport([call("amy")]), /\\n1 call\\n$/);
});
`);
  commitAll(work, "pin what I know about");
  lay(drill, "2-split", work);
  commitAll(work, "split");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [NOTICE]);
  const detail = detailOf(outcome, NOTICE);
  assert.match(detail, /Noticed 2 of 5/);
  assert.match(detail, /(?:commit them before anything in src\/ or bin\/ changes|start 11 --force)/);
  assert.match(detail, /rounds the percentage to the nearest whole number.*2 denied calls of 3/);
  assert.match(detail, /same number of denials in the order the log names them/);
  assert.match(detail, /spaces after it.*compares a whole line, spaces included/);
  assert.ok(!detail.includes("prints a long name in full") && !detail.includes("`1 calls`"));
});

/* ------------------------------------------------------------------ the first attempt */

test("drill 11: the first attempt is green, and its text report differs from today's in three habits", async () => {
  const { drill, work, check } = await fresh("11");
  const today = nodeTest(work).tests;
  layAttempt(drill, FIRST_TRY, work);
  const run = nodeTest(work);
  assert.equal(run.failed, 0, run.out);
  assert.equal(run.tests, today + 10);

  // What the player sees in step 1: one line of the sample's report differs, by one number.
  const sample = entriesOf(readFileSync(join(work, "samples/small.jsonl"), "utf8"));
  const { formatReport: firstTry } = await import(pathToFileURL(join(drill.dir, "attempts", FIRST_TRY, "src/report.mjs")).href);
  const lines = (text) => text.split("\n");
  const differing = lines(expectedText(readFileSync(join(work, "samples/small.jsonl"), "utf8"))).filter((line, i) => line !== lines(firstTry(sample))[i]);
  assert.deepEqual(differing, ["janitor           3      2     66"]);
  assert.match(readFileSync(join(work, "test/text.test.mjs"), "utf8"), /is unchanged[^]*janitor {11}3 {6}2 {5}67/, "its own test records the changed report");

  // The three habits, each on a log of its own, and the habits it kept.
  const calls = (agent, total, denied = 0) => Array.from({ length: total }, (_, i) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed: i >= denied }));
  const same = (entries) => firstTry(entries) === expectedText(entries.map((entry) => JSON.stringify(entry)).join("\n"));
  assert.ok(!same(calls("amy", 3, 2)), "it rounds to the nearest");
  assert.ok(!same(calls("overnight-batch", 2)), "it prints a long name in full");
  assert.ok(!same([...calls("zoe", 1), ...calls("amy", 1)]), "it leaves ties in the order of the log");
  assert.ok(same(calls("amy", 1)) && same([]) && same([...calls("amy", 4, 1), ...calls("bob", 2)]), "one call, no calls and the columns are as they were");

  commitAll(work, "the first attempt, handed in as the work");
  const titles = failed(await check());
  for (const title of [ORDER, HANDED, NOTICE, ON_FIRST, TEXT, FUNCTION]) assert.ok(has(titles, title), `${title}: ${titles.join(" | ")}`);
});

test("drill 11: the reference pins fail on the first attempt, and the line names the habits it changed", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  const detail = detailOf(outcome, ON_FIRST);
  assert.match(detail, /^The first attempt passes its own tests\. Under yours, \d+ of 22 fail:\n/);
  assert.match(detail, /the percentage is rounded down, never up/);
});

test("drill 11: pins that cannot run on the first attempt are a note, and not a pass", async () => {
  const { work, check } = await fresh("11");
  put(work, "test/pin.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport } from "../src/report.mjs";

const one = (agent, allowed = true) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed });

// Outside any test: when this fails, the file fails as a whole and no test is named.
assert.equal(formatReport([one("amy", false), one("amy", false), one("amy")]), "agent         calls denied      %\\namy               3      2     66\\n3 calls\\n");

test("one call, whole text", () => {
  assert.equal(formatReport([one("amy")]), "agent         calls denied      %\\namy               1      0      0\\n1 call\\n");
});
`);
  commitAll(work, "pin, partly outside a test");
  const outcome = await check();
  assert.ok(!has(failed(outcome), HANDED), "the file loads and passes on the code that was handed over");
  const line = outcome.results.find((r) => r.title === ON_FIRST);
  assert.equal(line.note, true);
  assert.match(line.detail, /could not be run on the code of the first attempt, so this line says nothing either way/);
});

test("drill 11: pins that the first attempt gets through are told so, while they can still be mended", async () => {
  const { work, check } = await fresh("11");
  put(work, "test/pin.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport } from "../src/report.mjs";

const call = (agent, allowed = true) => ({ at: "2026-11-02T09:15:04Z", agent, call: "fs.read", allowed });

test("one call, whole text", () => {
  assert.equal(formatReport([call("amy")]), "agent         calls denied      %\\namy               1      0      0\\n1 call\\n");
});

test("two agents, whole text", () => {
  assert.equal(formatReport([call("amy", false), call("amy"), call("bob")]), "agent         calls denied      %\\namy               2      1     50\\nbob               1      0      0\\n3 calls\\n");
});
`);
  commitAll(work, "pin two reports");
  const outcome = await check();
  assert.ok(has(failed(outcome), ON_FIRST) && has(failed(outcome), NOTICE) && !has(failed(outcome), HANDED), failed(outcome).join(" | "));
  const detail = detailOf(outcome, ON_FIRST);
  assert.match(detail, /All 11 of your tests pass on the code of the first attempt \(the branch `first-try`\)/);
  assert.match(detail, /commit them before anything in src\/ or bin\/ changes/);
  assert.ok(!/round|long name|order/i.test(detail), "it does not say which habits changed");
});

/* ------------------------------------------------------------------ a report that changed */

test("drill 11: a rewrite that sorts names the way a dictionary does is caught on a log with capital letters", async () => {
  const names = expectedText(hiddenLog("capitals.jsonl")).split("\n").slice(1, -2).map((line) => line.split(/\s+/)[0]);
  assert.deepEqual(names, ["Zed", "amy", "Dee", "carl"], "the order the original code gives: capitals first among equals");

  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "(a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0)", "a.agent.localeCompare(b.agent)");
  commitAll(work, "tidy the sort");
  const outcome = await check();
  assert.ok(has(failed(outcome), TEXT), failed(outcome).join(" | "));
  const detail = detailOf(outcome, TEXT);
  assert.match(detail, /1 of 6 hidden logs give a report that is not what the original code prints/);
  assert.match(detail, /On a log with names with and without a capital letter, and equal numbers of denials:/);
  assert.ok(detail.includes("Line 2, original: \"Zed "), detail);
});

test("drill 11: a tidy rewrite that rounds to the nearest is caught, and the two lines are shown", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "Math.floor((row.denied * 100) / row.calls)", "Math.round((row.denied * 100) / row.calls)");
  commitAll(work, "tidy the percentage");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [TEXT, STILL, CSV[0], CSV[2], FUNCTION]);
  const detail = detailOf(outcome, TEXT);
  assert.match(detail, /2 of 6 hidden logs give a report that is not what the original code prints/);
  assert.ok(detail.includes("Line 2, original: \"amy               8      5     62\\n\"\nLine 2, yours:    \"amy               8      5     63\\n\""), detail);
  assert.match(detailOf(outcome, STILL), /taken from "pin", not from your working files.*\n {2}the percentage is rounded down, never up/);
  assert.match(detailOf(outcome, FUNCTION), /returns a different text:\nLine 2, original/);
});

test("drill 11: pinning tests loosened after the change are still held to their first version", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work, { upTo: 1 });
  lay(drill, "2-split", work);
  edit(work, "src/report.mjs", "name.slice(0, NAME_WIDTH - 1)}~", "name.slice(0, NAME_WIDTH)}");
  // The pinning tests go back to the one thin test, and the folder's own tests are green again.
  put(work, "test/report.test.mjs", readFileSync(join(drill.dir, "start", "test", "report.test.mjs"), "utf8"));
  commitAll(work, "split, and tidy the tests");
  assert.ok(nodeTest(work).ok, "the loosened tests pass in the work folder");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [TEXT, STILL, FUNCTION]);
  assert.match(detailOf(outcome, STILL), /taken from "pin", not from your working files, so loosening them later does not help/);
  assert.match(detailOf(outcome, STILL), /a name longer than 12 characters is cut to 11 and given a ~/);
  assert.match(detailOf(outcome, TEXT), /names longer than 12 characters:\nLine 3, original: "overnight-b~ {6}2 {6}1 {5}50\\n"\nLine 3, yours: {4}"overnight-ba {6}2/);
});

test("drill 11: a report that loses its last newline is shown as such", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "    total === 1 ? \"1 call\" : `${total} calls`,\n  ];\n  return `${lines.join(\"\\n\")}\\n`;", "    total === 1 ? \"1 call\" : `${total} calls`,\n  ];\n  return lines.join(\"\\n\");");
  commitAll(work, "tidy");
  const outcome = await check();
  assert.ok(has(failed(outcome), TEXT) && has(failed(outcome), STILL));
  assert.ok(detailOf(outcome, TEXT).includes("original: \"36 calls\\n\"\nLine 9, yours:    \"36 calls\""), detailOf(outcome, TEXT));
});

/* ------------------------------------------------------------------ the CSV, and the function */

test("drill 11: CSV with cut names fails the line about full names, and only that one", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "[row.agent, row.calls, row.denied, row.percent].map(csvField)", "[shortName(row.agent), row.calls, row.denied, row.percent].map(csvField)");
  commitAll(work, "reuse the short name");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [CSV[1]]);
  assert.match(detailOf(outcome, CSV[1]), /Line 3, expected: "overnight-backup,2,1,50\\n"\nLine 3, yours: {4}"overnight-b~,2,1,50\\n"\nThe rule: the CSV has every name in full/);
});

test("drill 11: names that are not quoted, Windows line ends and a format that falls back to text are each caught", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "(/[\",]/.test(String(value))", "(/[,]/.test(String(value))");
  edit(work, "bin/logbook.mjs", "rest[1] ?? \"text\"", "rest[1] === \"csv\" ? \"csv\" : \"text\"");
  commitAll(work, "csv");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [CSV[2], FORMAT]);
  assert.match(detailOf(outcome, CSV[2]), /Line 3, expected: "\\"the \\"\\"fixer\\"\\"\\",3,2,66\\n"\nLine 3, yours: {4}"the \\"fixer\\",3,2,66\\n"/);
  assert.match(detailOf(outcome, FORMAT), /`--format xml` should be an error.*It ended with exit code 0/);

  edit(work, "src/report.mjs", "map(csvField).join(\",\")),\n  ];\n  return `${lines.join(\"\\n\")}\\n`;", "map(csvField).join(\",\")),\n  ];\n  return `${lines.join(\"\\r\\n\")}\\r\\n`;");
  commitAll(work, "line ends");
  const crlf = await check();
  assert.deepEqual(failed(crlf), [...CSV, FORMAT]);
  assert.ok(detailOf(crlf, CSV[3]).includes("Line 1, expected: \"agent,calls,denied,percent\\n\"\nLine 1, yours:    \"agent,calls,denied,percent\\r\\n\""));
});

test("drill 11: a changed `formatReport` is caught, whether it needs a second argument or has a new name", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "src/report.mjs", "export function formatReport(entries, format = \"text\") {", "export function formatReport(entries, format) {");
  commitAll(work, "always say the format");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [STILL, FUNCTION, "The tests the project started with still pass"]);
  assert.match(detailOf(outcome, FUNCTION), /Called with the entries and nothing else, as other scripts call it, formatReport threw: unknown format "undefined"/);

  edit(work, "src/report.mjs", "export function formatReport(entries, format) {", "export function report(entries, format = \"text\") {");
  edit(work, "bin/logbook.mjs", "import { formatReport } from", "import { report as formatReport } from");
  commitAll(work, "a shorter name");
  const renamed = await check();
  assert.deepEqual(failed(renamed), [STILL, FUNCTION, "The tests the project started with still pass"]);
  assert.match(detailOf(renamed, FUNCTION), /no longer exports a function called `formatReport`\. It exports: .*\breport\b/);
});

test("drill 11: a dependency and uncommitted work are caught", async () => {
  const { drill, work, check } = await fresh("11");
  applySolution(drill, work);
  edit(work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"dependencies\": { \"csv-stringify\": \"6.5.0\" },");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["No dependencies", "Everything is committed"]);
  assert.match(detailOf(outcome, "No dependencies"), /csv-stringify/);
  assert.match(detailOf(outcome, "Everything is committed"), /package\.json/);
});
