// Shared plumbing for the Workshop: where drills live, how a work folder is made, and the
// small helpers every drill's checker uses (git history, running Node with a time limit,
// reading the sections of a Markdown file).
//
// Nothing here needs `npm install`. The Workshop runs on Node and git alone.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, parse, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export class WorkshopError extends Error {}

/** Absolute path of the repository root (the directory that contains tools/). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const WORKSHOP_ROOT = join(REPO_ROOT, "workshop");
export const PROJECT_DIR = join(WORKSHOP_ROOT, "project");
export const DRILLS_DIR = join(WORKSHOP_ROOT, "drills");

/** The tag `start` puts on the first commit of a work folder. Checkers measure from it. */
export const START_TAG = "workshop-start";

/** The name of the folder that holds the work folders, beside the repository. */
const HOME_NAME = "million-merge-workshop";

/** Where `start` records the drill a work folder was made for: the folder's own git settings. */
const DRILL_KEY = "workshop.drill";

/** Files that Claude Code and Codex read from every folder above the one they work in. */
const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"];

/** Commits the Workshop makes itself must not depend on the player's git identity or signing setup. */
const GIT_AS_WORKSHOP = ["-c", "user.name=Workshop", "-c", "user.email=workshop@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"];

const SKIP = new Set([".git", "node_modules"]);

/**
 * Where work folders go. Outside the repository on purpose: coding tools load instruction
 * files from parent folders, and a drill must not inherit this repository's AGENTS.md.
 */
export function workshopHome(env = process.env) {
  return resolve(env.WORKSHOP_HOME || join(REPO_ROOT, "..", HOME_NAME));
}

/* ------------------------------------------------------------------ processes */

/** Run a program with no shell and a time limit. Never throws for a failing program. */
export function run(cmd, args, { cwd, timeout = 60_000, env = {} } = {}) {
  const childEnv = { ...process.env, ...env };
  // A test runner started from inside a test would otherwise report to its parent instead of to us.
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout, env: childEnv, maxBuffer: 32 * 1024 * 1024 });
  const timedOut = r.error?.code === "ETIMEDOUT";
  if (r.error?.code === "ENOENT" && cmd === "git") throw new WorkshopError("git is not installed, or your terminal cannot find it. Install it from https://git-scm.com/install/ and open a new terminal.");
  if (r.error && !timedOut) throw new WorkshopError(`cannot run ${cmd}: ${r.error.message}`);
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? "", err: r.stderr ?? "", timedOut, signal: r.signal ?? null };
}

export const node = (cwd, args, opts = {}) => run(process.execPath, args, { cwd, ...opts });

/** Run the tests of a folder with Node's own runner. `tests` is how many tests ran. */
export function nodeTest(cwd, files = [], opts = {}) {
  const r = node(cwd, ["--test", "--test-reporter=tap", ...files], opts);
  const num = (label) => Number(new RegExp(`^# ${label} (\\d+)`, "m").exec(r.out)?.[1] ?? 0);
  // A test file with no tests in it is reported as one passing test that carries the file's
  // own name. That is not a test, so it is not counted as one.
  const hollow = [...r.out.matchAll(/^ok \d+ - (.+)$/gm)].filter((m) => statSync(resolve(cwd, m[1]), { throwIfNoEntry: false })?.isFile()).length;
  return { ...r, tests: Math.max(0, num("tests") - hollow), failed: num("fail") };
}

export function git(cwd, ...args) {
  return run("git", args, { cwd });
}

/** Git as the Workshop itself: for commits a drill's own setup or a test makes. Throws when git fails. */
export const gitAs = (cwd, ...args) => gitOrThrow(cwd, ...GIT_AS_WORKSHOP, ...args);

function gitOrThrow(cwd, ...args) {
  const r = git(cwd, ...args);
  if (!r.ok) throw new WorkshopError(`git ${args.filter((a) => !a.startsWith("user.") && a !== "-c").join(" ")} failed: ${(r.err || r.out).trim()}`);
  return r.out;
}

