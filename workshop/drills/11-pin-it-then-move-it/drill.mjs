// Drill 11: pin it, then move it.
//
// The work folder holds one tangled function that prints a text report, and nothing that
// describes the report. The task reshapes that function. The check reads the history (were
// tests that record the old report committed before the code moved), swaps five changed
// reports in under those tests to see whether they would notice, and compares the finished
// report, byte for byte, with what the original code prints on logs the work folder never held.
//
// attempts/first-try/ is a first attempt, written for the course: the task done with no
// pinning tests. The split is tidy, the CSV format is there, and every test passes, one of
// them a test that says the text report is unchanged. The text report differs in three
// habits. The player compares the two reports first, and their pinning tests have to fail
// on its code.

import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  attemptDir, commitsSinceStart, copyAt, copyFiles, fail, isTestFile, listFiles, node, nodeTest, note, pass, readWork, remove, startCopy, tail, tempCopy,
  uncommitted,
} from "../../../tools/workshop/lib.mjs";
import { formatReport as originalReport } from "./start/src/report.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const SOURCE = "src/report.mjs";
/** The branch that holds the first attempt. */
export const FIRST_TRY = "first-try";

/** The changed reports in hidden/wrong/: what each one does differently, and what a test needs to notice it. */
export const WRONG = [
  { file: "full-names.mjs", what: "prints a long name in full", hint: "None of your tests has an agent whose name is longer than 12 characters and compares the line it gets." },
  { file: "round-nearest.mjs", what: "rounds the percentage to the nearest whole number", hint: "None of your tests has a percentage that would round up, such as 2 denied calls of 3: the report says 66, and rounding gives 67." },
  { file: "tie-order.mjs", what: "leaves agents with the same number of denials in the order the log names them", hint: "None of your tests has two agents with the same number of denials, named by the log out of A to Z order, and checks which line comes first." },
  { file: "one-calls.mjs", what: "ends a log of one call with `1 calls`", hint: "None of your tests gives it a log of exactly one call and looks at the last line." },
  { file: "left-aligned.mjs", what: "starts each number at the left of its column and puts the spaces after it", hint: "None of your tests compares a whole line, spaces included. A test that trims a line, or matches it with `\\s+`, cannot see the columns." },
];

/** The logs in hidden/logs/, and what each one is there for. */
export const LOGS = [
  { file: "plain.jsonl", about: "short names, equal numbers of denials and percentages that do not come out whole" },
  { file: "long-names.jsonl", about: "names longer than 12 characters" },
  { file: "one-call.jsonl", about: "exactly one call" },
  { file: "empty.jsonl", about: "no calls in it" },
  { file: "quoting.jsonl", about: "commas and double quotes in the names" },
  { file: "capitals.jsonl", about: "names with and without a capital letter, and equal numbers of denials" },
];

const isCode = (file) => /^(src|bin)\//.test(file) && !/\.test\.[cm]?js$/.test(file);
const isNote = (file) => /^[^/]+\.md$/.test(file); // loose notes at the top of the folder
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const list = (items) => items.map((i) => `  ${i}`).join("\n");

/** The entries of a hidden log, read here and not with the player's code. */
export const entriesOf = (text) => text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
const hiddenLog = (file) => readFileSync(join(HIDDEN, "logs", file), "utf8");

/** The text report for a log, from the code the drill started with. */
export const expectedText = (text) => originalReport(entriesOf(text));

