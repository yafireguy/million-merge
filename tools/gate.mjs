#!/usr/bin/env node
// The Gate, part 2: checks on one pull request.
//
//   node tools/gate.mjs pr       scope, parcel edit, size and ring checks
//   node tools/gate.mjs accept   run the parcel's accept commands
//
// Environment: PR_TITLE, PR_AUTHOR, BASE_SHA (the tip of the branch the pull request targets)
// and, for `pr`, HEAD_SHA (the pull request's head commit; defaults to HEAD).
//
// Everything that decides pass or fail is read from the BASE commit, never from the pull
// request itself: a pull request cannot change its own rules. The `pr` checks read the pull
// request purely as data through git and never execute anything from it, so CI can run them
// from the base branch's copy of this file.

import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { REPO_ROOT, SIZES, RING_THRESHOLDS } from "./lib/repo.mjs";
import { isSafeAcceptCommand } from "./validate-parcels.mjs";

/** Files whose added lines do not count towards a parcel's size. */
const SIZE_EXEMPT = [/(^|\/)Cargo\.lock$/, /(^|\/)package-lock\.json$/];

/** "P-000042: Title" -> "P-000042"; anything else -> null. */
export function parcelIdFromTitle(title) {
  const match = /^(P-\d{6}): \S/.exec(title ?? "");
  return match ? match[1] : null;
}

const sameHandle = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/** A changed file is in scope if it is listed in `touches` or sits under a listed directory. */
export function inScope(file, touches) {
  return touches.some((t) => (t.endsWith("/") ? file.startsWith(t) : file === t));
}

/** @returns {string[]} every changed file outside the parcel's scope */
export function checkScope({ parcel, changedFiles }) {
  const own = `parcels/${parcel.id}.yaml`;
  return changedFiles
    .filter((f) => f !== own && !inScope(f, parcel.touches))
    .map((f) => `${f} is outside this parcel. It may only change: ${[...parcel.touches, own].join(", ")}`);
}

/** The completing pull request may change exactly two fields of its own parcel file. */
export function checkParcelEdit({ base, head, author }) {
  const errors = [];
  if (!head) return ["the parcel file was deleted"];
  if (base.state !== "open") errors.push(`${base.id} is already ${base.state}`);
  const strip = ({ state, builder, ...rest }) => rest;
  if (!isDeepStrictEqual(strip(base), strip(head))) {
    errors.push("only `state` and `builder` may change in the parcel file");
  }
  if (head.state !== "merged") errors.push("set `state: merged` in the parcel file");
  if (!sameHandle(head.builder, author)) {
    errors.push(`\`builder\` must be the pull request author (${author}), found ${JSON.stringify(head.builder)}`);
  }
  return errors;
}

/** @param {{file: string, added: number}[]} numstat */
export function checkSize({ parcel, numstat }) {
  const own = `parcels/${parcel.id}.yaml`;
  const added = numstat
    .filter(({ file }) => file !== own && !SIZE_EXEMPT.some((re) => re.test(file)))
    .reduce((n, { added }) => n + added, 0);
  const limit = SIZES[parcel.size];
  return added > limit
    ? [`${added} lines added, but a size ${parcel.size} parcel allows ${limit}. Do less, or ask for the parcel to be split.`]
    : [];
}

/** Trust rings: the further in, the more merged work you need behind you. */
export function checkRing({ parcel, author, mergedByAuthor, maintainers }) {
  if (maintainers.some((m) => sameHandle(m, author))) return [];
  const need = RING_THRESHOLDS[parcel.ring];
  if (need === Infinity) return [`Ring ${parcel.ring} is open to maintainers only.`];
  return mergedByAuthor >= need
    ? []
    : [`Ring ${parcel.ring} needs ${need} merged parcels; ${author} has ${mergedByAuthor}. Build further out first.`];
}

/** Where an accept command runs: cargo in kernel/, everything else at the repo root. */
export function acceptCwd(cmd, root = REPO_ROOT) {
  return cmd.trim().startsWith("cargo ") ? join(root, "kernel") : root;
}

// --- git plumbing ---------------------------------------------------------------------------

function git(args, root) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** The contents of a file at a commit, or null if it does not exist there. */
function showAtBase(commit, path, root) {
  try {
    return git(["show", `${commit}:${path}`], root);
  } catch {
    return null;
  }
}

