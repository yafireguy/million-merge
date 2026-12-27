// The work log: one file per parcel, `worklog/P-NNNNNN.md`, committed in the parcel's pull
// request. It records how the brick was made: the plan the player agreed before any code,
// what the agent was given to read, the choices that came up, and what the player caught.
// ADR 0007 has the reasons.
//
// The rules live here so that the Gate and the player's local check say the same thing.
// Everything in this file treats the log as data. Nothing from it is ever run.

import { planFiles, section, sections, written } from "../workshop/lib.mjs";

export const WORKLOG_DIR = "worklog";
export const worklogPath = (id) => `${WORKLOG_DIR}/${id}.md`;

/** Filled in before any code: the first commit of the pull request is these and nothing else. */
export const PLAN_PARTS = ["Plan", "Files", "Checks"];
/** At level 4 a brick comes with a report of what went wrong and no brief. The brief is part of the plan then. */
export const writesBrief = (parcel) => parcel.level === 4;
const planParts = (parcel) => (writesBrief(parcel) ? ["Brief", ...PLAN_PARTS] : PLAN_PARTS);
/** A log is a record, not a transcript. */
export const MAX_CHARS = 20_000;

/**
 * How much a player may hand their agent to read before it starts, in tokens, by parcel
 * size. A token is counted as four bytes: rough, and the same for everyone.
 */
export const BUDGET = { S: 15_000, M: 20_000 };
export const BYTES_PER_TOKEN = 4;
export const tokensOf = (bytes) => Math.ceil(bytes / BYTES_PER_TOKEN);

/** A handoff note has to be able to stand in for the session it ends. */
export const HANDOFF_WORDS = 30;
/** How far back the checks look for the handoff. A parcel is a handful of commits. */
const MAX_COMMITS = 200;

const count = (n) => n.toLocaleString("en");
const list = (items, n = 8) => items.slice(0, n).map((i) => `  ${i}`).join("\n") + (items.length > n ? `\n  and ${items.length - n} more` : "");
const pass = (title, detail = "") => ({ ok: true, title, detail });
const fail = (title, detail) => ({ ok: false, title, detail });
const plain = (text) => String(text ?? "").replace(/<!--[\s\S]*?-->/g, "");
const words = (text) => written(text).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const filesOf = (text) => planFiles(section(sections(text), "Files"));

/** The `### ` parts inside one section of the log, by lower-case name (or as written, with `asWritten`). */
export function subsections(body, { asWritten = false } = {}) {
  const out = new Map();
  let current = null;
  for (const line of plain(body).split("\n")) {
    const heading = /^\s*###\s+(.+?)\s*:?\s*$/.exec(line);
    if (heading) {
      current = asWritten ? heading[1] : heading[1].toLowerCase();
      out.set(current, "");
    } else if (current !== null) out.set(current, `${out.get(current)}${line}\n`);
  }
  for (const [k, v] of out) out.set(k, v.trim());
  return out;
}

const contextOf = (text) => subsections(section(sections(text), "Context"));
const readOf = (text) => planFiles(contextOf(text).get("read") ?? "");

/** A path the plan names is inside the parcel when `touches` lists it, or lists a folder above it. */
const insideParcel = (path, touches) => touches.some((t) => (t.endsWith("/") ? path.startsWith(t) : path === t));
/** A changed file is inside the plan when the plan names it, or names a folder above it. */
const insidePlan = (file, planned) => planned.some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p));

export const isTestPath = (path) => /(^|\/)tests?\//.test(path) || /\.test\.[cm]?[jt]s$/.test(path) || /_test\.rs$/.test(path);

/**
 * A parcel that changes both tests and code is done tests first: the first commit after the
 * plan holds the tests alone, so that they are seen failing before the code exists.
 */
export const testsFirst = (parcel) => parcel.touches.some(isTestPath) && !parcel.touches.every(isTestPath);

/** Larger code parcels are done in more than one session, with a written handoff between them. */
export const needsHandoff = (parcel) => parcel.size === "M" && parcel.class === "builder";

/** The files of a commit that are the work itself: not the log, not the parcel file. */
const workIn = (parcel, files) => files.filter((f) => f !== worklogPath(parcel.id) && f !== `parcels/${parcel.id}.yaml`);

