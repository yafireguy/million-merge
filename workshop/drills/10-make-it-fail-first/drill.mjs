// Drill 10: make it fail first.
//
// The work folder starts with a bug report, a guess at the cause that is wrong, and a fault
// in a helper that two commands share. The check reads the diagnosis (does it name where the
// fault is), the history (was a failing test committed before any fix), the player's tests
// (do they notice the fault when it is put back), and then the result on logs the work
// folder never held, where the command nobody reported has to be right as well.
//
// attempts/first-try/ is a first attempt, written for the course: a fix at the place where
// the report saw the bug, with tests written after it. The example in the report comes out
// right there, every test passes, and the other command is as wrong as before. The player
// looks at it first, and their own tests have to fail on its code.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  attemptDir, commitsSinceStart, copyAt, copyFiles, fail, fileAtStart, isTestFile, listFiles, node, nodeTest, note, pass, readWork, remove, section, sections,
  startCopy, tail, tempCopy, testCommand, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const FAULT = "src/hour.mjs";
const SPEC = "docs/hours.md";
const PARTS = ["Cause", "Proof"];
/** The branch that holds the first attempt. */
export const FIRST_TRY = "first-try";
const hidden = (name) => readFileSync(join(HIDDEN, name), "utf8");

/** The hidden logs both commands are tried on, and how a failed line describes each one. */
export const LOGS = [
  { file: "days.jsonl", what: "a log that covers five days" },
  { file: "ties.jsonl", what: "a log of three days in which hours tie" },
  { file: "one-day.jsonl", what: "a log of one day" },
  { file: "empty.jsonl", what: "an empty log" },
];

/** A log of one day whose answers change if its hours are cut anywhere but on the UTC hour. */
export const ZONE_LOG = "quarter-hours.jsonl";

/** A clock 13 hours 45 minutes ahead of UTC in November: far away, and not a whole number of hours. */
export const FAR_ZONE = "Pacific/Chatham";

const isCode = (file) => /^(src|bin)\//.test(file) && !isTestFile(file);
const isNote = (file) => /^[^/]+\.md$/.test(file); // loose notes at the top of the folder
const isDiagnosis = (file) => /^diagnosis\.md$/i.test(file);
const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const list = (items) => items.map((i) => `  ${i}`).join("\n");

/** Names of the tests that failed in a TAP report. */
const failedTests = (r) => [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((name) => !/\.[cm]?js$/.test(name));
const whatFailed = (r, n = 6) => list(failedTests(r).slice(0, n)) || tail(r, n);
/** Everything that failed in a run, test files included: a file that cannot be loaded fails under its own name. */
const failingIn = (r) => [...new Set([...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]))];
/** Some names of a list, and how many were left out. */
const some = (names, n = 4) => `${names.slice(0, n).join("; ")}${names.length > n ? `; and ${names.length - n} more` : ""}`;

/**
 * What `busiest` and `quiet` should print for a log, worked out here and not taken from the
 * player's code. An empty log gives two empty strings. See start/docs/hours.md.
 */
export function expectedHours(text) {
  const calls = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const hour = JSON.parse(line).at.slice(0, 13); // the date and the hour, as written in the log
    calls.set(hour, (calls.get(hour) ?? 0) + 1);
  }
  const hours = [...calls].sort(([a], [b]) => (a < b ? -1 : 1)); // earliest first, so the first of a tie wins
  const pick = (better) => hours.reduce((best, hour) => (best === null || better(hour[1], best[1]) ? hour : best), null);
  const line = (hour) => (hour ? `${hour[0]}:00Z ${hour[1]}` : "");
  return { busiest: line(pick((a, b) => a > b)), quiet: line(pick((a, b) => a < b)) };
}

/* ------------------------------------------------------------------ the diagnosis */

const NAMES_FAULT = /(?<![\w-])(?:src\/hour(?:\.mjs)?|hour\.mjs)(?![\w-])/i;
const SYMPTOM_FILES = [
  { path: "src/busiest.mjs", named: /(?<![\w-])busiest\.mjs(?![\w-])|(?<![\w-])src\/busiest(?![\w-])/i },
  { path: "src/quiet.mjs", named: /(?<![\w-])quiet\.mjs(?![\w-])|(?<![\w-])src\/quiet(?![\w-])/i },
  { path: "bin/logbook.mjs", named: /(?<![\w-])logbook\.mjs(?![\w-])|(?<![\w-])bin\/logbook(?![\w-])/i },
];
const ZONES = /time[\s-]?zones?|local[\s-]time|\bTZ\b|daylight|UTC offset|offset (?:from|to) UTC/i;