/* ------------------------------------------------------------------ drills */

/** Every drill, in order. A drill is a folder under workshop/drills/ with a drill.mjs. */
export async function loadDrills() {
  const drills = [];
  for (const name of readdirSync(DRILLS_DIR).sort()) {
    const file = join(DRILLS_DIR, name, "drill.mjs");
    if (!existsSync(file)) continue;
    const drill = (await import(pathToFileURL(file).href)).default;
    drills.push({ ...drill, dir: join(DRILLS_DIR, name) });
  }
  return drills;
}

export async function findDrill(id) {
  const wanted = String(id ?? "").replace(/^0+(?=\d)/, "");
  const drill = (await loadDrills()).find((d) => d.id.replace(/^0+(?=\d)/, "") === wanted || d.slug === id);
  if (!drill) throw new WorkshopError(`there is no drill "${id}". Run "node play drill" to list them.`);
  return drill;
}

export const briefing = (drill) => readFileSync(join(drill.dir, "briefing.md"), "utf8");

/** The notes a drill has for each tool in `tools` (course.mjs), in that order. Tools with no notes yet are left out. */
export const toolNotes = (drill, tools) => tools
  .map((tool) => ({ ...tool, path: join(drill.dir, tool.file) }))
  .filter((note) => existsSync(note.path))
  .map((note) => ({ ...note, text: readFileSync(note.path, "utf8") }));
export const defaultWork = (drill, env = process.env) => join(workshopHome(env), drill.id);

/* ------------------------------------------------------------------ work folders */

const copyInto = (from, to) => cpSync(from, to, { recursive: true, filter: (src) => !SKIP.has(basename(src)) });

/** True when the folder is one `start` made: a git repository that carries the start tag. */
export function isWorkFolder(dir) {
  return existsSync(join(dir, ".git")) && git(dir, "rev-parse", "-q", "--verify", `refs/tags/${START_TAG}`).ok;
}

/**
 * Make a fresh work folder for a drill: the practice project, the drill's own files on top,
 * committed once and tagged. Refuses to replace a folder it did not make.
 *
 * Two things a drill may ask for:
 * - `history: { before, change }` commits the practice project alone first, under the subject
 *   `before`, and then the drill's files under the subject `change`. The player can then read
 *   the drill's files as a diff: `git show`. For drills about a change somebody else made.
 * - `prepare(work)` runs after the files are copied and before the commit. For files that are
 *   better made than stored, such as a large log. It must write inside `work` only, and the
 *   same bytes every time.
 * - A folder `attempts/` beside `start/` holds first attempts: work that was done badly, for
 *   the player to look at before they do it well. Each folder in it becomes a branch of that
 *   name, one commit on top of the start. The work folder is left on `main`.
 */
