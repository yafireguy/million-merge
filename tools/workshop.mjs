#!/usr/bin/env node
// The Workshop: drills you do with your own coding agent, checked from what the work leaves behind.
//
// Players type it as part of the game (tools/play/cli.mjs hands it over to this file):
//   node play drill              list the drills and which you have passed
//   node play drill 06           make a fresh work folder for a drill and show its briefing
//   node play drill brief 06     show the briefing again
//   node play drill check 06     read your work folder and say what happened
//
// On a real brick, for those who would rather do by hand what "node play" does:
//   node tools/workshop.mjs context P-000042 what the brick hands your agent to read, and how big it is
//   node tools/workshop.mjs log P-000042     make the brick's work log, worklog/P-000042.md
//   node tools/workshop.mjs check P-000042   check your branch the way the Gate will
//   node tools/workshop.mjs tests P-000042   run the accept commands: failing before the work, passing after
//
// A drill's work folder is a small git repository outside this one (../million-merge-workshop/06
// by default; --dir picks another place). Open it in your coding tool and do the drill there.
// `check` reads commits and files. It changes nothing and sends nothing anywhere.
//
// Two folders are in play, and that is where players get lost: this repository, which holds
// the command, and the work folder, where the agent works. So `start` ends with lines that can
// be pasted from any folder, and `check` run from inside a work folder checks that folder.

import { existsSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WorkshopError, REPO_ROOT, loadDrills, findDrill, briefing, toolNotes, defaultWork, startDrill, isWorkFolder, readProgress, recordPass, workshopHome,
  workFolderAt, nearbyWork, instructionsAbove, attemptUnderfoot, attemptsMissing, fail, note,
} from "./workshop/lib.mjs";
import { PARTS, SKILLS, TOOLS, nextSkill } from "./workshop/course.mjs";

const USAGE = `usage:
  The drills, for example 06:
  node play drill                       list the drills
  node play drill <drill> [--dir <folder>] [--force]
  node play drill brief <drill>
  node play drill check <drill> [--dir <folder>]    inside a work folder, "check" alone checks it

  A brick, by hand, for example P-000042:
  node tools/workshop.mjs context <brick>      the brick's reading list and its size
  node tools/workshop.mjs log <brick>          make the work log for a brick
  node tools/workshop.mjs check <brick> [--base <branch>]
  node tools/workshop.mjs tests <brick> [--base <branch>]`;

const PARCEL_ID = /^P-\d{6}$/;

/** The commands for a brick need the Gate's one dependency. The drills must keep working without it. */
async function parcelTools() {
  try {
    return await import("./workshop/parcel.mjs");
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
    throw new WorkshopError(`The commands for a brick need the Gate's one dependency, which is not installed yet. Run this once: npm ci --prefix ${relative(process.cwd(), resolve(REPO_ROOT, "tools")) || "."}`);
  }
}

/** How the two commands are written in briefings and hints. Both are only right at the repository root. */
const WRITTEN_AS = "node tools/workshop.mjs";
const DRILL_AS = "node play drill";

/** `node <file>`, as it must be typed from the folder the player is in. */
function nodeLine(file, cwd) {
  const path = relative(cwd, file) || basename(file);
  // From a folder outside the repository, a path of "../.." steps is right in that folder alone. The full path is right anywhere.
  const outside = relative(REPO_ROOT, cwd).startsWith("..");
  return `node ${typed(path.startsWith("..") && outside ? file : path)}`;
}

/** The command for a brick, and the command for the drills, from the folder the player is in. */
export const commandFrom = (cwd = process.cwd()) => nodeLine(fileURLToPath(import.meta.url), cwd);
export const drillCommandFrom = (cwd = process.cwd()) => `${nodeLine(join(REPO_ROOT, "play"), cwd)} drill`;

/** The oldest Node the Workshop is tested on. */
const NODE_MIN = 20;

/** A path as it must be typed in a shell: in quotes when it has a space in it. */
const typed = (path) => (/\s/.test(path) ? JSON.stringify(path) : path);

/**
 * A work folder in a place of the player's own choosing is named in every line that starts or
 * checks its drill. Without --dir those lines mean the usual folder, and "start --force" would
 * empty that one.
 */
export function namingFolder(text, drill, work, usual) {
  if (work === usual) return String(text);
  const line = new RegExp(`${DRILL_AS} (?:check |start )?${drill.id}(?: --force)?(?! --dir| --force|\\d)`, "g");
  return String(text).replace(line, (found) => `${found} --dir ${typed(work)}`);
}

/** The drill command with its full path, so that the line can be pasted from any folder. */
const commandAnywhere = () => `node ${typed(join(REPO_ROOT, "play"))} drill`;

