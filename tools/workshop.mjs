#!/usr/bin/env node
// The Workshop: how you work with your own coding agent, checked from what the work leaves behind.
//
// On a real parcel:
//   node tools/workshop.mjs context P-000042 what the parcel hands your agent to read, and how big it is
//   node tools/workshop.mjs log P-000042     make the parcel's work log, worklog/P-000042.md
//   node tools/workshop.mjs check P-000042   check your branch the way the Gate will
//   node tools/workshop.mjs tests P-000042   run the accept commands: failing before the work, passing after
//
// The drills, in a small practice project:
//   node tools/workshop.mjs               list the drills and which you have passed
//   node tools/workshop.mjs start 01      make a fresh work folder for a drill and show its briefing
//   node tools/workshop.mjs brief 01      show the briefing again
//   node tools/workshop.mjs check 01      read your work folder and say what happened
//
// A drill's work folder is a small git repository outside this one (../million-merge-workshop/01
// by default; --dir picks another place). Open it in your coding tool and do the drill there.
// `check` reads commits and files. It changes nothing and sends nothing anywhere.

import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WorkshopError, REPO_ROOT, loadDrills, findDrill, briefing, toolNotes, defaultWork, startDrill, isWorkFolder, readProgress, recordPass, workshopHome,
} from "./workshop/lib.mjs";
import { PARTS, TOOLS } from "./workshop/course.mjs";

const USAGE = `usage:
  node tools/workshop.mjs context <parcel>      the parcel's reading list and its size, for example P-000042
  node tools/workshop.mjs log <parcel>          make the work log for a parcel
  node tools/workshop.mjs check <parcel> [--base <branch>]
  node tools/workshop.mjs tests <parcel> [--base <branch>]
  node tools/workshop.mjs                       list the drills
  node tools/workshop.mjs start <drill> [--dir <folder>] [--force]
  node tools/workshop.mjs brief <drill>
  node tools/workshop.mjs check <drill> [--dir <folder>]`;

const PARCEL_ID = /^P-\d{6}$/;

/** The parcel commands need the Gate's one dependency. The drills must keep working without it. */
async function parcelTools() {
  try {
    return await import("./workshop/parcel.mjs");
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
    throw new WorkshopError(`The parcel commands need the Gate's one dependency, which is not installed yet. Run this once: npm ci --prefix ${relative(process.cwd(), resolve(REPO_ROOT, "tools")) || "."}`);
  }
}

/**
 * The command a player types to run this file from the folder they are in. Briefings and
 * hints are written as "node tools/workshop.mjs", which is only right at the repository root.
 */
export function commandFrom(cwd = process.cwd()) {
  const path = relative(cwd, fileURLToPath(import.meta.url)) || "workshop.mjs";
  return `node ${/\s/.test(path) ? JSON.stringify(path) : path}`;
}

const WRITTEN_AS = "node tools/workshop.mjs";

/** Where this drill's step-by-step notes for each tool are, as paths from the folder the player is in. */
export function notesLine(drill, cwd = process.cwd()) {
  const notes = toolNotes(drill, TOOLS);
  const names = TOOLS.map((t) => t.name).join(" and ");
  if (notes.length === 0) return `\nStep-by-step notes for ${names} are not written for this drill yet. The briefing above is all you need.`;
  return `\nStep by step, for the tool you use:\n${notes.map((n) => `  ${n.name}: ${relative(cwd, n.path) || n.path}`).join("\n")}`;
}

function parse(argv) {
  const opts = { command: argv[0] ?? "list", id: null, dir: null, force: false, base: null };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dir") {
      if (!argv[i + 1]) throw new WorkshopError(USAGE);
      opts.dir = resolve(argv[++i]);
    } else if (a === "--base") {
      if (!argv[i + 1]) throw new WorkshopError(USAGE);
      opts.base = argv[++i];
    } else if (a === "--force") opts.force = true;
    else if (!a.startsWith("-") && opts.id === null) opts.id = a;
    else throw new WorkshopError(USAGE);
  }
  return opts;
}

/** Run a drill's checks on a work folder. Returns { drill, results, passed }. */
export async function checkDrill(drill, work, options = {}) {
  if (!existsSync(work)) throw new WorkshopError(`${work} does not exist. Run "${WRITTEN_AS} start ${drill.id}" first.`);
  if (!isWorkFolder(work)) throw new WorkshopError(`${work} was not made by "start", so there is nothing to measure from.`);
  const results = await drill.check({ work, drill, options });
  return { drill, work, results, passed: results.every((r) => r.ok) };
}

