#!/usr/bin/env node
// The Gate, part 2: checks on one pull request.
//
//   node tools/gate.mjs pr       sign-off, scope, guard, parcel edit, size, ring and work log checks
//   node tools/gate.mjs accept   run the parcel's accept commands
//   node tools/gate.mjs red      show that the accept commands failed before the work was done
//
// Environment: PR_TITLE, PR_AUTHOR, BASE_SHA (the tip of the branch the pull request targets)
// and, for `pr` and `red`, HEAD_SHA (the pull request's head commit; defaults to HEAD).
//
// Everything that decides pass or fail is read from the BASE commit, never from the pull
// request itself: a pull request cannot change its own rules. The `pr` checks read the pull
// request purely as data through git and never execute anything from it, so CI can run them
// from the base branch's copy of this file.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { REPO_ROOT, SIZES, RING_THRESHOLDS } from "./lib/repo.mjs";
import { isSafeAcceptCommand } from "./validate-parcels.mjs";
import { checkGuards } from "./lib/guard-code.mjs";
import { checkWorklog, firstWorkCommit, testsFirst, worklogPath } from "./lib/worklog.mjs";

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
  const log = worklogPath(parcel.id);
  return changedFiles
    .filter((f) => f !== own && f !== log && !inScope(f, parcel.touches))
    .map((f) => `${f} is outside this parcel. It may only change: ${[...parcel.touches, own, log].join(", ")}`);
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
  const log = worklogPath(parcel.id);
  const added = numstat
    .filter(({ file }) => file !== own && file !== log && !SIZE_EXEMPT.some((re) => re.test(file)))
    .reduce((n, { added }) => n + added, 0);
  const limit = SIZES[parcel.size];
  return added > limit
    ? [`${added} lines added, but a size ${parcel.size} parcel allows ${limit}. Do less, or ask for the parcel to be split.`]
    : [];
}

/**
 * What a parcel waits for. `after` lists other parcels, which must be merged, and decision
 * records, which must be accepted. `read(path)` returns a file's text on the base branch, or null.
 */
export function checkAfter({ parcel, read }) {
  const errors = [];
  for (const item of parcel.after ?? []) {
    if (/^P-\d{6}$/.test(item)) {
      const text = read(`parcels/${item}.yaml`);
      const state = text === null ? null : parse(text)?.state;
      if (state !== "merged") errors.push(`${parcel.id} waits for ${item}, which is ${state === null ? "not there" : `still ${state}`}. It can be done once ${item} is merged.`);
    } else {
      const text = read(item);
      const status = text === null ? null : /^- Status: (.*\S)\s*$/m.exec(text)?.[1] ?? "without a status";
      if (text === null) errors.push(`${parcel.id} waits for a decision that is not written yet: ${item}. It can be done once that record is accepted.`);
      else if (!/^Accepted\b/.test(status)) errors.push(`${parcel.id} waits for the decision in ${item}, which is ${status}. It can be done once that record is accepted.`);
    }
  }
  return errors;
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

/** Every `Signed-off-by: Name <email>` line of a commit message, as lower-case emails. */
export function signoffsIn(message) {
  return [...String(message ?? "").matchAll(/^Signed-off-by:[ \t]*\S.*<([^<>\s]+)>[ \t]*$/gim)].map((m) => m[1].toLowerCase());
}

/**
 * ADR 0005: every commit carries a sign-off from the person who made it. Each commit needs a
 * `Signed-off-by:` line whose email is the commit's author or committer. `main` is the name
 * of the base branch as the reader would type it.
 */
export function checkSignoff({ commits, main = "main" }) {
  const name = (c) => `  ${c.sha.slice(0, 9)}${c.subject ? ` "${c.subject}"` : ""}`;
  const missing = [];
  const other = [];
  for (const c of commits) {
    const signed = c.signoffs ?? [];
    const who = [c.author, c.committer].filter(Boolean).map((e) => e.toLowerCase());
    if (signed.length === 0) missing.push(name(c));
    else if (!signed.some((e) => who.includes(e))) other.push(`${name(c)}: signed off by ${signed.join(", ")}, made by ${[...new Set(who)].join(" and ")}`);
  }
  if (missing.length + other.length === 0) return [];
  const lines = [];
  if (missing.length) lines.push(`${missing.length === 1 ? "This commit is" : `${missing.length} commits are`} not signed off:`, ...missing);
  if (other.length) lines.push(`${other.length === 1 ? "This commit is" : `${other.length} commits are`} signed off by someone other than the person who made ${other.length === 1 ? "it" : "them"}:`, ...other);
  lines.push(
    'Every commit needs a "Signed-off-by:" line from the person who made it: git commit -s. It certifies the Developer Certificate of Origin (https://developercertificate.org): you wrote the change or have the right to submit it.',
    `To sign every commit of this branch, in the same order: git rebase --signoff ${main}`,
    "Then push the branch again with: git push --force-with-lease",
  );
  return [lines.join("\n")];
}

/** An accept command cannot be started on this machine. That is not the same as a command that failed. */
export class CannotRunError extends Error {}

const INSTALL = {
  cargo: "Install Rust from https://rustup.rs, open a new terminal, and run this again.",
  node: "Install Node 20 or newer from https://nodejs.org, open a new terminal, and run this again.",
  npm: "It comes with Node: install Node 20 or newer from https://nodejs.org, open a new terminal, and run this again.",
};

/** True when a program can be started here at all. */
export const canStart = (program) => spawnSync(program, ["--version"], { stdio: "ignore" }).error?.code !== "ENOENT";

/**
 * Refuse, in plain words, when a program an accept command needs is not installed. Checked
 * before anything runs: a missing program must never be read as a failing command.
 */
export function requirePrograms(accept, { probe = canStart } = {}) {
  for (const cmd of accept) {
    const program = cmd.trim().split(/\s+/)[0];
    if (!probe(program)) {
      throw new CannotRunError(`"${program}" is not installed here, or is not on your PATH, so the accept command "${cmd}" cannot run. ${INSTALL[program] ?? "Install it, open a new terminal, and run this again."}`);
    }
  }
}

// --- git plumbing ---------------------------------------------------------------------------

export function git(args, root, { quiet = false } = {}) {
  // `quiet` is for questions where "no" is an ordinary answer, so git's complaint is not printed.
  const stdio = quiet ? ["ignore", "pipe", "ignore"] : undefined;
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio });
}