/**
 * What `start` says last: the two folders, and the lines to paste next. The check line carries
 * full paths because the player's next terminal is in the work folder, where "play" is not.
 */
export function nextSteps(drill, work, { isDefault = true } = {}) {
  const check = `${commandAnywhere()} check ${drill.id}${isDefault ? "" : ` --dir ${typed(work)}`}`;
  const lines = [
    "",
    `Your work folder: ${work}`,
    ...aboveWarning(drill, work),
    "",
    "What to do now:",
    "  1. Open the work folder in your coding tool. In a terminal, that is:",
    `       cd ${typed(work)}`,
    `     and then start your agent there (${TOOLS.map((t) => t.name).join(" or ")}, or another).`,
    "  2. Do the drill the way the briefing above says.",
    "  3. Run the check. This line works from any folder:",
    `       ${check}`,
  ];
  return lines.join("\n");
}

/** A warning when the agent would pick up instruction files from the folders above the work folder. */
function aboveWarning(drill, work) {
  const files = instructionsAbove(work);
  if (files.length === 0) return [];
  const lines = ["", "Warning: your agent will also read:", ...files.map((f) => `  ${f}`),
    "Coding tools load instruction files from every folder above the one they work in, and that changes the drill."];
  const outer = files.map((f) => dirname(f)).find((dir) => dir !== REPO_ROOT && existsSync(join(dir, "tools", "workshop.mjs")));
  if (outer) lines.push(`${outer} is another copy of this repository, and this copy sits inside it. Move this copy out of it, or delete it and use the outer one, then start the drill again.`);
  else lines.push(`To keep the drill clean, put the work folder somewhere with no such file above it: ${DRILL_AS} ${drill.id} --force --dir <folder>`);
  return lines;
}

/** The game's own words, said once wherever a text uses them: somebody on a drill may not have built a brick yet. */
export function glossary(text) {
  const lines = [];
  if (/\bbricks?\b/i.test(text)) lines.push("A brick is one small piece of Keep OS, with a brief and with checks. Building one is what the game is about.");
  if (/\bthe Gate\b/.test(text)) lines.push("The Gate is the automatic check every brick passes before it is merged.");
  if (/\bwork log\b/i.test(text)) lines.push("A work log is the short record a player keeps for a brick: the plan, what was read, what was decided.");
  return lines.length ? `\n\nWords used above: ${lines.join(" ")}` : "";
}

/** Where this drill's step-by-step notes for each tool are, as paths from the folder the player is in. */
export function notesLine(drill, cwd = process.cwd()) {
  const notes = toolNotes(drill, TOOLS);
  if (notes.length === 0) return "";
  return `\nStep by step, for the tool you use:\n${notes.map((n) => `  ${n.name}: ${relative(cwd, n.path) || n.path}`).join("\n")}`;
}

function parse(argv) {
  if (/^\d{1,2}$/.test(argv[0] ?? "")) argv = ["start", ...argv]; // "node play drill 06" starts it.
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
  if (!existsSync(work)) throw new WorkshopError(`${work} does not exist. Run "${DRILL_AS} ${drill.id}" first.`);
  if (!isWorkFolder(work)) throw new WorkshopError(`${work} was not made by "start", so there is nothing to measure from.`);
  const underfoot = attemptUnderfoot(drill, work);
  if (underfoot) return { drill, work, results: [fail("The work is on `main`, apart from the first attempt", underfoot)], passed: false, underfoot: true };
  const results = await drill.check({ work, drill, options });
  // A folder from before the drill had a first attempt is still checked. The briefing's first step cannot be done in it.
  const missing = attemptsMissing(drill, work);
  if (missing.length) {
    const names = missing.map((branch) => `"${branch}"`).join(" and ");
    results.unshift(note("This work folder was made before the drill had a first attempt", `The briefing now begins with the ${missing.length === 1 ? "branch" : "branches"} ${names}, and this work folder does not have ${missing.length === 1 ? "it" : "them"}. The lines below are checked as usual. To do the drill as it is written now, start it again with "${DRILL_AS} ${drill.id} --force": that throws away this work folder and makes a fresh one.`));
  }
  return { drill, work, results, passed: results.every((r) => r.ok) };
}

