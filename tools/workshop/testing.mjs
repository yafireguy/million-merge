// Helpers shared by the Workshop's test files: make a fresh work folder for a drill, change
// files in it, and read a check's outcome.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { attemptDir, findDrill, startDrill } from "./lib.mjs";
import { checkDrill } from "../workshop.mjs";

/** Where this test file's work folders go. Removed when the tests end. */
export const home = mkdtempSync(join(tmpdir(), "workshop-test-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

let count = 0;

/** Start a drill in a new work folder. `check(extra)` runs the drill's check with the given options. */
export async function fresh(id, options = {}) {
  const drill = await findDrill(id);
  const work = join(home, `${id}-${++count}`);
  startDrill(drill, work);
  return { drill, work, check: (extra = {}) => checkDrill(drill, work, { ...options, ...extra }) };
}

/** Copy one step of a drill's reference solution into a work folder, without committing. */
export const lay = (drill, step, work) => cpSync(join(drill.dir, "solution", step), work, { recursive: true });

/** Copy a drill's first attempt over a work folder, without committing: the attempt, handed in as the work. */
export const layAttempt = (drill, branch, work) => cpSync(attemptDir(drill, branch), work, { recursive: true });

/** Write a file in a work folder, making its folder if needed. */
export const put = (work, path, text) => { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), text); };

/** Replace one piece of text in a file. Fails if the text is not there, so a test cannot rot quietly. */
export const edit = (work, path, from, to) => {
  const text = readFileSync(join(work, path), "utf8");
  assert.ok(text.includes(from), `${path} should contain ${from}`);
  put(work, path, text.replace(from, to));
};

/** The titles of the checks that did not pass. */
export const failed = (outcome) => outcome.results.filter((r) => !r.ok).map((r) => r.title);

/** The detail of the first check whose title contains `title`. */
export const detailOf = (outcome, title) => outcome.results.find((r) => r.title.includes(title))?.detail ?? "";

export const has = (titles, part) => titles.some((t) => t.includes(part));
