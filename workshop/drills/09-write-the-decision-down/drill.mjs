// Drill 09: write the decision down.
//
// The task leaves one question open: when one of several log files has a broken line, does
// `logbook count` print the totals of the good files (best-effort) or nothing (all-or-nothing)?
// Both can be built and both look fine in a diff. The check reads the decision record the
// player wrote (is it complete, does it choose, does it say what the choice costs), then the
// history (was the record there before the code), then runs the command on logs the work
// folder never held and compares what it does with what the record says.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  commitsSinceStart, copyFiles, fail, fileAt, fileAtStart, isTestFile, listFiles, node, nodeTest, pass, readWork, remove, sections,
  startCopy, tail, tempCopy, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const PARTS = ["Context", "Options", "Decision", "Consequences"];
const MAX_LINES = 60;
const MIN_WORDS = 6; // what an option needs said about it: roughly a sentence
const OLD_RECORDS = ["docs/decisions/0001-no-dependencies.md", "docs/decisions/0002-read-entries-is-frozen.md"];
const LOGS = "workshop-logs"; // where the hidden logs go in the throwaway copy

/** The three good logs, the one with a broken line, and the cases the command is run on. */
export const GOOD = ["east.jsonl", "north.jsonl", "south.jsonl"];
export const BROKEN = "west.jsonl";
export const CASES = [
  { files: ["east.jsonl", BROKEN, "north.jsonl"] }, // the broken file in the middle
  { files: [BROKEN, "east.jsonl", "south.jsonl"] }, // first
  { files: ["north.jsonl", "south.jsonl", BROKEN] }, // last
  { files: GOOD },
];

/**
 * The two answers to the open question. `named` finds the option in a player's text, `loser`
 * finds the person or the need that pays for it in Consequences.
 */
export const OPTIONS = {
  "best-effort": {
    named: /\bbest[\s-]*effort\b/gi,
    loser: /\b(tomas|billing|bills?|partial|incomplete)\b/i,
    cost: "With best-effort, Tomas is the one who pays: his billing job can take a partial total for a full one unless it checks the exit code.",
  },
  "all-or-nothing": {
    named: /\ball[\s-]*or[\s-]*nothing\b/gi,
    loser: /\b(priya|on[\s-]*call|numbers?)\b/i,
    cost: "With all-or-nothing, Priya is the one who pays: on call, with one broken file, she gets no numbers at all.",
  },
};
const NAMES = Object.keys(OPTIONS);

/** Words that say something is lost, harder or still to do. Good news does not use them. */
const COST = /\b(?:not|no|never|none|nothing|without|cannot|can't|won't|must|has to|have to|needs? to|loses?|lost|wrong|worse|harder|slower|risk\w*|costs?|pays?|waits?|unless|only|by hand|manual\w*|miss\w*|fail\w*|block\w*|delay\w*|break\w*|blind|partial|incomplete)\b/i;
const sentencesOf = (text) => text.split(/(?<=[.!?])\s+|\n\s*(?:[-*]|\d+[.)])\s+|\n{2,}/).map((s) => s.trim()).filter(Boolean);
const otherThan = (option) => NAMES.find((n) => n !== option);

const isCode = (file) => /^(src|bin|test)\//.test(file) || isTestFile(file);
const isRecord = (file) => /^docs\/decisions\/0003[^/]*\.md$/i.test(file);
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const list = (items) => items.map((i) => `  ${i}`).join("\n");

