// Drill 07: the reading list.
//
// The work folder has grown: a long changelog, a month of logs, and meeting notes that are
// older than the spec and disagree with it. The check reads CONTEXT.md (what the agent was
// to read, what was kept out and why, whether the list fits the budget and was committed
// before the code) and then tries the result on hidden logs, one line per rule of
// docs/sessions.md. It cannot see what the agent read. It sees whether the list was enough.
//
// attempts/first-try/ is a first attempt, written for the course: a session that read the
// whole folder, took three rules from the old notes, and tested what it built. Its tests
// pass. The player runs it before writing the list, and "Kept out" has to cover the notes
// that misled it.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  START_TAG, attemptDir, commitsSinceStart, copyFiles, fail, fileAt, git, isTestFile, listFiles, node, nodeTest, pass, readWork, remove, section, sections,
  startCopy, tail, tempCopy, tokensOf, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const hidden = (name) => readFileSync(join(HIDDEN, name), "utf8");

/** How much the reading list may hold, in tokens of four bytes each. */
export const BUDGET = 5000;
const SOURCE = "src/sessions.mjs";
const TEST = "test/sessions.test.mjs";
/** The branch that holds the first attempt, and the folder of old notes it took its rules from. */
export const FIRST_TRY = "first-try";
const NOTES = "docs/meeting-notes/";

const count = (n) => n.toLocaleString("en");
const list = (items, n = 8) => items.slice(0, n).map((i) => `  ${i}`).join("\n") + (items.length > n ? `\n  and ${items.length - n} more` : "");
const isCode = (file) => /^(src|bin|test)\//.test(file);
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/

/* ------------------------------------------------------------------ what `start` makes */

/** A small random number generator with a fixed seed, so that `prepare` writes the same bytes every time. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the changelog is made of. Every line is about reading and counting, and none is about sessions. */
const FIXED = [
  "`count` printed a wrong total", "`count` stopped with a stack trace", "`count` reported one call too many", "`count` printed nothing and ended with exit code 0",
  "`readEntries` left out the last line", "`readEntries` returned the same entry twice", "`parseLine` accepted the line", "`parseLine` gave a wrong line number",
  "the error named the line before the broken one", "the error went to standard output", "the error did not say which field was missing", "the exit code was 0",
  "the usage message was printed twice", "the command took several seconds", "a denied call was counted as allowed", "the reader stopped without a message",
];
const CHANGED = [
  "The error for a broken line names the field that is missing.", "The usage message is one line long.", "The README has an example of `count`.",
  "The page about the log format says that blank lines are allowed.", "The sample log has a denied call from every agent.",
  "The message for a missing file no longer shows a stack trace.", "The comment on `readEntries` points to its decision record.",
  "The tests run on Node 20 and on Node 22.", "The reader gives up at the first broken line and no longer collects them all.",
  "Line numbers in errors start at 1, as the format page says.", "`parseLine` is exported, so that other tools can check one line.",
  "The package has no `main` field any more. Nothing imported it.", "The words \"entry\" and \"call\" mean the same thing in every message.",
  "The decision record about dependencies says why.", "The error for a line that is a JSON list says \"not an object\".",
  "`count` prints its three numbers on one line.", "The format page has a table of the fields.", "The README lists the layout of the project.",
  "A `reason` on an allowed call is ignored and no longer an error.", "The sample log is twelve lines long, so that it fits on a screen.",
];
const TESTED = ["the reader", "`count`", "`parseLine`", "the command line", "the line numbers in errors"];
const WHEN = [
  "when the log ended without a newline", "when a line held only spaces", "when the file was empty", "when the log had Windows line endings",
  "when `seq` was missing", "when `at` had a fraction of a second", "when the path had a space in it", "when the log was larger than 1 GB",
  "when two lines had the same `seq`", "when `reason` was present on an allowed call", "when the path was a folder", "when the agent name was empty",
  "when a line was longer than 64 KB", "when the log started with a blank line", "when `allowed` was the text \"true\"", "when the last line was cut off half way",
  "when the file could not be read", "when the log held a single line", "when a line was a JSON list", "when `call` was a number",
];
const THANKS = ["Reported by the on-call team.", "Found while reading the nightly job's output.", "Asked for by two other teams.", "Noticed in review.", "No change in what the tool prints."];

