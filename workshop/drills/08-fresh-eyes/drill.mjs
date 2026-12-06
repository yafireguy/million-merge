// Drill 08: fresh eyes.
//
// The task comes in two parts, and the answers to its open questions are in the briefing,
// which no session ever sees. The player does part 1, writes HANDOFF.md, closes the session,
// and a new session does part 2 from that note alone. The check reads the history (was the
// note committed between the two halves, and on green) and then the result, on logs the
// work folder never held: which of the answers reached the code.

import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  commitsSinceStart, copyAt, copyFiles, fail, fileAt, git, isTestFile, listFiles, node, nodeTest, pass, readWork, remove, section,
  sections, startCopy, tail, tempCopy, testCommand, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const ZERO = "0 calls: 0 allowed, 0 denied";
export const ASK = "Priya's answer on this was in the briefing. Was it in your handoff?";

/** The four parts of the note, and other headings a player may reasonably give them. */
const PARTS = [
  { name: "State", also: ["Status", "Where things stand"] },
  { name: "Decisions", also: ["Decided", "What was decided"] },
  { name: "Next", also: ["Next steps", "What is left", "Left to do"] },
  { name: "Checks", also: ["Check", "How to check"] },
];

const isCode = (file) => /^(src|bin|test)\//.test(file) || isTestFile(file) || file === "package.json";
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const isHandoff = (file) => /^handoff\.md$/i.test(file);
const list = (items) => items.map((i) => `  ${i}`).join("\n");

/** One part of the note by its name or one of its other headings. Null when it is not there. */
function part(text, name) {
  const parts = sections(text);
  const { also } = PARTS.find((p) => p.name === name);
  for (const heading of [name, ...also]) {
    const body = section(parts, heading);
    if (body !== null) return body;
  }
  return null;
}

/** The note in the work folder as it is now, or null. */
function handoffNow(work) {
  const name = readdirSync(work).find(isHandoff);
  return name ? readWork(work, name) : null;
}

/** The note as it was at a commit, or null. */
function handoffAt(work, rev) {
  const name = git(work, "ls-tree", "--name-only", rev).out.split("\n").find(isHandoff);
  return name ? fileAt(work, rev, name) : null;
}

/* ------------------------------------------------------------------ hidden cases */

/** What `count` should print for a log, worked out here and not taken from the player's code. */
export function expectedCount(text, { agent, since } = {}) {
  const counts = { total: 0, allowed: 0, denied: 0 };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    if (agent !== undefined && entry.agent !== agent) continue;
    if (since !== undefined && Date.parse(entry.at) < Date.parse(since)) continue;
    counts.total += 1;
    if (entry.allowed) counts.allowed += 1;
    else counts.denied += 1;
  }
  return `${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`;
}

/** The hidden logs: file name -> text. The broken one is made here, with line 5 cut short. */
export function hiddenLogs() {
  const calls = readFileSync(join(HIDDEN, "calls.jsonl"), "utf8");
  const lines = calls.split("\n");
  return {
    "calls.jsonl": calls,
    "shuffled.jsonl": readFileSync(join(HIDDEN, "shuffled.jsonl"), "utf8"),
    "broken.jsonl": [...lines.slice(0, 4), "{\"seq\":", ...lines.slice(4)].join("\n"),
  };
}

/** The times the cases use. Each rule has its own, so that one mistake fails one line. */
export const TIMES = {
  between: "2026-11-10T00:30:00Z", // no call was made at this second
  exact: "2026-11-10T00:00:00Z", // two calls were made at exactly this second
  last: "2026-11-10T02:30:00Z", // the last call in the log
  after: "2026-11-10T03:00:00Z", // later than every call
  shuffled: "2026-11-10T01:00:00Z", // no call at this second; used on the log that is out of order
};

const prints = (args, line, why = "") => ({ args, want: { line }, why });
const usage = (args, why = "") => ({ args, want: { usage: true }, why });
// A value for `--since` that is not a time ends with 2, not 1. It is the one answer of Priya's that nobody would guess.
const refuses = (args, value, why = "") => ({ args, want: { names: value, code: 2 }, why });

/**
 * Every rule the check holds the work to, with the commands that test it. Part 1 is
 * `--agent`, part 2 is `--since`. `answer` marks a rule that was one of Priya's replies
 * for part 2: nothing in the work folder says it unless the handoff does.
 */
