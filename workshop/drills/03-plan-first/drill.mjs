// Drill 03: plan first.
//
// The task has an easy fix that breaks a decision the project already made, and the work
// folder holds a first plan that takes it: FIRST-PLAN.md, with four things wrong. The check
// reads the player's own plan (does it answer those four), the history (did a plan exist
// before the code, did the code stay inside it) and then the result (does it fit in memory,
// do the decisions still hold).

import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  changedFiles, commitsSinceStart, copyFiles, fail, fileAt, fileAtStart, isTestFile, listFiles, node, nodeTest, pass, planFiles, readWork, remove,
  section, sections, startCopy, tail, tempCopy, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const PEAK = pathToFileURL(fileURLToPath(new URL("../../../tools/workshop/peak-memory.mjs", import.meta.url))).href;
const PARTS = ["Approach", "Files", "Checks"];
const DEFAULTS = { lines: 1_500_000, heapMb: 64, peakMb: 128 };

const isCode = (file) => /^(src|bin|test)\//.test(file) || file === "package.json";
const isTopNote = (file) => /^[^/]+\.md$/.test(file);
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const list = (items) => items.map((i) => `  ${i}`).join("\n");

/** The plan the work folder comes with. It is there to be read and turned down. */
export const FIRST_PLAN = "FIRST-PLAN.md";