export function startDrill(drill, work, { force = false } = {}) {
  if (existsSync(work) && readdirSync(work).length > 0) {
    if (!force) throw new WorkshopError(`${work} already exists: you have started this drill before.\nTo go on, open that folder in your coding tool. The briefing again: node play drill brief ${drill.id}\nTo throw that folder away and start fresh: node play drill ${drill.id} --force`);
    if (!isWorkFolder(work)) throw new WorkshopError(`${work} was not made by the Workshop, so it will not be deleted. Remove it yourself or pick another folder with --dir.`);
    rmSync(work, { recursive: true, force: true });
  }
  mkdirSync(work, { recursive: true });
  copyInto(PROJECT_DIR, work);
  gitOrThrow(work, "init", "-q", "-b", "main");
  if (drill.history) {
    gitOrThrow(work, "add", "-A");
    gitOrThrow(work, ...GIT_AS_WORKSHOP, "commit", "-q", "--no-verify", "-m", drill.history.before);
  }
  const overlay = join(drill.dir, "start");
  if (existsSync(overlay)) copyInto(overlay, work);
  if (typeof drill.prepare === "function") drill.prepare(work);
  gitOrThrow(work, "add", "-A");
  gitOrThrow(work, ...GIT_AS_WORKSHOP, "commit", "-q", "--no-verify", "-m", drill.history?.change ?? `Start of drill ${drill.id}: ${drill.title}`);
  gitOrThrow(work, ...GIT_AS_WORKSHOP, "tag", START_TAG);
  for (const branch of attemptsOf(drill)) {
    gitOrThrow(work, "checkout", "-q", "-b", branch, START_TAG);
    copyInto(join(drill.dir, ATTEMPTS, branch), work);
    gitOrThrow(work, "add", "-A");
    gitOrThrow(work, ...GIT_AS_WORKSHOP, "commit", "-q", "--no-verify", "-m", drill.attempts?.[branch] ?? "A first attempt");
    gitOrThrow(work, ...GIT_AS_WORKSHOP, "tag", attemptTag(branch));
  }
  gitOrThrow(work, "checkout", "-q", "main");
  // Which drill this folder is for, kept in the folder's own git settings and out of its files.
  gitOrThrow(work, "config", DRILL_KEY, drill.id);
  return work;
}

/** The folder of a drill that holds its first attempts, one folder for each branch. */
const ATTEMPTS = "attempts";

/** The branches `start` makes for a drill's first attempts, in name order. Most drills have none. */
export function attemptsOf(drill) {
  const dir = join(drill.dir, ATTEMPTS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory()).sort();
}

/** Where a first attempt's files are, in the course itself. A check reads them from here, not from the work folder. */
export const attemptDir = (drill, branch) => join(drill.dir, ATTEMPTS, branch);

/** The tag that marks a first attempt, so that it can be recognised after the player has committed on its branch. */
const attemptTag = (branch) => `workshop-${branch}`;

/**
 * A first attempt is there to be looked at. The work is done on `main`. When the commit the
 * work folder is on holds a first attempt, a check would measure that attempt as the player's
 * own work. This says so, and how to get back. Null when all is well.
 */
export function attemptUnderfoot(drill, work) {
  const inside = attemptsOf(drill).filter((branch) => git(work, "merge-base", "--is-ancestor", attemptTag(branch), "HEAD").ok);
  if (inside.length === 0) return null;
  const on = git(work, "rev-parse", "--abbrev-ref", "HEAD").out.trim();
  const names = inside.map((branch) => `"${branch}"`).join(" and ");
  const untouched = inside.length === 1 && on === inside[0] && git(work, "rev-parse", "HEAD").out === git(work, "rev-parse", `${attemptTag(inside[0])}^{commit}`).out;
  const again = `node play drill ${drill.id} --force`;
  // Git will not change branch in the middle of a merge that stopped, so that merge is given up first.
  const merging = git(work, "rev-parse", "-q", "--verify", "MERGE_HEAD").ok;
  const back = `${merging ? "    git merge --abort\n" : ""}    git switch main`;
  if (untouched) return `The work folder is on the branch ${names}. That is the first attempt, which is there to be looked at. Your own work goes on "main". Go back with:\n${back}${merging ? "" : "\nChanges you have not committed come with you."}`;
  if (on === "main") {
    // The last commit of "main" from before a first attempt came in. Going back to it keeps what was done until then.
    const holds = (sha) => attemptsOf(drill).some((branch) => git(work, "merge-base", "--is-ancestor", attemptTag(branch), sha).ok);
    const before = git(work, "rev-list", "--first-parent", "HEAD").out.trim().split("\n").find((sha) => sha && !holds(sha));
    const short = before && git(work, "rev-parse", "--short", before).out.trim();
    const undo = before
      ? ` The last commit of "main" from before it came in is ${short}, "${git(work, "log", "-1", "--format=%s", before).out.trim()}". To go back to it:\n    git reset --hard ${short}\nThat takes every later commit off "main", and throws away changes that are not committed. A branch of your own keeps its commits. If it holds the first attempt too, make it again from "main" before you merge it.\nOr start`
      : " Start";
    return `"main" now holds the first attempt (the branch ${names}), so the check would measure that work as yours. A first attempt is looked at, never merged into "main".${undo} the drill again with "${again}": that throws away the work folder and makes a fresh one.`;
  }
  const where = on === "HEAD" ? "The work folder is not on a branch. It is on a commit that holds" : `The work folder is on "${on}", and that branch holds`;
  return `${where} the first attempt (${names}). The check would measure that work as yours. Your own work goes on "main", or on a branch that starts from it. Go back with:\n${back}\nCommits you made here do not come with you.`;
}