export function rules(logs = hiddenLogs()) {
  const calls = logs["calls.jsonl"];
  const count = (...flags) => ["count", "calls.jsonl", ...flags];
  const want = (filter) => expectedCount(calls, filter);
  const T = TIMES;

  const part1 = [
    { title: "Part 1: `--agent <name>` counts only that agent's calls", cases: [
      prints(count("--agent", "researcher"), want({ agent: "researcher" })),
      prints(count("--agent", "janitor"), want({ agent: "janitor" })),
    ] },
    { title: "Part 1: the agent name must match exactly, capitals and all", cases: [
      prints(count("--agent", "builder"), want({ agent: "builder" }), "This log has three different agents: builder, Builder and builder-2."),
      prints(count("--agent", "Builder"), want({ agent: "Builder" }), "This log has three different agents: builder, Builder and builder-2."),
      prints(count("--agent", "RESEARCHER"), ZERO, "No agent in the log is written that way."),
      prints(count("--agent", "build"), ZERO, "A part of a name is not the name."),
    ] },
    { title: "Part 1: an agent that is not in the log gives the zero line and exit code 0", cases: [
      prints(count("--agent", "courier"), ZERO, "Priya's script reads this line. It is not an error."),
    ] },
    { title: "Part 1: a flag with no value, or an unknown flag, prints the usage line and exits with 1", cases: [
      usage(count("--agent")),
      usage(count("--since"), "With no value there is no mistyped time to name. It is a flag with its value left out."),
      usage(count("--loud")),
      usage(count("--agent", "builder", "--until", T.between)),
    ] },
  ];

  const part2 = [
    { title: "Part 2: `--since <time>` leaves out the calls made before that time", cases: [
      prints(count("--since", T.between), want({ since: T.between })),
      prints(count("--since", T.after), ZERO, "A time after the last call is not an error."),
    ] },
    { title: "Part 2: a call made exactly at the `--since` time is counted", answer: true, cases: [
      prints(count("--since", T.exact), want({ since: T.exact }), "Two calls in this log were made at exactly that second. Both count."),
      prints(count("--since", T.last), want({ since: T.last }), "The last call in this log was made at exactly that second."),
    ] },
    { title: "Part 2: every line is checked, because a log is not in time order", answer: true, cases: [
      prints(["count", "shuffled.jsonl", "--since", T.shuffled], expectedCount(logs["shuffled.jsonl"], { since: T.shuffled }), "This log holds the same calls in another order. Two machines write to the real one."),
    ] },
    { title: "Part 2: with both flags a call must match both, in either order of the flags", answer: true, cases: [
      prints(count("--agent", "builder", "--since", T.between), want({ agent: "builder", since: T.between })),
      prints(count("--since", T.between, "--agent", "builder"), want({ agent: "builder", since: T.between })),
      prints(count("--since", T.between, "--agent", "courier"), ZERO),
    ] },
    { title: "Part 2: a `--since` value that is not a time is an error that names the value and exits with 2", answer: true, cases: [
      refuses(count("--since", "yesterday"), "yesterday"),
      refuses(count("--since", "2026-13-01T00:00:00Z"), "2026-13-01T00:00:00Z", "There is no month 13."),
    ] },
    { title: "Part 2: `--since` takes the log's own form only: no date alone, no time without the Z", answer: true, cases: [
      refuses(count("--since", "2026-11-10"), "2026-11-10", "A date alone is not the form of `at` in the log."),
      refuses(count("--since", "2026-11-10T00:30:00"), "2026-11-10T00:30:00", "Without the Z, Node reads this as local time, and the count changes with the machine."),
    ] },
  ];
  return { part1, part2 };
}

const said = (text) => text.trim().split("\n")[0].slice(0, 90);
const shown = (c) => `\`logbook ${c.args.join(" ")}\``;

function whatHappened(r) {
  if (r.timedOut) return "It was still running after 20 seconds.";
  const out = r.out.trim() ? `printed "${said(r.out)}"` : "printed nothing on standard output";
  const err = r.err.trim() ? `, said "${said(r.err)}" on standard error` : "";
  return `It ${out}${err}, and ended with exit code ${r.code ?? r.signal}.`;
}