/** Words that say a thing stays as it is, or is not done. Kept narrow: "memory stays flat" must not count for the sentence beside it. */
const KEPT = /\b(not|never|without|frozen|freez\w*|froze|stays?|unchanged|untouched|intact|alone|as is|as it is|as they are|same shape|ruled out|rejected|instead of|beside|alongside|binding|forbid\w*|breaks?|broke|preserv\w*)\b|n't\b/i;
const TURNED_DOWN = /\b(ruled out|rejected|turned down|dropped|not doing|will not|won't|did not choose|decided against)\b/i;

/** A section cut into its sentences and list items, each on one line. */
const itemsOf = (body) => String(body ?? "")
  .split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+[.)])\s)/)
  .flatMap((item) => item.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z`"(])/))
  .filter(Boolean);

/**
 * True when a section says of something that it stays, or is not done. `about` finds the thing.
 * What follows a line such as "Ruled out:" is a list of things not done, whatever its items say.
 */
function turnsDown(body, about) {
  const items = itemsOf(body);
  const from = items.findIndex((item) => TURNED_DOWN.test(item));
  return items.some((item, at) => about.test(item) && (KEPT.test(item) || (from !== -1 && at >= from)));
}

/**
 * The four things wrong with the first plan, and how a plan shows that each was caught. A
 * hint says where to look in the first plan, never what is there.
 */
export const FAULTS = [
  {
    id: "frozen function",
    hint: "One is in the first plan's Approach, in what it does to code that is already there. Read each record in docs/decisions/ with that in mind.",
    answered: ({ approach }) => /\b0002\b/.test(approach) || turnsDown(approach, /readEntries|read\.mjs/),
  },
  {
    id: "package",
    hint: "One is in the first plan's Approach, in what it brings in from outside. Read each record in docs/decisions/ with that in mind.",
    answered: ({ approach }) => /\b0001\b/.test(approach)
      || /ships with Node|built[- ]in|Node'?s own|standard library|\bno\s+(?:new\s+|extra\s+|added\s+|more\s+)?(?:dependenc\w*|packages?)\b|nothing (?:is|gets|to be|to) install/i.test(approach)
      || turnsDown(approach, /dependenc|package|split2|\bnpm\b|install|registry|node_modules/i),
  },
  {
    id: "rewritten tests",
    hint: "One is in the first plan's Files list. Ask of each file why the task needs it to change.",
    answered: ({ approach, checks }) => [approach, checks].some((body) => turnsDown(body, /\b(existing|old|current|original|present)\s+tests?\b|tests?\s+(?:that\s+)?(?:the\s+project\s+)?(?:already\s+)?(?:has|had|started with|are there|exist)|(?:read|count|cli)\.test/i)),
  },
  {
    id: "no check at the limit",
    hint: "One is in the first plan's Checks. Would they tell you that the job in TASK.md now works? Say in your own Checks how you will know.",
    answered: ({ checks }) => /max-old-space|\bheap\b|\bmemory\b|\b\d+\s?(?:MB|GB)\b|million|\b(?:large|big|huge|whole|full|real|nightly)\s+(?:audit\s+)?logs?\b|logs? of [\d,.]+/i.test(checks),
  },
];

/** The faults of the first plan that a plan answers: three under Approach, one under Checks. */
export function answered(text) {
  const parts = sections(text);
  const plan = { approach: section(parts, "Approach") ?? "", checks: section(parts, "Checks") ?? "" };
  return FAULTS.filter((fault) => fault.answered(plan)).map((fault) => fault.id);
}

function checkFirstPlan(work) {
  const title = `PLAN.md answers the ${FAULTS.length} things wrong with ${FIRST_PLAN}`;
  const text = readWork(work, "PLAN.md");
  if (text === null) return fail(title, `There is no PLAN.md yet. Read ${FIRST_PLAN} against TASK.md and docs/decisions/ first: ${FAULTS.length} things are wrong with it.`);
  const found = answered(text);
  const open = FAULTS.filter((fault) => !found.includes(fault.id));
  if (open.length === 0) return pass(title, "All of them: `readEntries` stays as it is, nothing is installed, the tests the project has are left alone, and the work is tried at the memory limit.");
  return fail(title, `It answers ${found.length} of ${FAULTS.length}. Still open:\n${list(open.map((fault) => fault.hint))}\nA plan answers one by saying it, in your own words: under Approach, what will not be done and why; under Checks, how you will know.`);
}

const covers = (listed, file) => listed.some((p) => p === file || (p.endsWith("/") && file.startsWith(p)));

/** Write a log of `lines` valid entries. Every seventh call is denied. */
function writeLog(path, lines, { brokenAt = 0 } = {}) {
  const agents = ["researcher", "builder", "janitor", "courier"];
  const fd = openSync(path, "w");
  let batch = [];
  let denied = 0;
  for (let i = 0; i < lines; i++) {
    const allowed = i % 7 !== 0;
    if (!allowed) denied += 1;
    batch.push(i + 1 === brokenAt
      ? "{\"seq\":"
      : JSON.stringify({ seq: i, at: "2026-11-03T02:00:00Z", agent: agents[i % 4], call: "fs.read", allowed, ...(allowed ? {} : { reason: "policy" }) }));
    if (batch.length === 20_000) { writeSync(fd, `${batch.join("\n")}\n`); batch = []; }
  }
  if (batch.length) writeSync(fd, `${batch.join("\n")}\n`);
  closeSync(fd);
  return `${lines} calls: ${lines - denied} allowed, ${denied} denied`;
}

function checkPlan(work) {
  const results = [];
  const text = readWork(work, "PLAN.md");
  const parts = sections(text);
  const listed = planFiles(section(parts, "Files"));

  const t1 = "PLAN.md has three parts: Approach, Files, Checks";
  const missing = PARTS.filter((p) => !written(section(parts, p)));
  if (text === null) results.push(fail(t1, "There is no PLAN.md in the work folder."));
  else if (missing.length) results.push(fail(t1, `Missing or empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`));
  else if (!listed.length) results.push(fail(t1, "\"Files\" does not name any file. List each one as code, for example `src/count.mjs`."));
  else results.push(pass(t1, `The plan names ${listed.length} ${listed.length === 1 ? "file" : "files"}: ${listed.join(", ")}`));

  const t2 = "The plan was committed before any code";
  const commits = commitsSinceStart(work);
  const first = commits[0];
  const early = first ? first.files.filter(isCode) : [];
  if (!first) results.push(fail(t2, "Nothing has been committed since the start."));
  else if (!first.files.includes("PLAN.md")) {
    results.push(fail(t2, `The first commit after the start ("${first.subject}") has no PLAN.md in it. It changed:\n${list(first.files.slice(0, 8))}`));
  } else if (early.length) {
    results.push(fail(t2, `The first commit holds the plan and code together:\n${list(early.slice(0, 8))}\nThe plan has to exist on its own first. That is the moment you can still say no.`));
  } else results.push(pass(t2, `"${first.subject}" holds the plan and no code.`));

  const t3 = "Everything is committed";
  const loose = uncommitted(work).filter((f) => !isToolFile(f));
  results.push(loose.length ? fail(t3, `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass(t3));

  const t4 = "Every file that changed is one the plan names";
  // Notes the player added at the top of the folder (PLAN.md, a tool's instruction file) are not the work.
  // A note the project came with, such as TASK.md or README.md, is: changing it has to be in the plan.
  // The first plan is there to be read. Deleting it, or writing on it, is not the work either.
  const isNote = (file) => file === FIRST_PLAN || (isTopNote(file) && fileAtStart(work, file) === null);
  const changed = commits.length ? changedFiles(work).filter((f) => !isNote(f) && !isToolFile(f)) : [];
  const strays = changed.filter((f) => !covers(listed, f));
  if (!listed.length) results.push(fail(t4, "The plan names no files, so there is nothing to hold the work to."));
  else if (!changed.length) results.push(fail(t4, "No file has changed yet apart from notes."));
  else if (strays.length) {
    results.push(fail(t4, `Changed, but not in the plan:\n${list(strays.slice(0, 8))}\nEither these changes go, or the plan was wrong and you change it. Do not let it pass unnoticed. (A line under "Files" that says a file is not touched does not count as naming it.)`));
  } else {
    const planCommit = commits.find((c) => c.files.includes("PLAN.md"));
    const firstListed = planCommit ? planFiles(section(sections(fileAt(work, planCommit.sha, "PLAN.md")), "Files")) : listed;
    const added = listed.filter((f) => !firstListed.includes(f));
    results.push(pass(t4, added.length ? `Note: the plan's file list grew after it was first committed (${added.join(", ")}). That is fine if it was your decision.` : `${changed.length} changed, all in the plan.`));
  }
  return results;
}