function readMaintainers(base, root) {
  return (showAtBase(base, "MAINTAINERS", root) ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

function countMergedBy(author, base, root) {
  let files;
  try {
    files = git(["grep", "-l", "-i", "-E", `^builder: +["']?${author}["']?\\s*$`, base, "--", "parcels/"], root);
  } catch {
    return 0; // git grep exits 1 when nothing matches
  }
  return files.split("\n").filter(Boolean).filter((entry) => {
    const path = entry.slice(entry.indexOf(":") + 1);
    const data = parse(showAtBase(base, path, root) ?? "");
    return data?.state === "merged" && sameHandle(data.builder, author);
  }).length;
}

function loadContext(root) {
  const title = process.env.PR_TITLE ?? "";
  const author = process.env.PR_AUTHOR ?? "";
  const base = process.env.BASE_SHA ?? "";
  if (!author || !base) throw new Error("PR_AUTHOR and BASE_SHA must be set");
  if (!/^[A-Za-z0-9-]+$/.test(author)) throw new Error("PR_AUTHOR is not a GitHub handle");
  const head = process.env.HEAD_SHA || "HEAD";
  return { title, author, base, head, id: parcelIdFromTitle(title), maintainers: readMaintainers(base, root) };
}

function runPr(root) {
  const { author, base, head: headSha, id, maintainers } = loadContext(root);
  const changedFiles = git(["diff", "--name-only", `${base}...${headSha}`], root).split("\n").filter(Boolean);
  const isMaintainer = maintainers.some((m) => sameHandle(m, author));

  if (!id) {
    const touchedParcels = changedFiles.filter((f) => f.startsWith("parcels/") && showAtBase(base, f, root) !== null);
    if (touchedParcels.length > 0 && !isMaintainer) {
      return fail([
        `This pull request changes ${touchedParcels.join(", ")} but its title does not start with a parcel id.`,
        "Title it like: P-000042: Persist the audit log to a file",
      ]);
    }
    console.log("Not a parcel pull request. It needs a maintainer and will not light a brick.");
    return 0;
  }

  const own = `parcels/${id}.yaml`;
  const baseText = showAtBase(base, own, root);
  if (baseText === null) return fail([`${id} does not exist on the base branch. You cannot invent your own brick.`]);
  const parcel = parse(baseText);
  const headText = showAtBase(headSha, own, root);
  const head = headText === null ? null : parse(headText);
  const numstat = git(["diff", "--numstat", `${base}...${headSha}`], root).split("\n").filter(Boolean).map((line) => {
    const [added, , file] = line.split("\t");
    return { file, added: Number(added) || 0 };
  });

  const errors = [
    ...checkScope({ parcel, changedFiles }),
    ...checkParcelEdit({ base: parcel, head, author }),
    ...checkSize({ parcel, numstat }),
    ...checkRing({ parcel, author, mergedByAuthor: countMergedBy(author, base, root), maintainers }),
  ];
  if (errors.length > 0) return fail(errors);
  console.log(`${id}: scope, parcel edit, size and ring checks passed.`);
  return 0;
}

function runAccept(root) {
  const { base, id } = loadContext(root);
  if (!id) {
    console.log("Not a parcel pull request: no accept commands to run.");
    return 0;
  }
  const baseText = showAtBase(base, `parcels/${id}.yaml`, root);
  if (baseText === null) return fail([`${id} does not exist on the base branch.`]);
  for (const cmd of parse(baseText).accept) {
    if (!isSafeAcceptCommand(cmd)) return fail([`refusing to run accept command: ${cmd}`]);
    console.log(`\n$ ${cmd}`);
    const [program, ...args] = cmd.trim().split(/\s+/);
    const result = spawnSync(program, args, { cwd: acceptCwd(cmd, root), stdio: "inherit" });
    if (result.status !== 0) return fail([`accept command failed: ${cmd}`]);
  }
  console.log(`\n${id}: all accept commands passed.`);
  return 0;
}

function fail(errors) {
  for (const e of errors) console.error(`error: ${e}`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  try {
    if (command === "pr") process.exit(runPr(REPO_ROOT));
    if (command === "accept") process.exit(runAccept(REPO_ROOT));
    console.error("usage: node tools/gate.mjs <pr|accept>");
    process.exit(2);
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exit(2);
  }
}