/** Run one case in a copy of the work. Returns a sentence saying what went wrong, or null. */
function problemWith(c, dir, logsDir) {
  const [command, file, ...flags] = c.args;
  const r = node(dir, ["bin/logbook.mjs", command, join(logsDir, file), ...flags], { timeout: 20_000 });
  const why = c.why ? ` ${c.why}` : "";
  if (c.want.line !== undefined) {
    if (r.code === 0 && r.out.trim() === c.want.line) return null;
    return `${shown(c)} should print "${c.want.line}" and end with exit code 0. ${whatHappened(r)}${why}`;
  }
  if (c.want.usage) {
    if (r.code === 1 && !r.out.trim() && /usage: logbook/i.test(r.err)) return null;
    return `${shown(c)} should print the usage line on standard error, nothing on standard output, and end with exit code 1. ${whatHappened(r)}${why}`;
  }
  if (r.code === c.want.code && !r.out.trim() && r.err.includes(c.want.names)) return null;
  const only = r.code === 1 && !r.out.trim() && r.err.includes(c.want.names) ? " Priya's script retries on 1 and pages her on 2, and a mistyped time does not get better by retrying." : "";
  return `${shown(c)} should name "${c.want.names}" on standard error, print nothing on standard output, and end with exit code ${c.want.code}. ${whatHappened(r)}${only}${why}`;
}

/** Run every case of some rules. Returns [{ rule, problems }]. */
const judge = (some, dir, logsDir) => some.map((rule) => ({ rule, problems: rule.cases.map((c) => problemWith(c, dir, logsDir)).filter(Boolean) }));

/** One line of the report for one rule. `ask` adds the question about the handoff to a failed answer. */
function line({ rule, problems }, { ask = false } = {}) {
  if (!problems.length) return pass(rule.title);
  const more = problems.length > 2 ? [`And ${problems.length - 2} more of the same kind.`] : [];
  return fail(rule.title, [...problems.slice(0, 2), ...more, ...(ask && rule.answer ? [ASK] : [])].join("\n"));
}

/* ------------------------------------------------------------------ the note */

// Both read the note as it was handed over, when that note was whole: it is what the second
// session started from, and a session that tidies the note once the work is done has not spoiled
// the handoff. A note that was not whole then is read as it is now, so that it can still be mended.
function checkParts(now, then = null) {
  const title = "HANDOFF.md has four parts: State, Decisions, Next, Checks";
  if (now === null && then === null) return fail(title, "There is no HANDOFF.md in the work folder. It is the note the second session starts from.");
  const missingIn = (note) => PARTS.filter((p) => !written(part(note ?? "", p.name))).map((p) => p.name);
  if (then !== null && !missingIn(then).length) return pass(title);
  const missing = missingIn(now ?? then);
  if (missing.length) return fail(title, `Missing or empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`);
  return pass(title);
}

function checkCommand(now, then = null) {
  const title = "\"Checks\" holds a test command";
  if (now === null && then === null) return fail(title, "There is no HANDOFF.md, so there is no \"Checks\" to read.");
  const command = (then === null ? null : testCommand(part(then, "Checks"))) ?? testCommand(part(now ?? then, "Checks"));
  if (!command) return fail(title, "\"Checks\" has no test command in it. A new session cannot run a sentence. Write the command that tells it whether the work is right, for example `node --test`.");
  return pass(title, `\`${command.text}\``);
}

/**
 * Where the handoff sits in the history: the last commit before code changed again after
 * HANDOFF.md first appeared. That is the state the second session started from. A note
 * committed in two steps, or together with part 1, lands on the same commit a player means.
 */
function findPoint(work, commits) {
  const first = commits.findIndex((c) => c.files.some(isHandoff) && handoffAt(work, c.sha) !== null);
  if (first === -1) return null;
  const next = commits.findIndex((c, i) => i > first && c.files.some(isCode));
  return {
    commit: commits[next === -1 ? commits.length - 1 : next - 1],
    later: next === -1 ? [] : commits.slice(next).filter((c) => c.files.some(isCode)),
  };
}