/** The first commit of the branch that changes anything but the log and the parcel file, or null. */
export const firstWorkCommit = (parcel, commits) => commits.find((c) => workIn(parcel, c.files).length > 0) ?? null;

/* ------------------------------------------------------------ reading list */

/**
 * What a parcel hands an agent to read, with a rough size for each entry.
 *
 * @param {{id: string, size: string, context: string[], touches: string[]}} parcel
 * @param {(path: string) => number | null} sizeOf   bytes of a file or folder, or null when it does not exist yet
 */
export function readingList(parcel, sizeOf) {
  const seen = new Set();
  const group = (label, paths) => ({
    label,
    items: paths.filter((p) => !seen.has(p) && seen.add(p)).map((path) => {
      const bytes = sizeOf(path);
      return { path, isNew: bytes === null, tokens: tokensOf(bytes ?? 0) };
    }),
  });
  const groups = [
    group("The parcel", [`parcels/${parcel.id}.yaml`]),
    group("Loaded by your tool on its own", ["AGENTS.md"]),
    group("Context: read before planning", parcel.context ?? []),
    group("Touches: what will change", parcel.touches ?? []),
  ].filter((g) => g.items.length);
  const total = groups.reduce((sum, g) => sum + g.items.reduce((s, i) => s + i.tokens, 0), 0);
  return { groups, total, budget: BUDGET[parcel.size] ?? BUDGET.M };
}

/* ---------------------------------------------------------------- template */

const HANDOFF_PART = `
### Handoff

<!-- This parcel is done in more than one session. Before you end a session, write here
     where things stand, what is decided, what is left, and the commands to run. Commit
     it, start a fresh session, and give the new session this log instead of the old
     conversation. It has to be committed before your last code commit. -->
`;

/** The empty work log `node play start P-NNNNNN` writes. Comments do not count as content. */
export function worklogTemplate(parcel) {
  const budget = BUDGET[parcel.size] ?? BUDGET.M;
  return `# ${parcel.id}: work log

<!-- How this brick was made. Fill in Plan, Files, Checks and the reading list under
     Context, then commit this file on its own, before any code. That commit is your
     claim. Fill in the rest as you work. Text inside comments like this one does not
     count: write below each comment. -->

## Plan

<!-- What will be done and how, in your own words, after you have read and argued with your
     agent's plan. Say what was ruled out, and why. -->

## Files

<!-- Every file that will be added or changed, one per line, as code. All of them must be
     inside this parcel's touches:
${parcel.touches.map((t) => `       ${t}`).join("\n")} -->

## Checks

<!-- How you will know it works: the parcel's accept commands, and the cases your tests
     must cover.${testsFirst(parcel) ? `
     This parcel has tests and code. Commit the tests first, on their own, right after the
     plan, and see them fail before any code exists.` : ""} -->

## Context

### Read

<!-- Every file you give the agent to read before it starts, one per line, as code.
     "node play read" prints the parcel's list with sizes.
     The budget for this parcel is about ${count(budget)} tokens. If you go over, add a line
     here that starts with "Over budget:" and says why the agent needed it. -->

### Kept out

<!-- What you kept away from the agent, and why: files it asked for and did not need,
     folders it must not wander into. Write "Nothing" if that is true. -->

### Sessions

<!-- How many sessions the work took, and where you ended one and began a fresh one. -->
${needsHandoff(parcel) ? HANDOFF_PART : ""}
## Decisions

<!-- Each choice that came up, one heading each, phrased as the question:

       ### Where is the limit checked?
       - Options: in the kernel before the call; in each driver
       - Picked: in the kernel
       - Why: one place to test, and a driver cannot forget it

     Write "None" if there were none. A choice bigger than this parcel is not yours to make
     here: stop and raise it. -->

## What I caught

<!-- What the agent got wrong, or tried and you stopped, and how you noticed. Write
     "Nothing" only if you read the whole diff and found nothing. -->
`;
}

/* -------------------------------------------------------------------- brief */

/** A brief says both halves in enough words to act on. */
const BRIEF_WORDS = 8;