function checkDiagnosis(work) {
  const t1 = "DIAGNOSIS.md has two parts: Cause and Proof";
  const t2 = "Cause names the file the fault is in";
  const name = readdirSync(work).find(isDiagnosis);
  if (!name) {
    return {
      results: [
        fail(t1, "There is no DIAGNOSIS.md in the work folder. It is two headings, \"## Cause\" and \"## Proof\", with a sentence or two under each."),
        fail(t2, "There is no Cause to read yet. It says which file the fault is in, and why."),
      ],
      proof: null,
    };
  }
  const parts = sections(readWork(work, name));
  const cause = written(section(parts, "Cause"));
  const proof = section(parts, "Proof");
  const missing = PARTS.filter((p) => !written(section(parts, p)));
  const first = missing.length ? fail(t1, `Missing or empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`) : pass(t1);
  const problem = causeProblem(cause, listFiles(work));
  return { results: [first, problem ? fail(t2, problem) : pass(t2)], proof };
}

/**
 * What is wrong with a Cause, in words for the player, or null when it names the file the
 * fault is in. `files` are the files of the work folder. Naming the right file is enough: a
 * diagnosis may well speak of time zones in order to rule them out.
 */
export function causeProblem(cause, files) {
  if (!cause) return "There is no Cause to read yet. It says which file the fault is in, and why.";
  if (NAMES_FAULT.test(cause)) return null;

  const said = [];
  const symptoms = SYMPTOM_FILES.filter((f) => f.named.test(cause)).map((f) => f.path);
  const others = files.filter((file) => file.includes("/") && ![FAULT, SPEC, ...symptoms].includes(file) && cause.includes(file));
  if (ZONES.test(cause)) {
    said.push("Cause speaks of time zones or local time. That was the guess in the report, and it does not hold: the times in the log are UTC, and docs/hours.md says they are never converted. Follow the wrong number in your failing test back to the code that makes it.");
  }
  if (cause.includes(SPEC) && !symptoms.length) {
    said.push(`Cause names ${SPEC}. The spec is correct, and it is what the code is measured against. The fault is in code that does not do what the spec says.`);
  } else if (symptoms.length) {
    const where = symptoms.length === 1 && symptoms[0] === "src/quiet.mjs" ? "That command is wrong as well, but the fault is not in its file." : "That is where the report saw it.";
    said.push(`Cause names ${symptoms.join(" and ")}. ${where} The fault is in something that file uses, and another command uses it too.`);
  } else if (others.length) {
    said.push(`Cause names ${others.slice(0, 3).join(" and ")}. The fault is not there. Follow the wrong number in your failing test back to the code that makes it.`);
  } else if (/\bhourOf\b/.test(cause)) {
    said.push("Cause speaks of `hourOf` and does not say which file it is in. Write the path as well, so that the next reader can open it.");
  } else if (!said.length) {
    said.push("Cause does not name a file. Say which file the fault is in, with its path as it is in the project, and why the code there gives the wrong answer.");
  }
  return said.join("\n");
}

function checkProof(work, start, proof) {
  const title = "The Proof command fails on the code you started with and passes on your finished work";
  if (!written(proof)) return fail(title, "There is no Proof to run yet. It is a test command that fails before the fix and passes after it.");
  const command = testCommand(proof);
  if (!command) return fail(title, "Proof has no test command in it. A sentence about what was seen cannot be run again. Write the command as code, for example `node --test test/name.test.mjs` or `npm test`.");

  const before = tempCopy(start);
  const after = tempCopy(work);
  try {
    copyFiles(work, before, listFiles(work).filter(isTestFile));
    const red = nodeTest(before, command.files);
    if (red.ok) return fail(title, `\`${command.text}\` already passes on the code you started with, with your tests in place. The bug was in that code, so this command does not show it, and passing it proves nothing about the fix.`);
    const green = nodeTest(after, command.files);
    if (!green.ok) return fail(title, `\`${command.text}\` does not pass on your finished work yet:\n${whatFailed(green)}`);
    if (green.tests === 0) return fail(title, `\`${command.text}\` ran no tests on your finished work.`);
    return pass(title, `\`${command.text}\` failed on the starting code and passes now (${green.tests} tests).`);
  } finally {
    remove(before);
    remove(after);
  }
}

/* ------------------------------------------------------------------ the history */