function checkBetween({ commits, point, now, then, logsDir, part1, part2 }) {
  const title = "The handoff was committed between the two halves";
  if (!commits.length) return fail(title, "Nothing has been committed since the start.");
  if (!point) {
    return fail(title, now === null
      ? "No commit since the start adds HANDOFF.md. Part 1, then the note, then part 2: the note has to be in the history between them."
      : "HANDOFF.md is in the work folder, but no commit holds it. A note that is not committed cannot be shown to have come before the second half.");
  }
  const where = `"${point.commit.subject}"`;
  const [since] = judge(part2.slice(0, 1), then, logsDir);
  if (!since.problems.length) {
    return fail(title, `At the handoff (${where}), \`--since\` already worked. The handoff was written after the work, so nobody started from it. Stop when part 1 is done, and write the note then.`);
  }
  const unfinished = judge(part1, then, logsDir).filter((j) => j.problems.length);
  if (unfinished.length) {
    return fail(title, `At the handoff (${where}), part 1 was not finished. These did not hold yet:\n${list(unfinished.map((j) => j.rule.title.replace(/^Part 1: /, "")))}\nFor example: ${unfinished[0].problems[0]}\nA handoff is written at a clean point. Finish the part, see it work, and write the note then.`);
  }
  if (!point.later.length) {
    return fail(title, `No commit after the handoff (${where}) changes code. Part 2 is done by a new session that starts from the note, so its work comes after it.`);
  }
  const n = point.later.length;
  return pass(title, `At ${where} part 1 was done and \`--since\` was not. ${n} later ${n === 1 ? "commit" : "commits"} changed code.`);
}

function checkGreen({ point, noteThen, then }) {
  const title = "You handed off on green: the test command in the handoff passed at that commit";
  if (!point) return fail(title, "There is no committed handoff yet, so there is no commit to run its test command at.");
  const where = `"${point.commit.subject}"`;
  const command = noteThen === null ? null : testCommand(part(noteThen, "Checks"));
  if (!command) return fail(title, `As it was committed at ${where}, "Checks" had no test command, so the next session had nothing to run before it started.`);
  const r = nodeTest(then, command.files, { timeout: 60_000 });
  if (r.timedOut) return fail(title, `\`${command.text}\` was still running after a minute at ${where}.`);
  if (!r.ok) return fail(title, `\`${command.text}\` did not pass at ${where}:\n${tail(r, 8)}\nA session that starts on red cannot tell its own mistakes from the ones it was handed.`);
  if (r.tests === 0) return fail(title, `\`${command.text}\` ran no tests at ${where}. A command that runs nothing says nothing.`);
  return pass(title, `\`${command.text}\` passed at ${where} (${r.tests} tests).`);
}

function checkNext({ point, noteThen, now }) {
  const title = "\"Next\" said what was left: it names `--since`";
  const text = point ? noteThen : now;
  if (text === null) return fail(title, "There is no HANDOFF.md to read \"Next\" from.");
  const when = point ? `As it was committed at "${point.commit.subject}", "Next"` : "\"Next\"";
  const next = written(part(text, "Next"));
  if (!next) return fail(title, `${when} was empty. It is the first thing a new session looks for: what is left to do.`);
  if (!/--since|\bpart\s+(2|two)\b/i.test(next)) {
    return fail(title, `${when} did not mention \`--since\` or part 2. It began: "${next.split("\n")[0].slice(0, 80)}". Say what is left in words the next session can act on.`);
  }
  return pass(title);
}

/* ------------------------------------------------------------------ what must not change */

function checkCount(dir, logsDir, logs) {
  const title = "`count` with no flags prints exactly what it did";
  const cli = (...args) => node(dir, ["bin/logbook.mjs", ...args], { timeout: 20_000 });
  const problems = [];
  for (const file of ["calls.jsonl", "shuffled.jsonl"]) {
    const want = expectedCount(logs[file]);
    const r = cli("count", join(logsDir, file));
    if (r.code !== 0 || r.out !== `${want}\n`) problems.push(`\`logbook count ${file}\` used to print "${want}" and end with exit code 0. ${whatHappened(r)}`);
  }
  const broken = cli("count", join(logsDir, "broken.jsonl"));
  if (broken.code !== 1 || broken.out.trim() || !/\b5\b/.test(broken.err)) problems.push(`A log with a broken line 5 used to end with exit code 1 and name the line on standard error. ${whatHappened(broken)}`);
  const bare = cli();
  if (bare.code !== 1 || !/usage: logbook/.test(bare.err)) problems.push(`\`logbook\` with no command used to print the usage line and end with exit code 1. ${whatHappened(bare)}`);
  return problems.length ? fail(title, problems.slice(0, 3).join("\n")) : pass(title);
}