/** The contents of a file at a commit, or null if it does not exist there. */
export function showAtBase(commit, path, root) {
  try {
    return git(["show", `${commit}:${path}`], root, { quiet: true });
  } catch {
    return null;
  }
}

/** What the changed guards do that a guard may not do, read at one commit (lib/guard-code.mjs). */
export function guardErrors({ commit, changedFiles, root }) {
  return checkGuards({
    changedFiles,
    read(path) {
      // "100644 blob <hash>\t<path>". A link would point at code that is not read here.
      const mode = git(["ls-tree", commit, "--", path], root).split(" ")[0];
      if (mode && mode !== "100644") return { odd: true };
      return showAtBase(commit, path, root);
    },
  });
}

export function readMaintainers(base, root) {
  return (showAtBase(base, "MAINTAINERS", root) ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

export function countMergedBy(author, base, root) {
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

/**
 * The pull request's own commits, oldest first, each with the files it changed, who made it
 * and who signed it off. Merges are left out.
 */
export function branchCommits(base, head, root) {
  return git(["rev-list", "--reverse", "--no-merges", `${base}..${head}`], root).split("\n").filter(Boolean).map((sha) => {
    const [subject, author, committer, message] = git(["log", "-1", "--format=%s%x00%ae%x00%ce%x00%B", sha], root).split("\0");
    return {
      sha,
      subject: subject.trim(),
      author,
      committer,
      signoffs: signoffsIn(message),
      files: git(["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha], root).split("\n").filter(Boolean),
    };
  });
}

/** Bytes of a file, or of every file under a folder, at a commit. Null when the commit has no such path. */
export function sizeAt(rev, path, root) {
  try {
    const rows = git(["ls-tree", "-r", "-l", rev, "--", path.replace(/\/+$/, "") || "."], root, { quiet: true }).split("\n").filter(Boolean);
    return rows.length ? rows.reduce((sum, row) => sum + (Number(row.split(/\s+/)[3]) || 0), 0) : null;
  } catch {
    return null;
  }
}

/**
 * Everything the checks need to know about one parcel's branch, read through git and nothing
 * else. Returns null when the parcel does not exist on the base. The player's local check
 * uses this too, so it gives the same verdicts as CI.
 */
export function readBranch({ root, base, head, id }) {
  const own = `parcels/${id}.yaml`;
  const baseText = showAtBase(base, own, root);
  if (baseText === null) return null;
  const headText = showAtBase(head, own, root);
  return {
    parcel: parse(baseText),
    headParcel: headText === null ? null : parse(headText),
    changedFiles: git(["diff", "--name-only", `${base}...${head}`], root).split("\n").filter(Boolean),
    numstat: git(["diff", "--numstat", `${base}...${head}`], root).split("\n").filter(Boolean).map((line) => {
      const [added, , file] = line.split("\t");
      return { file, added: Number(added) || 0 };
    }),
    commits: branchCommits(base, head, root),
    logAt: (sha) => showAtBase(sha, worklogPath(id), root),
    // What the agent could read before the work: the base's copy. A file this branch adds counts as nothing.
    readingSize: (path) => sizeAt(base, path, root) ?? (sizeAt(head, path, root) === null ? null : 0),
  };
}

function loadContext(root, env) {
  const title = env.PR_TITLE ?? "";
  const author = env.PR_AUTHOR ?? "";
  const base = env.BASE_SHA ?? "";
  if (!author || !base) throw new Error("PR_AUTHOR and BASE_SHA must be set");
  if (!/^[A-Za-z0-9-]+$/.test(author)) throw new Error("PR_AUTHOR is not a GitHub handle");
  const head = env.HEAD_SHA || "HEAD";
  return { title, author, base, head, id: parcelIdFromTitle(title), maintainers: readMaintainers(base, root) };
}

export function runPr(root = REPO_ROOT, env = process.env) {
  const { author, base, head: headSha, id, maintainers } = loadContext(root, env);
  const changedFiles = git(["diff", "--name-only", `${base}...${headSha}`], root).split("\n").filter(Boolean);
  const isMaintainer = maintainers.some((m) => sameHandle(m, author));
  // The sign-off is asked of every pull request, a parcel or not, a maintainer's or not.
  const unsigned = checkSignoff({ commits: branchCommits(base, headSha, root) });
  // So is this: merged guards run on players' own machines. The code is read here, never run.
  const guards = guardErrors({ commit: headSha, changedFiles, root });

  if (!id) {
    const touchedParcels = changedFiles.filter((f) => f.startsWith("parcels/") && showAtBase(base, f, root) !== null);
    if (touchedParcels.length > 0 && !isMaintainer) {
      return fail([
        `This pull request changes ${touchedParcels.join(", ")} but its title does not start with a parcel id.`,
        "Title it like: P-000042: Persist the audit log to a file",
      ]);
    }
    if (unsigned.length + guards.length > 0) return fail([...unsigned, ...guards]);
    console.log("Not a parcel pull request. It needs a maintainer and will not light a brick.");
    return 0;
  }

  const branch = readBranch({ root, base, head: headSha, id });
  if (branch === null) return fail([`${id} does not exist on the base branch. You cannot invent your own brick.`]);
  const { parcel, headParcel, numstat, commits, logAt, readingSize } = branch;

  const errors = [
    ...unsigned,
    ...checkScope({ parcel, changedFiles }),
    ...guards,
    ...checkParcelEdit({ base: parcel, head: headParcel, author }),
    ...checkSize({ parcel, numstat }),
    ...checkRing({ parcel, author, mergedByAuthor: countMergedBy(author, base, root), maintainers }),
    ...checkAfter({ parcel, read: (path) => showAtBase(base, path, root) }),
    ...checkWorklog({ parcel, commits, logAt, changedFiles, readingSize }).filter((r) => !r.ok).map((r) => `Work log. ${r.title}:\n${r.detail}`),
  ];
  if (errors.length > 0) return fail(errors);
  console.log(`${id}: sign-off, scope, guard, parcel edit, size, ring and work log checks passed.`);
  return 0;
}

function runAccept(root, env = process.env) {
  const { base, id } = loadContext(root, env);
  if (!id) {
    console.log("Not a parcel pull request: no accept commands to run.");
    return 0;
  }
  const baseText = showAtBase(base, `parcels/${id}.yaml`, root);
  if (baseText === null) return fail([`${id} does not exist on the base branch.`]);
  const accept = parse(baseText).accept;
  for (const cmd of accept) if (!isSafeAcceptCommand(cmd)) return fail([`refusing to run accept command: ${cmd}`]);
  requirePrograms(accept);
  for (const cmd of accept) {
    console.log(`\n$ ${cmd}`);
    const [program, ...args] = cmd.trim().split(/\s+/);
    const result = spawnSync(program, args, { cwd: acceptCwd(cmd, root), stdio: "inherit" });
    if (result.status !== 0) return fail([`accept command failed: ${cmd}`]);
  }
  console.log(`\n${id}: all accept commands passed.`);
  return 0;
}

/* ---------------------------------------------------------- red before green */

/**
 * The commits at which the accept commands are expected to fail, in the order to try them.
 * A parcel with tests and code must be red at its tests commit. Any other parcel is red
 * when the commands fail before the work (at the plan commit) or at its first work commit.
 */
export function redCandidates(parcel, commits) {
  const plan = commits[0] ?? null;
  const firstWork = firstWorkCommit(parcel, commits);
  if (testsFirst(parcel)) return firstWork ? [{ ...firstWork, what: "the tests commit" }] : [];
  return [plan && { ...plan, what: "the plan commit, before any work" }, firstWork && firstWork !== plan && { ...firstWork, what: "the first commit of the work" }].filter(Boolean);
}

/**
 * Run the accept commands on a commit, in a throwaway checkout beside the repository.
 * Returns the first command that failed, or null when all of them passed. Throws
 * CannotRunError when a command cannot be started at all, which says nothing about the work.
 */
export function failingAcceptAt(sha, accept, root, { say = () => {}, timeout = 30 * 60_000, probe = canStart } = {}) {
  requirePrograms(accept, { probe });
  const dir = mkdtempSync(join(tmpdir(), "gate-red-"));
  try {
    git(["worktree", "add", "--detach", "--force", dir, sha], root, { quiet: true });
    // The checkout shares what is already built and installed, so that a command fails
    // because of the code at that commit and not because nothing is installed there.
    const modules = join(root, "tools", "node_modules");
    if (existsSync(modules) && existsSync(join(dir, "tools")) && !existsSync(join(dir, "tools", "node_modules"))) {
      symlinkSync(modules, join(dir, "tools", "node_modules"), "junction");
    }
    const env = { ...process.env, CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR ?? join(root, "kernel", "target") };
    delete env.NODE_TEST_CONTEXT;
    for (const cmd of accept) {
      const [program, ...args] = cmd.trim().split(/\s+/);
      const run = spawnSync(program, args, { cwd: acceptCwd(cmd, dir), env, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 });
      if (run.error && run.error.code !== "ETIMEDOUT") throw new CannotRunError(`The accept command "${cmd}" could not be started at ${sha.slice(0, 9)}: ${run.error.message}`);
      say(`  $ ${cmd}  ->  ${run.status === 0 ? "passed" : "failed"}`);
      if (run.status !== 0) return { cmd, output: `${run.stdout ?? ""}${run.stderr ?? ""}` };
    }
    return null;
  } finally {
    try {
      git(["worktree", "remove", "--force", dir], root, { quiet: true });
    } catch { /* the folder is removed below either way */ }
    rmSync(dir, { recursive: true, force: true });
    try {
      git(["worktree", "prune"], root, { quiet: true });
    } catch { /* nothing to prune */ }
  }
}

/**
 * Red before green: the parcel's accept commands must have failed on this branch before
 * they passed. Returns { ok, lines } so that CI and the player's own check print the same.
 */
export function checkRed({ parcel, commits, root, run = failingAcceptAt }) {
  const lines = [];
  const say = (line) => lines.push(line);
  for (const cmd of parcel.accept) if (!isSafeAcceptCommand(cmd)) return { ok: false, lines: [`refusing to run accept command: ${cmd}`] };
  const candidates = redCandidates(parcel, commits);
  if (!candidates.length) {
    return { ok: false, lines: [testsFirst(parcel)
      ? "This parcel has tests and code, and the branch has no tests commit yet. Commit the tests on their own, right after the plan."
      : "This branch has no commits of its own yet."] };
  }
  for (const c of candidates) {
    say(`At ${c.what} (${c.sha.slice(0, 9)}${c.subject ? `, "${c.subject}"` : ""}):`);
    const failed = run(c.sha, parcel.accept, root, { say });
    if (failed) {
      say(`Red: "${failed.cmd}" failed there. The checks can tell this work from no work.`);
      return { ok: true, lines, at: c, failed };
    }
  }
  say(testsFirst(parcel)
    ? "The accept commands already pass at the tests commit, before any code. Tests that pass without the code prove nothing about it. Make them assert what the parcel asks for, and commit them, failing, before the code."
    : "The accept commands pass before the work and at its first commit, so nothing shows they can fail. Commit your tests first, on their own: the commands must fail at that commit and pass at the end.");
  return { ok: false, lines };
}

export function runRed(root = REPO_ROOT, env = process.env) {
  const { base, head, id } = loadContext(root, env);
  if (!id) {
    console.log("Not a parcel pull request. Nothing to show.");
    return 0;
  }
  const branch = readBranch({ root, base, head, id });
  if (branch === null) return fail([`${id} does not exist on the base branch.`]);
  const result = checkRed({ parcel: branch.parcel, commits: branch.commits, root });
  for (const line of result.lines) (result.ok ? console.log : console.error)(result.ok ? line : `error: ${line}`);
  if (result.ok) console.log(`\n${id}: the accept commands failed before the work was done.`);
  return result.ok ? 0 : 1;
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
    if (command === "red") process.exit(runRed(REPO_ROOT));
    console.error("usage: node tools/gate.mjs <pr|accept|red>");
    process.exit(2);
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exit(2);
  }
}