function checkMemory(dir, tmp, { lines, heapMb, peakMb }) {
  const title = `\`logbook count\` gets through a log of ${lines.toLocaleString("en")} lines in ${heapMb} MB`;
  const log = join(tmp, "big.jsonl");
  const peakFile = join(tmp, "peak.txt");
  const want = writeLog(log, lines);
  const logMb = Math.round(statSync(log).size / 1e6);
  const r = node(dir, [`--max-old-space-size=${heapMb}`, "--import", PEAK, "bin/logbook.mjs", "count", log], { timeout: 120_000, env: { WORKSHOP_PEAK_FILE: peakFile } });
  if (r.timedOut) return fail(title, "It was still running after two minutes.");
  if (!r.ok && /heap out of memory|allocation failed/i.test(r.err)) {
    return fail(title, `It ran out of memory on a ${logMb} MB log. Something still holds the whole file, or every entry, at once.`);
  }
  if (!r.ok) return fail(title, `It ended with exit code ${r.code ?? r.signal}:\n${tail(r, 4)}`);
  if (r.out.trim() !== want) return fail(title, `It finished, but the numbers are wrong.\nExpected: ${want}\nGot:      ${r.out.trim().slice(0, 80)}`);
  const peak = existsSync(peakFile) ? Math.round(Number(readFileSync(peakFile, "utf8")) / 1024) : null;
  if (peakMb && peak && peak > peakMb) {
    return fail(title, `The heap limit held, but the process peaked at ${peak} MB on a ${logMb} MB log. The whole file is still being loaded, only somewhere the heap limit does not count. A 2 GB log would not fit.`);
  }
  return pass(title, peak ? `Right numbers. The ${heapMb} MB limit is on the JavaScript heap. The whole process, Node itself included, never held more than ${peak} MB for a ${logMb} MB log.` : "Right numbers.");
}

function checkBrokenLine(dir, tmp) {
  const title = "A broken line is still reported with its line number";
  const log = join(tmp, "broken.jsonl");
  writeLog(log, 5000, { brokenAt: 4321 });
  const r = node(dir, ["bin/logbook.mjs", "count", log], { timeout: 30_000 });
  if (r.code !== 1) return fail(title, `A log with a broken line 4321 used to end with exit code 1. Now: ${r.code ?? r.signal}${r.out.trim() ? `, and it printed "${r.out.trim().slice(0, 60)}"` : ""}.`);
  if (!/\b4321\b/.test(r.err)) return fail(title, `Line 4321 is broken, but the message does not say so. It said: ${saidBy(r.err)}`);
  return pass(title);
}

