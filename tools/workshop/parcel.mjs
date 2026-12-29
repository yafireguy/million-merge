// The Workshop on a real parcel: make the work log, and check the branch the way the Gate
// will. This file needs the Gate's one dependency (`yaml`), so the drill commands load it
// only when a parcel id is given.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { parse } from "yaml";
import { CannotRunError, checkAfter, checkParcelEdit, checkRed, checkScope, checkSignoff, checkSize, failingAcceptAt, git, guardErrors, readBranch, requirePrograms, sizeAt } from "../gate.mjs";
import { GUARDS_DIR } from "../lib/guard-code.mjs";
import { checkWorklog, readingList, testsFirst, worklogPath, worklogTemplate } from "../lib/worklog.mjs";
import { WorkshopError, fail, pass } from "./lib.mjs";


const quiet = (args, root) => {
  try {
    return git(args, root, { quiet: true }).trim();
  } catch {
    return null;
  }
};

/** How a git command must be typed from the player's folder, which may not be the repository. */
function gitFrom(cwd, root) {
  const path = relative(cwd, root);
  return path ? `git -C ${/\s/.test(path) ? JSON.stringify(path) : path}` : "git";
}

const shown = (cwd, root, path) => relative(cwd, join(root, path)) || path;

function readParcel(root, id) {
  const file = join(root, "parcels", `${id}.yaml`);
  if (!existsSync(file)) throw new WorkshopError(`There is no parcel ${id}. Parcels are the files in parcels/.`);
  return parse(readFileSync(file, "utf8"));
}

/** `log P-NNNNNN`: write the empty work log and say what to do with it. */
export function startLog({ id, root, cwd, log }) {
  const parcel = readParcel(root, id);
  const path = worklogPath(id);
  const file = join(root, path);
  if (existsSync(file)) throw new WorkshopError(`${shown(cwd, root, path)} already exists. Open it and carry on; nothing was changed.`);
  const g = gitFrom(cwd, root);
  const branch = quiet(["rev-parse", "--abbrev-ref", "HEAD"], root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, worklogTemplate(parcel));

  log(`${id}: ${parcel.title}\n`);
  if (parcel.state !== "open") log(`Note: this parcel is already ${parcel.state}. Pick an open one to light a brick.\n`);
  const waiting = checkAfter({ parcel, read: (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null) });
  if (waiting.length > 0) log(`Note: this parcel cannot be merged yet.\n${waiting.map((w) => `  ${w}`).join("\n")}\nYou can plan it now; the Gate will refuse the pull request until then.\n`);
  log(`Made ${shown(cwd, root, path)}. It is the record of how you make this brick.\n`);
  const steps = [
    ...(branch === "main" ? [`You are on main. Make a branch first:\n     ${g} switch -c ${id.toLowerCase()}`] : []),
    `Decide what your agent reads. This prints the parcel's reading list with sizes:\n     node tools/workshop.mjs context ${id}\n     Copy what you hand over into the work log, under Context > Read.`,
    "Ask your agent for a plan and argue with it. Then write Plan, Files and Checks in the work\n     log, in your own words.",
    `Commit the work log on its own, before any code. This commit is your claim:\n     ${g} add ${path}\n     ${g} commit -s -m "${id}: plan"`,
    ...(testsFirst(parcel) ? ["This parcel has tests and code. Commit the tests next, on their own, and see them fail\n     before any code exists."] : []),
    "Do the work. Fill in Context, Decisions and What I caught as you go, not from memory at the end.",
    `Check the branch the way the Gate will:\n     node tools/workshop.mjs check ${id}\n     node tools/workshop.mjs tests ${id}`,
  ];
  steps.forEach((s, i) => log(`  ${i + 1}. ${s}`));
  return 0;
}

/** The branch the work will be merged into, as this clone knows it: the nearest of origin/main and main. */
export function findBase(root, wanted) {
  if (wanted) {
    if (quiet(["rev-parse", "--verify", "--quiet", `${wanted}^{commit}`], root) === null) throw new WorkshopError(`"${wanted}" is not a commit or branch in this repository.`);
    return wanted;
  }
  const near = ["origin/main", "main"]
    .map((ref) => ({ ref, ahead: Number(quiet(["rev-list", "--count", `${ref}..HEAD`], root) ?? NaN) }))
    .filter((c) => Number.isFinite(c.ahead))
    .sort((a, b) => a.ahead - b.ahead)[0];
  if (!near) throw new WorkshopError("This clone has no main branch to compare with. Name one with --base <branch>.");
  return near.ref;
}