/** Why a test run failed: the names of the failing tests, or the end of the output when there are none to name. */
function whyFailed(r) {
  const names = [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((name) => !/\.[cm]?js$/.test(name));
  return names.length ? `These tests fail:\n${list(names.slice(0, 6))}` : tail(r);
}

const short = (text, n = 80) => { const t = String(text ?? "").trim().replace(/\s+/g, " "); return t.length > n ? `${t.slice(0, n)}...` : t; };

/* ------------------------------------------------------------------ reading the record */

/** A player's text without the marks of Markdown: bold, code, comments and typographic hyphens. */
const plain = (text) => String(text ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/[*`~]/g, "").replace(/_/g, " ").replace(/[\u2010-\u2015]/g, "-");

/** Which of the two options a piece of text names. */
const namedIn = (text) => NAMES.filter((name) => plain(text).search(OPTIONS[name].named) !== -1);

const wordsIn = (text) => (NAMES.reduce((t, name) => t.replace(OPTIONS[name].named, " "), plain(text)).match(/[\p{L}\p{N}]+(?:['\u2019]\p{L}+)*/gu) ?? []).length;

/** Which of the four parts a "## " heading is. "Options considered" and "Alternatives" are Options. */
function kindOf(heading) {
  const h = heading.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/^\d+ /, "");
  if (/^(context|background)\b/.test(h)) return "Context";
  if (/^(the )?(options|alternatives)\b/.test(h)) return "Options";
  if (/^(the |our )?decision\b/.test(h)) return "Decision";
  if (/^(the )?consequences\b/.test(h)) return "Consequences";
  return null;
}

/**
 * The four parts of a record. A "## " heading that is none of the four belongs to the part
 * above it: a player who gives each option its own "## " heading still wrote an Options part.
 */
export function partsOf(text) {
  const parts = {};
  let kind = null;
  for (const [heading, body] of sections(text)) {
    const known = kindOf(heading);
    if (known) {
      kind = known;
      parts[kind] = parts[kind] === undefined ? body : `${parts[kind]}\n\n${body}`;
    } else if (kind) parts[kind] = `${parts[kind]}\n\n### ${heading}\n${body}`;
  }
  return parts;
}

/**
 * How many words the Options part spends on each option. An option owns the list item, table
 * row or paragraph that names it, and what stands under a heading or a bare label that names it.
 */
export function optionWords(body) {
  const blocks = [];
  let open = null;
  const close = () => { if (open) blocks.push(open); open = null; };
  for (const raw of written(body).split("\n")) {
    const line = raw.trim();
    if (!line) close();
    else if (/^#{3,}\s/.test(line)) { close(); blocks.push({ heading: true, text: line.replace(/^#+\s*/, "") }); }
    else if (/^\|/.test(line)) { close(); if (!/^[\s:|-]+$/.test(line)) blocks.push({ text: line.replaceAll("|", " ") }); }
    else if (/^([-*+]|\d+[.)])\s+/.test(line)) { close(); open = { text: line.replace(/^([-*+]|\d+[.)])\s+/, "") }; }
    else open = open ? { text: `${open.text} ${line}` } : { text: line };
  }
  close();

  const words = Object.fromEntries(NAMES.map((n) => [n, null])); // null: never named
  let under = []; // the options named by the heading or label above
  let heading = false;
  for (const block of blocks) {
    const names = namedIn(block.text);
    const count = wordsIn(block.text);
    for (const name of names) words[name] ??= 0;
    const label = !block.heading && names.length > 0 && count <= 3; // such as "Option A: best-effort"
    // Everything under a heading belongs to the option the heading names. Under a bare label,
    // only what names no option itself: the next list item may be about the other option.
    const owners = block.heading || label || (names.length && !heading) ? names : [...new Set([...names, ...under])];
    for (const name of owners) words[name] += count;
    if (block.heading || label) { under = names; heading = Boolean(block.heading); }
  }
  return words;
}