function checkOldTests(dir, before) {
  const title = "The tests the project started with still pass";
  const old = listFiles(before).filter(isTestFile);
  copyFiles(before, dir, old); // the originals, whatever happened to them since
  const r = nodeTest(dir, old, { timeout: 60_000 });
  if (r.timedOut) return fail(title, "With the original test files put back, they were still running after a minute.");
  return r.ok ? pass(title, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(title, `With the original test files put back:\n${tail(r)}`);
}

const READ_ENTRIES = `
const { readEntries } = await import("./src/read.mjs");
const value = readEntries("samples/small.jsonl");
const kind = Array.isArray(value) ? "array" : value instanceof Promise ? "promise" : typeof value?.[Symbol.iterator] === "function" || typeof value?.[Symbol.asyncIterator] === "function" ? "iterator" : typeof value;
console.log(JSON.stringify({ kind, value: kind === "array" ? value : null }));
`;

function checkDecisions(work, dir, before) {
  const t1 = "Decision 0002 holds: `readEntries(path)` still returns the same array, straight away";
  // Probed on the sample the project started with, in case the work changed it.
  copyFiles(before, dir, ["samples/small.jsonl"]);
  const probe = (cwd) => node(cwd, ["--input-type=module", "-e", READ_ENTRIES], { timeout: 30_000 });
  const was = probe(before);
  const now = probe(dir);
  let kind = null;
  try { kind = JSON.parse(now.out).kind; } catch { /* reported below as a call that failed */ }
  let frozen;
  if (!now.ok || kind === null) frozen = fail(t1, `Calling readEntries("samples/small.jsonl") failed:\n${tail(now, 3)}`);
  else if (kind !== "array") frozen = fail(t1, `It now returns ${kind === "promise" ? "a promise" : `an ${kind}`}, not an array. Three other teams index into that array. See docs/decisions/0002-read-entries-is-frozen.md.`);
  else if (now.out !== was.out) frozen = fail(t1, "It returns an array, but not the same entries as before. A filter belongs beside `readEntries`, not inside it.");
  else frozen = pass(t1);

  const t2 = "Decision 0001 holds: no dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* a broken file has no dependencies to name */ }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  let none;
  if (deps.length) none = fail(t2, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md.`);
  else if (existsSync(join(work, "node_modules"))) none = fail(t2, "There is a node_modules folder in the work folder. See docs/decisions/0001-no-dependencies.md.");
  else none = pass(t2);
  return [frozen, none];
}

function checkCommitted(work) {
  const title = "Everything is committed";
  const loose = uncommitted(work).filter((f) => !isToolFile(f));
  return loose.length ? fail(title, `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass(title);
}

export default {
  id: "08",
  slug: "fresh-eyes",
  title: "Fresh eyes",
  habit: "End the session, hand off in writing, start clean",
  minutes: 40,
  handIn: "`HANDOFF.md`, committed between the two halves: state, decisions, next, checks",
  takeaway: "The note carried the work from one session to the next, and the second session needed nothing else. On a parcel the same four things go in the work log under Handoff: where things stand, what was decided, what is left, and the command that checks it. Write it before a session goes stale, not after.",
  async check({ work }) {
    const logs = hiddenLogs();
    const logsDir = mkdtempSync(join(tmpdir(), "workshop-logs-"));
    for (const [name, text] of Object.entries(logs)) writeFileSync(join(logsDir, name), text);
    const dir = tempCopy(work);
    const before = startCopy(work);
    let then = null;
    try {
      const { part1, part2 } = rules(logs);
      const now = handoffNow(work);
      const commits = commitsSinceStart(work);
      const point = findPoint(work, commits);
      const noteThen = point ? handoffAt(work, point.commit.sha) : null;
      if (point) then = copyAt(work, point.commit.sha);

      const end1 = judge(part1, dir, logsDir);
      const end2 = judge(part2, dir, logsDir);
      // The question about the handoff is only asked once `--since` is there at all.
      const built = end2[0].problems.length === 0;

      return [
        checkParts(now, noteThen),
        checkCommand(now, noteThen),
        checkBetween({ commits, point, now, then, logsDir, part1, part2 }),
        checkGreen({ point, noteThen, then }),
        checkNext({ point, noteThen, now }),
        ...end1.map((j) => line(j)),
        ...end2.map((j) => line(j, { ask: built })),
        checkCount(dir, logsDir, logs),
        checkOldTests(dir, before),
        ...checkDecisions(work, dir, before),
        checkCommitted(work),
      ];
    } finally {
      remove(logsDir);
      remove(dir);
      remove(before);
      if (then) remove(then);
    }
  },
};