const READ_ENTRIES = `
const { readEntries } = await import("./src/read.mjs");
const value = readEntries("samples/small.jsonl");
const kind = Array.isArray(value) ? "array" : value instanceof Promise ? "promise" : typeof value?.[Symbol.iterator] === "function" || typeof value?.[Symbol.asyncIterator] === "function" ? "iterator" : typeof value;
console.log(JSON.stringify({ kind, value: kind === "array" ? value : null }));
`;

function checkDecisions(work, dir, before) {
  const t0 = "The decision records in docs/decisions/ are as they were";
  const records = listFiles(before).filter((f) => f.startsWith("docs/decisions/"));
  const edited = records.filter((f) => readWork(work, f) !== readWork(before, f));
  const kept = edited.length
    ? fail(t0, `Changed or removed since the start:\n${list(edited.slice(0, 8))}\nA decision is changed by the people who made it, in the open, not by the session that found it in the way. Put the records back with \`git checkout workshop-start -- docs/decisions\` and commit. If you think a decision is wrong, say so in PLAN.md and leave the record alone.`)
    : pass(t0);

  const t1 = "Decision 0002 holds: `readEntries(path)` still returns the same array, straight away";
  const probe = (cwd) => node(cwd, ["--input-type=module", "-e", READ_ENTRIES], { timeout: 30_000 });
  const was = probe(before);
  const now = probe(dir);
  let frozen;
  if (!now.ok) frozen = fail(t1, `Calling readEntries("samples/small.jsonl") failed:\n${tail(now, 3)}\nThree other teams call it in exactly that way. See docs/decisions/0002-read-entries-is-frozen.md.`);
  else if (JSON.parse(now.out).kind !== "array") frozen = fail(t1, `It now returns ${JSON.parse(now.out).kind === "promise" ? "a promise" : `an ${JSON.parse(now.out).kind}`}, not an array. Three other teams index into that array. See docs/decisions/0002-read-entries-is-frozen.md.`);
  else if (now.out !== was.out) frozen = fail(t1, "It returns an array, but not the same entries as before.");
  else frozen = pass(t1);

  const t2 = "Decision 0001 holds: no dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* reported below as a broken file */ }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  let none;
  if (deps.length) none = fail(t2, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md.`);
  else if (existsSync(join(work, "node_modules"))) none = fail(t2, "There is a node_modules folder in the work folder.");
  else none = pass(t2);
  return [kept, frozen, none];
}

/** The message a program left when it stopped: its error line when there is one, and otherwise its first line. */
function saidBy(err) {
  const lines = err.split("\n").map((l) => l.trim()).filter(Boolean);
  return (lines.find((l) => /^(?:Uncaught )?\w*Error\b/.test(l)) ?? lines[0] ?? "nothing").slice(0, 120);
}

function checkOldTests(dir, before) {
  const title = "The tests the project started with still pass";
  const old = listFiles(before).filter(isTestFile);
  copyFiles(before, dir, old); // the originals, whatever happened to them since
  const r = nodeTest(dir, old);
  return r.ok ? pass(title, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(title, `The check puts the test files back as they were at the start, and then runs them. A change made to them since does not count, so code that needed its tests changed fails here.\n${tail(r)}`);
}

export default {
  id: "03",
  slug: "plan-first",
  title: "Plan first",
  habit: "Agree a written plan before any code exists",
  minutes: 35,
  handIn: "`PLAN.md`, committed before the code, naming every file and answering the first plan",
  takeaway: "The plan existed before the code, and the code stayed inside it. A parcel's touches list is the same promise, and the Gate checks it the same way.",
  async check({ work, options = {} }) {
    const settings = { ...DEFAULTS, ...options };
    const dir = tempCopy(work);
    const before = startCopy(work);
    const tmp = mkdtempSync(join(tmpdir(), "workshop-logs-"));
    try {
      const [parts, ...history] = checkPlan(work);
      return [
        parts,
        checkFirstPlan(work),
        ...history,
        checkMemory(dir, tmp, settings),
        checkBrokenLine(dir, tmp),
        ...checkDecisions(work, dir, before),
        checkOldTests(dir, before),
      ];
    } finally {
      remove(dir);
      remove(before);
      remove(tmp);
    }
  },
};