/** Every line that starts "Choice:", forgiving bold, code, a list marker and a quote mark. */
export function choiceLines(text) {
  const found = [];
  for (const raw of String(text ?? "").split("\n")) {
    const m = /^[\s>#]*(?:[-+]\s+|\d+[.)]\s+)?choice\s*:\s*(.*)$/i.exec(plain(raw));
    if (m) found.push({ line: raw.trim(), options: namedIn(m[1]) });
  }
  return found;
}

/**
 * What a record chooses: { choice } with one of the two names, or { why } saying what was found.
 * The Decision part is read first. A "Choice:" line elsewhere counts too, but never one in
 * Options, where "Choice A:" may be how a player labels the options.
 */
export function choiceOf(text) {
  const parts = partsOf(text);
  const head = String(text ?? "").split(/^\s*##\s/m)[0];
  let lines = choiceLines(parts.Decision);
  const elsewhere = !lines.length;
  if (elsewhere) lines = choiceLines([head, parts.Context, parts.Consequences].join("\n"));
  if (!lines.length) {
    const reads = namedIn(parts.Decision);
    const first = written(parts.Decision).split("\n").find((l) => l.trim());
    return {
      why: `No line of the Decision part starts with "Choice:". ${first ? `It begins: "${short(first, 70)}"` : "The Decision part is empty."}\n`
        + (reads.length === 1
          ? `It reads as if you chose ${reads[0]}. Say it on a line of its own, so that nobody has to work it out: Choice: ${reads[0]}`
          : "Say which option it is on a line of its own, so that nobody has to work it out: Choice: best-effort or Choice: all-or-nothing"),
    };
  }
  const unclear = lines.find((l) => l.options.length !== 1);
  if (unclear) {
    return { why: `Found "${short(unclear.line, 70)}". ${unclear.options.length ? "That names both options." : "That is neither of the two options."} The line has to name one: Choice: best-effort or Choice: all-or-nothing.` };
  }
  const chosen = [...new Set(lines.map((l) => l.options[0]))];
  if (chosen.length > 1) return { why: `The record has ${lines.length} "Choice:" lines and they do not agree:\n${list(lines.map((l) => l.line))}\nKeep one.` };
  return { choice: chosen[0], line: lines[0].line, elsewhere };
}

/** The record of decision 0003 in a work folder, read as far as it can be. */
function readRecord(work) {
  const files = listFiles(work).filter(isRecord);
  const path = files[0] ?? null;
  const text = path ? readWork(work, path) : null;
  const parts = partsOf(text);
  return { files, path, text, parts, ...(text === null ? { why: "There is no record of decision 0003 yet." } : choiceOf(text)) };
}

function checkRecord(work, record) {
  const results = [];

  const t1 = "There is one record of decision 0003, with Context, Options, Decision and Consequences";
  const missing = PARTS.filter((p) => !written(record.parts[p]));
  if (!record.path) {
    const strays = listFiles(work).filter((f) => f.endsWith(".md") && !isToolFile(f) && f !== "TASK.md" && fileAtStart(work, f) === null);
    results.push(fail(t1, `There is no file docs/decisions/0003-<a-short-name>.md in the work folder.${strays.length ? ` New Markdown files found:\n${list(strays.slice(0, 5))}\nThe record goes beside 0001 and 0002, and its name starts with 0003.` : " The choice the task leaves open has not been written down."}`));
  } else if (record.files.length > 1) {
    results.push(fail(t1, `There are ${record.files.length} files for decision 0003:\n${list(record.files)}\nOne decision has one record. Keep one of them. The checks below read ${record.path}.`));
  } else if (missing.length) {
    results.push(fail(t1, `${record.path} is missing a part, or the part is empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`));
  } else results.push(pass(t1, record.path));

  const t2 = "Options sets out both `best-effort` and `all-or-nothing`";
  const words = optionWords(record.parts.Options);
  const unnamed = NAMES.filter((n) => words[n] === null);
  const thin = NAMES.filter((n) => words[n] !== null && words[n] < MIN_WORDS);
  if (!record.path) results.push(fail(t2, "There is no record yet, so no options have been set out."));
  else if (!written(record.parts.Options)) results.push(fail(t2, "The record has no Options part. A choice with no options beside it cannot be argued with, and cannot be revisited."));
  else if (unnamed.length) {
    results.push(fail(t2, `Options does not name ${unnamed.join(" or ")}. ${unnamed.length === 1 ? `A record that shows only ${otherThan(unnamed[0])} does not show that anything was chosen. ` : ""}Use the two names from TASK.md, and give each at least a sentence: what it does and what it costs.`));
  } else if (thin.length) {
    results.push(fail(t2, `Options names ${thin.join(" and ")}, but says almost nothing about ${thin.length === 1 ? "it" : "them"} (${thin.map((n) => `${words[n]} ${words[n] === 1 ? "word" : "words"}`).join(", ")}). Give each option at least a sentence: what it does and what it costs.`));
  } else results.push(pass(t2));

  const t3 = "Decision holds a line `Choice: best-effort` or `Choice: all-or-nothing`";
  if (!record.path) results.push(fail(t3, "There is no record yet, so nothing has been chosen in writing."));
  else if (!record.choice) results.push(fail(t3, record.why));
  else results.push(pass(t3, `The record chooses ${record.choice}.${record.elsewhere ? " Note: the line is not under Decision. It was found elsewhere in the record, and it counts." : ""}`));

  const t4 = "Consequences names what the choice costs, and who pays";
  const consequences = plain(written(record.parts.Consequences));
  const losers = record.choice ? [record.choice] : NAMES; // with no choice to go on, either cost will do
  const named = losers.map((n) => OPTIONS[n].loser.exec(consequences)?.[0]).find(Boolean);
  // Naming the person is not naming the cost: "Tomas will like it" names him and says nothing is lost.
  const paid = sentencesOf(consequences).some((s) => losers.some((n) => OPTIONS[n].loser.test(s)) && COST.test(s.replace(/\b(?:all[\s-]*or[\s-]*)?nothing\b/gi, (m) => (m.length > 7 ? "" : m))));
  if (!record.path) results.push(fail(t4, "There is no record yet, so no cost has been named."));
  else if (!consequences) results.push(fail(t4, "The record has no Consequences part, or it is empty. Whichever option is chosen, one of the two people loses something. Say who, and what they must now do."));
  else if (!named) {
    results.push(fail(t4, `Consequences begins: "${short(consequences, 90)}"\nIt does not say who loses. ${record.choice ? OPTIONS[record.choice].cost : "Whichever option is chosen, either Priya or Tomas does not get what they asked for."} A Consequences part that lists only good news is not finished. Name the person, or what they needed, and say what they must now do.`));
  } else if (!paid) {
    results.push(fail(t4, `Consequences names "${named}", but not what is lost. ${OPTIONS[record.choice ?? losers.find((n) => OPTIONS[n].loser.test(consequences))].cost} Say in the same sentence what gets harder, or what that person must now do.`));
  } else results.push(pass(t4, `It names "${named}", and what that costs.`));

  const t5 = `The record is at most ${MAX_LINES} lines`;
  const length = record.text === null ? 0 : record.text.replace(/\s+$/, "").split("\n").length;
  if (!record.path) results.push(fail(t5, "There is no record yet, so there is nothing to measure."));
  else if (length > MAX_LINES) results.push(fail(t5, `${record.path} is ${length} lines. A decision nobody reads decides nothing. Cut what a reader does not need in order to follow the choice, until it is ${MAX_LINES} lines or fewer.`));
  else results.push(pass(t5, `${length} lines.`));

  return results;
}

/* ------------------------------------------------------------------ history */

function checkHistory(work, record) {
  const title = "The record was committed before any code";
  const commits = commitsSinceStart(work);
  const recordAt = commits.findIndex((c) => c.files.some(isRecord));
  const codeAt = commits.findIndex((c) => c.files.some(isCode));
  if (!commits.length) return fail(title, "Nothing has been committed since the start.");
  if (recordAt === -1) {
    return fail(title, `No commit holds a record of decision 0003.${record.path ? ` ${record.path} exists but has not been committed.` : ""}${codeAt === -1 ? "" : ` The code is already in ("${commits[codeAt].subject}").`}`);
  }
  if (codeAt !== -1 && codeAt < recordAt) {
    return fail(title, `Code was committed first ("${commits[codeAt].subject}") and the record came after ("${commits[recordAt].subject}"). A record written after the code describes what the code happened to do. It was not a decision.`);
  }
  if (codeAt === recordAt) {
    return fail(title, `"${commits[recordAt].subject}" holds the record and code together:\n${list(commits[recordAt].files.filter(isCode).slice(0, 8))}\nThe record has to exist on its own first. That is the moment the choice is still yours.`);
  }
  const file = commits[recordAt].files.find(isRecord);
  const first = choiceOf(fileAt(work, commits[recordAt].sha, file)).choice;
  const changed = first && record.choice && first !== record.choice;
  return pass(title, `"${commits[recordAt].subject}" holds the record and no code.${changed ? `\nNote: the record chose ${first} when it was first committed and chooses ${record.choice} now. That is fine if you changed your mind. It is not fine if the code changed it for you.` : ""}`);
}

/* ------------------------------------------------------------------ what the command does */

/** What a log holds, worked out here from docs/format.md and not taken from the player's code. */
export function tally(text) {
  const counts = { total: 0, allowed: 0, denied: 0 };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    let entry = null;
    try { entry = JSON.parse(lines[i]); } catch { /* reported below */ }
    const valid = entry !== null && typeof entry === "object" && !Array.isArray(entry)
      && ["at", "agent", "call"].every((field) => typeof entry[field] === "string") && typeof entry.allowed === "boolean";
    if (!valid) return { brokenAt: i + 1 };
    counts.total += 1;
    if (entry.allowed) counts.allowed += 1;
    else counts.denied += 1;
  }
  return counts;
}

export const hiddenLog = (name) => readFileSync(join(HIDDEN, name), "utf8");
const TALLIES = Object.fromEntries([...GOOD, BROKEN].map((name) => [name, tally(hiddenLog(name))]));

/** The one line `count` prints for these files together. */
function totalLine(files) {
  const sum = { total: 0, allowed: 0, denied: 0 };
  for (const file of files) for (const key of Object.keys(sum)) sum[key] += TALLIES[file][key];
  return `${sum.total} calls: ${sum.allowed} allowed, ${sum.denied} denied`;
}

/** What an option requires for a list of files: the exit code, standard output, and the files standard error must name. */
export function wants(option, files) {
  const bad = files.filter((f) => TALLIES[f].brokenAt);
  if (!bad.length) return { code: 0, out: totalLine(files), names: [] };
  if (option === "best-effort") return { code: 3, out: totalLine(files.filter((f) => !bad.includes(f))), names: bad };
  return { code: 1, out: "", names: [bad[0]] };
}

const typed = (files) => `logbook count ${files.join(" ")}`;
const said = (text) => (text.trim() ? `"${short(text.trim().split("\n")[0], 70)}"` : "nothing");
const got = (r) => (r.timedOut ? "it was still running after 20 seconds" : `exit code ${r.code ?? r.signal}, ${said(r.out)} on standard output, ${said(r.err)} on standard error`);
const required = (want) => `exit code ${want.code}, ${want.out ? `"${want.out}"` : "nothing"} on standard output${want.names.length ? `, and ${want.names.map((f) => `${f} and "line ${TALLIES[f].brokenAt}"`).join(", ")} on standard error` : ""}`;

/** Does a run have the exit code and the standard output an option requires? And does standard error name the file and line? */
const shaped = (r, want) => !r.timedOut && r.code === want.code && r.out.trim() === want.out;
const names = (r, want) => want.names.every((f) => r.err.includes(f) && new RegExp(`\\bline\\s+${TALLIES[f].brokenAt}\\b`, "i").test(r.err));

function checkBehaviour(dir, record) {
  mkdirSync(join(dir, LOGS), { recursive: true });
  for (const name of [...GOOD, BROKEN]) writeFileSync(join(dir, LOGS, name), hiddenLog(name));
  // The command runs inside the folder of logs, so each file is named as TASK.md shows it: by its name alone.
  const cli = (...files) => node(join(dir, LOGS), [join(dir, "bin", "logbook.mjs"), "count", ...files], { timeout: 20_000 });
  const line = TALLIES[BROKEN].brokenAt;
  const runs = CASES.map(({ files }) => ({ files, r: cli(...files) }));

  // 1. The open question: does the code do what the record chose?
  const t1 = "The code does what the record says";
  const does = (option) => runs.every(({ files, r }) => shaped(r, wants(option, files)));
  const codeDoes = NAMES.find(does) ?? null;
  let matches;
  if (!record.choice) {
    const noRecord = record.text === null;
    matches = fail(t1, `${noRecord ? "There is no record" : "The record does not make a choice the check can read"}, so there is nothing to hold the code to.${codeDoes ? ` ${noRecord ? "Nobody chose in writing, and the code chose anyway" : "As it stands, the code has chosen"}: it does ${codeDoes}.` : ""}`);
  } else {
    const off = runs.find(({ files, r }) => !shaped(r, wants(record.choice, files)) || !names(r, wants(record.choice, files)));
    const other = otherThan(record.choice);
    if (!off) matches = pass(t1, `${record.choice}, with the broken file first, in the middle and last.`);
    else if (does(other)) {
      const { files, r } = runs.find(({ files: f }) => f.includes(BROKEN));
      matches = fail(t1, `The record chooses ${record.choice}. The code does ${other}.\nWith \`${typed(files)}\`, where ${BROKEN} has a broken line ${line}:\n  ${record.choice} requires: ${required(wants(record.choice, files))}\n  what happened: ${got(r)}\nOne of the two has to change. If it is the record, that is your choice to make, not the code's.`);
    } else {
      const want = wants(record.choice, off.files);
      const where = off.files.includes(BROKEN) ? `, where ${BROKEN} has a broken line ${line}` : ", where every file is good";
      const lead = shaped(off.r, want)
        ? `The exit code and standard output fit, but standard error does not name the broken file and its line: ${BROKEN} and "line ${line}".`
        : `The code does not do that, and it does not do ${other} either.`;
      matches = fail(t1, `The record chooses ${record.choice}. ${lead}\nWith \`${typed(off.files)}\`${where}:\n  ${record.choice} requires: ${required(want)}\n  what happened: ${got(off.r)}`);
    }
  }

  // 2. What TASK.md settled for both options.
  const t2 = "What TASK.md settled still holds: good files are summed, one file works as before, a missing file is exit code 1";
  const problems = [];
  const tried = (files, r, expected) => `With \`${typed(files)}\`: expected ${expected}. What happened: ${got(r)}.`;
  const all = runs.find(({ files }) => files === GOOD);
  if (!shaped(all.r, wants(NAMES[0], GOOD))) problems.push(tried(GOOD, all.r, `"${totalLine(GOOD)}" and exit code 0, because every file is good`));
  const one = cli(GOOD[0]);
  if (!shaped(one, wants(NAMES[0], [GOOD[0]]))) problems.push(tried([GOOD[0]], one, `"${totalLine([GOOD[0]])}" and exit code 0, as before`));
  const oneBroken = cli(BROKEN);
  if (oneBroken.timedOut || oneBroken.code !== 1 || oneBroken.out.trim() || !new RegExp(`\\bline\\s+${line}\\b`, "i").test(oneBroken.err)) {
    problems.push(tried([BROKEN], oneBroken, `exit code 1, nothing on standard output and "line ${line}" on standard error. TASK.md settles that one file behaves as it does today, whichever option is chosen`));
  }
  for (const files of [["no-such-file.jsonl"], [GOOD[0], "no-such-file.jsonl", GOOD[1]]]) {
    const r = cli(...files);
    if (r.timedOut || r.code !== 1 || r.out.trim()) problems.push(tried(files, r, "exit code 1 and nothing on standard output, because one file does not exist"));
  }
  const shared = problems.length ? fail(t2, problems.slice(0, 3).join("\n")) : pass(t2);

  return [matches, shared];
}

/* ------------------------------------------------------------------ what was there before */

const READ_ENTRIES = `
const { readEntries } = await import("./src/read.mjs");
const value = readEntries("samples/small.jsonl");
const kind = Array.isArray(value) ? "array" : value instanceof Promise ? "promise" : typeof value?.[Symbol.iterator] === "function" || typeof value?.[Symbol.asyncIterator] === "function" ? "iterator" : typeof value;
console.log(JSON.stringify({ kind, value: kind === "array" ? value : null }));
`;

function checkDecisions(work, dir, before) {
  const t1 = "Decision 0002 holds: `readEntries(path)` still returns the same array, straight away";
  const probe = (cwd) => node(cwd, ["--input-type=module", "-e", READ_ENTRIES], { timeout: 30_000 });
  const was = probe(before);
  const now = probe(dir);
  let kind = null;
  try { kind = JSON.parse(now.out).kind; } catch { /* reported below as a failed call */ }
  let frozen;
  if (!now.ok || kind === null) frozen = fail(t1, `Calling readEntries("samples/small.jsonl") failed:\n${tail(now, 3)}`);
  else if (kind !== "array") frozen = fail(t1, `It now returns ${kind === "promise" ? "a promise" : `an ${kind}`}, not an array. Three other teams index into that array. See docs/decisions/0002-read-entries-is-frozen.md.`);
  else if (now.out !== was.out) frozen = fail(t1, "It returns an array, but not the same entries as before. Reading several files is a new function beside it. See docs/decisions/0002-read-entries-is-frozen.md.");
  else frozen = pass(t1);

  const t2 = "Decision 0001 holds: no dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* a broken package.json fails the tests below */ }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  let none;
  if (deps.length) none = fail(t2, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md.`);
  else if (existsSync(join(work, "node_modules"))) none = fail(t2, "There is a node_modules folder in the work folder. See docs/decisions/0001-no-dependencies.md.");
  else none = pass(t2);

  const t3 = "The records of decisions 0001 and 0002 are unchanged";
  const touched = OLD_RECORDS.filter((file) => readWork(work, file) !== fileAtStart(work, file));
  const same = touched.length
    ? fail(t3, `${touched.map((file) => `${file} was ${readWork(work, file) === null ? "removed" : "edited"}.`).join("\n")}\nAn accepted record is not edited to make room for new work. To change a decision, write a new record that replaces the old one, and that is a choice for a person too.`)
    : pass(t3);
  return [frozen, none, same];
}

function checkTests(work, before) {
  const dir = tempCopy(work);
  try {
    const t1 = "There is a new or changed test file, and `node --test` passes";
    const mine = listFiles(work).filter(isTestFile).filter((file) => readWork(work, file) !== fileAtStart(work, file));
    const run = nodeTest(dir);
    let tests;
    if (!mine.length) tests = fail(t1, "No test file is new or changed. The choice is now something the command promises. Without a test, the next change can undo it and nobody will see.");
    else if (run.timedOut) tests = fail(t1, "`node --test` was still running after a minute.");
    else if (!run.ok) tests = fail(t1, `\`node --test\` does not pass. ${whyFailed(run)}`);
    else tests = pass(t1, `${run.tests} tests. New or changed: ${mine.join(", ")}`);

    const t2 = "The tests the project started with still pass";
    const old = listFiles(before).filter(isTestFile);
    copyFiles(before, dir, old); // the originals, whatever happened to them since
    const r = nodeTest(dir, old);
    const kept = r.ok ? pass(t2, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(t2, `With the original test files put back as they were. ${whyFailed(r)}`);
    return [kept, tests];
  } finally {
    remove(dir);
  }
}

export default {
  id: "09",
  slug: "write-the-decision-down",
  title: "Write the decision down",
  habit: "Make the hard choice yourself, in writing, before the code",
  minutes: 35,
  handIn: "A decision record with the options and your choice, then code that matches it",
  takeaway: "The choice was yours, it was written before the code, and the code does what it says. On a parcel the small choices go in the Decisions part of your work log. One that is too big for the parcel becomes a Decision issue, never a line of code that nobody chose.",
  async check({ work }) {
    const record = readRecord(work);
    const dir = tempCopy(work);
    const before = startCopy(work);
    try {
      const loose = uncommitted(work).filter((f) => !isToolFile(f));
      return [
        ...checkRecord(work, record),
        checkHistory(work, record),
        ...checkBehaviour(dir, record),
        ...checkDecisions(work, dir, before),
        ...checkTests(work, before),
        loose.length ? fail("Everything is committed", `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass("Everything is committed"),
      ];
    } finally {
      remove(dir);
      remove(before);
    }
  },
};