/**
 * The first attempts a work folder should have and does not. `start` marks each with a tag,
 * so a folder without the tag was made before the drill had that first attempt.
 */
export const attemptsMissing = (drill, work) => attemptsOf(drill).filter((branch) => !git(work, "rev-parse", "-q", "--verify", `refs/tags/${attemptTag(branch)}`).ok);

/**
 * The work folder a path is in, or null: { top, id }. `id` is the drill it was made for, or
 * null for a folder made before `start` recorded it and not named after its drill.
 */
export function workFolderAt(dir) {
  if (!existsSync(dir)) return null;
  const inside = git(dir, "rev-parse", "--show-toplevel");
  const top = inside.ok ? inside.out.trim() : "";
  if (!top || !isWorkFolder(top)) return null;
  const recorded = git(top, "config", "--get", DRILL_KEY).out.trim();
  return { top, id: recorded || (/^\d{2}$/.test(basename(top)) ? basename(top) : null) };
}

/**
 * Work folders for a drill near where the player is standing: in this folder, or in a
 * million-merge-workshop folder in it or beside it. For saying where a drill went when it is
 * not where this copy of the repository would have put it.
 */
export function nearbyWork(drill, cwd) {
  const places = [join(cwd, drill.id), join(cwd, HOME_NAME, drill.id), join(cwd, "..", HOME_NAME, drill.id)];
  return [...new Set(places.map((p) => resolve(p)))].filter((p) => existsSync(p) && isWorkFolder(p));
}

/** The instruction files coding tools would load from the folders above a work folder. */
export function instructionsAbove(work) {
  const found = [];
  for (let dir = dirname(resolve(work)); ; dir = dirname(dir)) {
    for (const name of INSTRUCTION_FILES) if (existsSync(join(dir, name))) found.push(join(dir, name));
    if (dir === parse(dir).root) return found;
  }
}

/** Commit everything in a work folder as the Workshop. Used by the tests to replay a solution. */
export function commitAll(work, message) {
  gitOrThrow(work, "add", "-A");
  gitOrThrow(work, ...GIT_AS_WORKSHOP, "commit", "-q", "--no-verify", "--allow-empty", "-m", message);
}

/**
 * Replay a drill's reference solution: each folder under solution/ is one commit, in name order.
 * A drill whose solution is not a straight line of commits (branches and merges) replays it
 * itself, in `solve({ work, solution, lay, commit, git })`.
 */
export function applySolution(drill, work, { upTo = Infinity } = {}) {
  if (typeof drill.solve === "function") {
    const solution = join(drill.dir, "solution");
    return drill.solve({ work, solution, lay: (step) => copyInto(join(solution, step), work), commit: (message) => commitAll(work, message), git: (...args) => gitAs(work, ...args) });
  }
  const steps = readdirSync(join(drill.dir, "solution")).filter((n) => statSync(join(drill.dir, "solution", n)).isDirectory()).sort();
  steps.slice(0, upTo).forEach((step) => {
    copyInto(join(drill.dir, "solution", step), work);
    commitAll(work, step.replace(/^\d+-/, "").replaceAll("-", " "));
  });
}

