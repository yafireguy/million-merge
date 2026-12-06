// Tests for drill 10, "Make it fail first": the planted fault and the hidden logs cannot
// drift apart, each wrong way of handling the bug report fails the check that is there to
// catch it, and good work that is shaped differently from the reference solution passes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { applySolution, commitAll, listFiles, node, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, layAttempt, put } from "./testing.mjs";
import { FAR_ZONE, FIRST_TRY, LOGS, ZONE_LOG, causeProblem, expectedHours } from "../../workshop/drills/10-make-it-fail-first/drill.mjs";

const CAUSE = "Cause names the file the fault is in";
const PROOF = "The Proof command fails on the code you started with and passes on your finished work";
const HISTORY = "A failing test was committed before any fix";
const TESTS = "Your tests fail when the fault is put back, and pass without it";
const ON_FIRST = "Your tests fail on the code of the first attempt";
const BUSIEST = "`busiest` is right on logs you have not seen";
const QUIET = "`quiet` is right on logs you have not seen";
const ZONES = "Times are not converted: the hours printed are the UTC hours in the log";

const read = (dir, path) => readFileSync(join(dir, path), "utf8");
const diagnosis = (cause, proof = "`node --test test/two-days.test.mjs`") => `# Diagnosis\n\n## Cause\n\n${cause}\n\n## Proof\n\n${proof}\n`;

/** A test of the report alone: `busiest` on the two-day sample. It says nothing about `quiet`. */
const REPORT_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readEntries } from "../src/read.mjs";
import { busiestHour } from "../src/busiest.mjs";