/** `check P-NNNNNN`: the Gate's branch checks, run here. Returns { results, passed, ... }. */
export function checkParcel({ id, root, base: wanted = null }) {
  const base = findBase(root, wanted);
  const branch = readBranch({ root, base, head: "HEAD", id });
  if (branch === null) throw new WorkshopError(`There is no parcel ${id} on ${base}. Parcels are the files in parcels/.`);
  const { parcel, headParcel, changedFiles, numstat, commits, logAt, readingSize } = branch;
  if (commits.length === 0) {
    throw new WorkshopError(`This branch has no commits of its own yet (compared with ${base}). Start with "node play start ${id}", or by hand with "node tools/workshop.mjs log ${id}", and commit the plan.`);
  }

  const results = checkWorklog({ parcel, commits, logAt, changedFiles, readingSize });

  const unsigned = checkSignoff({ commits, main: base });
  results.push(unsigned.length ? fail("Every commit is signed off", unsigned.join("\n")) : pass("Every commit is signed off"));

  const scope = checkScope({ parcel, changedFiles });
  results.push(scope.length ? fail("Every change is inside the parcel", scope.join("\n")) : pass("Every change is inside the parcel"));

  if (changedFiles.some((f) => f.startsWith(GUARDS_DIR))) {
    const guards = guardErrors({ commit: "HEAD", changedFiles, root });
    results.push(guards.length ? fail("The guard only computes an answer", guards.join("\n")) : pass("The guard only computes an answer"));
  }

  const size = checkSize({ parcel, numstat });
  results.push(size.length ? fail(`The change fits the parcel's size (${parcel.size})`, size.join("\n")) : pass(`The change fits the parcel's size (${parcel.size})`));

  const builder = typeof headParcel?.builder === "string" ? headParcel.builder : "your GitHub handle";
  const edit = checkParcelEdit({ base: parcel, head: headParcel, author: builder });
  results.push(edit.length
    ? fail("The parcel file is marked as done", `${edit.join("\n")}\nThis is the last step: in parcels/${id}.yaml set "state: merged" and "builder:" to your GitHub handle, and change nothing else in it.`)
    : pass("The parcel file is marked as done", `builder: ${builder}`));

  const dirty = (quiet(["status", "--porcelain"], root) ?? "").split("\n").filter(Boolean).length;
  return { id, parcel, base, commits, results, dirty, passed: results.every((r) => r.ok) };
}

/** `node play check` runs the accept commands itself, so it asks for no `next` line. */
export function reportParcel(outcome, log, { next = true } = {}) {
  const { id, parcel, base, commits, results, dirty, passed } = outcome;
  log(`${id}: ${parcel.title}`);
  log(`Compared with ${base}: ${commits.length} ${commits.length === 1 ? "commit" : "commits"} on this branch.\n`);
  for (const r of results) {
    log(`  ${r.ok ? "pass" : "FAIL"}  ${r.title}`);
    if (r.detail) for (const line of r.detail.split("\n")) log(`        ${line}`);
  }
  log("");
  if (dirty) log(`Note: ${dirty} ${dirty === 1 ? "file has" : "files have"} changes that are not committed. This check reads commits only.\n`);
  if (passed && !next) {
    log("Passed. Now the brick's commands, before the work and after it:\n");
  } else if (passed) {
    log("Passed. The Gate will run these same checks. It also runs the parcel's accept commands, before the work and after it. See that for yourself before you push:");
    log(`  node tools/workshop.mjs tests ${id}`);
    log(`Then open the pull request with the title "${id}: ${parcel.title}".`);
  } else {
    const failed = results.filter((r) => !r.ok).length;
    log(`${failed} of ${results.length} checks did not pass. A branch part-way through fails some of these: read each one as "what is left".`);
  }
}