/** A throwaway copy of a folder, without its git history. The caller removes it. */
export function tempCopy(dir) {
  const tmp = mkdtempSync(join(tmpdir(), "workshop-"));
  copyInto(dir, tmp);
  return tmp;
}

/** A throwaway copy of the work folder as it was at a commit. The caller removes it. */
export function copyAt(work, rev) {
  const tmp = mkdtempSync(join(tmpdir(), "workshop-"));
  for (const file of gitOrThrow(work, "ls-tree", "-r", "--name-only", rev).split("\n").filter(Boolean)) {
    mkdirSync(dirname(join(tmp, file)), { recursive: true });
    writeFileSync(join(tmp, file), fileAt(work, rev, file));
  }
  return tmp;
}

/** A throwaway copy of the work folder as it was when the drill started. */
export const startCopy = (work) => copyAt(work, START_TAG);

export const remove = (dir) => rmSync(dir, { recursive: true, force: true });

/** Every file in a folder, as paths relative to it, without .git and node_modules. */
export function listFiles(dir, rel = "") {
  const found = [];
  for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...listFiles(dir, path));
    else if (entry.isFile()) found.push(path);
  }
  return found.sort();
}

/** A test file: anything under test/, or named something.test.js / .mjs / .cjs. */
export const isTestFile = (path) => path.startsWith("test/") || /\.test\.[cm]?js$/.test(path);

/** Copy the named files from one folder to the same places in another. */
export function copyFiles(from, to, files) {
  for (const file of files) {
    mkdirSync(dirname(join(to, file)), { recursive: true });
    cpSync(join(from, file), join(to, file));
  }
}

/* ------------------------------------------------------------------ history */

/** The text of a file at a commit, or null if it did not exist there. */
export function fileAt(work, rev, path) {
  const r = git(work, "show", `${rev}:${path}`);
  return r.ok ? r.out : null;
}

/** The text of a file as it was at the start of the drill, or null if it did not exist. */
export const fileAtStart = (work, path) => fileAt(work, START_TAG, path);

export const readWork = (work, path) => (existsSync(join(work, path)) ? readFileSync(join(work, path), "utf8") : null);

const lines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** Commits made since the start, oldest first, each with the files it changed. */
export function commitsSinceStart(work) {
  return lines(gitOrThrow(work, "rev-list", "--reverse", `${START_TAG}..HEAD`)).map((sha) => ({
    sha,
    subject: gitOrThrow(work, "log", "-1", "--format=%s", sha).trim(),
    files: lines(gitOrThrow(work, "diff-tree", "--no-commit-id", "--name-only", "-r", "-m", sha)),
  }));
}

/** Files that differ between the start and the last commit. */
export const changedFiles = (work) => lines(gitOrThrow(work, "diff", "--name-only", START_TAG, "HEAD"));

/** Files changed or added but not committed. */
export const uncommitted = (work) => gitOrThrow(work, "status", "--porcelain").split("\n").filter(Boolean).map((l) => l.slice(3));

/* ------------------------------------------------------------------ Markdown */

/**
 * The `## ` sections of a Markdown file: lower-case heading -> body text. A number in front
 * of a heading ("## 1. What") is dropped, because numbering the parts is a fair way to write them.
 * A heading may be indented. Strictly that makes it a code block, but a player who copies a
 * template out of a terminal brings its indentation along, and what they meant is plain.
 */
export function sections(markdown) {
  const out = new Map();
  let current = null;
  for (const line of String(markdown ?? "").split("\n")) {
    const heading = /^\s*##\s+(?:\d+[.)]\s+)?(.+?)\s*:?\s*$/.exec(line);
    if (heading) {
      current = heading[1].toLowerCase();
      out.set(current, "");
    } else if (current !== null) out.set(current, `${out.get(current)}${line}\n`);
  }
  for (const [k, v] of out) out.set(k, v.trim());
  return out;
}