function checkHistory(work) {
  const title = "A failing test was committed before any fix";
  const commits = commitsSinceStart(work);
  if (!commits.length) return fail(title, "Nothing has been committed since the start.");
  const fixAt = commits.findIndex((c) => c.files.some(isCode));
  const fix = commits[fixAt];
  const early = (fixAt === -1 ? commits : commits.slice(0, fixAt)).filter((c) => c.files.some(isTestFile));
  if (!early.length && !fix) return fail(title, "No commit changes a test file yet. The first thing to commit is a test that fails because of the bug.");
  if (!early.length) {
    const restart = "\nNothing committed from here on can change that. Start again with \"node tools/workshop.mjs start 10 --force\", and commit the failing test before anything under src/ or bin/ changes. That empties the work folder: copy out what you want to keep first, such as a test.";
    const code = fix.files.filter(isCode).slice(0, 4).join(", ");
    return fail(title, fix.files.some(isTestFile)
      ? `The first test and the first change to the code (${code}) arrived in the same commit, "${fix.subject}". Then nothing shows that the test ever failed. A test that was never seen failing may not be testing the bug at all.${restart}`
      : `"${fix.subject}" changed ${code} before any test was committed. The fix came first, so no test was ever seen failing because of the bug.${restart}`);
  }
  // Usually there is one such commit. A few are tried, in case the first only moved test helpers about.
  // Red is not enough: a test that cannot find its import is red too. The test must fail with the
  // fault in the code and stop failing once the fault is gone, in the check's own correct version of
  // the file or in the player's finished work.
  const again = fix ? `\nThe fix is already in the history, and nothing committed from here on can change that. Start again with "node tools/workshop.mjs start 10 --force", and commit the test while it fails for the reason in the report. That empties the work folder: copy out what you want to keep first, such as a test.` : "";
  let other = null;
  for (const commit of early.slice(0, 4)) {
    const then = copyAt(work, commit.sha);
    const finished = tempCopy(work);
    try {
      const r = nodeTest(then);
      if (r.ok) continue;
      const red = failingIn(r);
      mkdirSync(join(then, "src"), { recursive: true });
      writeFileSync(join(then, FAULT), hidden("hour.mjs"));
      const cured = failingIn(nodeTest(then));
      copyFiles(then, finished, listFiles(then).filter(isTestFile));
      const done = failingIn(nodeTest(finished));
      const forTheBug = red.filter((name) => !cured.includes(name) || !done.includes(name));
      if (forTheBug.length) return pass(title, `At "${commit.subject}", ${r.failed || "some"} of the ${r.tests} tests in the folder failed, and ${forTheBug.length === 1 ? "one fails" : `${forTheBug.length} fail`} only while the fault is in the code. ${fix ? `The first change to the code ("${fix.subject}") came after.` : "No change to the code has been committed yet."}`);
      other ??= { commit, red };
    } finally {
      remove(then);
      remove(finished);
    }
  }
  if (other) return fail(title, `At "${other.commit.subject}" something failed, but not because of the bug. With the fault taken out of the code, the same things still fail:\n${list(other.red.slice(0, 6))}\nA test that fails for another reason, such as a wrong import or a file that is not there, shows nothing about the bug.${again || " Mend the test until it fails for the reason in the report, and commit it while it fails."}`);
  return fail(title, `At "${early[0].subject}" every test passed, and the bug was still in the code. A test that passes while the bug is there does not reproduce it. ${fix ? "" : "Write one that fails for the reason in the report, and commit it while it fails."}${again}`.trim());
}

/* ------------------------------------------------------------------ the player's tests */

function checkTests(work, start) {
  const title = "Your tests fail when the fault is put back, and pass without it";
  const dir = tempCopy(work);
  const before = tempCopy(start);
  try {
    const faulty = fileAtStart(work, FAULT);
    const own = readWork(work, FAULT);
    const withHour = (text) => {
      if (text === null) rmSync(join(dir, FAULT), { force: true });
      else { mkdirSync(join(dir, "src"), { recursive: true }); writeFileSync(join(dir, FAULT), text); }
      return nodeTest(dir);
    };

    // Without the fault: the check's own correct version of the file. A player may have shaped
    // theirs differently, so their own finished work, if its tests pass, counts as well.
    let right = withHour(hidden("hour.mjs"));
    if (right.tests === 0 && right.ok) return fail(title, "No tests ran, so there is nothing that could notice the fault.");
    if (!right.ok) right = withHour(own);
    if (!right.ok) return fail(title, `Your tests do not all pass on your finished work, and they do not pass with the check's own correct version of the faulty file either:\n${whatFailed(right)}\nTests that fail whether the fault is there or not cannot tell you when it is gone.`);

    // With the fault: the file as it was at the start, in place of the player's. If the player's
    // work no longer has that file, all the code from the start is used with the player's tests.
    let wrong;
    if (own !== null) wrong = withHour(faulty);
    else {
      copyFiles(work, before, listFiles(work).filter(isTestFile));
      wrong = nodeTest(before);
    }
    if (!wrong.ok) return pass(title, `With the fault back in, these fail: ${some([...new Set(failedTests(wrong))]) || "the test run"}`);
    const mine = listFiles(work).filter(isTestFile).filter((file) => readWork(work, file) !== fileAtStart(work, file));
    if (!mine.length) return fail(title, `No test has been added or changed yet. The ${wrong.tests} tests the project came with all pass with the bug in the code, which is how the bug got this far.`);
    if (own === faulty) return fail(title, `The file the fault is in is as it was at the start, and all ${wrong.tests} of your tests pass. So no test fails because of what is in that file. If other code was changed to make the report go away, the fault is still there for everything else that uses it.`);
    return fail(title, `With the faulty file from the start put back in place of yours, all ${wrong.tests} of your tests still pass. No test of yours fails because of the bug, so nothing would notice if it came back.`);
  } finally {
    remove(dir);
    remove(before);
  }
}

