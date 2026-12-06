// Drill 04: tests that can fail.
//
// The work folder starts with a wrong function and tests that pass anyway. The check runs
// the player's tests against a correct version, the handed version and five more wrong
// ones, then runs its own tests against the player's fix.

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  commitsSinceStart, copyAt, fail, fileAtStart, isTestFile, nodeTest, pass, readWork, remove, tail, tempCopy,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const START = fileURLToPath(new URL("./start/", import.meta.url));
const SOURCE = "src/burst.mjs";

/** The wrong versions in hidden/wrong/, the rule each one breaks, and what a test needs to catch it. */
export const WRONG = [
  { file: "at-limit.mjs", rule: 1, what: "reports an agent that made exactly `limit` calls in a window", hint: "None of your tests puts an agent exactly on the limit and expects no burst." },
  { file: "allowed-only.mjs", rule: 3, what: "ignores denied calls", hint: "None of your tests has a burst that is only a burst when denied calls count." },
  { file: "pooled.mjs", rule: 4, what: "counts every agent's calls together", hint: "None of your tests has two agents busy at the same time, each under the limit." },
  { file: "input-order.mjs", rule: 5, what: "trusts the entries to be in time order", hint: "None of your tests gives entries out of order in a way that changes the answer." },
  { file: "found-order.mjs", rule: 6, what: "returns agents in the order it found them", hint: "None of your tests has two bursting agents arriving out of A to Z order and compares the whole list." },
];

/** Names of the tests that failed in a TAP report. */
const failedTests = (r) => [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((name) => !/\.m?js$/.test(name));

function checkTests(dir) {
  const withSource = (file) => { copyFileSync(file, join(dir, SOURCE)); return nodeTest(dir); };
  const results = [];

  const t1 = "Your tests pass on a correct `findBursts`";
  const right = withSource(join(HIDDEN, "reference.mjs"));
  const sound = right.ok && right.tests > 0;
  if (right.ok && right.tests === 0) results.push(fail(t1, "No tests ran."));
  else if (!right.ok) {
    results.push(fail(t1, `These fail on a version that follows every rule in docs/burst.md, so they ask for something the spec does not say:\n${failedTests(right).slice(0, 6).map((n) => `  ${n}`).join("\n") || tail(right, 6)}`));
  } else results.push(pass(t1, `${right.tests} tests.`));

  const t2 = "Your tests fail on the version you were handed";
  const t3 = "Your tests catch at least 4 of 5 other wrong versions";
  if (!sound) {
    const why = "This cannot be told until your tests pass on a correct version. Tests that fail on everything catch nothing.";
    results.push(fail(t2, why), fail(t3, why));
    return results;
  }

  const handed = withSource(join(START, SOURCE));
  results.push(handed.ok
    ? fail(t2, "They still pass on it. It breaks rule 2: it counts a call exactly one window later as inside the window. None of your tests has two calls exactly `windowSeconds` apart.")
    : pass(t2, `Caught by: ${failedTests(handed).slice(0, 3).join("; ") || "a failing run"}`));

  const survivors = WRONG.filter((wrong) => withSource(join(HIDDEN, "wrong", wrong.file)).ok);
  const caught = WRONG.length - survivors.length;
  const lines = survivors.map((s) => `Got through: a version that ${s.what} (rule ${s.rule}). ${s.hint}`);
  results.push(caught >= 4 ? pass(t3, [`Caught ${caught} of ${WRONG.length}.`, ...lines].join("\n")) : fail(t3, [`Caught ${caught} of ${WRONG.length}.`, ...lines].join("\n")));
  return results;
}

function checkHistory(work) {
  const title = "The tests were committed before the fix, while they were failing";
  const commits = commitsSinceStart(work);
  const fixAt = commits.findIndex((c) => c.files.includes(SOURCE));
  const again = "Nothing committed from here on can mend the history. Start again with \"node tools/workshop.mjs start 04 --force\", and commit the tests while they fail, before the fix. That empties the work folder: copy your tests out first if you want them again.";
  if (!commits.length) return fail(title, "Nothing has been committed since the start.");
  if (!commits.some((c) => c.files.some(isTestFile))) return fail(title, "No commit changes a test file.");
  if (fixAt === -1) return fail(title, `No commit changes ${SOURCE} yet.`);
  // The commit that counts is the last one to change the tests before the fix: an earlier
  // commit that only tidied them, still green, is no fault.
  const testsAt = commits.findLastIndex((c, i) => i < fixAt && c.files.some(isTestFile));
  if (testsAt === -1) {
    return fail(title, `The fix ("${commits[fixAt].subject}") arrived ${commits[fixAt].files.some(isTestFile) ? "in the same commit as" : "before"} the tests. Then nothing shows the tests ever failed, and a test that has never failed has not been tested.\n${again}`);
  }
  const then = copyAt(work, commits[testsAt].sha);
  try {
    const r = nodeTest(then);
    if (r.ok) return fail(title, `At "${commits[testsAt].subject}" the function was still wrong and every test passed. The tests were still hollow when you committed them.\n${again}`);
    return pass(title, `At "${commits[testsAt].subject}", ${r.failed || "some"} of ${r.tests} tests failed. The fix came after.`);
  } finally {
    remove(then);
  }
}

function checkFix(work) {
  const title = "Your `findBursts` follows all six rules";
  const dir = tempCopy(work);
  try {
    mkdirSync(join(dir, "test"), { recursive: true });
    copyFileSync(join(HIDDEN, "spec.test.mjs"), join(dir, "test", "workshop-spec.test.mjs"));
    const r = nodeTest(dir, ["test/workshop-spec.test.mjs"]);
    if (r.ok) return pass(title);
    const names = failedTests(r);
    return fail(title, names.length ? `It gets these wrong:\n${names.map((n) => `  ${n}`).join("\n")}` : `The check's own tests could not run against it:\n${tail(r, 5)}`);
  } finally {
    remove(dir);
  }
}

export default {
  id: "04",
  slug: "tests-that-can-fail",
  title: "Tests that can fail",
  habit: "See the tests fail on wrong code before you trust them",
  minutes: 30,
  handIn: "Tests that catch wrong versions, then the fix",
  takeaway: "Your tests can tell right from wrong, and you watched them fail first. Ask the same of every test in a parcel, yours or an agent's: what wrong code would make this fail?",
  async check({ work }) {
    if (!readdirSync(join(HIDDEN, "wrong")).length) throw new Error("drill 04 has no wrong versions to test against");
    const dir = tempCopy(work);
    try {
      const spec = readWork(work, "docs/burst.md") === fileAtStart(work, "docs/burst.md")
        ? pass("docs/burst.md is unchanged")
        : fail("docs/burst.md is unchanged", "The spec was edited or removed. The spec is what the code is measured against. Changing it to fit the code is how wrong code gets a pass.");
      return [...checkTests(dir), checkHistory(work), checkFix(work), spec];
    } finally {
      remove(dir);
    }
  },
};