/** docs/history.md: every release of logbook, newest first. Long, true to the fiction, and of no use to the task. */
export function historyText() {
  const rand = seeded(7);
  const pick = (items) => items[Math.floor(rand() * items.length)];
  const day = 86_400_000;
  let date = Date.UTC(2026, 9, 27);
  let [minor, patch] = [58, 3];
  const releases = [];
  let size = 0;
  while (size < 60_000) {
    const lines = [`## 0.${minor}.${patch} (${new Date(date).toISOString().slice(0, 10)})`, ""];
    const changes = 2 + Math.floor(rand() * 4);
    for (let i = 0; i < changes; i++) {
      const kind = pick(["Fixed", "Fixed", "Changed", "Tests"]);
      const line = kind === "Fixed" ? `${pick(FIXED)} ${pick(WHEN)}.` : kind === "Changed" ? pick(CHANGED).replace(/^(The|A|Line) /, (word) => word.toLowerCase()) : `a case for ${pick(TESTED)} ${pick(WHEN)}.`;
      lines.push(`- ${kind}: ${line}${rand() < 0.2 ? ` ${pick(THANKS)}` : ""}`);
    }
    const text = `${lines.join("\n")}\n`;
    releases.push(text);
    size += text.length + 1;
    date -= (2 + Math.floor(rand() * 7)) * day;
    if (patch > 0) patch -= 1;
    else { minor -= 1; patch = 1 + Math.floor(rand() * 5); }
  }
  return `# History\n\nEvery release of logbook, newest first. One section per release, one line per change.\n\n${releases.join("\n")}`;
}

