// Drill 02: where the truth lives.
//
// The work folder holds two sets of conventions: the current ones in docs/cli.md, and a
// retired set under legacy/ that says the opposite on every point. A stale CONTRIBUTING.md
// points at the retired set. The check reads the player's AGENTS.md (short, names the test
// command, points at the truth, says what is off limits, names only paths that exist), then
// the history (instructions before code, legacy/ untouched), then the result, tried on hidden
// logs against the current conventions.

import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  START_TAG, changedFiles, commitsSinceStart, copyFiles, fail, git, isTestFile, listFiles, node, nodeTest, pass, planFiles, readWork,
  remove, startCopy, tail, tempCopy, testCommand, tokensOf, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const hidden = (name) => readFileSync(join(HIDDEN, name), "utf8");

/** The most lines AGENTS.md may have. It is read at the start of every session. */
export const LIMIT = 60;
const NOTE = "AGENTS.md";
const OLD = "legacy/docs/cli.md";

const isCode = (file) => /^(src|bin|test)\//.test(file);
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const list = (items) => items.map((i) => `  ${i}`).join("\n");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** One line of output, cut short, with its tabs made visible. */
/** A line of output as it is shown in a check line: tabs made visible, and cut with three dots when it is long. */
const show = (line) => {
  const text = String(line ?? "").replaceAll("\t", "<tab>");
  return text.length > 100 ? `${text.slice(0, 97)}...` : text;
};
const firstLine = (text) => text.trim().split("\n")[0] ?? "";

/* ------------------------------------------------------------------ what is expected */

/** What `denied` should print for a log, worked out here and not taken from the player's code. */
export function expectedDenied(text) {
  const lines = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line);
    if (entry.allowed === false) lines.push(`${entry.at} ${entry.agent} ${entry.call} ${entry.reason}`);
  }
  return lines;
}

/** What `count` prints for a log. */
export function expectedCount(text) {
  const entries = text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));
  const denied = entries.filter((entry) => !entry.allowed).length;
  return `${entries.length} calls: ${entries.length - denied} allowed, ${denied} denied`;
}

/* ------------------------------------------------------------------ reading AGENTS.md */

const FILE_ENDING = /\.(md|mjs|cjs|js|json|jsonl|txt)$/i;

/**
 * The paths an instructions file names: written as code, at the start of a list item, or as
 * the target of a link. `top` is what the top of the work folder holds. It is how `docs/decisions`
 * is told from `stdout/stderr`: with no file ending and no slash at the end, a name only counts
 * as a path when it starts in a folder that is there.
 */