/* ------------------------------------------------------------------ the player's tests, on the first attempt */

/**
 * The first attempt put right the one place where the report saw the bug. Tests that pass on
 * its code cannot tell that fix from a real one. So the player's tests, and everything else
 * of theirs that is not code, are run on the code of the first attempt: some have to fail.
 */
function checkFirstTry(work, start, drill) {
  const title = "Your tests fail on the code of the first attempt";
  const dir = tempCopy(work);
  try {
    for (const part of ["src", "bin"]) {
      rmSync(join(dir, part), { recursive: true, force: true });
      for (const from of [start, attemptDir(drill, FIRST_TRY)]) if (existsSync(join(from, part))) cpSync(join(from, part), join(dir, part), { recursive: true });
    }
    const mine = listFiles(work).filter(isTestFile).filter((file) => readWork(work, file) !== fileAtStart(work, file));
    if (!mine.length) return fail(title, "No test has been added or changed yet. The tests the project came with all pass on the code of the first attempt, as they did on the code it started from.");
    const r = nodeTest(dir);
    const names = [...new Set(failedTests(r))];
    if (names.length) return pass(title, `The first attempt made the example in the report come out right. With your tests on its code, these fail: ${some(names)}`);
    if (!r.ok) return note(title, `Your tests could not be run on the code of the first attempt, so this line says nothing either way:\n${tail(r, 4)}`);
    return fail(title, `All ${r.tests} of your tests pass on the code of the first attempt (the branch \`${FIRST_TRY}\`). So they cannot tell that fix from one that works, and whatever it left wrong they would let through. Ask what else uses the code that DIAGNOSIS.md names, and whether that is wrong as well. Then get a test for it. Run this check again to see it fail: this line lists the tests that fail on the first attempt.`);
  } finally {
    remove(dir);
  }
}

/* ------------------------------------------------------------------ the result */

const firstLine = (text) => text.trim().split("\n")[0]?.slice(0, 70) ?? "";

/** Run one of the two commands on a hidden log, with the machine's clock in a given zone. */
function hours(dir, command, file, zone) {
  return node(dir, ["bin/logbook.mjs", command, `workshop-logs/${file}`], { timeout: 20_000, env: { TZ: zone } });
}

/** What is wrong with a run, or null. `want` is the line it should print, or "" for nothing. */
function wrongWith(r, want) {
  if (r.timedOut) return "It was still running after 20 seconds.";
  if (r.code !== 0) return `It ended with exit code ${r.code ?? r.signal}. ${firstLine(r.err) || "Nothing was written to standard error."}`;
  if (r.out.trim() === want) return null;
  if (want === "") return `It printed "${firstLine(r.out)}". An empty log prints nothing.`;
  return `Expected: ${want}\nGot:      ${firstLine(r.out) || "nothing"}`;
}

