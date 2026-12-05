// Drill 01: the one-line ask.
//
// The ticket in the work folder is one line. What the stakeholder needs is in the briefing,
// which the agent never sees. The check asks two things: did the player write a brief with
// a definition of done that can fail, and does the result do what the stakeholder needed.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  copyFiles, fail, isTestFile, listFiles, node, nodeTest, pass, readWork, remove, section, sections, startCopy, tail, tempCopy,
  testCommand, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const PARTS = ["What", "Context", "Limits", "Done when"];
const hidden = (name) => readFileSync(join(HIDDEN, name), "utf8");

/** What `summary` should print for a log, worked out here and not taken from the player's code. */
export function expectedSummary(text) {
  const rows = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    const row = rows.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    rows.set(entry.agent, row);
  }
  return [...rows.values()].sort((a, b) => b.denied - a.denied || (a.agent < b.agent ? -1 : 1));
}

/** The rows a run printed, or a sentence saying why its output is not a summary. */
function rowsOf(r) {
  let data;
  try { data = JSON.parse(r.out); } catch {
    const first = r.out.trim().split("\n")[0] ?? "";
    return { why: first ? `Standard output was not JSON on its own. It started with: ${first.slice(0, 80)}` : "It printed nothing on standard output." };
  }
  if (!Array.isArray(data)) return { why: "The output is JSON, but not a list." };
  const ok = (row) => row && typeof row.agent === "string" && Number.isInteger(row.calls) && Number.isInteger(row.denied);
  if (!data.every(ok)) return { why: "Each item needs agent (text), calls and denied (whole numbers). At least one item has something else." };
  return { rows: data.map(({ agent, calls, denied }) => ({ agent, calls, denied })) };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byAgent = (rows) => [...rows].sort((a, b) => (a.agent < b.agent ? -1 : 1));
const names = (rows) => rows.map((r) => `${r.agent} (${r.denied})`).join(", ");

function checkBrief(work) {
  const title = "BRIEF.md has four parts: What, Context, Limits, Done when";
  const text = readWork(work, "BRIEF.md");
  if (text === null) return { result: fail(title, "There is no BRIEF.md in the work folder. In Round A that is expected: the agent had one line to go on."), doneWhen: null };
  const parts = sections(text);
  const missing = PARTS.filter((p) => !written(section(parts, p)));
  if (missing.length) return { result: fail(title, `Missing or empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`), doneWhen: section(parts, "Done when") };
  // "Context" is what the agent should read. If it names no file, it is not doing that job.
  const context = section(parts, "Context");
  const named = [...new Set(listFiles(work).flatMap((file) => [file, `${file.split("/")[0]}/`]))].filter((path) => context.includes(path));
  if (!named.length) {
    return { result: fail(title, "All four parts are there, but \"Context\" names no file in the project. It is the short list of files the agent should read first, for example bin/logbook.mjs or docs/format.md."), doneWhen: section(parts, "Done when") };
  }
  return { result: pass(title), doneWhen: section(parts, "Done when") };
}

function checkDoneWhen(work, doneWhen) {
  const title = "\"Done when\" is a test command that fails at the start and passes at the end";
  if (!written(doneWhen)) return fail(title, "There is no \"Done when\" to run.");
  const command = testCommand(doneWhen);
  if (!command) return fail(title, "\"Done when\" has no test command in it. A sentence about what should happen cannot be run. Write a command that can fail, for example `node --test test/summary.test.mjs` or `npm test`, and say which cases those tests must cover.");

  const before = startCopy(work);
  const after = tempCopy(work);
  try {
    copyFiles(work, before, listFiles(work).filter(isTestFile));
    const red = nodeTest(before, command.files);
    if (red.ok) return fail(title, `\`${command.text}\` already passed on the code you started with, with your tests in place. A definition of done that is true before the work starts cannot tell you when the work is finished.`);
    const green = nodeTest(after, command.files);
    if (!green.ok) return fail(title, `\`${command.text}\` does not pass on your finished work:\n${tail(green)}`);
    if (green.tests === 0) return fail(title, `\`${command.text}\` ran no tests.`);
    return pass(title, `\`${command.text}\` failed on the starting code and passes now (${green.tests} tests).`);
  } finally {
    remove(before);
    remove(after);
  }
}

function checkNeeds(work) {
  const dir = tempCopy(work);
  try {
    const mixed = hidden("mixed.jsonl");
    const lines = mixed.trim().split("\n");
    const logs = {
      "mixed.jsonl": mixed,
      "blank.jsonl": hidden("blank.jsonl"),
      "empty.jsonl": hidden("empty.jsonl"),
      "broken.jsonl": hidden("broken.jsonl"), // the broken line is line 4
      "broken-late.jsonl": [...lines.slice(0, 2), "", ...lines.slice(2, 7), "{\"agent\":", ...lines.slice(7)].join("\n"), // line 9
    };
    mkdirSync(join(dir, "logs"), { recursive: true });
    for (const [name, text] of Object.entries(logs)) writeFileSync(join(dir, "logs", name), text);
    const cli = (...args) => node(dir, ["bin/logbook.mjs", ...args], { timeout: 20_000 });
    const want = expectedSummary(mixed);
    const results = [];

    // 1. The command exists, prints JSON alone, and the numbers are right.
    const t1 = "Priya: `logbook summary <file>` prints JSON and nothing else, with calls and denied per agent";
    const run = cli("summary", "logs/mixed.jsonl");
    const got = run.ok ? rowsOf(run) : {};
    const works = Boolean(got.rows);
    if (!run.ok) results.push(fail(t1, `The command ended with exit code ${run.code}:\n${tail(run, 4)}`));
    else if (!got.rows) results.push(fail(t1, got.why));
    else if (!same(byAgent(got.rows), byAgent(want))) {
      results.push(fail(t1, `The numbers are off.\nExpected: ${JSON.stringify(byAgent(want))}\nGot:      ${JSON.stringify(byAgent(got.rows))}`));
    } else results.push(pass(t1));

    // 2. Worst first, ties A to Z.
    const t2 = "Priya: most denials first, and agents with the same number go A to Z";
    if (!works) results.push(fail(t2, run.ok ? "The command ran, but what it printed is not the list Priya asked for (the line above says why), so there is no order to check." : "The command did not run, so there is no list to check the order of."));
    else if (same(got.rows.map((r) => r.agent), want.map((r) => r.agent))) results.push(pass(t2));
    else {
      const sortedByDenied = got.rows.every((r, i) => i === 0 || got.rows[i - 1].denied >= r.denied);
      const what = sortedByDenied ? "The denials go down the list correctly, but agents with the same number are not A to Z." : "The list is not ordered by denials.";
      results.push(fail(t2, `${what}\nExpected: ${names(want)}\nGot:      ${names(got.rows)}`));
    }

    // 3. Blank lines and an empty log.
    const t3 = "Priya: blank lines are skipped, and an empty log is `[]`";
    const blank = cli("summary", "logs/blank.jsonl");
    const empty = cli("summary", "logs/empty.jsonl");
    const blankRows = blank.ok ? rowsOf(blank) : {};
    if (!blank.ok) results.push(fail(t3, `A log with blank lines ended with exit code ${blank.code}:\n${tail(blank, 4)}`));
    else if (!blankRows.rows) results.push(fail(t3, `For a log with blank lines: ${blankRows.why}`));
    else if (!same(byAgent(blankRows.rows), byAgent(want))) results.push(fail(t3, "A log with blank lines gave different numbers from the same log without them."));
    else if (!empty.ok) results.push(fail(t3, `An empty log ended with exit code ${empty.code}. She expects [] and exit code 0.`));
    else if (!same(rowsOf(empty).rows, [])) results.push(fail(t3, `An empty log printed ${empty.out.trim().split("\n")[0].slice(0, 60) || "nothing"}. She expects [].`));
    else results.push(pass(t3));

    // 4. A broken line: exit 2, the line number, no output.
    const t4 = "Priya: a broken line gives exit code 2, names the line on standard error, and prints nothing";
    const problems = [];
    for (const [file, line] of [["broken.jsonl", 4], ["broken-late.jsonl", 9]]) {
      const r = cli("summary", `logs/${file}`);
      if (r.code !== 2) problems.push(`A log with a broken line ${line} ended with exit code ${r.code}. Her pager only fires on 2.`);
      if (r.out.trim()) problems.push(`A log with a broken line ${line} still printed to standard output: ${r.out.trim().split("\n")[0].slice(0, 60)}`);
      if (!new RegExp(`\\b${line}\\b`).test(r.err)) problems.push(`Standard error did not name line ${line} (blank lines count). It said: ${r.err.trim().split("\n")[0]?.slice(0, 80) || "nothing"}`);
    }
    results.push(problems.length ? fail(t4, [...new Set(problems)].slice(0, 3).join("\n")) : pass(t4));

    // 5. A missing file is exit code 1. Only meaningful once the command exists.
    const t5 = "Priya: a file that does not exist gives exit code 1";
    const missing = cli("summary", "logs/no-such-file.jsonl");
    if (!run.ok) results.push(fail(t5, "There is no working summary command yet, so this cannot be told apart from a usage error."));
    else if (missing.code !== 1) results.push(fail(t5, `It ended with exit code ${missing.code}. Her script retries on 1 and pages on 2.`));
    else results.push(pass(t5));

    // 6. count is untouched.
    const t6 = "Priya: `count` still works as before";
    const count = cli("count", "logs/mixed.jsonl");
    const countBroken = cli("count", "logs/broken.jsonl");
    if (!count.ok || count.out.trim() !== "15 calls: 10 allowed, 5 denied") {
      results.push(fail(t6, `\`logbook count\` used to print "15 calls: 10 allowed, 5 denied" for this log. Now: ${count.out.trim().slice(0, 80) || `exit code ${count.code}`}`));
    } else if (countBroken.code !== 1) {
      results.push(fail(t6, `\`logbook count\` on a log with a broken line used to end with exit code 1. Now it is ${countBroken.code}.`));
    } else results.push(pass(t6));

    return results;
  } finally {
    remove(dir);
  }
}

export default {
  id: "01",
  slug: "one-line-ask",
  title: "The one-line ask",
  habit: "Write the brief before the agent writes anything",
  minutes: 30,
  handIn: "`BRIEF.md`: what, context, limits, done when",
  takeaway: "You knew what done meant before the agent started, and you could prove it. Bring the same four parts to every parcel: its spec, context, touches and accept are this brief, written for you.",
  /** What to do next when the check fails. With no brief at all, the player has just finished Round A. */
  hint({ work, results }) {
    if (readWork(work, "BRIEF.md") !== null) return null;
    const missed = results.filter((r) => !r.ok && r.title.startsWith("Priya:")).length;
    return `That was Round A. ${missed} of the things Priya needed were missed, and the agent was never told any of them.\nNow Round B: run "node tools/workshop.mjs start 01 --force", write BRIEF.md yourself, and hand that over instead.`;
  },
  async check({ work }) {
    const brief = checkBrief(work);
    return [brief.result, checkDoneWhen(work, brief.doneWhen), ...checkNeeds(work)];
  },
};