/** What is wrong with a brief the player wrote, as sentences. Empty when it is fine. */
export function briefProblems(log) {
  const halves = { stops: "", alone: "" };
  let current = null;
  for (const line of written(section(sections(log), "Brief")).split("\n")) {
    const start = /^\W*(stops|leaves alone)\b\W*(.*)$/i.exec(line);
    if (start) current = start[1].toLowerCase() === "stops" ? "stops" : "alone";
    if (current) halves[current] += ` ${start ? start[2] : line}`;
  }
  const problems = [];
  if (words(halves.stops) < BRIEF_WORDS) problems.push('Under "Stops:", say which calls this stops. Name the programs, files or addresses.');
  if (words(halves.alone) < BRIEF_WORDS) problems.push('Under "Leaves alone:", say which ordinary work has to keep working. This half is the one people forget.');
  return problems;
}

/* ---------------------------------------------------------------- decisions */

const FIELD = /^\s*(?:[-*]\s*)?\**\s*(options?|picked|pick|chosen|why|because)\s*\**\s*:\s*\**\s*(.*)$/i;
const FIELD_NAME = { option: "options", options: "options", picked: "picked", pick: "picked", chosen: "picked", why: "why", because: "why" };

/** What is wrong with the Decisions section, as sentences. Empty when it is fine. */
export function decisionProblems(body) {
  const text = written(body);
  if (!text || /^(none|no decisions?|nothing)\b/i.test(text)) return [];
  const entries = [...subsections(text, { asWritten: true })];
  if (!entries.length) {
    return ["Give each decision its own heading, phrased as the question (\"### Where is the limit checked?\"), with Options, Picked and Why under it. Or write \"None\"."];
  }
  const problems = [];
  for (const [name, entry] of entries) {
    const found = { options: [], picked: "", why: "" };
    let current = null;
    for (const line of entry.split("\n")) {
      const field = FIELD.exec(line);
      if (field) {
        current = FIELD_NAME[field[1].toLowerCase()];
        if (current === "options") found.options.push(...field[2].split(";").map((o) => o.trim()).filter(Boolean));
        else found[current] = `${found[current]} ${field[2]}`.trim();
      } else if (current === "options" && /^\s+[-*]\s+\S/.test(line)) found.options.push(line.trim());
      else if (current && current !== "options" && line.trim()) found[current] = `${found[current]} ${line.trim()}`.trim();
    }
    const missing = [];
    if (found.options.length < 2) missing.push("at least two options after \"Options:\" (separate them with \";\")");
    if (!found.picked) missing.push("a \"Picked:\" line");
    if (!found.why) missing.push("a \"Why:\" line");
    if (missing.length) problems.push(`"${name}" is missing ${missing.join(" and ")}.`);
  }
  return problems;
}

/* ------------------------------------------------------------------- checks */

/**
 * Check one parcel's work log against its branch.
 *
 * @param {object} input
 * @param {{id: string, size: string, class?: string, touches: string[]}} input.parcel   the parcel as it is on the base branch
 * @param {{sha: string, subject?: string, files: string[]}[]} input.commits   the branch's own commits, oldest first, merges left out
 * @param {(sha: string) => string | null} input.logAt   the work log's text at a commit, or null
 * @param {string[]} input.changedFiles   every file that differs between the base and the head
 * @param {(path: string) => number | null} input.readingSize   bytes of a file or folder as the agent could read it
 *        before the work (0 when this branch adds it), or null when no such path exists
 * @returns {{ok: boolean, title: string, detail: string}[]}
 */