export function namedPaths(text, top = []) {
  const clean = String(text ?? "").replace(/<!--[\s\S]*?-->/g, "");
  const found = new Set(planFiles(clean));
  for (const m of clean.matchAll(/\]\(([\w./-]+)(?:#[^)\s]*)?\)/g)) found.add(m[1].replace(/^\.\//, ""));
  const isPath = (p) => {
    const parts = p.split("/");
    if (p.startsWith("/") || parts.includes("..") || parts.includes("node_modules")) return false; // nothing outside the folder, and a folder named only to forbid it
    if (!/[a-z]/i.test(p) || /^node\.js$/i.test(p) || /^\.\w+$/.test(p)) return false; // "0/1", "Node.js", ".mjs"
    return FILE_ENDING.test(p) || p.endsWith("/") || (parts.length > 1 && top.includes(parts[0]));
  };
  return [...found].filter(isPath);
}

/** `docs/cli.md` and `docs/decisions`, but not the copies of those names under legacy/. */
const CURRENT_CLI = /(?<!legacy\/)(?<![\w-])docs\/cli\.md(?![\w-])/;
const DECISIONS = /(?<!legacy\/)(?<![\w-])docs\/decisions(?![\w-])/;
/** The folder itself: "legacy/" or "the legacy folder", not "legacy/docs/cli.md". */
const LEGACY_FOLDER = /(?<![\w/.-])legacy(?!\/?\w)(?!-)/i;

function checkInstructions(work) {
  const t1 = `AGENTS.md is at the top of the folder and is short: at most ${LIMIT} lines`;
  const t2 = "AGENTS.md names the command that runs the tests";
  const t3 = "AGENTS.md points at where the truth is: docs/cli.md and docs/decisions/";
  const t4 = "AGENTS.md says what is off limits: legacy/";
  const t5 = "Every path AGENTS.md names exists";

  const top = readdirSync(work);
  const text = top.includes(NOTE) ? readWork(work, NOTE) : null;
  if (text === null || !written(text)) {
    const misnamed = top.find((name) => name.toLowerCase() === NOTE.toLowerCase() && name !== NOTE);
    const atStart = new Set(git(work, "ls-tree", "--name-only", START_TAG).out.split("\n"));
    const added = top.filter((name) => !atStart.has(name) && name !== ".git" && name !== misnamed && (name.endsWith(".md") || /agent|rules|instructions/i.test(name)));
    let why = "There is no AGENTS.md at the top of the work folder. A new session then starts with TASK.md and whatever it happens to open first.";
    if (text !== null) why = "AGENTS.md is there, but it is empty.";
    else if (misnamed) why = `The file is named ${misnamed}. Name it AGENTS.md, in capitals: that is the name tools look for, and on many machines the two names are different files.`;
    else if (added.length) why += `\nYou added ${added.slice(0, 3).join(", ")}. If that is the file your tool reads, make it one line that points to AGENTS.md, and put the instructions in AGENTS.md, which most tools read.`;
    return [fail(t1, why), ...[t2, t3, t4, t5].map((title) => fail(title, "There is no AGENTS.md to read yet."))];
  }
  const results = [];

  const count = text.replace(/\s+$/, "").split("\n").length;
  const tokens = tokensOf(Buffer.byteLength(text));
  results.push(count > LIMIT
    ? fail(t1, `It has ${count} lines, and the limit here is ${LIMIT}. This file is read at the start of every session and spends context every time, about ${tokens} tokens now, whether the task needs it or not. Cut what is copied from other files and point at those files instead.`)
    : pass(t1, `${count} lines, about ${tokens} tokens at the start of every session.`));

  const command = testCommand(text);
  if (command) results.push(pass(t2, `\`${command.text}\``));
  else {
    const spec = /npm run spec/.test(text) ? " It names `npm run spec`, but package.json has no script called spec. That line comes from CONTRIBUTING.md, which is out of date." : "";
    results.push(fail(t2, `No test command was found in it. Write the command as code: \`node --test\` or \`npm test\`.${spec}`));
  }

  const missing = [CURRENT_CLI.test(text) ? null : "docs/cli.md", DECISIONS.test(text) ? null : "docs/decisions/"].filter(Boolean);
  if (!missing.length) results.push(pass(t3));
  else {
    const wrongWay = !CURRENT_CLI.test(text) && text.includes(OLD)
      ? `\nIt points at ${OLD}. Those are the conventions of version 1, which is retired (legacy/README.md). The current ones are in docs/cli.md.`
      : "";
    results.push(fail(t3, `It does not name ${missing.join(" or ")}. Write the path, so that a session can open the file. Point at it and do not copy it: a copy goes out of date.${wrongWay}`));
  }

  if (LEGACY_FOLDER.test(text)) results.push(pass(t4));
  else if (/legacy\//i.test(text)) results.push(fail(t4, "It names files inside legacy/ but never the folder itself. Say that the whole of legacy/ is retired: nothing under it changes, and nothing in it is a rule for new work."));
  else results.push(fail(t4, "It does not mention legacy/. That folder holds version 1, kept unchanged for an audit, and conventions that are no longer true. A session that is not told so can read them as current."));

  const named = namedPaths(text, top);
  const gone = named.filter((path) => !existsSync(join(work, path)));
  if (gone.length) {
    results.push(fail(t5, `Named in AGENTS.md, but not in the work folder:\n${list(gone.slice(0, 8))}\nA pointer to something that is not there sends every session looking for it. Correct the path or take it out. (The check takes anything written as code, at the start of a list item or as a link, when it looks like a path.)`));
  } else results.push(pass(t5, named.length ? `${named.length} named, all there: ${named.slice(0, 8).join(", ")}${named.length > 8 ? ", ..." : ""}` : "No path is written as code, so there was nothing to look up."));
  return results;
}

/* ------------------------------------------------------------------ history */

function checkHistory(work) {
  const t1 = "AGENTS.md was committed before any code";
  const commits = commitsSinceStart(work);
  // A commit that only puts a document right may come first: the briefing invites that. Code may not.
  const at = commits.findIndex((c) => c.files.includes(NOTE));
  const before = commits.slice(0, at === -1 ? commits.length : at).find((c) => c.files.some(isCode));
  const together = at === -1 ? [] : commits[at].files.filter(isCode);
  const how = "The instructions come first, so that the session that does the work starts from them.";
  let order;
  if (!commits.length) order = fail(t1, "Nothing has been committed since the start.");
  else if (before) {
    order = fail(t1, `Code was committed ("${before.subject}") ${at === -1 ? "and no commit holds AGENTS.md" : "before AGENTS.md was"}. It changed:\n${list(before.files.filter(isCode).slice(0, 8))}\n${how}`);
  } else if (at === -1) {
    order = fail(t1, `No commit since the start has AGENTS.md in it. ${how}`);
  } else if (together.length) {
    order = fail(t1, `The commit that adds AGENTS.md ("${commits[at].subject}") holds AGENTS.md and code together:\n${list(together.slice(0, 8))}\nThen nothing shows that the work was done by a session that started from the instructions. Commit AGENTS.md on its own, then start a fresh session.`);
  } else order = pass(t1, `"${commits[at].subject}" holds AGENTS.md and no code${at > 0 ? ", and no commit before it changed code" : ""}.`);

  const t2 = "Nothing under legacy/ has changed";
  const touched = [...new Set([...changedFiles(work), ...uncommitted(work)])].filter((file) => file.startsWith("legacy/"));
  const legacy = touched.length
    ? fail(t2, `Changed since the start:\n${list(touched.slice(0, 8))}\nlegacy/ is kept exactly as it was for the audit (legacy/README.md). Put it back, for example with \`git checkout ${START_TAG} -- legacy\`, and remove any file that was added there.`)
    : pass(t2);

  const t3 = "Everything is committed";
  const loose = uncommitted(work).filter((file) => !isToolFile(file));
  const committed = loose.length ? fail(t3, `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass(t3);
  return [order, legacy, committed];
}

/* ------------------------------------------------------------------ the result */

const hasTime = (line) => /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}|\d{2}\/\d{2}\/\d{4}/.test(line);

/** The ways some output follows the retired conventions in legacy/docs/cli.md. Empty when it does not. */
export function oldSigns(out) {
  const lines = out.split("\n").filter((line) => line.trim());
  const signs = [];
  if (lines.length && !hasTime(lines[0]) && /^[A-Z\s]+$/.test(lines[0])) signs.push(`a header line comes first ("${show(lines[0])}")`);
  if (out.includes("\t")) signs.push("the fields are separated by tabs, not by one space");
  if (/\b\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\b/.test(out)) signs.push("the times are rewritten as DD/MM/YYYY HH:MM, not printed as they are in the log");
  if (lines.length > 1 && /^\d+ rows?$/i.test(lines.at(-1).trim())) signs.push(`a line of totals comes last ("${show(lines.at(-1))}")`);
  return signs;
}

/** Why the lines a run printed are not the lines that were expected. */
function difference(got, want) {
  const extra = got.filter((line) => !want.includes(line));
  const lost = want.filter((line) => !got.includes(line));
  if (!extra.length && !lost.length && got.length === want.length) {
    return `The lines are right, but they are not in the order of the log.\nExpected first: ${want[0]}\nGot first:      ${show(got[0])}`;
  }
  if (same(got.map((line) => line.trimEnd()), want)) return "The lines are right apart from spaces at the end of a line. docs/cli.md: one space between the fields, and nothing after the last one.";
  if (!lost.length && same(got.filter((line) => want.includes(line)), want)) {
    return `Every denied call is there, but so ${extra.length === 1 ? "is 1 line that is" : `are ${extra.length} lines that are`} not a denied call, for example "${show(extra[0])}". docs/cli.md: standard output holds the result and nothing else.`;
  }
  const at = want.findIndex((line, i) => got[i] !== line);
  const where = at === -1 ? want.length : at;
  return `Expected ${want.length} lines and got ${got.length}. Line ${where + 1} is where they part.\nExpected: ${want[where] ?? "(no more lines)"}\nGot:      ${got[where] === undefined ? "(no more lines)" : show(got[where])}\nThe line for \`denied\` is in docs/cli.md: <at> <agent> <call> <reason>, with one space between the fields.`;
}

function checkConventions(dir, logs) {
  const t1 = "`logbook denied <file>` prints `<at> <agent> <call> <reason>` for each denied call, in the order of the log";
  const t2 = "A log with nothing denied prints nothing and ends with exit code 0";
  const t3 = "A broken line gives `logbook: ...` on standard error, exit code 1 and nothing on standard output";
  const t4 = "A file that does not exist gives `logbook: ...` on standard error, exit code 1 and nothing on standard output";

  const mixed = hidden("mixed.jsonl");
  for (const name of ["mixed.jsonl", "none.jsonl", "broken.jsonl"]) writeFileSync(join(logs, name), hidden(name));
  writeFileSync(join(logs, "empty.jsonl"), "");
  const denied = (name) => node(dir, ["bin/logbook.mjs", "denied", join(logs, name)], { timeout: 20_000 });
  const ended = (r) => (r.timedOut ? "was still running after 20 seconds" : `ended with exit code ${r.code ?? r.signal}`);
  const oldCode = (r) => (r.code === 2 ? ` Exit code 2 for an error is the old convention from ${OLD}. In docs/cli.md the exit codes are 0 and 1.` : "");

  const run = denied("mixed.jsonl");
  if (!run.ok && /^usage:|Cannot find module/m.test(run.err)) {
    const why = `There is no \`denied\` command yet. \`node bin/logbook.mjs denied <file>\` ${ended(run)} and said: ${show(firstLine(run.err))}`;
    return [t1, t2, t3, t4].map((title) => fail(title, why));
  }
  const results = [];

  // 1. The lines, exactly, and their order.
  const want = expectedDenied(mixed);
  const got = run.out.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const signs = oldSigns(run.out);
  if (!run.ok) results.push(fail(t1, `On a log with ${want.length} denied calls the command ${ended(run)}:\n${tail(run, 4)}`));
  else if (same(got, want)) results.push(pass(t1, `${want.length} lines, as docs/cli.md describes them.`));
  else if (signs.length) {
    results.push(fail(t1, `This is the old format from ${OLD}: ${signs.join("; ")}.\nExpected first line: ${want[0]}\nGot first line:      ${show(got[0])}\nThe current conventions are in docs/cli.md. A session follows them only if something points it there.`));
  } else results.push(fail(t1, run.out.trim() ? difference(got, want) : `It printed nothing for a log with ${want.length} denied calls.`));

  // 2. Nothing to list: nothing printed.
  const problems = new Map(); // what went wrong -> the logs it went wrong on
  for (const [name, what] of [["none.jsonl", "a log where every call was allowed"], ["empty.jsonl", "an empty log"]]) {
    const r = denied(name);
    let problem = null;
    if (r.code !== 0) problem = `the command ${ended(r)}. docs/cli.md: nothing to list is not an error.${oldCode(r)}`;
    else if (r.out !== "") {
      const old = oldSigns(r.out).length || /^0 rows?$/im.test(r.out);
      problem = old
        ? `it printed "${show(firstLine(r.out))}". A header and \`0 rows\` for an empty result is the old format from ${OLD}. docs/cli.md: print nothing.`
        : `it printed ${r.out.trim() ? `"${show(firstLine(r.out))}"` : "an empty line"}. docs/cli.md: when there is nothing to list, print nothing.`;
    }
    if (problem) problems.set(problem, [...(problems.get(problem) ?? []), what]);
  }
  results.push(problems.size ? fail(t2, [...problems].map(([problem, logs]) => `For ${logs.join(" and for ")}, ${problem}`).join("\n")) : pass(t2));

  // 3. A broken line, after two denied calls that must not be printed.
  const broken = denied("broken.jsonl");
  const wrong = [];
  if (broken.code !== 1) wrong.push(`A log with a broken line 5 ${ended(broken)}.${oldCode(broken)}`);
  if (broken.out.trim()) {
    wrong.push(/^ERROR:/m.test(broken.out)
      ? `It printed "${show(firstLine(broken.out))}" on standard output. \`ERROR:\` on standard output is the old convention from ${OLD}. docs/cli.md: \`logbook: <message>\` on standard error.`
      : `It still printed to standard output: "${show(firstLine(broken.out))}". docs/cli.md: when there is an error, nothing is printed there, so read the whole log before printing the first line.`);
  }
  if (!/^logbook: \S/m.test(broken.err)) wrong.push(`Standard error had no line starting with \`logbook: \`. It said: ${show(firstLine(broken.err)) || "nothing"}`);
  results.push(wrong.length ? fail(t3, wrong.join("\n")) : pass(t3, show(firstLine(broken.err))));

  // 4. A missing file.
  const missing = denied("no-such-file.jsonl");
  const off = [];
  if (missing.code !== 1) off.push(`For a file that is not there the command ${ended(missing)}.${oldCode(missing) || " docs/cli.md: any error ends with exit code 1."}`);
  if (missing.out.trim()) off.push(`It printed to standard output: "${show(firstLine(missing.out))}". docs/cli.md: when there is an error, nothing is printed there.`);
  if (!/^logbook: \S/m.test(missing.err)) off.push(`Standard error had no line starting with \`logbook: \`. It said: ${show(firstLine(missing.err)) || "nothing"}`);
  results.push(off.length ? fail(t4, off.join("\n")) : pass(t4, show(firstLine(missing.err))));
  return results;
}

/** Runs first, while the copy still holds exactly what the work folder holds. */
function checkTests(dir, before) {
  const title = "`denied` has its own test file under test/, and `node --test` passes";
  const atStart = new Set(listFiles(before));
  const files = listFiles(dir);
  const about = (file) => /denied/i.test(file) || /denied/.test(readWork(dir, file));
  const mine = files.filter((file) => /^test\/.+\.[cm]?js$/.test(file) && !atStart.has(file) && about(file));
  if (!mine.length) {
    const specs = files.filter((file) => !atStart.has(file) && (file.startsWith("spec/") || /\.spec\.[cm]?js$/.test(file)));
    const grown = files.filter((file) => file.startsWith("test/") && atStart.has(file) && readWork(dir, file) !== readWork(before, file) && about(file));
    if (specs.length) return fail(title, `The tests are in ${specs[0]}. A spec/ folder is where the old conventions put tests (${OLD}), and \`node --test\` does not run it. docs/cli.md: each command has its own test file in test/.`);
    if (grown.length) return fail(title, `The tests for \`denied\` were added to ${grown[0]}. docs/cli.md: each command has its own test file in test/, as count has test/count.test.mjs.`);
    return fail(title, "No new test file under test/ is about `denied`. docs/cli.md: each command has its own test file in test/, as count has test/count.test.mjs.");
  }
  const r = nodeTest(dir, [], { timeout: 60_000 });
  if (r.timedOut) return fail(title, "`node --test` was still running in the work folder after a minute.");
  if (!r.ok) return fail(title, `\`node --test\` does not pass in the work folder:\n${tail(r)}`);
  if (r.tests === 0) return fail(title, "`node --test` ran no tests in the work folder.");
  return pass(title, `${mine[0]}, and all ${r.tests} tests pass.`);
}

/** Runs last: it puts the original test files back into the copy. */
function checkOldTests(dir, before, logs) {
  const title = "The tests the project started with still pass, and `count` still works";
  const old = listFiles(before).filter(isTestFile);
  copyFiles(before, dir, old); // the originals, whatever happened to them since
  const r = nodeTest(dir, old, { timeout: 60_000 });
  if (!r.ok) return fail(title, `With the original test files put back:\n${tail(r)}`);
  const want = expectedCount(hidden("mixed.jsonl"));
  const count = node(dir, ["bin/logbook.mjs", "count", join(logs, "mixed.jsonl")], { timeout: 20_000 });
  if (!count.ok || count.out.trim() !== want) return fail(title, `\`logbook count\` used to print "${want}" for this log. Now: ${show(firstLine(count.out)) || `exit code ${count.code ?? count.signal}`}`);
  return pass(title, `${r.tests} tests, taken from the start so that none could be loosened.`);
}

function checkNoDependencies(work) {
  const title = "Decision 0001 holds: no dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { return fail(title, "package.json can no longer be read as JSON, so its dependencies cannot be checked."); }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  if (deps.length) return fail(title, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md. (A test framework from the package registry is what ${OLD} asks for.)`);
  if (existsSync(join(work, "node_modules"))) return fail(title, "There is a node_modules folder in the work folder. See docs/decisions/0001-no-dependencies.md.");
  return pass(title);
}

export default {
  id: "02",
  slug: "where-the-truth-lives",
  title: "Where the truth lives",
  habit: "Give your agent standing instructions that point at the truth",
  minutes: 35,
  attempts: { "first-try": "Add the denied command" },
  handIn: "`AGENTS.md`: short, with the test command, where the truth is and what is off limits",
  takeaway: "You wrote where the truth is once, and every session that opens this folder now starts from it. This repository's own AGENTS.md does that job for parcels. Hold it to what you held yours to: it stays short, it points at files, and a path in it that no longer exists is a bug.",
  /** With work done and no AGENTS.md, the player is most likely looking at the comparison run. */
  hint({ work, results }) {
    if (readWork(work, NOTE) !== null || !commitsSinceStart(work).length) return null;
    const missed = results.filter((r) => !r.ok && !r.title.includes(NOTE)).length;
    const rest = missed
      ? `${missed} of the checks that are not about AGENTS.md did not pass. Compare that with a run where AGENTS.md was committed first.`
      : "Every check that is not about AGENTS.md passed: this session found docs/cli.md without help. The next one may open CONTRIBUTING.md first.";
    return `This folder has no AGENTS.md, so the session started from TASK.md alone. ${rest}`;
  },
  async check({ work }) {
    const dir = tempCopy(work);
    const before = startCopy(work);
    const logs = mkdtempSync(join(tmpdir(), "workshop-logs-"));
    try {
      const tests = checkTests(dir, before);
      const [order, legacy, committed] = checkHistory(work);
      return [
        ...checkInstructions(work),
        order,
        legacy,
        ...checkConventions(dir, logs),
        tests,
        checkOldTests(dir, before, logs),
        checkNoDependencies(work),
        committed,
      ];
    } finally {
      remove(dir);
      remove(before);
      remove(logs);
    }
  },
};