/** `context P-NNNNNN`: what the parcel hands an agent to read, and how big it is. */
export function showContext({ id, root, log }) {
  const parcel = readParcel(root, id);
  // Sizes come from what is committed, so build output and installed packages never count.
  const { groups, total, budget } = readingList(parcel, (path) => sizeAt("HEAD", path, root));
  const width = Math.max(...groups.flatMap((g) => g.items.map((i) => i.path.length)), 20) + 2;
  const n = (v) => v.toLocaleString("en").padStart(7);
  log(`${id}: ${parcel.title}`);
  log("What this parcel hands your agent to read, with a rough size in tokens (four bytes each).\n");
  for (const g of groups) {
    log(`  ${g.label}`);
    for (const i of g.items) log(`    ${`\`${i.path}\``.padEnd(width + 2)} ${i.isNew ? "    new" : n(i.tokens)}`);
  }
  log(`\n  ${"Total".padEnd(width + 4)} ${n(total)}  of ${budget.toLocaleString("en")} for a size ${parcel.size} parcel\n`);
  if (total > budget) {
    log("This is over the budget before you add anything. Hand over less: name the files that matter instead of a folder, and leave out what the plan does not need.");
  } else {
    log(`This fits, with about ${(budget - total).toLocaleString("en")} tokens to spare. Everything else the agent reads comes out of that.`);
  }
  log("Copy the entries you hand over into the work log under Context > Read, as they are printed here. Write what you leave out, and why, under Kept out.");
  log("Reading is the cheap part. A session also fills with tool output and dead ends: when the agent starts repeating itself or forgetting the plan, write down where things stand, start a fresh session, and hand it the log.");
  return 0;
}

/** `tests P-NNNNNN`: the accept commands, failing before the work and passing at the last commit. */
export function runTests(args) {
  try {
    return runAcceptOnBranch(args);
  } catch (err) {
    // A program that is missing is the player's machine, not a fault here: say so, no stack trace.
    if (err instanceof CannotRunError) throw new WorkshopError(err.message);
    throw err;
  }
}

function runAcceptOnBranch({ id, root, base: wanted = null, log }) {
  const base = findBase(root, wanted);
  const branch = readBranch({ root, base, head: "HEAD", id });
  if (branch === null) throw new WorkshopError(`There is no parcel ${id} on ${base}. Parcels are the files in parcels/.`);
  const { parcel, commits } = branch;
  if (commits.length === 0) throw new WorkshopError(`This branch has no commits of its own yet (compared with ${base}). Start with "node play start ${id}", or by hand with "node tools/workshop.mjs log ${id}", and commit the plan.`);
  // Said before anything runs: a program that is not installed is not a failing command.
  requirePrograms(parcel.accept);
  log(`${id}: ${parcel.title}`);
  log("Running the parcel's accept commands on your commits, in a throwaway copy. Your working files are not touched. This can take a few minutes.\n");

  log("Before the work: the commands must fail.");
  const red = checkRed({ parcel, commits, root });
  for (const line of red.lines) log(`  ${line}`);
  log(`  ${red.ok ? "pass" : "FAIL"}  The accept commands failed before the work was done\n`);

  const head = commits.at(-1);
  log(`At your last commit (${head.sha.slice(0, 9)}${head.subject ? `, "${head.subject}"` : ""}): the commands must pass.`);
  const broken = failingAcceptAt(head.sha, parcel.accept, root, { say: (line) => log(`  ${line}`) });
  if (broken) {
    const tail = broken.output.trim().split("\n").slice(-15);
    for (const line of tail) log(`      ${line}`);
  }
  log(`  ${broken ? "FAIL" : "pass"}  The accept commands pass at the last commit\n`);

  const dirty = (quiet(["status", "--porcelain"], root) ?? "").split("\n").filter(Boolean).length;
  if (dirty) log(`Note: ${dirty} ${dirty === 1 ? "file has" : "files have"} changes that are not committed. This ran on commits only.\n`);
  const passed = red.ok && !broken;
  log(passed ? "Passed. Red before the work, green after it." : "Not there yet. A branch part-way through fails the second line: that is what is left.");
  return passed ? 0 : 1;
}