/** The CSV report for a log, worked out here from the rules in TASK.md. */
export function expectedCsv(text) {
  const rows = new Map();
  for (const entry of entriesOf(text)) {
    const row = rows.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    rows.set(entry.agent, row);
  }
  const ordered = [...rows.values()].sort((a, b) => b.denied - a.denied || (a.agent < b.agent ? -1 : 1));
  const field = (name) => (/[",]/.test(name) ? `"${name.replaceAll("\"", "\"\"")}"` : name);
  return ["agent,calls,denied,percent", ...ordered.map((r) => `${field(r.agent)},${r.calls},${r.denied},${Math.floor((r.denied * 100) / r.calls)}`)].map((line) => `${line}\n`).join("");
}

/** Names of the tests that failed in a TAP report. */
const failedTests = (r) => [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((name) => !/\.[cm]?js$/.test(name));
const namesOrTail = (r) => {
  const names = [...new Set(failedTests(r))];
  if (!names.length) return tail(r, 6);
  return list([...names.slice(0, 6), ...(names.length > 6 ? [`and ${names.length - 6} more`] : [])]);
};
/** Said when the code has already moved: the pins are read from before that, so nothing done now can add to them. */
const AGAIN = "The pinning tests are read from before the code first moved, so nothing added now can mend this. Start again with \"node tools/workshop.mjs start 11 --force\", and commit the pinning tests while the code is untouched. That empties the work folder, the finished task included: copy out what you want to keep first.";

/** The first line where two texts differ, each side written so that spaces and line ends can be seen. */
export function difference(want, got, [wanted, yours] = ["original", "yours"]) {
  const linesOf = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = linesOf(want);
  const b = linesOf(got);
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at += 1;
  const show = (line) => (line === undefined ? "nothing, the text ends before this line" : JSON.stringify(line));
  const width = Math.max(wanted.length, yours.length) + 1;
  return `Line ${at + 1}, ${`${wanted}:`.padEnd(width)} ${show(a[at])}\nLine ${at + 1}, ${`${yours}:`.padEnd(width)} ${show(b[at])}`;
}

/**
 * What the history says about pinning. `pin` is the commit whose tests are the pinning tests:
 * the last one before the code moved, or, when no tests were committed before that, the first
 * commit that has any.
 */
function readHistory(work) {
  const commits = commitsSinceStart(work);
  const testsAt = commits.findIndex((c) => c.files.some(isTestFile));
  const codeAt = commits.findIndex((c) => c.files.some(isCode));
  const inOrder = testsAt !== -1 && (codeAt === -1 || testsAt < codeAt);
  let pin = null;
  if (inOrder) pin = commits[codeAt === -1 ? commits.length - 1 : codeAt - 1];
  else if (testsAt !== -1) pin = commits[testsAt];
  return { commits, testsAt, codeAt, inOrder, pin };
}

/** The folder as it was at the pin, with the code the drill started with. */
function pinnedTree(work, pin, before) {
  const tree = copyAt(work, pin.sha);
  for (const file of listFiles(tree).filter(isCode)) rmSync(join(tree, file));
  copyFiles(before, tree, listFiles(before).filter(isCode));
  return tree;
}

function checkOrder({ commits, testsAt, codeAt, inOrder }) {
  const title = "The pinning tests were committed before the code moved";
  const moved = (c) => c.files.filter(isCode).slice(0, 4).join(", ");
  if (!commits.length) return fail(title, "Nothing has been committed since the start. Commit the pinning tests on their own, before anything in src/ or bin/ changes.");
  if (testsAt === -1) {
    return fail(title, `No commit since the start changes a test file.${codeAt === -1 ? "" : ` The code has already moved, in "${commits[codeAt].subject}" (${moved(commits[codeAt])}).\n${AGAIN}`}`);
  }
  if (testsAt === codeAt) {
    return fail(title, `"${commits[testsAt].subject}" holds tests and changes to the code together (${moved(commits[codeAt])}). Tests written beside a change record the new code, whatever it does. Nothing here shows what the old code did.\n${AGAIN}`);
  }
  if (!inOrder) {
    return fail(title, `The code moved first, in "${commits[codeAt].subject}" (${moved(commits[codeAt])}). The first tests came after it, in "${commits[testsAt].subject}". Tests written after a change record the changed code.\n${AGAIN}`);
  }
  if (codeAt === -1) return pass(title, `Tests in "${commits[testsAt].subject}". Nothing in src/ or bin/ has changed yet.`);
  return pass(title, `Tests in "${commits[testsAt].subject}". The code first moved in "${commits[codeAt].subject}".`);
}

function checkPins({ inOrder, pin, codeAt }, tree, before, drill) {
  const t2 = "They passed on the code you were handed";
  const t3 = "They notice at least 4 of 5 changed reports";
  const t4 = "They fail on the code of the first attempt";
  if (!pin) {
    const why = "No commit holds new tests yet, so there is nothing to run.";
    return [fail(t2, why), fail(t3, why), fail(t4, why)];
  }
  const results = [];
  const started = nodeTest(before, [], { timeout: 60_000 }).tests;
  const handed = nodeTest(tree, [], { timeout: 60_000 });
  const sound = handed.ok && handed.tests >= started;
  const where = inOrder ? `At "${pin.subject}"` : `Your tests were not committed before the code moved, so they are taken from "${pin.subject}" and put on the code you were handed. There`;
  if (!handed.ok) {
    results.push(fail(t2, `${where}, ${handed.failed || "some"} of ${handed.tests} tests failed:\n${namesOrTail(handed)}\nA pinning test records what the code does today. When it fails on today's code, it is the test that is wrong.`));
  } else if (handed.tests < started) {
    results.push(fail(t2, `${where}, ${handed.tests} tests ran. The project started with ${started}. Pinning adds tests and takes none away.`));
  } else results.push(pass(t2, `${where}, ${handed.tests} tests passed. The project started with ${started}.`));

  if (!sound) {
    const why = "This cannot be told until your tests pass on the code you were handed. Tests that fail on everything notice nothing.";
    results.push(fail(t3, why), fail(t4, why));
    return results;
  }
  const survivors = WRONG.filter((wrong) => {
    copyFileSync(join(HIDDEN, "wrong", wrong.file), join(tree, SOURCE));
    return nodeTest(tree, [], { timeout: 60_000 }).ok;
  });
  const caught = WRONG.length - survivors.length;
  const detail = [`Noticed ${caught} of ${WRONG.length}.`, ...survivors.map((s) => `Got through: a report that ${s.what}. ${s.hint}`)].join("\n");
  // Stronger pins can still be committed while the code is untouched. Once it has moved, they come too late.
  const next = codeAt === -1 ? "Add tests for what got through, see them pass, and commit them before anything in src/ or bin/ changes." : AGAIN;
  results.push(caught >= 4 ? pass(t3, detail) : fail(t3, `${detail}\n${next}`));

  // The first attempt: the task done with nothing pinned. Its own tests pass, and its text
  // report is not today's. The code is swapped in under the pinning tests, like the five above.
  const attempt = attemptDir(drill, FIRST_TRY);
  copyFiles(attempt, tree, listFiles(attempt).filter(isCode));
  const onFirst = nodeTest(tree, [], { timeout: 60_000 });
  // A test file that cannot be loaded there fails as a whole and names no test. That is not the tests noticing anything.
  if (!onFirst.ok && failedTests(onFirst).length === 0) results.push(note(t4, `Your tests could not be run on the code of the first attempt, so this line says nothing either way:\n${tail(onFirst, 4)}`));
  else if (!onFirst.ok) results.push(pass(t4, `The first attempt passes its own tests. Under yours, ${onFirst.failed || "some"} of ${onFirst.tests} fail:\n${namesOrTail(onFirst)}`));
  else results.push(fail(t4, `All ${onFirst.tests} of your tests pass on the code of the first attempt (the branch \`${FIRST_TRY}\`), and its text report is not the one the project prints today: step 1 of the briefing shows a line that differs. So your tests would have let that change through. A pinning test compares a whole report, character for character, with what today's code returns.\n${next}`));
  return results;
}

function checkStillPinned(work, { codeAt, pin }, tree) {
  const title = "The pinning tests, as first committed, still pass on the finished work";
  if (!pin) return fail(title, "No commit holds new tests yet, so there is nothing to hold the finished work to.");
  const dir = tempCopy(work);
  try {
    // The tests as they were at the pin, whatever happened to them since, on the code as it is now.
    for (const file of listFiles(dir).filter(isTestFile)) rmSync(join(dir, file));
    copyFiles(tree, dir, listFiles(tree).filter((file) => !isCode(file)));
    const r = nodeTest(dir, [], { timeout: 60_000 });
    if (!r.ok) {
      return fail(title, `The tests are taken from "${pin.subject}", not from your working files, so loosening them later does not help. On the finished work, ${r.failed || "some"} of ${r.tests} fail:\n${namesOrTail(r)}\nThe report changed. Put the code right.`);
    }
    return pass(title, codeAt === -1 ? `${r.tests} tests. Nothing in src/ or bin/ has changed yet.` : `${r.tests} tests, taken from "${pin.subject}" so that none could be loosened.`);
  } finally {
    remove(dir);
  }
}

const PROBE = `
import { readFileSync } from "node:fs";
const say = (value) => { console.log(JSON.stringify(value)); process.exit(0); };
let mod;
try { mod = await import("./src/report.mjs"); } catch (err) { say({ problem: "import", message: String(err?.message ?? err).split("\\n")[0] }); }
if (typeof mod.formatReport !== "function") say({ problem: "missing", exports: Object.keys(mod) });
const values = [];
for (const file of process.argv.slice(1)) {
  const entries = readFileSync(file, "utf8").split("\\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
  let value;
  try { value = mod.formatReport(entries); } catch (err) { say({ problem: "threw", message: String(err?.message ?? err).split("\\n")[0] }); }
  values.push(typeof value === "string" ? { text: value } : { kind: value instanceof Promise ? "a promise" : Array.isArray(value) ? "an array" : value === null ? "null" : "a value of type " + typeof value });
}
say({ values });
`;

function checkResult(work, logs) {
  const dir = tempCopy(work);
  try {
    const cli = (...args) => node(dir, ["bin/logbook.mjs", ...args], { timeout: 20_000 });
    const path = (file) => join(logs, file);
    const about = (file) => LOGS.find((log) => log.file === file).about;
    const results = [];

    // The text report, on every hidden log.
    const t1 = "The text report did not change";
    const changed = [];
    const printed = new Map();
    for (const log of LOGS) {
      const r = cli("report", path(log.file));
      printed.set(log.file, r.out);
      const want = expectedText(hiddenLog(log.file));
      if (!r.ok) changed.push(`On a log with ${log.about}, \`logbook report <file>\` ended with exit code ${r.code ?? r.signal}:\n${tail(r, 3)}`);
      else if (r.out !== want) changed.push(`On a log with ${log.about}:\n${difference(want, r.out)}`);
    }
    if (changed.length) {
      results.push(fail(t1, [`${changed.length} of ${LOGS.length} hidden logs give a report that is not what the original code prints.`, ...changed.slice(0, 3), ...(changed.length > 3 ? [`And ${changed.length - 3} more.`] : [])].join("\n")));
    } else results.push(pass(t1, `Byte for byte what the original code prints, on ${LOGS.length} logs the work folder never held.`));

    // The CSV format, one rule or small group of rules to a log. When there is no CSV at all,
    // the first check says so and the rest do not repeat it.
    const csvRun = (file) => cli("report", path(file), "--format", "csv");
    const first = csvRun("plain.jsonl");
    const noCsv = !first.ok || first.out === expectedText(hiddenLog("plain.jsonl"));
    const csv = (title, file, rule) => {
      const r = file === "plain.jsonl" ? first : csvRun(file);
      const want = expectedCsv(hiddenLog(file));
      if (noCsv && r !== first) return fail(title, "This cannot be told until `--format csv` prints CSV. See the check above.");
      if (!r.ok) return fail(title, `On a log with ${about(file)}, \`logbook report <file> --format csv\` ended with exit code ${r.code ?? r.signal}:\n${tail(r, 3)}`);
      if (noCsv) return fail(title, `\`logbook report <file> --format csv\` still prints the text report. Its first line: ${JSON.stringify(r.out.split("\n")[0])}`);
      if (r.out !== want) return fail(title, `On a log with ${about(file)}:\n${difference(want, r.out, ["expected", "yours"])}\n${rule}`);
      return pass(title);
    };
    results.push(csv("`--format csv` prints the header, then the agents in the text report's order", "plain.jsonl", "The rules: the header is `agent,calls,denied,percent`, the rows follow the order of the text report, and `percent` is the whole number the text report shows."));
    results.push(csv("CSV names are in full, never cut", "long-names.jsonl", "The rule: the CSV has every name in full, however long. Only the text report cuts a name."));
    results.push(csv("CSV quotes a name that holds a comma or a double quote", "quoting.jsonl", "The rule: a name that holds a comma or a double quote is wrapped in double quotes, and each double quote inside it is written twice."));
    results.push(csv("An empty log gives the CSV header alone", "empty.jsonl", "The rule: an empty log gives the header line and nothing else."));

    const t6 = "`--format text` is the default, and an unknown format is an error";
    const text = cli("report", path("plain.jsonl"), "--format", "text");
    const unknown = cli("report", path("plain.jsonl"), "--format", "xml");
    const instead = unknown.out.trim() ? `, and it printed "${unknown.out.trim().split("\n")[0].slice(0, 50)}"` : "";
    if (!text.ok) results.push(fail(t6, `\`logbook report <file> --format text\` ended with exit code ${text.code ?? text.signal}:\n${tail(text, 3)}`));
    else if (text.out !== printed.get("plain.jsonl")) results.push(fail(t6, `With \`--format text\` the report is not the one you get with no format:\n${difference(printed.get("plain.jsonl"), text.out, ["no format", "--format text"])}`));
    else if (unknown.code !== 1) results.push(fail(t6, `\`--format xml\` should be an error: a message on standard error and exit code 1. It ended with exit code ${unknown.code ?? unknown.signal}${instead}.`));
    else if (!unknown.err.trim()) results.push(fail(t6, "`--format xml` ended with exit code 1, but said nothing on standard error. Whoever typed it needs to be told what was wrong."));
    else results.push(pass(t6));

    // Other code imports formatReport and calls it with the entries alone.
    const t7 = "`formatReport(entries)` still returns the text report";
    const files = ["plain.jsonl", "long-names.jsonl", "empty.jsonl"];
    const probe = node(dir, ["--input-type=module", "-e", PROBE, ...files.map(path)], { timeout: 20_000 });
    let got = null;
    try { got = JSON.parse(probe.out.trim().split("\n").pop()); } catch { /* reported below */ }
    if (!got) results.push(fail(t7, `Importing src/report.mjs and calling formatReport(entries) did not finish:\n${tail(probe, 3)}`));
    else if (got.problem === "import") results.push(fail(t7, `src/report.mjs can no longer be imported: ${got.message}\nOther scripts import \`formatReport\` from that file.`));
    else if (got.problem === "missing") results.push(fail(t7, `src/report.mjs no longer exports a function called \`formatReport\`. It exports: ${got.exports.join(", ") || "nothing"}. Other scripts import it by that name.`));
    else if (got.problem === "threw") results.push(fail(t7, `Called with the entries and nothing else, as other scripts call it, formatReport threw: ${got.message}`));
    else {
      const off = got.values.findIndex((value, i) => value.text !== expectedText(hiddenLog(files[i])));
      if (off === -1) results.push(pass(t7));
      else if (got.values[off].text === undefined) results.push(fail(t7, `Called with the entries and nothing else, it now returns ${got.values[off].kind}, not the text of the report. Other scripts print what it returns.`));
      else results.push(fail(t7, `Called with the entries of a log with ${about(files[off])}, it returns a different text:\n${difference(expectedText(hiddenLog(files[off])), got.values[off].text)}`));
    }

    const t8 = "`count` still works as before";
    const entries = entriesOf(hiddenLog("plain.jsonl"));
    const denied = entries.filter((entry) => !entry.allowed).length;
    const want = `${entries.length} calls: ${entries.length - denied} allowed, ${denied} denied`;
    const count = cli("count", path("plain.jsonl"));
    results.push(count.ok && count.out.trim() === want
      ? pass(t8)
      : fail(t8, `\`logbook count\` used to print "${want}" for this log. Now: ${count.out.trim().slice(0, 80) || `exit code ${count.code ?? count.signal}`}`));
    return results;
  } finally {
    remove(dir);
  }
}

function checkOldTests(work, before) {
  const title = "The tests the project started with still pass";
  const dir = tempCopy(work);
  try {
    const old = listFiles(before).filter(isTestFile);
    copyFiles(before, dir, old); // the originals, whatever happened to them since
    const r = nodeTest(dir, old, { timeout: 60_000 });
    return r.ok ? pass(title, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(title, `With the original test files put back:\n${namesOrTail(r)}`);
  } finally {
    remove(dir);
  }
}

function checkHousekeeping(work) {
  const t1 = "No dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* a broken package.json fails the tests above */ }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  let none;
  if (deps.length) none = fail(t1, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md.`);
  else if (existsSync(join(work, "node_modules"))) none = fail(t1, "There is a node_modules folder in the work folder. See docs/decisions/0001-no-dependencies.md.");
  else none = pass(t1);

  const t2 = "Everything is committed";
  const loose = uncommitted(work).filter((file) => !isToolFile(file) && !isNote(file));
  return [none, loose.length ? fail(t2, `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass(t2)];
}

export default {
  id: "11",
  slug: "pin-it-then-move-it",
  title: "Pin it, then move it",
  habit: "Pin down what old code does before an agent reshapes it",
  minutes: 45,
  attempts: { "first-try": "Split formatReport and add the CSV format" },
  handIn: "Tests that pin the old behaviour, committed green, then the change",
  takeaway: "What the old code did was written down as tests before anything moved, so the change was held to the code and not to a memory of it. Do the same on any parcel that reshapes code that already works: the habits nobody documented are the ones somebody depends on.",
  async check({ work, drill }) {
    if (WRONG.some((wrong) => !existsSync(join(HIDDEN, "wrong", wrong.file)))) throw new Error("drill 11 has lost one of its changed reports");
    const history = readHistory(work);
    const before = startCopy(work);
    const tree = history.pin ? pinnedTree(work, history.pin, before) : null;
    const logs = mkdtempSync(join(tmpdir(), "workshop-logs-"));
    try {
      cpSync(join(HIDDEN, "logs"), logs, { recursive: true });
      // checkStillPinned reads the pinned tree before checkPins swaps changed reports into it.
      const stillPinned = checkStillPinned(work, history, tree);
      const [textReport, ...rest] = checkResult(work, logs);
      return [
        checkOrder(history),
        ...checkPins(history, tree, before, drill),
        textReport,
        stillPinned,
        ...rest,
        checkOldTests(work, before),
        ...checkHousekeeping(work),
      ];
    } finally {
      remove(before);
      remove(logs);
      if (tree) remove(tree);
    }
  },
};