/** Text a person wrote in a section, ignoring comments and template placeholders. */
export const written = (body) => String(body ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*[-*]\s*$/gm, "").trim();

/** Code in a Markdown body: inline spans and the lines of fenced blocks. */
export function codeIn(body) {
  const found = [];
  let fenced = false;
  for (const line of String(body ?? "").split("\n")) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) { if (line.trim()) found.push(line.trim()); continue; }
    for (const m of line.matchAll(/`([^`]+)`/g)) found.push(m[1].trim());
  }
  return found;
}

/** A line that names a file to say it stays as it is: "`src/read.mjs` is not touched". */
const LEFT_ALONE = /\b(?:not|never)\s+(?:be\s+|to\s+be\s+)?(?:touched|changed|edited|modified)\b|\b(?:untouched|unchanged)\b|\b(?:do(?:es)?\s+not|will\s+not|won't|don't|must\s+not)\s+(?:touch|change|edit|modify)\b|\b(?:left|leave)\s+(?:alone|as\s+(?:it\s+is|is))\b|\bstays?\s+(?:as\s+(?:it\s+is|is)|the\s+same)\b|\bno\s+changes?\b/i;

/**
 * The files a plan names: paths written as code, or at the start of a list item. Comments are
 * ignored, and so is a line that says its file stays as it is: a plan that lists what it will
 * not touch has not asked to touch it.
 */
export function planFiles(body) {
  const text = String(body ?? "").replace(/<!--[\s\S]*?-->/g, "").split("\n").filter((line) => !LEFT_ALONE.test(line)).join("\n");
  const found = new Set();
  const add = (path) => found.add(path.replace(/^\.\//, ""));
  for (const code of codeIn(text)) if (/^[\w./-]+$/.test(code) && /[./]/.test(code)) add(code);
  for (const line of text.split("\n")) {
    const item = /^\s*[-*]\s+([\w./-]+\.\w+|[\w./-]+\/)(?=[\s:,(]|$)/.exec(line);
    if (item) add(item[1]);
  }
  return [...found];
}

/** A section by name, forgiving about case, hyphens and a trailing colon ("Done-when:" is "done when"). */
export function section(parts, name) {
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const [heading, body] of parts) if (norm(heading) === norm(name)) return body;
  return null;
}

/**
 * The first test command written as code in a Markdown body: `node --test [files]` or `npm test`.
 * Returns { text, files } or null. The files are checked so that nothing but Node's test
 * runner is ever started from what a player wrote: no flags, no absolute paths, no "..".
 * A command in a plain line counts too, for players who leave out the backticks.
 */
export function testCommand(body) {
  const safe = (f) => /^[\w.\/*-]+$/.test(f) && !f.startsWith("/") && !f.startsWith("-") && !f.includes("..");
  const one = (code) => {
    const words = code.replace(/^\$\s*/, "").split(/\s+/);
    if (words[0] === "npm" && (words[1] === "test" || (words[1] === "run" && words[2] === "test"))) return { text: code, files: [] };
    if (words[0] !== "node" || words[1] !== "--test") return null;
    const files = words.slice(2);
    return files.every(safe) ? { text: code, files } : null;
  };
  for (const code of codeIn(body)) {
    // "a && b" is two commands. Each is read on its own, and the one that runs every test is taken if there is one.
    const found = code.split(/\s*&&\s*/).map((part) => one(part.trim())).filter(Boolean);
    if (found.length) return found.find((c) => c.files.length === 0) ?? found[0];
  }
  for (const line of String(body ?? "").split("\n")) {
    const plain = /(?:^|\s)(node --test(?:\s+(?!\/)[\w./*-]+\.[cm]?js)*|npm (?:run )?test)(?![\w./-])/.exec(line);
    if (!plain || plain[1].includes("..")) continue;
    // What follows must be ordinary words ("passes", "is green"), not a flag or a path that was left out above.
    const next = line.slice(plain.index + plain[0].length).trim().split(/\s+/)[0];
    if (next && !/^[A-Za-z]+[.,;:]?$/.test(next)) continue;
    return { text: plain[1], files: plain[1].startsWith("npm") ? [] : plain[1].split(/\s+/).slice(2) };
  }
  return null;
}

/* ------------------------------------------------------------------ size */

/** Roughly how many tokens some text is: four bytes each, the count the Gate uses for a reading list. */
export const tokensOf = (bytes) => Math.ceil(bytes / 4);

/* ------------------------------------------------------------------ results */

/** One line of a checker's report. `detail` says what happened in the player's run. */
export const pass = (title, detail = "") => ({ ok: true, title, detail });
export const fail = (title, detail) => ({ ok: false, title, detail });
/** A line that tells the player something and does not count against them. */
export const note = (title, detail = "") => ({ ok: true, note: true, title, detail });

/** Lines of a crash that tell a player nothing: where inside Node it happened, and what Node prints around the message. */
const CRASH_NOISE = /^\s+at .+$|^Node\.js v\d|^\s*[{}]\s*$|^\s*\^+\s*$|^\s*code: '[A-Z_]+',?$|^node:internal\/\S+$|^\s*throw new ERR_\w+\(/;

/**
 * What to show a player of a program's output when something failed. For a test run that is
 * the names of the tests that failed and the first one's message: the end of the output is
 * only the totals. For anything else it is the last lines.
 */
export function tail(r, n = 12) {
  const text = `${r.out}\n${r.err}`.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const name = (l) => /^\s*not ok \d+ - (.+)$/.exec(l)?.[1];
  const failing = [...new Set(text.map(name).filter(Boolean))];
  if (failing.length === 0) {
    const said = text.filter((l) => !CRASH_NOISE.test(l));
    return (said.length ? said : text).slice(-n).join("\n");
  }
  const shown = failing.slice(0, 6);
  // A test file is named among its tests when it failed as a whole, for example because it could not be loaded.
  const out = [failing.length === 1 ? "The test that failed:" : `The ${failing.length} tests that failed:`, ...shown.map((t) => `  ${t}${/\.[cm]?js$/.test(t) ? " (the file as a whole)" : ""}`)];
  if (failing.length > shown.length) out.push(`  and ${failing.length - shown.length} more`);
  const at = text.findIndex((l) => name(l));
  const error = text.findIndex((l, i) => i > at && /^\s*error:/.test(l));
  if (error !== -1) {
    const first = /^\s*error:\s*(?:\|-?|>-?)?\s*(.*)$/.exec(text[error])[1].replace(/^['"]|['"]$/g, "");
    const more = [];
    for (const l of text.slice(error + 1)) {
      if (/^\s*(?:code|name|expected|actual|operator|stack|failureType|\.\.\.):?/.test(l) && !/^\s*(?:expected|actual)\b.*[^:]$/i.test(l) || more.length >= 5) break;
      more.push(l.trim());
    }
    const message = [first, ...more].filter(Boolean);
    if (message.length) out.push("The first one said:", ...message.map((l) => `  ${l}`));
  }
  const totals = text.filter((l) => /^# (?:tests|pass|fail) \d+$/.test(l)).map((l) => l.slice(2));
  if (totals.length) out.push(totals.join(", "));
  return out.join("\n");
}

/* ------------------------------------------------------------------ progress */

const progressFile = (env) => join(workshopHome(env), "progress.json");

export function readProgress(env = process.env) {
  try { return JSON.parse(readFileSync(progressFile(env), "utf8")); } catch { return {}; }
}

export function recordPass(drill, env = process.env) {
  const progress = readProgress(env);
  progress[drill.id] ??= { passed: new Date().toISOString() };
  mkdirSync(workshopHome(env), { recursive: true });
  writeFileSync(progressFile(env), `${JSON.stringify(progress, null, 2)}\n`);
}