function checkCommands(dir) {
  mkdirSync(join(dir, "workshop-logs"), { recursive: true });
  for (const file of [...LOGS.map((l) => l.file), ZONE_LOG]) writeFileSync(join(dir, "workshop-logs", file), hidden(file));

  // On a machine whose clock is on UTC, so that these two lines are about the counting alone.
  const problems = { busiest: [], quiet: [] };
  for (const command of ["busiest", "quiet"]) {
    for (const log of LOGS) {
      const wrong = wrongWith(hours(dir, command, log.file, "UTC"), expectedHours(hidden(log.file))[command]);
      if (wrong) problems[command].push(`On ${log.what}:\n${wrong}`);
    }
  }
  const t1 = "`busiest` is right on logs you have not seen";
  const t2 = "`quiet` is right on logs you have not seen";
  const seen = `${LOGS.length} logs: several days, ties, one day, and an empty log.`;
  const busiest = problems.busiest.length ? fail(t1, problems.busiest.slice(0, 3).join("\n")) : pass(t1, seen);
  let quiet = pass(t2, seen);
  if (problems.quiet.length) {
    const lesson = problems.busiest.length ? [] : ["The report only mentioned busiest. The same fault was in quiet. A fix at the symptom leaves the cause in place."];
    quiet = fail(t2, [...lesson, ...problems.quiet.slice(0, 3)].join("\n"));
  }

  // The same question on a machine far from UTC. A "fix" that converts to local time shows here.
  const t3 = "Times are not converted: the hours printed are the UTC hours in the log";
  const converted = [];
  for (const command of ["busiest", "quiet"]) {
    const want = expectedHours(hidden(ZONE_LOG))[command];
    const far = hours(dir, command, ZONE_LOG, FAR_ZONE);
    if (!wrongWith(far, want)) continue;
    const home = hours(dir, command, ZONE_LOG, "UTC");
    if (far.out !== home.out || far.code !== home.code) {
      converted.push(`On a machine whose clock is set to ${FAR_ZONE}, \`${command}\` printed "${firstLine(far.out) || `exit code ${far.code ?? far.signal}`}" for a log of one day. On a machine set to UTC it printed "${firstLine(home.out) || `exit code ${home.code ?? home.signal}`}". The answer changes with where the machine is. The times in the log are UTC, and docs/hours.md says they are never converted to local time.`);
    } else {
      converted.push(`\`${command}\` on a log of one day does not print the UTC hour in the log. docs/hours.md says a call belongs to the hour of its time as written, and times are never converted.\n${wrongWith(far, want)}`);
    }
  }
  const zones = converted.length ? fail(t3, converted.join("\n")) : pass(t3, `Tried with the machine's clock set to ${FAR_ZONE}.`);
  return [busiest, quiet, zones];
}

function checkRest(work, dir, start) {
  const t1 = `${SPEC} is unchanged`;
  const spec = readWork(work, SPEC) === fileAtStart(work, SPEC)
    ? pass(t1)
    : fail(t1, "The spec was edited or removed. The spec is what the code is measured against. Changing it until the code agrees with it is how a bug becomes a feature.");

  const t2 = "The tests the project started with still pass";
  const old = listFiles(start).filter(isTestFile);
  copyFiles(start, dir, old); // the originals, whatever happened to them since
  const r = nodeTest(dir, old);
  const kept = r.ok ? pass(t2, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(t2, `With the original test files put back:\n${whatFailed(r, 8)}`);

  const t3 = "No dependencies were added";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { /* a broken package.json fails the tests above */ }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  let none = pass(t3);
  if (deps.length) none = fail(t3, `package.json now depends on ${deps.join(", ")}. See docs/decisions/0001-no-dependencies.md: the build machines cannot install anything.`);
  else if (existsSync(join(work, "node_modules"))) none = fail(t3, "There is a node_modules folder in the work folder. See docs/decisions/0001-no-dependencies.md.");

  const t4 = "Everything is committed";
  const loose = uncommitted(work).filter((f) => !isToolFile(f) && !(isNote(f) && !isDiagnosis(f)));
  const committed = loose.length ? fail(t4, `Not committed yet:\n${list(loose.slice(0, 8))}`) : pass(t4);
  return [spec, kept, none, committed];
}

export default {
  id: "10",
  slug: "make-it-fail-first",
  title: "Make it fail first",
  habit: "Reproduce the bug in a test before anyone fixes it",
  minutes: 40,
  attempts: { "first-try": "Fix busiest adding up the same hour of two days" },
  handIn: "A failing test and `DIAGNOSIS.md` naming the cause, then the fix",
  takeaway: "You saw the bug fail in a test before the code changed, and you fixed it where it lived, not where it showed. A parcel that fixes a bug needs the same two things: a test that was red for the reported reason, and a cause you can name to your reviewer.",
  async check({ work, drill }) {
    const start = startCopy(work);
    const dir = tempCopy(work);
    try {
      const diagnosis = checkDiagnosis(work);
      return [
        ...diagnosis.results,
        checkProof(work, start, diagnosis.proof),
        checkHistory(work),
        checkTests(work, start),
        checkFirstTry(work, start, drill),
        ...checkCommands(dir),
        ...checkRest(work, dir, start),
      ];
    } finally {
      remove(start);
      remove(dir);
    }
  },
};