function report(outcome, log) {
  const { drill, results, passed } = outcome;
  log(`Drill ${drill.id}: ${drill.title}\n`);
  for (const r of results) {
    log(`  ${r.ok ? "pass" : "FAIL"}  ${r.title}`);
    if (r.detail) for (const line of r.detail.split("\n")) log(`        ${line}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  log("");
  if (passed) log(`Passed. ${drill.takeaway}`);
  else log(`${failed} of ${results.length} checks did not pass. ${drill.hint?.(outcome) ?? "Fix what they describe and run the check again."}`);
}

export async function main(argv = process.argv.slice(2), { env = process.env, log: say = console.log, error: complain = console.error, cwd = process.cwd(), root = REPO_ROOT } = {}) {
  // Everything printed names the command as it must be typed from the player's own folder.
  const here = (text) => String(text).replaceAll(WRITTEN_AS, commandFrom(cwd));
  const log = (text) => say(here(text));
  const error = (text) => complain(here(text));
  try {
    const opts = parse(argv);
    if (opts.command === "list" || opts.command === "status") {
      const progress = readProgress(env);
      const drills = await loadDrills();
      const line = (d) => log(`  ${progress[d.id] ? "done" : "    "}  ${d.id}  ${d.title.padEnd(24)} ${d.habit} (about ${d.minutes} min)`);
      log("The Workshop: drills you do with your own coding agent.");
      // The course's parts, in order. A drill that is in no part yet is still listed, at the end.
      const placed = new Set();
      PARTS.forEach((part, at) => {
        const mine = drills.filter((d) => part.drills.includes(d.id));
        if (!mine.length) return;
        log(`\nPart ${at + 1}: ${part.title}`);
        for (const d of mine) { placed.add(d.id); line(d); }
      });
      const rest = drills.filter((d) => !placed.has(d.id));
      if (rest.length) { log(""); rest.forEach(line); }
      const passed = drills.filter((d) => progress[d.id]).length;
      log(`\n${passed} of ${drills.length} passed. Start one with: ${WRITTEN_AS} start <drill>\nWork folders go in ${workshopHome(env)}`);
      log("The same course, to read in a browser: https://themillionmerge.com/workshop/");
      log(`\nOn a real parcel: ${WRITTEN_AS} context P-000042, then log, check and tests with the same id`);
      return 0;
    }
    if (!["start", "brief", "check", "log", "context", "tests"].includes(opts.command) || !opts.id) throw new WorkshopError(USAGE);

    // A parcel id means real work in this repository, not a drill.
    const id = opts.id.toUpperCase();
    if (PARCEL_ID.test(id)) {
      if (opts.command === "log") return (await parcelTools()).startLog({ id, root, cwd, log });
      if (opts.command === "context") return (await parcelTools()).showContext({ id, root, log });
      if (opts.command === "tests") return (await parcelTools()).runTests({ id, root, base: opts.base, log });
      if (opts.command === "check") {
        const tools = await parcelTools();
        const outcome = tools.checkParcel({ id, root, base: opts.base });
        tools.reportParcel(outcome, log);
        return outcome.passed ? 0 : 1;
      }
      throw new WorkshopError(`"${opts.command}" is for drills. For a parcel use: ${WRITTEN_AS} log ${id}, then ${WRITTEN_AS} check ${id}`);
    }
    if (["log", "context", "tests"].includes(opts.command)) throw new WorkshopError(`"${opts.command}" takes a parcel id, for example: ${WRITTEN_AS} ${opts.command} P-000042`);
    const drill = await findDrill(opts.id);
    const work = opts.dir ?? defaultWork(drill, env);

    if (opts.command === "brief") { log(briefing(drill)); log(notesLine(drill, cwd)); return 0; }
    if (opts.command === "start") {
      startDrill(drill, work, { force: opts.force });
      log(briefing(drill));
      log(notesLine(drill, cwd));
      log(`\nYour work folder: ${work}\nOpen that folder in your coding tool. When you are done: ${WRITTEN_AS} check ${drill.id}`);
      return 0;
    }
    const outcome = await checkDrill(drill, work);
    report(outcome, log);
    if (outcome.passed) recordPass(drill, env);
    return outcome.passed ? 0 : 1;
  } catch (err) {
    if (!(err instanceof WorkshopError)) throw err;
    error(`workshop: ${err.message}`);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