function report(outcome, log) {
  const { drill, results, passed } = outcome;
  log(`Drill ${drill.id}: ${drill.title}\n`);
  for (const r of results) {
    log(`  ${r.note ? "note" : r.ok ? "pass" : "FAIL"}  ${r.title}`);
    if (r.detail) for (const line of r.detail.split("\n")) log(`        ${line}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  log("");
  if (passed) log(`Passed. ${drill.takeaway}${glossary(drill.takeaway)}\n\nBack to the game, in the folder where you play:\n    node play`);
  else if (outcome.underfoot) log("Nothing else was checked. Do that and run the check again.");
  else log(`${failed} of ${results.length} checks did not pass. ${drill.hint?.(outcome) ?? "Fix what they describe and run the check again."}`);
}

export async function main(argv = process.argv.slice(2), { env = process.env, log: say = console.log, error: complain = console.error, cwd = process.cwd(), root = REPO_ROOT } = {}) {
  // Everything printed names the command as it must be typed from the player's own folder.
  // Once the work folder is known, a folder in a place of the player's own is named in each line that needs it.
  let named = (text) => String(text);
  const here = (text) => named(text).replaceAll(WRITTEN_AS, commandFrom(cwd)).replaceAll(DRILL_AS, drillCommandFrom(cwd));
  const log = (text) => say(here(text));
  const error = (text) => complain(here(text));
  try {
    const major = Number(process.versions.node.split(".")[0]);
    if (major < NODE_MIN) throw new WorkshopError(`The Workshop needs Node ${NODE_MIN} or newer, and this is Node ${process.versions.node}. Install a newer one from https://nodejs.org/en/download and open a new terminal.`);
    const opts = parse(argv);
    // Standing in a work folder, "check" alone means this folder.
    const standing = opts.command === "check" && !opts.dir ? workFolderAt(cwd) : null;
    if (standing?.id && !opts.id) opts.id = standing.id;
    if (opts.command === "list" || opts.command === "status") {
      const progress = readProgress(env);
      const drills = await loadDrills();
      const line = (d) => log(`  ${progress[d.id] ? "done" : SKILLS[d.id] ? "new " : "    "}  ${d.id}  ${d.title.padEnd(24)} ${d.habit} (about ${d.minutes} min)`);
      log("The Workshop: drills in a small project of their own, with the agent you already use.");
      log("\nMarked \"new\": a skill that no level of the game teaches. The others take a move you know\nfrom the level and plant a trap in it.");
      // One part for each level. A drill that is in no part yet is still listed, at the end.
      const placed = new Set();
      PARTS.forEach((part, at) => {
        const mine = part.drills.map((id) => drills.find((d) => d.id === id)).filter(Boolean);
        if (!mine.length) return;
        log(`\nLevel ${at + 1}: ${part.title}`);
        for (const d of mine) { placed.add(d.id); line(d); }
      });
      const rest = drills.filter((d) => !placed.has(d.id));
      if (rest.length) { log(""); rest.forEach(line); }
      const passed = drills.filter((d) => progress[d.id]).length;
      log(`\n${passed} of ${drills.length} passed. The number is the drill's name, for example:\n    ${DRILL_AS} ${nextSkill(PARTS.length, progress)?.id ?? "05"}`);
      log("\nThe briefings, to read in a browser: https://themillionmerge.com/workshop/");
      return 0;
    }
    if (!["start", "brief", "check", "log", "context", "tests"].includes(opts.command) || !opts.id) throw new WorkshopError(USAGE);

    // The id of a brick means real work in this repository, not a drill.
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
      throw new WorkshopError(`"${opts.command}" is for drills. For a brick use: ${WRITTEN_AS} log ${id}, then ${WRITTEN_AS} check ${id}`);
    }
    if (["log", "context", "tests"].includes(opts.command)) throw new WorkshopError(`"${opts.command}" takes the id of a brick, for example: ${WRITTEN_AS} ${opts.command} P-000042`);
    const drill = await findDrill(opts.id);
    const usual = defaultWork(drill, env);
    const work = opts.dir ?? (standing?.id === drill.id ? standing.top : usual);
    named = (text) => namingFolder(text, drill, work, usual);

    const notes = notesLine(drill, cwd);
    const words = glossary(briefing(drill)).trim();
    if (opts.command === "brief") { log(briefing(drill)); if (words) log(words); if (notes) log(notes); return 0; }
    if (opts.command === "start") {
      startDrill(drill, work, { force: opts.force });
      log(briefing(drill));
      if (words) log(words);
      if (notes) log(notes);
      log(nextSteps(drill, work, { isDefault: work === usual }));
      return 0;
    }
    if (!existsSync(work) && !opts.dir) {
      // The usual reason: the drill was started from another copy of the repository, or with --dir.
      const [near] = nearbyWork(drill, cwd);
      throw new WorkshopError(`${work} does not exist. Run "${DRILL_AS} ${drill.id}" first.\n${near
        ? `There is a work folder for this drill at ${near}, made from another copy of the repository or with --dir. To check that one: ${DRILL_AS} check ${drill.id} --dir ${typed(near)}`
        : `Work folders are made beside the copy of the repository that runs the command, and this copy is ${REPO_ROOT}. If you started the drill from another copy or with --dir, add: --dir <your work folder>`}`);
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
