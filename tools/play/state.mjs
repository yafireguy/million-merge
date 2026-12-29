// Where the player is, read from git and the work log. Nothing is stored anywhere else, so
// it cannot disagree with the repository: not after a break, not after switching agents.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { git, readBranch } from "../gate.mjs";
import { LEVELS, MOVES, loadParcels } from "../lib/repo.mjs";
import { HANDOFF_WORDS, briefProblems, isTestPath, needsHandoff, subsections, testsFirst, worklogPath } from "../lib/worklog.mjs";
import { section, sections, written } from "../workshop/lib.mjs";
import { guardOf, yourMoves } from "./log.mjs";

export const BRANCH = /^brick\/(P-\d{6})$/;
/** Calls a player makes up and tries before the held-back cases are shown. */
export const TRIES = 3;

export const quiet = (args, root) => {
  try {
    return git(args, root, { quiet: true }).trim();
  } catch {
    return null;
  }
};

/** The branch a brick is merged into, as this clone knows it. */
export function baseOf(root) {
  return ["origin/main", "main"].find((ref) => quiet(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], root)) ?? null;
}

export const parcelAt = (ref, id, root) => {
  const text = quiet(["show", `${ref}:parcels/${id}.yaml`], root);
  return text === null ? null : parse(text);
};

/** Bricks finished here: marked as done at the tip of their branch, or merged under this handle. */
export function finished(root) {
  const handle = quiet(["config", "play.handle"], root);
  const done = new Map();
  const branches = (quiet(["for-each-ref", "--format=%(refname:short)", "refs/heads/brick/"], root) ?? "").split("\n");
  for (const name of branches) {
    const id = BRANCH.exec(name)?.[1];
    const parcel = id && parcelAt(name, id, root);
    if (parcel?.state === "merged") done.set(id, parcel);
  }
  for (const { data } of loadParcels(root)) {
    const mine = handle && typeof data.builder === "string" && data.builder.toLowerCase() === handle.toLowerCase();
    if (data.state === "merged" && mine) done.set(data.id, data);
  }
  return done;
}

/** The level after the highest one finished. Skipping ahead counts: finish level 4 first and 5 is next. */
export function levelOf(done) {
  const highest = Math.max(0, ...[...done.values()].map((p) => p.level ?? 0));
  return Math.min(LEVELS.length, highest + 1);
}

/** Finished the last level? From then on the game hands out the core (ADR 0028). */
export const isThrough = (done) => [...done.values()].some((p) => p.level === LEVELS.length);

export const changes = (root) => (quiet(["status", "--porcelain", "--untracked-files=all"], root) ?? "")
  .split("\n").filter(Boolean).map((l) => l.replace(/^.{1,2}\s+/, "").replace(/^.* -> /, "").replace(/^"|"$/g, ""));

/** Has the tip of this branch been sent? A copy on a server ends in the same name, whoever's name is in front of it. */
export const isSent = (root, branch, tip = "HEAD") => (quiet(["for-each-ref", "--format=%(refname)", `--contains=${tip}`, "refs/remotes/"], root) ?? "")
  .split("\n").some((r) => r.endsWith(`/${branch}`));

/** Which moves are made on a branch, from its commits and its work log. The same for your brick and a teammate's. */
export function progressOf({ parcel, headParcel, commits, logAt }, log, pushed) {
  const id = parcel.id;
  const yours = yourMoves(parcel);
  const own = new Set([worklogPath(id), `parcels/${id}.yaml`]);
  const work = commits.map((c) => ({ ...c, files: c.files.filter((f) => !own.has(f)) })).filter((c) => c.files.length);
  const tests = work.filter((c) => c.files.some(isTestPath));
  const code = work.filter((c) => parcel.touches.every(isTestPath) || c.files.some((f) => !isTestPath(f)));

  // A long brick is built in two sessions, with a handoff committed between them.
  const handoffIn = (text) => (written(subsections(section(sections(text), "Context")).get("handoff") ?? "").match(/\S+/g) ?? []).length >= HANDOFF_WORDS;
  const handedOver = needsHandoff(parcel) ? commits.findIndex((c) => handoffIn(logAt(c.sha) ?? "")) : -1;
  const built = needsHandoff(parcel)
    ? handedOver >= 0 && code.some((c) => commits.findIndex((o) => o.sha === c.sha) > handedOver)
    : code.length > 0;
  const done = {
    Brief: !yours.includes("Brief") || commits.length > 0 || briefProblems(log ?? "").length === 0,
    Plan: commits.length > 0,
    Test: !testsFirst(parcel) || tests.length > 0,
    Build: built,
    Check: headParcel?.state === "merged",
    Ship: pushed && headParcel?.state === "merged",
  };
  return {
    yours, done, move: MOVES.find((m) => !done[m]) ?? null,
    handoff: needsHandoff(parcel) ? { written: handoffIn(log ?? ""), committed: handedOver >= 0 } : null,
  };
}

/** Everything the game needs to know about where the player is. */
export function readState(root) {
  const base = baseOf(root);
  const branch = quiet(["rev-parse", "--abbrev-ref", "HEAD"], root);
  const id = BRANCH.exec(branch ?? "")?.[1] ?? null;
  const done = finished(root);
  const state = { root, base, branch, id, done, level: levelOf(done), through: isThrough(done), dirty: changes(root) };
  if (!id || !base) return state;

  const tree = readBranch({ root, base, head: "HEAD", id });
  if (!tree) return { ...state, id: null };
  const { parcel, headParcel, commits } = tree;
  const file = join(root, worklogPath(id));
  const log = existsSync(file) ? readFileSync(file, "utf8") : null;
  const tried = (written(section(sections(log ?? ""), "Tried")).match(/^- /gm) ?? []).length;
  const pushed = isSent(root, branch);
  const { yours, done: made, move, handoff } = progressOf(tree, log, pushed);
  return {
    ...state, parcel, headParcel, commits, log, logFile: file, logPath: worklogPath(id), yours, tried, pushed,
    guard: guardOf(parcel), move, handoff,
    moves: MOVES.map((name) => ({ name, yours: yours.includes(name), done: made[name], here: name === move })),
  };
}