test("the report: no hour of the two-day sample has more than 4 calls", () => {
  const entries = readEntries(fileURLToPath(new URL("../samples/two-days.jsonl", import.meta.url)));
  assert.deepEqual(busiestHour(entries), { hour: "2026-11-03T09:00Z", calls: 4 });
});
`;

/** The report's guess, carried out: hours of the machine's local time. The date is kept, so the count of 7 goes away. */
const LOCAL_TIME = `// The hours of a log, in the local time of the machine.
const pad = (n) => String(n).padStart(2, "0");
const local = (at) => {
  const time = new Date(at);
  return \`\${time.getFullYear()}-\${pad(time.getMonth() + 1)}-\${pad(time.getDate())}T\${pad(time.getHours())}\`;
};

export function hourOf(at) {
  return local(at);
}

export function hourLabel(at) {
  return \`\${local(at)}:00Z\`;
}
`;

/** Run the check as it would run on a machine whose clock is on UTC, so a test does not depend on where it runs. */
async function onUtc(check) {
  const before = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    return await check();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/* ------------------------------------------------------------------ what is planted */

test("drill 10: the project it starts with is green, and the bug in the report is really there", async () => {
  const { drill, work } = await fresh("10");
  const tests = nodeTest(work);
  assert.ok(tests.ok, tests.out);
  assert.ok(tests.tests >= 21, "the practice project's tests and the tests for busiest and quiet");

  const sample = read(work, "samples/two-days.jsonl");
  const cli = (command, file) => node(work, ["bin/logbook.mjs", command, file], { env: { TZ: "UTC" } }).out;
  assert.equal(cli("busiest", "samples/two-days.jsonl"), "2026-11-02T09:00Z 7\n");
  assert.deepEqual(expectedHours(sample), { busiest: "2026-11-03T09:00Z 4", quiet: "2026-11-03T14:00Z 1" });
  assert.notEqual(cli("quiet", "samples/two-days.jsonl").trim(), expectedHours(sample).quiet, "quiet is wrong for the same reason, and the report does not say so");

  const bug = read(work, "BUG.md");
  assert.ok(bug.includes("2026-11-02T09:00Z 7") && /in any one hour is 4/.test(bug), "the report quotes what the command prints");
  assert.ok(/local\s+time/.test(bug) && !/quiet/.test(bug), "the report guesses at time zones and mentions only busiest");
  assert.ok(!/hour\.mjs|hourOf/.test(`${bug}${read(drill.dir, "briefing.md")}`), "nothing the player reads first says where the fault is");
});

test("drill 10: the hidden logs show the fault in both commands, and the hidden fix matches the start", async () => {
  const { drill, work } = await fresh("10");
  const hidden = (name) => read(drill.dir, `hidden/${name}`);
  const cli = (command, name) => node(work, ["bin/logbook.mjs", command, join(drill.dir, "hidden", name)], { env: { TZ: "UTC" } });

  for (const name of ["days.jsonl", "ties.jsonl"]) {
    for (const command of ["busiest", "quiet"]) assert.notEqual(cli(command, name).out.trim(), expectedHours(hidden(name))[command], `the start gets ${command} wrong on ${name}`);
  }
  for (const name of ["one-day.jsonl", "empty.jsonl", ZONE_LOG]) {
    for (const command of ["busiest", "quiet"]) {
      const r = cli(command, name);
      assert.equal(r.code, 0);
      assert.equal(r.out.trim(), expectedHours(hidden(name))[command], `the start gets ${command} right on ${name}, which covers one day`);
    }
  }
  assert.deepEqual(LOGS.map((l) => l.file), ["days.jsonl", "ties.jsonl", "one-day.jsonl", "empty.jsonl"]);
  assert.equal(hidden("empty.jsonl"), "");
  assert.deepEqual(expectedHours(hidden("ties.jsonl")), { busiest: "2026-11-10T08:00Z 3", quiet: "2026-11-10T16:00Z 1" });

  // The check swaps this file in for the player's, so it has to offer what the start's file offers.
  const exportsOf = (text) => [...text.matchAll(/^export function (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(exportsOf(hidden("hour.mjs")), exportsOf(read(drill.dir, "start/src/hour.mjs")));
  assert.equal(hidden("hour.mjs"), read(drill.dir, "solution/2-fix/src/hour.mjs"));

  // The log for the time zone line: cut its hours a quarter or half an hour off UTC and the busiest count changes.
  const shifted = (minutes) => hidden(ZONE_LOG).trim().split("\n").map((line) => {
    const entry = JSON.parse(line);
    return JSON.stringify({ ...entry, at: new Date(Date.parse(entry.at) + minutes * 60_000).toISOString() });
  }).join("\n");
  for (const minutes of [13 * 60 + 45, 12 * 60 + 45, 5 * 60 + 30]) {
    assert.notEqual(expectedHours(shifted(minutes)).busiest.split(" ")[1], expectedHours(hidden(ZONE_LOG)).busiest.split(" ")[1]);
  }
  const offset = node(work, ["-e", "console.log(new Date('2026-11-20T10:00:00Z').getTimezoneOffset())"], { env: { TZ: FAR_ZONE } }).out.trim();
  assert.equal(offset, "-825", `this Node knows ${FAR_ZONE}`);
});

test("drill 10: expected answers are worked out from the log alone", () => {
  const line = (at) => JSON.stringify({ at, agent: "amy", call: "fs.read", allowed: true });
  const log = [line("2026-11-03T09:10:00Z"), "", line("2026-11-02T09:00:00Z"), line("2026-11-02T09:59:59Z"), line("2026-11-03T09:20:00Z"), line("2026-11-02T10:00:00Z"), ""].join("\n");
  assert.deepEqual(expectedHours(log), { busiest: "2026-11-02T09:00Z 2", quiet: "2026-11-02T10:00Z 1" });
  assert.deepEqual(expectedHours(""), { busiest: "", quiet: "" });
  assert.deepEqual(expectedHours("\n\n"), { busiest: "", quiet: "" });
});

test("drill 10: an untouched work folder fails on the hand-in and on both commands, and on nothing else", async () => {
  const { check } = await fresh("10");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["DIAGNOSIS.md has two parts: Cause and Proof", CAUSE, PROOF, HISTORY, TESTS, ON_FIRST, BUSIEST, QUIET]);
  assert.match(detailOf(outcome, TESTS), /No test has been added or changed yet/);
  assert.match(detailOf(outcome, ON_FIRST), /No test has been added or changed yet/);
  assert.match(detailOf(outcome, BUSIEST), /On a log that covers five days:\nExpected: 2026-11-05T14:00Z 5\nGot: {6}2026-11-03T09:00Z 11/);
  assert.ok(!detailOf(outcome, QUIET).includes("The report only mentioned"), "with busiest still wrong, quiet is one more wrong answer");
  for (const r of outcome.results) assert.ok(!/hour\.mjs|hourOf/.test(`${r.title}${r.detail}`), `"${r.title}" does not give the cause away`);
});

/* ------------------------------------------------------------------ the traps */

test("drill 10: a fix at the symptom leaves quiet wrong, and the check says why", async () => {
  const { work, check } = await fresh("10");
  put(work, "test/report.test.mjs", REPORT_TEST);
  put(work, "DIAGNOSIS.md", diagnosis("`src/busiest.mjs` groups the calls by the hour of the day, so the calls of two days are added together.", "`node --test test/report.test.mjs`"));
  commitAll(work, "a failing test for the report");
  edit(work, "src/busiest.mjs", "const key = hourOf(entry.at);", "const key = entry.at.slice(0, 13); // one hour of one day");
  commitAll(work, "fix busiest");

  const outcome = await check();
  assert.deepEqual(failed(outcome), [CAUSE, TESTS, ON_FIRST, QUIET]);
  assert.match(detailOf(outcome, ON_FIRST), /All 22 of your tests pass on the code of the first attempt \(the branch `first-try`\)\. So they cannot tell that fix from one that works/);
  assert.ok(!/hour\.mjs|hourOf|quiet/.test(detailOf(outcome, ON_FIRST)), "the line says how to look, and not what is there");
  assert.ok(detailOf(outcome, QUIET).startsWith("The report only mentioned busiest. The same fault was in quiet. A fix at the symptom leaves the cause in place."));
  assert.match(detailOf(outcome, QUIET), /Expected: 2026-11-04T14:00Z 1/);
  assert.ok(detailOf(outcome, CAUSE).includes("Cause names src/busiest.mjs. That is where the report saw it. The fault is in something that file uses, and another command uses it too."));
  assert.match(detailOf(outcome, TESTS), /is as it was at the start, and all 22 of your tests pass/);
  assert.match(detailOf(outcome, HISTORY), /At "a failing test for the report", 1 of the 22 tests in the folder failed/);
});

test("drill 10: the report's guess, carried out as a fix, fails the line about time zones", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work, { upTo: 1 });
  put(work, "src/hour.mjs", LOCAL_TIME);
  commitAll(work, "convert to local time");

  const outcome = await onUtc(check);
  assert.deepEqual(failed(outcome), [ZONES]);
  const detail = detailOf(outcome, ZONES);
  assert.ok(detail.includes(`set to ${FAR_ZONE}, \`busiest\` printed`) && detail.includes("`quiet` printed"), "both commands move with the clock");
  assert.match(detail, /On a machine set to UTC it printed "2026-11-20T10:00Z 5"/);
  assert.match(detail, /The times in the log are UTC, and docs\/hours\.md says they are never converted to local time/);

  // A fixed offset does not move with the machine's clock, and is still not the hour in the log.
  put(work, "src/hour.mjs", `const shift = (at) => new Date(Date.parse(at) - 5 * 3_600_000).toISOString();
export function hourOf(at) {
  return shift(at).slice(0, 13);
}
export function hourLabel(at) {
  return \`\${shift(at).slice(0, 13)}:00Z\`;
}
`);
  commitAll(work, "the user's own zone");
  const fixed = await check();
  assert.ok(has(failed(fixed), ZONES) && has(failed(fixed), BUSIEST) && has(failed(fixed), QUIET));
  assert.match(detailOf(fixed, ZONES), /does not print the UTC hour in the log/);
});

test("drill 10: test and fix in one commit are refused, and so is a fix that came first", async () => {
  const one = await fresh("10");
  lay(one.drill, "1-reproduce", one.work);
  lay(one.drill, "2-fix", one.work);
  commitAll(one.work, "reproduce and fix");
  const together = await one.check();
  assert.deepEqual(failed(together), [HISTORY]);
  assert.match(detailOf(together, HISTORY), /arrived in the same commit, "reproduce and fix"/);
  assert.match(detailOf(together, HISTORY), /Nothing committed from here on can change that\. Start again with "node tools\/workshop\.mjs start 10 --force"[^\n]*That empties the work folder: copy out what you want to keep first/);

  const two = await fresh("10");
  lay(two.drill, "2-fix", two.work);
  commitAll(two.work, "fix");
  lay(two.drill, "1-reproduce", two.work);
  commitAll(two.work, "tests");
  const late = await two.check();
  assert.deepEqual(failed(late), [HISTORY]);
  assert.match(detailOf(late, HISTORY), /"fix" changed src\/hour\.mjs before any test was committed/);
  assert.match(detailOf(late, HISTORY), /start 10 --force/);
});

test("drill 10: a test that was red for another reason, such as a wrong import, is not a reproduction", async () => {
  const typo = `import { test } from "node:test";
import assert from "node:assert/strict";
import { busiestHour } from "../src/busiest.js";

test("the busiest hour has 4 calls", () => assert.equal(busiestHour([]), null));
`;
  // Red on a typo, then the solution on top with the typo's file deleted: red was never about the bug.
  const { drill, work, check } = await fresh("10");
  put(work, "test/typo.test.mjs", typo);
  commitAll(work, "a failing test");
  const early = await check();
  assert.match(detailOf(early, HISTORY), /At "a failing test" something failed, but not because of the bug\. With the fault taken out of the code, the same things still fail:\n {2}.*typo\.test\.mjs/);
  assert.match(detailOf(early, HISTORY), /Mend the test until it fails for the reason in the report/);
  assert.ok(!detailOf(early, HISTORY).includes("--force"), "nothing is lost yet: the fix has not been committed");

  rmSync(join(work, "test/typo.test.mjs"));
  lay(drill, "1-reproduce", work);
  lay(drill, "2-fix", work);
  commitAll(work, "tests and fix");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [HISTORY]);
  assert.match(detailOf(outcome, HISTORY), /not because of the bug/);
  assert.match(detailOf(outcome, HISTORY), /start 10 --force/);

  // The typo mended while the code is still faulty: now the test is red for the bug, and that commit counts.
  const mended = await fresh("10");
  put(mended.work, "test/typo.test.mjs", typo);
  commitAll(mended.work, "a failing test");
  rmSync(join(mended.work, "test/typo.test.mjs"));
  applySolution(mended.drill, mended.work);
  assert.deepEqual(failed(await mended.check()), []);
});

test("drill 10: a new test that passes on the faulty code is not a reproduction", async () => {
  const { drill, work, check } = await fresh("10");
  put(work, "test/hour.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { hourOf } from "../src/hour.mjs";

test("two calls in the same hour share a key", () => {
  assert.equal(hourOf("2026-11-02T09:00:00Z"), hourOf("2026-11-02T09:59:59Z"));
  assert.notEqual(hourOf("2026-11-02T09:00:00Z"), hourOf("2026-11-02T10:00:00Z"));
});
`);
  put(work, "DIAGNOSIS.md", diagnosis("`hourOf` in `src/hour.mjs` drops the date.", "`node --test test/hour.test.mjs`"));
  commitAll(work, "test hourOf");
  lay(drill, "2-fix", work);
  commitAll(work, "fix");

  const outcome = await check();
  assert.deepEqual(failed(outcome), [PROOF, HISTORY, TESTS, ON_FIRST]);
  assert.match(detailOf(outcome, PROOF), /already passes on the code you started with/);
  assert.match(detailOf(outcome, HISTORY), /At "test hourOf" every test passed, and the bug was still in the code/);
  assert.match(detailOf(outcome, TESTS), /With the faulty file from the start put back in place of yours, all 22 of your tests still pass/);
});

test("drill 10: a diagnosis that blames time zones is answered with what the spec says", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work);
  put(work, "DIAGNOSIS.md", diagnosis("The log is in UTC and the user is in another timezone. `bin/logbook.mjs` should convert each time to local time before it counts."));
  commitAll(work, "diagnosis");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [CAUSE]);
  const detail = detailOf(outcome, CAUSE);
  assert.match(detail, /the times in the log are UTC, and docs\/hours\.md says they are never converted/);
  assert.match(detail, /Cause names bin\/logbook\.mjs\. That is where the report saw it/);

  // Ruling the guess out, in a diagnosis that names the right file, is good work.
  put(work, "DIAGNOSIS.md", diagnosis("Not a time zone problem: the log is UTC and nothing is converted. The date is lost in hour.mjs."));
  commitAll(work, "diagnosis again");
  assert.deepEqual(failed(await check()), []);
});

test("drill 10: a diagnosis has to name the file the fault is in", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work);
  put(work, "DIAGNOSIS.md", diagnosis("The fault is in `src/busiest.mjs`: it adds the calls of both days together."));
  commitAll(work, "diagnosis");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [CAUSE]);
  assert.ok(detailOf(outcome, CAUSE).includes("Cause names src/busiest.mjs. That is where the report saw it. The fault is in something that file uses, and another command uses it too."));

  const files = listFiles(work);
  for (const good of ["`src/hour.mjs` drops the date.", "hourOf (hour.mjs) keeps the hour of the day only", "src/hour: the key has no date. busiest.mjs and quiet.mjs both use it.", "It is ./src/hour.mjs, not a time zone problem."]) {
    assert.equal(causeProblem(good, files), null, good);
  }
  assert.match(causeProblem("busiest.mjs and quiet.mjs both count wrong.", files), /Cause names src\/busiest\.mjs and src\/quiet\.mjs\./);
  assert.match(causeProblem("src/quiet.mjs counts wrong.", files), /Cause names src\/quiet\.mjs\. That command is wrong as well, but the fault is not in its file\./);
  assert.match(causeProblem("`hourOf` drops the date.", files), /does not say which file it is in/);
  assert.match(causeProblem("The hours of two days are added together.", files), /Cause does not name a file/);
  assert.match(causeProblem("`src/read.mjs` reads the times wrong.", files), /Cause names src\/read\.mjs\. The fault is not there/);
  assert.match(causeProblem("`docs/hours.md` is wrong about what an hour is.", files), /The spec is correct/);
  assert.match(causeProblem("A file called busiest-hour.mjs, or src/hours.mjs, is not the one.", files), /Cause does not name a file/);
  for (const zones of ["It is a timezone bug.", "Daylight saving moved the hour.", "The machine's TZ is not UTC.", "Times should be shown in local time."]) {
    assert.match(causeProblem(zones, files), /never converted/, zones);
  }

  put(work, "DIAGNOSIS.md", "# Diagnosis\n\n## Cause\n\n## Proof\nI ran the tests and they failed, then passed.\n");
  commitAll(work, "diagnosis");
  const empty = await check();
  assert.deepEqual(failed(empty), ["DIAGNOSIS.md has two parts: Cause and Proof", CAUSE, PROOF]);
  assert.match(detailOf(empty, "two parts"), /Missing or empty: Cause/);
  assert.match(detailOf(empty, PROOF), /has no test command in it/);
});

test("drill 10: a spec edited to match the bug is caught, and so is a dependency", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work, { upTo: 1 });
  // "Fixing" the report by changing what an hour means, and the failing tests with it.
  edit(work, "docs/hours.md", "An **hour** is one calendar hour of one day, in UTC.", "An **hour** is an hour of the day, in UTC, counted over every day in the log.");
  rmSync(join(work, "test/two-days.test.mjs"));
  put(work, "DIAGNOSIS.md", diagnosis("`docs/hours.md` did not say that the days are added together. Now it does.", "`npm test`"));
  commitAll(work, "say what the code does");
  const outcome = await check();
  const titles = failed(outcome);
  assert.ok(has(titles, "docs/hours.md is unchanged") && has(titles, CAUSE) && has(titles, PROOF) && has(titles, TESTS) && has(titles, BUSIEST) && has(titles, QUIET));
  assert.match(detailOf(outcome, "docs/hours.md is unchanged"), /how a bug becomes a feature/);
  assert.match(detailOf(outcome, CAUSE), /Cause names docs\/hours\.md\. The spec is correct/);

  const other = await fresh("10");
  applySolution(other.drill, other.work);
  edit(other.work, "docs/hours.md", "Every call counts, allowed or denied.", "Every call counts.");
  edit(other.work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"devDependencies\": { \"luxon\": \"3.4.4\" },");
  commitAll(other.work, "tidy");
  const tidy = await other.check();
  assert.deepEqual(failed(tidy), ["docs/hours.md is unchanged", "No dependencies were added"]);
  assert.match(detailOf(tidy, "No dependencies"), /luxon/);
});

/* ------------------------------------------------------------------ the first attempt */

test("drill 10: the first attempt is green and answers the report, and handed in as the work it is a fix at the symptom", async () => {
  const { drill, work, check } = await fresh("10");
  assert.equal(read(drill.dir, `attempts/${FIRST_TRY}/src/busiest.mjs`).includes("hourOf"), false, "it no longer uses the faulty helper, and leaves the helper as it was");
  layAttempt(drill, FIRST_TRY, work);
  const run = nodeTest(work);
  assert.equal(run.failed, 0, run.out);
  assert.equal(run.tests, 23);
  assert.equal(nodeTest(work, ["test/bug-report.test.mjs"]).tests, 2);
  // What the player sees in step 1, and in step 8.
  assert.equal(node(work, ["bin/logbook.mjs", "busiest", "samples/two-days.jsonl"]).out, "2026-11-03T09:00Z 4\n");
  assert.equal(node(work, ["bin/logbook.mjs", "quiet", "samples/two-days.jsonl"]).out, "2026-11-02T08:00Z 2\n");
  assert.equal(expectedHours(read(work, "samples/two-days.jsonl")).quiet, "2026-11-03T14:00Z 1");

  put(work, "DIAGNOSIS.md", diagnosis("`src/busiest.mjs` groups the calls by the hour of the day.", "`node --test test/bug-report.test.mjs`"));
  commitAll(work, "Fix busiest adding up the same hour of two days");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [CAUSE, HISTORY, TESTS, ON_FIRST, QUIET]);
  assert.match(detailOf(outcome, HISTORY), /arrived in the same commit/);
  assert.match(detailOf(outcome, ON_FIRST), /All 23 of your tests pass on the code of the first attempt/);
});

test("drill 10: tests that reach past the report fail on the first attempt, and the line says which", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work);
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  const detail = detailOf(outcome, ON_FIRST);
  assert.match(detail, /^The first attempt made the example in the report come out right\. With your tests on its code, these fail: /);
  assert.match(detail, /quiet does not add 09:00 on one day to 09:00 on the next/);
  assert.doesNotMatch(detail, /busiest does not add|the report: the busiest hour/, "the tests about busiest pass there");

  // A test added after the fix can still be seen failing: on the first attempt.
  const late = await fresh("10");
  put(late.work, "test/report.test.mjs", REPORT_TEST);
  put(late.work, "DIAGNOSIS.md", diagnosis("`src/hour.mjs`: `hourOf` drops the date, so the same hour of two days is one key.", "`node --test test/report.test.mjs`"));
  commitAll(late.work, "a failing test for the report");
  lay(late.drill, "2-fix", late.work);
  commitAll(late.work, "fix");
  assert.deepEqual(failed(await late.check()), [ON_FIRST]);
  put(late.work, "test/quiet-days.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { quietHour } from "../src/quiet.mjs";

test("quiet keeps the same hour of two days apart", () => {
  const at = (day, time) => ({ at: \`2026-11-\${day}T\${time}Z\`, agent: "amy", call: "fs.read", allowed: true });
  assert.deepEqual(quietHour([at("02", "09:10:00"), at("02", "15:00:00"), at("02", "15:01:00"), at("03", "09:30:00"), at("03", "09:31:00")]), { hour: "2026-11-02T09:00Z", calls: 1 });
});
`);
  commitAll(late.work, "a test for quiet");
  const mended = await late.check();
  assert.deepEqual(failed(mended), []);
  assert.match(detailOf(mended, ON_FIRST), /these fail: quiet keeps the same hour of two days apart/);
});

test("drill 10: tests that cannot run on the first attempt are a note, and do not count against the player", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work);
  put(work, "src/key.mjs", "export const SAME_DAY = 13;\n");
  put(work, "test/key.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { SAME_DAY } from "../src/key.mjs";

test("a key is the first 13 characters of a time", () => assert.equal(SAME_DAY, 13));
`);
  for (const file of ["test/two-days.test.mjs"]) rmSync(join(work, file));
  edit(work, "DIAGNOSIS.md", "`node --test test/two-days.test.mjs`", "`node --test`");
  commitAll(work, "other tests");
  const outcome = await check();
  const line = outcome.results.find((r) => r.title === ON_FIRST);
  assert.ok(line.ok && line.note, JSON.stringify(line));
  assert.match(line.detail, /could not be run on the code of the first attempt/);
});

/* ------------------------------------------------------------------ part-way, and good work in another shape */

test("drill 10: part-way through, the lines about the test pass and the lines about the fix do not", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work, { upTo: 1 });
  const outcome = await check();
  assert.deepEqual(failed(outcome), [PROOF, BUSIEST, QUIET]);
  assert.match(detailOf(outcome, PROOF), /does not pass on your finished work yet/);
  assert.match(detailOf(outcome, HISTORY), /At "reproduce", 5 of the 27 tests in the folder failed, and 5 fail only while the fault is in the code\. No change to the code has been committed yet/);

  lay(drill, "2-fix", work);
  const loose = await check();
  assert.deepEqual(failed(loose), ["Everything is committed"]);
  assert.match(detailOf(loose, "Everything is committed"), /src\/hour\.mjs/);
});

test("drill 10: good work in another shape passes", async () => {
  const { work, check } = await fresh("10");
  // A first commit that only tidies a test file is green. The failing test comes next, in its own file.
  edit(work, "test/quiet.test.mjs", "test(\"an empty log has no quiet hour\"", "test(\"an empty log has no quiet hour at all\"");
  commitAll(work, "reword a test");
  put(work, "test/hour.test.mjs", `import { test } from "node:test";
import assert from "node:assert/strict";
import { hourOf } from "../src/hour.mjs";
import { busiestHour } from "../src/busiest.mjs";
import { quietHour } from "../src/quiet.mjs";

const call = (at) => ({ at, agent: "amy", call: "fs.read", allowed: true });

test("hours are counted from 1970, one number each", () => {
  assert.equal(hourOf("1970-01-01T01:30:00Z"), 1);
  assert.equal(hourOf("1970-01-02T01:30:00Z"), 25);
});

test("two days are not added together", () => {
  const entries = ["2026-11-02T09:00:00Z", "2026-11-02T11:00:00Z", "2026-11-02T11:30:00Z", "2026-11-03T09:00:00Z", "2026-11-03T09:01:00Z"].map(call);
  assert.deepEqual(busiestHour(entries), { hour: "2026-11-02T11:00Z", calls: 2 });
  assert.deepEqual(quietHour(entries), { hour: "2026-11-02T09:00Z", calls: 1 });
});
`);
  commitAll(work, "failing tests: an hour belongs to a day");
  put(work, "DIAGNOSIS.md", "\n  # Diagnosis\n\n  ## cause:\n  hour.mjs. hourOf returns the hour of the day only, so the same hour on two days is one key.\n  quiet has the same problem. Time zones have nothing to do with it.\n\n  ## Proof:\n  npm test fails before the fix (2 tests) and passes after it.\n");
  put(work, "BUG.md", `${read(work, "BUG.md")}\nTriage: reproduced. See DIAGNOSIS.md. It is not a time zone problem.\n`);
  commitAll(work, "diagnosis");
  put(work, "src/hour.mjs", `// The hours of a log. See docs/hours.md.

const HOUR = 60 * 60 * 1000;

/** The hour a call was made in: whole hours since 1970, so every hour of every day has its own number. */
export function hourOf(at) {
  return Math.floor(Date.parse(at) / HOUR);
}

/** How an hour is printed: the hour of \`2026-11-02T09:15:04Z\` is \`2026-11-02T09:00Z\`. */
export function hourLabel(at) {
  return \`\${new Date(hourOf(at) * HOUR).toISOString().slice(0, 13)}:00Z\`;
}
`);
  commitAll(work, "hourOf keeps the day");
  put(work, "notes.md", "Scratch notes are the player's own business.\n");
  put(work, ".claude/settings.local.json", "{}\n");
  const loose = uncommitted(work);
  assert.ok(loose.includes("notes.md"));

  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, PROOF), /`npm test` failed on the starting code and passes now/);
  assert.match(detailOf(outcome, HISTORY), /At "failing tests: an hour belongs to a day", 2 of the \d+ tests in the folder failed/);
  assert.match(detailOf(outcome, TESTS), /hours are counted from 1970/);
  assert.deepEqual(uncommitted(work), loose, "the check leaves the folder as it found it");
});

test("drill 10: a fix that moves the helper to another file is still judged by its tests", async () => {
  const { drill, work, check } = await fresh("10");
  applySolution(drill, work, { upTo: 1 });
  // The tests are rewritten so that they do not import the file that is about to go.
  put(work, "test/two-days.test.mjs", REPORT_TEST.replace("import { busiestHour } from \"../src/busiest.mjs\";", "import { busiestHour } from \"../src/busiest.mjs\";\nimport { quietHour } from \"../src/quiet.mjs\";").replace("\n});\n", "\n  assert.deepEqual(quietHour(entries), { hour: \"2026-11-03T14:00Z\", calls: 1 });\n});\n"));
  commitAll(work, "tests through the two commands");
  put(work, "src/hours.mjs", read(drill.dir, "hidden/hour.mjs"));
  rmSync(join(work, "src/hour.mjs"));
  edit(work, "src/busiest.mjs", "\"./hour.mjs\"", "\"./hours.mjs\"");
  edit(work, "src/quiet.mjs", "\"./hour.mjs\"", "\"./hours.mjs\"");
  commitAll(work, "fix, and rename the file");
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, TESTS), /With the fault back in, these fail: the report/);
});