export function checkWorklog({ parcel, commits, logAt, changedFiles, readingSize }) {
  const path = worklogPath(parcel.id);
  const first = commits[0];
  const head = commits.at(-1);
  const log = head ? logAt(head.sha) : null;
  const results = [];

  const t1 = `The work log is there: ${path}`;
  if (log === null) {
    return [fail(t1, `There is no ${path} on this branch. Make one with "node play start ${parcel.id}", fill in the plan, and commit it before any code.`)];
  }
  if (log.length > MAX_CHARS) {
    return [fail(t1, `It is ${count(log.length)} characters long. Keep it under ${count(MAX_CHARS)}: it is a record of what you decided, not a transcript of the session.`)];
  }
  results.push(pass(t1));

  // 1. The plan came first, on its own.
  const t2 = "The plan was committed first, on its own";
  const firstLog = logAt(first.sha);
  const alongside = first.files.filter((f) => f !== path);
  if (firstLog !== null && firstLog.length > MAX_CHARS) {
    // Never parse an oversized log: the text comes from a stranger's pull request.
    results.push(fail(t2, `At the first commit the work log was already ${count(firstLog.length)} characters long. A plan fits in far less than ${count(MAX_CHARS)}.`));
    return results;
  }
  const halfBrief = writesBrief(parcel) && firstLog !== null ? briefProblems(firstLog) : [];
  const emptyAtFirst = firstLog === null ? [] : planParts(parcel).filter((p) => !written(section(sections(firstLog), p)));
  if (!first.files.includes(path) || firstLog === null) {
    results.push(fail(t2, `The first commit${first.subject ? ` ("${first.subject}")` : ""} does not contain the work log. It changed:\n${list(first.files)}\nThe first commit of a parcel is the plan alone. That is the cheapest moment to find out the plan is wrong.`));
  } else if (alongside.length) {
    results.push(fail(t2, `The first commit holds the plan and other files together:\n${list(alongside)}\nThe plan has to stand on its own first, before any code exists.`));
  } else if (emptyAtFirst.length) {
    results.push(fail(t2, `At the first commit these parts of the plan were still empty: ${emptyAtFirst.join(", ")}.`));
  } else if (halfBrief.length) {
    results.push(fail(t2, `At the first commit the brief was not finished. ${halfBrief.join(" ")}`));
  } else if (!filesOf(firstLog).length) {
    results.push(fail(t2, "At the first commit, \"Files\" named no file. List each one as code, for example `kernel/crates/keep-kernel/src/audit.rs`."));
  } else if (!readOf(firstLog).length) {
    results.push(fail(t2, `At the first commit, "Context" had no reading list. Decide what the agent reads before it plans: under "### Read", list each file as code. "node play read" prints the parcel's list.`));
  } else results.push(pass(t2));

  // 2. The plan stays inside the parcel.
  const t3 = "The plan stays inside the parcel";
  const planned = filesOf(log);
  const outside = planned.filter((p) => !insideParcel(p, parcel.touches));
  if (!planned.length) results.push(fail(t3, "\"Files\" names no file, so there is nothing to hold the work to."));
  else if (outside.length) {
    results.push(fail(t3, `The plan names files this parcel may not change:\n${list(outside)}\nThe parcel allows: ${parcel.touches.join(", ")}. If the work cannot be done inside that, the parcel is wrong: say so in the pull request instead of widening it yourself.`));
  } else results.push(pass(t3, `${planned.length} ${planned.length === 1 ? "file" : "files"} planned.`));

  // 3. The work stays inside the plan.
  const t4 = "The work stays inside the plan";
  const work = workIn(parcel, changedFiles);
  const strays = work.filter((f) => !insidePlan(f, planned));
  if (strays.length) {
    results.push(fail(t4, `Changed, but not in the plan:\n${list(strays)}\nEither these changes go, or the plan was wrong and you change the plan. Do not let it pass unnoticed.`));
  } else if (!work.length) results.push(pass(t4, "No code yet. The plan is in; the work comes next."));
  else {
    const grew = firstLog === null ? [] : planned.filter((p) => !filesOf(firstLog).includes(p));
    results.push(pass(t4, grew.length ? `Note: the plan's file list grew after it was first committed (${grew.join(", ")}). That is fine if it was your decision.` : `${work.length} changed, all in the plan.`));
  }

  // 4. Where a parcel has tests and code, the tests come first.
  const firstWork = firstWorkCommit(parcel, commits);
  if (testsFirst(parcel)) {
    const t = "The tests were committed before the code";
    const notTests = firstWork ? workIn(parcel, firstWork.files).filter((f) => !isTestPath(f)) : [];
    if (!firstWork) results.push(pass(t, "No code yet. Commit the tests first, on their own, and see them fail."));
    else if (notTests.length) {
      results.push(fail(t, `This parcel has tests and code. The first commit after the plan ("${firstWork.subject ?? firstWork.sha}") should hold the tests alone, so that they are seen failing before the code exists. It also changed:\n${list(notTests)}`));
    } else results.push(pass(t, "The Gate runs the accept commands at that commit and expects them to fail."));
  }

  // 5. The reading list is real and small enough.
  const context = contextOf(log);
  const budget = BUDGET[parcel.size] ?? BUDGET.M;
  const t6 = "The reading list is real and fits the budget";
  const reading = planFiles(context.get("read") ?? "").map((p) => ({ path: p, bytes: readingSize(p) }));
  const unreal = reading.filter((r) => r.bytes === null).map((r) => r.path);
  const total = reading.reduce((sum, r) => sum + tokensOf(r.bytes ?? 0), 0);
  const excuse = /^\s*(?:[-*]\s*)?\**over budget\**\s*:\s*\**\s*(.+)$/im.exec(plain(section(sections(log), "Context")));
  if (!reading.length) {
    results.push(fail(t6, `Under "Context", "### Read" names no file. List what you gave the agent to read, one file per line, as code. "node play read" prints the parcel's list with sizes.`));
  } else if (unreal.length) {
    results.push(fail(t6, `These are in the reading list but are not files or folders in this repository:\n${list(unreal)}`));
  } else if (total > budget && !(excuse && words(excuse[1]) >= 5)) {
    const biggest = [...reading].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((r) => `${r.path} (about ${count(tokensOf(r.bytes))})`);
    results.push(fail(t6, `The reading list is about ${count(total)} tokens. The budget for a size ${parcel.size} parcel is ${count(budget)}. The largest entries:\n${list(biggest)}\nAn agent given too much reads worse, not better. Take out what it did not need, or name files instead of a folder. If it really needed all of it, add a line under "Context" that starts with "Over budget:" and says why.`));
  } else {
    results.push(pass(t6, `${reading.length} ${reading.length === 1 ? "entry" : "entries"}, about ${count(total)} of ${count(budget)} tokens.${total > budget ? " Over budget, with a reason given." : ""}`));
  }

  // 6. Larger code parcels: a handoff written before the work was finished.
  if (needsHandoff(parcel)) {
    const t = "A handoff was written before the work was finished";
    const recent = commits.slice(-MAX_COMMITS);
    const lastWork = recent.findLastIndex((c) => workIn(parcel, c.files).length > 0);
    const hasHandoff = (text) => text !== null && text.length <= MAX_CHARS && words(contextOf(text).get("handoff") ?? "") >= HANDOFF_WORDS;
    if (!hasHandoff(log)) {
      results.push(fail(t, `This is a size M code parcel, so it is done in more than one session. Under "Context", "### Handoff" needs at least ${HANDOFF_WORDS} words: where things stand, what is decided, what is left, and the commands to run. Write it before you end a session, commit it, and start the next session from this log.`));
    } else {
      const firstWith = recent.findIndex((c) => c.files.includes(path) && hasHandoff(logAt(c.sha)));
      if (lastWork === -1) results.push(pass(t, "Written. The work that follows it is still to come."));
      else if (firstWith === -1 || firstWith >= lastWork) {
        results.push(fail(t, "The handoff was first committed with the last of the work, or after it. A handoff is written when a session ends, part-way through, so that a fresh session can carry on from it. Work has to follow it."));
      } else results.push(pass(t));
    }
  }

  // 7. Decisions are written as decisions.
  const t8 = "Decisions are written as decisions";
  const decisions = decisionProblems(section(sections(log), "Decisions"));
  results.push(decisions.length ? fail(t8, decisions.join("\n")) : pass(t8));

  // 8. Every part is filled in by the time the work is handed over.
  const t9 = "The log is finished";
  const missing = [
    ...[...planParts(parcel), "Decisions", "What I caught"].filter((p) => !written(section(sections(log), p))),
    ...["Kept out", "Sessions"].filter((p) => !written(context.get(p.toLowerCase()) ?? "")).map((p) => `Context > ${p}`),
  ];
  results.push(missing.length
    ? fail(t9, `Still empty: ${missing.join(", ")}. Fill these in before you mark the pull request ready. A reviewer will ask you about them.`)
    : pass(t9));

  return results;
}