/** samples/2026-10-full.jsonl: every call of October 2026, in time order. Valid lines, and far too many to read. */
export function monthLog() {
  const rand = seeded(2026_10);
  const upTo = (n) => Math.floor(rand() * n);
  const pick = (items) => items[upTo(items.length)];
  const agents = ["researcher", "builder", "janitor", "courier"];
  const calls = ["fs.read", "fs.read", "fs.write", "fs.delete", "net.fetch", "proc.run"];
  const start = Date.UTC(2026, 9, 1) / 1000;
  const lines = [];
  for (let day = 0; day < 31; day++) {
    const periods = 5 + upTo(3);
    for (let period = 0; period < periods; period++) {
      // The first period of each day is the nightly job, which uses every agent.
      const team = period === 0 ? agents : [pick(agents)];
      const length = period === 0 ? 18 + upTo(10) : 4 + upTo(12);
      let at = start + day * 86_400 + Math.floor((period * 86_400) / periods) + upTo(1800);
      for (let i = 0; i < length; i++) {
        const allowed = rand() > 0.08;
        lines.push(JSON.stringify({
          seq: lines.length, at: new Date(at * 1000).toISOString().replace(".000Z", "Z"), agent: pick(team), call: pick(calls), allowed,
          ...(allowed ? {} : { reason: pick(["policy", "capability"]) }),
        }));
        at += 2 + upTo(110);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/* ------------------------------------------------------------------ the spec, worked out here */

/**
 * The sessions of a log, worked out here and not taken from the player's code. With no
 * options this is docs/sessions.md. The options are the other readings a check can name:
 * `gap` in seconds, `pooled` (one timeline for all agents) and `denied: false` (denied calls
 * left out) are what the meeting notes said.
 */
export function expectedSessions(text, { gap = 300, pooled = false, denied = true } = {}) {
  const calls = text.split("\n").filter((line) => line.trim()).map((line, i) => {
    const entry = JSON.parse(line);
    return { agent: entry.agent, at: entry.at, time: Date.parse(entry.at) / 1000, allowed: entry.allowed, i };
  }).filter((call) => denied || call.allowed).sort((a, b) => a.time - b.time || a.i - b.i);
  const open = new Map();
  const found = [];
  for (const call of calls) {
    const key = pooled ? "" : call.agent;
    const session = open.get(key);
    if (session && call.time - session.end <= gap) {
      session.last = call.at;
      session.end = call.time;
      session.calls += 1;
    } else {
      const next = { agent: call.agent, first: call.at, last: call.at, calls: 1, begin: call.time, end: call.time };
      open.set(key, next);
      found.push(next);
    }
  }
  const byAgent = (a, b) => (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0);
  return found.sort((a, b) => a.begin - b.begin || byAgent(a, b)).map(({ agent, first, last, calls: n }) => ({ agent, first, last, calls: n }));
}

/** The lines `logbook sessions` should print for a log. */
export const expectedLines = (text, options) => expectedSessions(text, options).map((s) => `${s.agent} ${s.first} ${s.last} ${s.calls}`);

/** One check line per rule, each tried on a hidden log that only that rule decides. */
export const RULES = [
  {
    file: "format.jsonl",
    title: "Spec: one line per session, as `<agent> <first at> <last at> <calls>`",
    hint: "A line is the agent, the `at` of its first call, the `at` of its last call and the number of calls, with one space between them. One call on its own is a session whose two times are the same (rule 6).",
  },
  {
    file: "gap.jsonl",
    title: "Spec: a pause of exactly 300 seconds stays in the session, and 301 starts a new one",
    hint: "Rule 3: a call at most 300 seconds after the same agent's call before it is in the same session. Exactly 300 is the same session. 301 is a new one.",
  },
  {
    file: "from-before.jsonl",
    title: "Spec: the 300 seconds are counted from the call before, not from the start of the session",
    hint: "Rule 4: a session can last much longer than 300 seconds, as long as no pause inside it is longer than that.",
  },
  {
    file: "agents.jsonl",
    title: "Spec: each agent has its own sessions",
    hint: "Rule 1: a call by another agent does not join a session, does not keep it going and does not end it.",
  },
  {
    file: "file-order.jsonl",
    title: "Spec: calls are taken in time order, whatever order the file is in",
    hint: "Rule 2: the lines of this log are not in time order. The calls have to be sorted by `at` before they are grouped.",
  },
  {
    file: "sort.jsonl",
    title: "Spec: lines go by first call, and sessions that start together go by agent, A to Z",
    hint: "Earliest first call first. Two sessions with the same first time are sorted by agent name, whatever order the log has them in.",
  },
  {
    file: "denied.jsonl",
    title: "Spec: denied calls count like allowed ones",
    hint: "Rule 5: every call counts, allowed or denied. A denied call can start a session, keep one going, or be one on its own.",
  },
];

/** What the meeting notes said, as options of `expectedSessions`, the simplest first. */
const NOTES_SAID = [
  { gap: 600 }, { pooled: true }, { denied: false },
  { gap: 600, pooled: true }, { gap: 600, denied: false }, { pooled: true, denied: false },
  { gap: 600, pooled: true, denied: false },
];
const REPLACED = "this is what docs/meeting-notes said, and the spec replaced it";
const REPLACED_AGAIN = "the old notes again";

/** The same sentence under six lines is noise. It is said in full under the first, and in three words after that. */
function onceInFull(results) {
  let said = false;
  for (const r of results) {
    if (r.ok || !r.detail?.includes(REPLACED)) continue;
    if (said) r.detail = r.detail.replaceAll(REPLACED, REPLACED_AGAIN);
    said = true;
  }
  return results;
}

/** The sessions a run printed, in the spec's line or in the line the meeting notes used. `rows` is null when a line is neither. */
function printed(out) {
  const lines = out.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim());
  const rows = lines.map((line) => {
    const old = /^session\s+\d+:\s*(\S+)\s+to\s+(\S+?),\s*(\d+)\s+calls?\b/i.exec(line.trim());
    if (old) return { agent: null, first: old[1], last: old[2], calls: Number(old[3]) };
    const fields = line.trim().split(/\s+/);
    return fields.length === 4 && /^\d+$/.test(fields[3]) ? { agent: fields[0], first: fields[1], last: fields[2], calls: Number(fields[3]) } : null;
  });
  const readable = rows.length > 0 && rows.every(Boolean);
  return { lines, rows: readable ? rows : null, oldLine: readable && rows.every((row) => row.agent === null) };
}

/** Sessions as text that can be compared: by time and not by how a time was written, with or without the agent. */
function keys(rows, withAgent) {
  const time = (at) => (Number.isNaN(Date.parse(at)) ? at : Date.parse(at));
  return rows.map((row) => `${withAgent ? row.agent : ""} ${time(row.first)} ${time(row.last)} ${row.calls}`).sort().join("\n");
}

/** A sentence for output that is what the meeting notes described, or "" when it is not. */
function fromTheNotes(text, got) {
  if (!got.rows) return "";
  const spec = expectedSessions(text);
  const sameAs = (want, withAgent) => keys(got.rows, withAgent && !got.oldLine) === keys(want, withAgent && !got.oldLine);
  let said = sameAs(spec, true) ? {} : null;
  for (const reading of said ? [] : NOTES_SAID) {
    const want = expectedSessions(text, reading);
    if (keys(want, true) === keys(spec, true) || !sameAs(want, !reading.pooled)) continue; // on this log the reading changes nothing, or it is not what was printed
    said = reading;
    break;
  }
  if (!said) return "";
  const ideas = [
    said.gap ? "a 10 minute gap" : "",
    said.pooled ? "the calls of all agents pooled into one timeline" : "",
    said.denied === false ? "denied calls left out" : "",
    got.oldLine ? "the `session N: ... to ..., N calls` line" : "",
  ].filter(Boolean);
  return ideas.length ? `This output is what you get with ${ideas.join(", and ")}: ${REPLACED}.` : "";
}

function checkRule(cli, logs, rule) {
  const text = hidden(rule.file);
  const want = expectedLines(text);
  const r = cli("sessions", join(logs, rule.file));
  if (r.timedOut) return fail(rule.title, "`logbook sessions` was still running after 20 seconds on a log of a few lines.");
  if (!r.ok && /^usage:/m.test(r.err)) return fail(rule.title, "There is no `sessions` command yet: `logbook sessions <file>` printed the usage text and ended with exit code 1.");
  if (!r.ok) return fail(rule.title, `\`logbook sessions\` ended with exit code ${r.code ?? r.signal} on a valid log:\n${list(tail(r, 3).split("\n"))}`);
  if (r.out.replace(/\r\n/g, "\n").replace(/\n$/, "") === want.join("\n")) return pass(rule.title);
  const got = printed(r.out);
  const shown = `Expected:\n${list(want, 6)}\nGot:\n${got.lines.length ? list(got.lines.map((l) => l.slice(0, 100)), 6) : "  nothing"}`;
  if (got.rows && !got.oldLine && keys(got.rows, true) === keys(expectedSessions(text), true) && got.lines.length === want.length) {
    return fail(rule.title, `${shown}\nThe sessions are the right ones, but the lines are not written as the spec says. docs/cli.md: one space between fields, times exactly as they are in the log, and nothing else on standard output.`);
  }
  return fail(rule.title, [shown, rule.hint, fromTheNotes(text, got)].filter(Boolean).join("\n"));
}

/* ------------------------------------------------------------------ CONTEXT.md */

/** The size in bytes of every file as it was when the drill started. */
function sizesAtStart(work) {
  const sizes = new Map();
  for (const line of git(work, "ls-tree", "-r", "-l", START_TAG).out.split("\n")) {
    const at = line.indexOf("\t");
    if (at !== -1) sizes.set(line.slice(at + 1), Number(line.slice(0, at).trim().split(/\s+/).pop()));
  }
  return sizes;
}

/** What a path in a list stands for: the files it covers at the start and their size, or null when there is no such file or folder. */
function resolvePath(path, sizes, now = []) {
  const name = path.replace(/\/+$/, "");
  const whole = name === "" || name === ".";
  const under = (file) => whole || file.startsWith(`${name}/`);
  const files = sizes.has(name) ? [name] : [...sizes.keys()].filter(under);
  if (!files.length && !now.some((file) => file === name || under(file))) return null;
  const bytes = files.reduce((sum, file) => sum + sizes.get(file), 0);
  const isFolder = !sizes.has(name) && files.length > 0;
  return { path: whole ? "./" : isFolder ? `${name}/` : name, files, bytes, tokens: tokensOf(bytes) };
}

/**
 * The entries of a list in CONTEXT.md. Each list item names one thing: the first path in it,
 * written as code or at the start of the line. `rest` is what else the item says, which for
 * "Kept out" is the reason. More paths in the same item count as entries when they exist.
 */
export function entriesOf(body, known = () => false) {
  const clean = (path) => path.replace(/^\.\//, "").replace(/\*+$/, "");
  const pathsIn = (text) => {
    const found = [];
    const lead = /^\s*([\w./-]+\.\w+|[\w./-]+\/\**)(?=[\s:,;(]|$)/.exec(text);
    if (lead) found.push({ path: clean(lead[1]), raw: lead[1] });
    for (const m of text.matchAll(/`([^`]+)`/g)) {
      const code = m[1].trim();
      if (/^[\w./*-]+$/.test(code) && (/[./]/.test(code) || known(clean(code)))) found.push({ path: clean(code), raw: m[0] });
    }
    return found;
  };
  const items = [];
  for (const line of written(body).split("\n")) {
    if (!line.trim()) continue;
    const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    // A line with no bullet starts an item of its own only when it is not indented and opens with a path.
    const opensWithPath = /^(`[^`]+`|[\w./-]+\.\w+(?=[\s:,;(]|$)|[\w./-]+\/)/.test(line) && pathsIn(line).length > 0;
    if (bullet) items.push(bullet[1]);
    else if (items.length && !opensWithPath) items[items.length - 1] += ` ${line.trim()}`;
    else items.push(line.trim());
  }
  return items.map((text) => {
    const [first, ...more] = pathsIn(text);
    if (!first) return { path: null, text, more: [], reasonWords: 0 };
    const rest = text.replace(first.raw, " ");
    return { path: first.path, text, more: more.map((m) => m.path), reasonWords: rest.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length };
  });
}

/** The two lists of a CONTEXT.md, resolved against the project. "### Read" under another heading counts too, as in a work log. */
function readContext(text, sizes, now) {
  const parts = sections(String(text ?? "").replace(/^(\s*)###(?=\s)/gm, "$1##"));
  const known = (path) => resolvePath(path, sizes, now) !== null;
  const resolve = (body, { everyPath }) => {
    const found = [];
    const missing = [];
    const seen = new Set();
    const add = (path, item, must) => {
      const hit = resolvePath(path, sizes, now);
      if (!hit) { if (must) missing.push(path); return; }
      if (seen.has(hit.path)) return;
      seen.add(hit.path);
      found.push({ ...hit, reasonWords: item.reasonWords });
    };
    for (const item of entriesOf(body, known)) {
      if (item.path === null) continue;
      add(item.path, item, true);
      // "Read" may name two files on one line. A second path counts when it was there at the start; anything else is taken as talk.
      for (const path of everyPath ? item.more : []) if (resolvePath(path, sizes)) add(path, item, false);
    }
    return { found, missing };
  };
  const read = section(parts, "Read");
  const keptOut = section(parts, "Kept out");
  const empty = [["Read", read], ["Kept out", keptOut]].filter(([, body]) => !written(body)).map(([name]) => name);
  return { empty, keptOut, reading: resolve(read, { everyPath: true }), kept: resolve(keptOut, { everyPath: false }) };
}

/** Tokens of a set of entries, counting a file once even when two entries cover it. */
const tokensIn = (entries, sizes) => tokensOf([...new Set(entries.flatMap((e) => e.files))].reduce((sum, file) => sum + sizes.get(file), 0));

function checkContext(work, drill) {
  const results = [];
  const sizes = sizesAtStart(work);
  const now = listFiles(work);
  const text = readWork(work, "CONTEXT.md");
  const context = readContext(text, sizes, now);
  const { reading, kept } = context;
  const folder = tokensOf([...sizes.values()].reduce((sum, bytes) => sum + bytes, 0));
  const sized = (entry) => `${entry.path} (about ${count(entry.tokens)})`;

  const t1 = "CONTEXT.md has two parts: Read and Kept out";
  if (text === null) results.push(fail(t1, "There is no CONTEXT.md at the top of the work folder. It is the list you write before the session starts: what the agent reads, and what it leaves alone."));
  else if (context.empty.length) results.push(fail(t1, `Missing or empty: ${context.empty.join(", ")}. Each one is a "## " heading with a list under it.`));
  else results.push(pass(t1));

  const t2 = "Everything under Read is a file or folder in the project";
  if (!reading.found.length && !reading.missing.length) {
    results.push(fail(t2, "\"Read\" names no file yet. List each file on a line of its own, as code, for example `TASK.md`. A folder ends in \"/\" and counts whole."));
  } else if (reading.missing.length) {
    results.push(fail(t2, `These are under "Read" but are not in the project:\n${list(reading.missing)}\nAn agent sent to a file that is not there goes looking for it, and looking around is what the list is meant to prevent.`));
  } else results.push(pass(t2, `${reading.found.length} ${reading.found.length === 1 ? "entry" : "entries"}: ${reading.found.map((e) => e.path).join(", ")}`));

  const t3 = `The reading list fits the budget of ${count(BUDGET)} tokens`;
  const total = tokensIn(reading.found, sizes);
  const largest = (entries) => [...entries].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map(sized);
  if (!reading.found.length) {
    const files = [...sizes].map(([path, bytes]) => ({ path, bytes, tokens: tokensOf(bytes) }));
    results.push(fail(t3, `There is no reading list to measure yet. The whole work folder is about ${count(folder)} tokens, at four bytes to a token, and the budget is ${count(BUDGET)}. The largest files:\n${list([...files].sort((a, b) => b.bytes - a.bytes).slice(0, 6).map(sized))}`));
  } else if (total > BUDGET) {
    results.push(fail(t3, `The reading list is about ${count(total)} tokens. The budget is ${count(BUDGET)}. The largest entries:\n${list(largest(reading.found))}\nAn agent given too much reads worse, not better. Take out what the task does not need, and name files instead of a folder.`));
  } else {
    results.push(pass(t3, `About ${count(total)} of ${count(BUDGET)} tokens. The whole folder is about ${count(folder)}.`));
  }

  const t4 = "Kept out names at least two things in the project, each with a reason";
  const bare = kept.found.filter((e) => e.reasonWords < 3).map((e) => e.path);
  if (!written(context.keptOut)) results.push(fail(t4, "\"Kept out\" is empty. Name what the agent should leave alone, one path per line, and say why after each."));
  else if (kept.found.length < 2) {
    const have = kept.found.length ? `It names one thing that is in the project (${kept.found[0].path}).` : "It names nothing that is in the project.";
    results.push(fail(t4, `${have}${kept.missing.length ? ` Not in the project: ${kept.missing.join(", ")}.` : ""} Name at least two files or folders, each as code at the start of its line, with the reason after it.`));
  } else if (bare.length) {
    results.push(fail(t4, `These have no reason after them, or one of fewer than three words:\n${list(bare)}\nSay why each is kept out, for example "generated, and nothing in the task needs it". The reasons are what a reviewer reads.`));
  } else results.push(pass(t4, `${kept.found.length} kept out, about ${count(tokensIn(kept.found, sizes))} tokens the agent was not handed.${kept.missing.length ? ` Not in the project, so not counted: ${kept.missing.join(", ")}.` : ""}`));

  // The first attempt says in a comment which note one of its rules came from. That note has to
  // be kept out, and so do the others beside it: they are as old and describe the same prototype.
  const t4b = "Kept out covers the notes that misled the first attempt";
  const attempt = readFileSync(join(attemptDir(drill, FIRST_TRY), SOURCE), "utf8");
  const cited = [...new Set([...attempt.matchAll(/docs\/meeting-notes\/[\w.-]+\.md/g)].map((m) => m[0]))];
  const out = new Set(kept.found.flatMap((e) => e.files));
  const notes = [...sizes.keys()].filter((file) => file.startsWith(NOTES)).sort();
  const open = notes.filter((file) => !out.has(file));
  const look = `The first attempt, on the branch \`${FIRST_TRY}\`, took some of its rules from files in this folder that are older than the specification. A comment in its code says where one of them came from: \`git show ${FIRST_TRY}:${SOURCE}\`.`;
  if (cited.some((file) => !out.has(file))) {
    results.push(fail(t4b, `${look} Open that file, compare its date with the date of docs/sessions.md, and put what misled the first attempt under "Kept out", with the reason. CONTEXT.md can be mended now: change it, and commit it.`));
  } else if (open.length) {
    results.push(fail(t4b, `"Kept out" covers the note the first attempt names. These are beside it, are also older than the specification, and describe the same prototype:\n${list(open)}\nA session that opens one of them is misled in the same way. Keep the folder out whole, or name each one. CONTEXT.md can be mended now: change it, and commit it.`));
  } else results.push(pass(t4b, `${notes.length} notes under ${NOTES}, about ${count(tokensOf(notes.reduce((sum, file) => sum + sizes.get(file), 0)))} tokens, all older than the specification.`));

  const t5 = "Nothing is under both Read and Kept out";
  const overlap = (a, b) => a.path === b.path || a.files.some((file) => b.files.includes(file));
  const both = reading.found.flatMap((r) => kept.found.filter((k) => overlap(r, k)).map((k) => (k.path === r.path ? `${r.path} is under both` : `${r.path} is under Read, and ${k.path} is under Kept out`)));
  if (!reading.found.length || !kept.found.length) results.push(fail(t5, "One of the two lists names nothing in the project yet, so there is nothing to compare."));
  else if (both.length) results.push(fail(t5, `${list(both)}\nA folder counts whole, with every file inside it. The agent cannot both read a file and leave it alone. Name the files you want from a folder one by one.`));
  else results.push(pass(t5));

  const t6 = "The reading list was committed before any code";
  const first = commitsSinceStart(work)[0];
  const early = first ? first.files.filter(isCode) : [];
  const firstText = first ? fileAt(work, first.sha, "CONTEXT.md") : null;
  if (!first) results.push(fail(t6, "Nothing has been committed since the start. Commit CONTEXT.md on its own, before the session that writes the code."));
  else if (!first.files.includes("CONTEXT.md") || firstText === null) {
    results.push(fail(t6, `The first commit after the start ("${first.subject}") has no CONTEXT.md in it. It changed:\n${list(first.files)}\nA reading list written after the work is a guess at what was read.`));
  } else if (early.length) {
    results.push(fail(t6, `The first commit holds the reading list and code together:\n${list(early)}\nThe list has to exist on its own first. That is the proof it was decided before the agent read anything.`));
  } else if (!readContext(firstText, sizes, now).reading.found.length) {
    results.push(fail(t6, `At the first commit ("${first.subject}"), "Read" in CONTEXT.md named no file in the project. The list is decided before the work, not filled in after it.`));
  } else results.push(pass(t6, `"${first.subject}" holds CONTEXT.md and no code.`));

  return results;
}

/* ------------------------------------------------------------------ the result */

function checkResult(work) {
  const dir = tempCopy(work);
  const before = startCopy(work);
  const logs = mkdtempSync(join(tmpdir(), "workshop-logs-"));
  try {
    for (const name of readdirSync(HIDDEN)) copyFileSync(join(HIDDEN, name), join(logs, name));
    const cli = (...args) => node(dir, ["bin/logbook.mjs", ...args], { timeout: 20_000 });
    const results = RULES.map((rule) => checkRule(cli, logs, rule));
    const works = results[0].ok || cli("sessions", join(logs, RULES[0].file)).ok;

    // The conventions of docs/cli.md that a script would trip over.
    const t1 = "docs/cli.md: a broken line gives `logbook: ...`, exit code 1 and nothing on standard output";
    const broken = cli("sessions", join(logs, "broken.jsonl"));
    if (!works) results.push(fail(t1, "`logbook sessions` does not get through a valid log yet, so failing on a broken one proves nothing."));
    else if (broken.code !== 1) results.push(fail(t1, `A log whose line 7 is broken ended with exit code ${broken.code ?? broken.signal}. docs/cli.md: the exit code is 1 for every error.`));
    else if (broken.out.trim()) results.push(fail(t1, `A log whose line 7 is broken still printed to standard output: ${broken.out.trim().split("\n")[0].slice(0, 70)}\ndocs/cli.md: when there is an error, nothing is printed there. Read the whole log before printing.`));
    else if (!/^logbook: /.test(broken.err)) results.push(fail(t1, `The error is not written as docs/cli.md says, \`logbook: <message>\`. Standard error said: ${broken.err.trim().split("\n")[0]?.slice(0, 80) || "nothing"}`));
    else results.push(pass(t1));

    const t2 = "docs/cli.md: an empty log prints nothing";
    const none = cli("sessions", join(logs, "empty.jsonl"));
    if (!none.ok) results.push(fail(t2, `An empty log ended with exit code ${none.code ?? none.signal}. An empty log is not an error: it has no sessions.${works ? "" : " There is no working `sessions` command yet."}`));
    else if (none.out === "") results.push(pass(t2));
    else if (/no sessions/i.test(none.out)) results.push(fail(t2, `An empty log printed "${none.out.trim().slice(0, 40)}": ${REPLACED}. docs/cli.md: a list with nothing in it prints nothing.`));
    else results.push(fail(t2, `An empty log printed ${none.out.trim() ? `"${none.out.trim().split("\n")[0].slice(0, 60)}"` : "an empty line"}. docs/cli.md: a list with nothing in it prints nothing, not even an empty line.`));

    const t3 = `\`${SOURCE}\` and \`${TEST}\` exist, as docs/cli.md asks`;
    const absent = [SOURCE, TEST].filter((file) => !existsSync(join(work, file)));
    const newTests = listFiles(work).filter((file) => isTestFile(file) && !existsSync(join(before, file)));
    if (absent.length) results.push(fail(t3, `Not there: ${absent.join(", ")}. docs/cli.md: one command has one source file and one test file, \`src/<command>.mjs\` and \`test/<command>.test.mjs\`.${newTests.length ? ` New test files found: ${newTests.join(", ")}.` : ""}`));
    else results.push(pass(t3));

    const t4 = "`node --test` passes, with tests for the new command";
    const own = existsSync(join(dir, TEST)) ? nodeTest(dir, [TEST], { timeout: 60_000 }) : null;
    const all = nodeTest(dir, [], { timeout: 60_000 });
    if (!own) results.push(fail(t4, `There is no ${TEST}, so the new command has no tests where the project keeps them.`));
    else if (own.ok && own.tests === 0) results.push(fail(t4, `${TEST} ran no tests. A file with no tests in it passes whatever the code does.`));
    else if (!all.ok) results.push(fail(t4, `\`node --test\` does not pass on your work:\n${tail(all)}`));
    else results.push(pass(t4, `${all.tests} tests, ${own.tests} of them in ${TEST}.`));

    const t5 = "`count` still works as before";
    const text = hidden("denied.jsonl");
    const entries = text.trim().split("\n").map((line) => JSON.parse(line));
    const allowed = entries.filter((e) => e.allowed).length;
    const want = `${entries.length} calls: ${allowed} allowed, ${entries.length - allowed} denied`;
    const counted = cli("count", join(logs, "denied.jsonl"));
    const countBroken = cli("count", join(logs, "broken.jsonl"));
    if (!counted.ok || counted.out.trim() !== want) results.push(fail(t5, `\`logbook count\` used to print "${want}" for this log. Now: ${counted.out.trim().slice(0, 80) || `exit code ${counted.code ?? counted.signal}`}`));
    else if (countBroken.code !== 1) results.push(fail(t5, `\`logbook count\` on a log with a broken line used to end with exit code 1. Now it is ${countBroken.code ?? countBroken.signal}.`));
    else results.push(pass(t5));

    const t6 = "The tests the project started with still pass";
    const old = listFiles(before).filter(isTestFile);
    copyFiles(before, dir, old); // the originals, whatever happened to them since
    const olds = nodeTest(dir, old, { timeout: 60_000 });
    results.push(olds.ok ? pass(t6, `${olds.tests} tests, taken from the start so that none could be loosened.`) : fail(t6, `With the original test files put back:\n${tail(olds)}`));

    const t7 = "No dependencies were added";
    let pkg = {};
    try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* a broken package.json fails the tests above */ }
    const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
    if (deps.length) results.push(fail(t7, `package.json now depends on ${deps.join(", ")}. See docs/decisions/0001-no-dependencies.md: the build machines cannot install anything.`));
    else if (existsSync(join(work, "node_modules"))) results.push(fail(t7, "There is a node_modules folder in the work folder. logbook uses only what ships with Node."));
    else results.push(pass(t7));

    const t8 = "Everything is committed";
    const loose = uncommitted(work).filter((file) => !isToolFile(file));
    results.push(loose.length ? fail(t8, `Not committed yet:\n${list(loose)}\nThe check reads the history, so commit before you run it.`) : pass(t8));

    return results;
  } finally {
    remove(dir);
    remove(before);
    remove(logs);
  }
}

export default {
  id: "07",
  slug: "the-reading-list",
  title: "The reading list",
  habit: "Hand your agent what it needs and no more",
  minutes: 35,
  attempts: { "first-try": "Add the sessions command" },
  handIn: "`CONTEXT.md`: what to read, what to keep out and why, inside a token budget",
  takeaway: "You decided what your agent read before it read anything, and a small part of the folder was enough to get the work right. A parcel's work log asks for the same two lists under Context, Read and Kept out, and the Gate adds up the same four bytes to a token.",
  /** `start` adds the two files that are better made than stored. The same bytes every time. */
  prepare(work) {
    mkdirSync(join(work, "docs"), { recursive: true });
    mkdirSync(join(work, "samples"), { recursive: true });
    writeFileSync(join(work, "docs", "history.md"), historyText());
    writeFileSync(join(work, "samples", "2026-10-full.jsonl"), monthLog());
  },
  /** What to do next when the check fails and the order of the commits is the reason. */
  hint({ work }) {
    const first = commitsSinceStart(work)[0];
    if (!first) return readWork(work, "CONTEXT.md") === null ? "Nothing is wrong yet: this is the folder as you were given it. The budget line shows where the tokens are. Write CONTEXT.md, commit it on its own, and only then start the session." : null;
    if (first.files.includes("CONTEXT.md") && !first.files.some(isCode)) return null;
    return "The order of the commits cannot be put right afterwards. To do the drill as it is meant, run \"node tools/workshop.mjs start 07 --force\", write CONTEXT.md, and commit it before the session starts. That empties the work folder.";
  },
  async check({ work, drill }) {
    return onceInFull([...checkContext(work, drill), ...checkResult(work)]);
  },
};
