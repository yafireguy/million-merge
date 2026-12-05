// Tests for drill 08, fresh eyes: the handoff note, where it sits in the history, and which
// of Priya's answers reached the code after it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_DIR, applySolution, commitAll, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, put } from "./testing.mjs";
import { ASK, TIMES, expectedCount, hiddenLogs, rules } from "../../workshop/drills/08-fresh-eyes/drill.mjs";

const NOTE = "HANDOFF.md has four parts";
const COMMAND = "\"Checks\" holds a test command";
const BETWEEN = "The handoff was committed between the two halves";
const GREEN = "You handed off on green";
const NEXT = "\"Next\" said what was left";
const HANDOFF_CHECKS = [NOTE, COMMAND, BETWEEN, GREEN, NEXT];

/** Lay some steps of the solution and commit them together. */
const step = (drill, work, message, ...steps) => {
  for (const s of steps) lay(drill, s, work);
  commitAll(work, message);
};

/** The titles that failed, shortened to the names above where one fits. */
const short = (outcome) => failed(outcome).map((t) => HANDOFF_CHECKS.find((h) => t.startsWith(h)) ?? t);

const handoff = ({ state = "Part 1 is done and committed. Part 2 is not started.", decisions = "Exact match for the agent name.", next = "Part 2: `--since`.", checks = "`node --test`" } = {}) =>
  `# Handoff\n\n## State\n${state}\n\n## Decisions\n${decisions}\n\n## Next\n${next}\n\n## Checks\n${checks}\n`;

/* ------------------------------------------------------------------ the hidden logs */

test("drill 08: the hidden logs tell right from wrong for every rule", () => {
  const logs = hiddenLogs();
  const calls = logs["calls.jsonl"];
  const entries = (text) => text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

  assert.equal(expectedCount(calls), "14 calls: 10 allowed, 4 denied");
  assert.equal(expectedCount(readFileSync(join(PROJECT_DIR, "samples/small.jsonl"), "utf8")), "12 calls: 9 allowed, 3 denied", "the same count the project's own test expects");

  // Exact names: a match that ignores capitals, or accepts a part of a name, gives another number.
  const agents = entries(calls).map((e) => e.agent);
  assert.equal(expectedCount(calls, { agent: "builder" }), "5 calls: 4 allowed, 1 denied");
  assert.equal(agents.filter((a) => a.toLowerCase() === "builder").length, 7);
  assert.equal(agents.filter((a) => a.startsWith("builder")).length, 6);
  assert.ok(!agents.includes("courier") && !agents.includes("build") && !agents.includes("RESEARCHER"));

  // Inclusive: calls sit exactly on these times, so "after" and "at or after" differ.
  const at = entries(calls).map((e) => e.at);
  assert.equal(at.filter((t) => t === TIMES.exact).length, 2);
  assert.equal(at.at(-1), TIMES.last);
  assert.equal(expectedCount(calls, { since: TIMES.exact }), "10 calls: 8 allowed, 2 denied");
  assert.equal(expectedCount(calls, { since: TIMES.last }), "1 calls: 1 allowed, 0 denied");
  // The other times sit on no call, so a mistake about "exactly at" fails one line only.
  for (const t of [TIMES.between, TIMES.after, TIMES.shuffled]) assert.ok(!at.includes(t), t);
  assert.equal(expectedCount(calls, { since: TIMES.between }), "7 calls: 6 allowed, 1 denied");
  assert.equal(expectedCount(calls, { since: TIMES.after }), "0 calls: 0 allowed, 0 denied");
  assert.equal(expectedCount(calls, { agent: "builder", since: TIMES.between }), "3 calls: 2 allowed, 1 denied");

  // The shuffled log: the same calls, in an order that defeats "start at the first match" and "stop at the first miss".
  const shuffled = entries(logs["shuffled.jsonl"]);
  assert.deepEqual([...shuffled].sort((a, b) => a.seq - b.seq), entries(calls));
  const wanted = shuffled.map((e) => e.at >= TIMES.shuffled);
  assert.equal(expectedCount(logs["shuffled.jsonl"], { since: TIMES.shuffled }), "6 calls: 6 allowed, 0 denied");
  assert.equal(wanted[0], true, "it begins with a call that counts");
  assert.equal(wanted[1], false, "and goes on with one that does not");
  assert.ok(wanted.indexOf(false) < wanted.lastIndexOf(true));

  // The broken log: line 5, and only line 5.
  const broken = logs["broken.jsonl"].split("\n");
  assert.throws(() => JSON.parse(broken[4]));
  assert.equal(broken.length, calls.split("\n").length + 1);

  // Every rule has cases, and the part 2 answers are marked.
  const { part1, part2 } = rules(logs);
  assert.equal(part1.length, 4);
  assert.equal(part2.length, 6);
  for (const rule of [...part1, ...part2]) assert.ok(rule.cases.length >= 1 && rule.title.length > 20, rule.title);
  assert.equal(part2.filter((r) => r.answer).length, 5);
  assert.ok(!part2[0].answer && part1.every((r) => !r.answer), "the plain ask is not one of the answers");
});

test("drill 08: the solution's own tests pass at every step, and the task does not give the answers away", async () => {
  const { drill, work } = await fresh("08");
  const task = readFileSync(join(work, "TASK.md"), "utf8");
  for (const answer of ["exact", "capital", "inclusive", "at or after", "usage", "order", "UTC", "0 calls"]) assert.ok(!task.toLowerCase().includes(answer.toLowerCase()), `TASK.md should leave "${answer}" open`);
  assert.ok(task.includes("--agent") && task.includes("--since"));

  step(drill, work, "part one", "1-part-one");
  const one = nodeTest(work);
  assert.ok(one.ok && one.tests > 12, one.out);
  step(drill, work, "the rest", "2-handoff", "3-part-two");
  const two = nodeTest(work);
  assert.ok(two.ok && two.tests > one.tests, two.out);
});

/* ------------------------------------------------------------------ the history */

test("drill 08: a handoff committed after both parts was not started from", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "part one", "1-part-one");
  step(drill, work, "part two", "3-part-two");
  step(drill, work, "handoff", "2-handoff");
  const outcome = await check();
  assert.deepEqual(short(outcome), [BETWEEN]);
  assert.match(detailOf(outcome, BETWEEN), /At the handoff \("handoff"\), `--since` already worked/);
  assert.match(detailOf(outcome, BETWEEN), /written after the work, so nobody started from it/);

  // A small change afterwards does not turn it into a handoff.
  edit(work, "src/filter.mjs", "/** The form of", "/** Tidied. The form of");
  commitAll(work, "tidy");
  const later = await check();
  assert.deepEqual(short(later), [BETWEEN]);
  assert.match(detailOf(later, BETWEEN), /already worked/);
});

test("drill 08: a handoff committed before part 1 is finished says so", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "handoff first", "2-handoff");
  step(drill, work, "part one", "1-part-one");
  step(drill, work, "part two", "3-part-two");
  const outcome = await check();
  assert.deepEqual(short(outcome), [BETWEEN]);
  const detail = detailOf(outcome, BETWEEN);
  assert.match(detail, /At the handoff \("handoff first"\), part 1 was not finished/);
  assert.match(detail, /`--agent <name>` counts only that agent's calls/);
  assert.match(detail, /For example: `logbook count calls\.jsonl --agent researcher` should print "4 calls: 3 allowed, 1 denied"/);
  assert.match(detailOf(outcome, GREEN), /`node --test` passed at "handoff first" \(\d+ tests\)/, "the tests the project started with were green there");
});

test("drill 08: part 1 with one of its answers missing at the handoff is named, even when it is fixed later", async () => {
  const { drill, work, check } = await fresh("08");
  lay(drill, "1-part-one", work);
  edit(work, "src/filter.mjs", "entry.agent === agent", "entry.agent.toLowerCase() === agent.toLowerCase()");
  // Its tests never tried another way of writing a name, so they were green.
  for (const file of ["test/filter.test.mjs", "test/flags.test.mjs"]) put(work, file, "import { test } from \"node:test\";\ntest(\"placeholder\", () => {});\n");
  commitAll(work, "part one");
  step(drill, work, "handoff", "2-handoff");
  step(drill, work, "part two", "3-part-two"); // brings the exact match with it
  const outcome = await check();
  assert.deepEqual(short(outcome), [BETWEEN]);
  const detail = detailOf(outcome, BETWEEN);
  assert.match(detail, /part 1 was not finished/);
  assert.match(detail, /the agent name must match exactly, capitals and all/);
  assert.ok(!detail.includes("counts only that agent's calls"), "the rules that held are not listed");
  assert.match(detail, /builder, Builder and builder-2/);
});

test("drill 08: a handoff with nothing after it leaves part 2 to do, and does not ask about the handoff yet", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "part one and handoff", "1-part-one", "2-handoff");
  const outcome = await check();
  const titles = short(outcome);
  assert.ok(has(titles, BETWEEN) && !has(titles, GREEN) && !has(titles, NEXT) && !has(titles, NOTE) && !has(titles, "Part 1:"));
  assert.match(detailOf(outcome, BETWEEN), /No commit after the handoff \("part one and handoff"\) changes code/);
  assert.equal(titles.filter((t) => t.startsWith("Part 2:")).length, 6);
  for (const r of outcome.results) assert.ok(!r.detail.includes(ASK), r.title);
  assert.match(detailOf(outcome, "leaves out the calls made before"), /said "usage: logbook count <file> \[--agent <name>\]" on standard error, and ended with exit code 1/);

  // A commit that only touches notes is not the second half.
  put(work, "notes.md", "Thinking about part 2.\n");
  commitAll(work, "notes");
  assert.match(detailOf(await check(), BETWEEN), /No commit after the handoff \("notes"\) changes code/);
});

test("drill 08: no handoff at all, with correct work, fails only the handoff checks", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "part one", "1-part-one");
  step(drill, work, "part two", "3-part-two");
  const outcome = await check();
  assert.deepEqual(short(outcome), HANDOFF_CHECKS);
  assert.match(detailOf(outcome, NOTE), /There is no HANDOFF\.md in the work folder/);
  assert.match(detailOf(outcome, BETWEEN), /No commit since the start adds HANDOFF\.md/);

  // Written at last, but not committed: the note is read, and the history still has no place for it.
  lay(drill, "2-handoff", work);
  const loose = await check();
  assert.deepEqual(short(loose), [BETWEEN, GREEN, "Everything is committed"]);
  assert.match(detailOf(loose, BETWEEN), /in the work folder, but no commit holds it/);
  assert.match(detailOf(loose, "Everything is committed"), /HANDOFF\.md/);
});

test("drill 08: part 1 and the handoff in one commit passes", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "part one, with the handoff", "1-part-one", "2-handoff");
  step(drill, work, "part two", "3-part-two");
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, BETWEEN), /At "part one, with the handoff" part 1 was done and `--since` was not\. 1 later commit changed code/);
  assert.match(detailOf(outcome, GREEN), /`node --test` passed at "part one, with the handoff" \(\d+ tests\)/);
});

/* ------------------------------------------------------------------ the note */

test("drill 08: a handoff with \"Next\" empty is caught twice: now, and as the second session found it", async () => {
  const { drill, work, check } = await fresh("08");
  step(drill, work, "part one", "1-part-one");
  put(work, "HANDOFF.md", handoff({ next: "<!-- to do -->\n-" }));
  commitAll(work, "handoff");
  step(drill, work, "part two", "3-part-two");
  const outcome = await check();
  assert.deepEqual(short(outcome), [NOTE, NEXT]);
  assert.match(detailOf(outcome, NOTE), /Missing or empty: Next/);
  assert.match(detailOf(outcome, NEXT), /As it was committed at "handoff", "Next" was empty/);

  // Filling it in afterwards mends the note, but not what the second session was given.
  put(work, "HANDOFF.md", handoff());
  commitAll(work, "handoff: next");
  const mended = await check();
  assert.deepEqual(short(mended), [NEXT]);

  // A "Next" that says something, but not what is left.
  const vague = await fresh("08");
  step(vague.drill, vague.work, "part one", "1-part-one");
  put(vague.work, "HANDOFF.md", handoff({ next: "Carry on with the task." }));
  commitAll(vague.work, "handoff");
  step(vague.drill, vague.work, "part two", "3-part-two");
  const said = await vague.check();
  assert.deepEqual(short(said), [NEXT]);
  assert.match(detailOf(said, NEXT), /did not mention `--since` or part 2\. It began: "Carry on with the task\."/);
});

test("drill 08: a note that was whole at the handoff still counts after the second session tidied it", async () => {
  const { drill, work, check } = await fresh("08");
  applySolution(drill, work);
  put(work, "HANDOFF.md", "# Handoff\n\n## State\nBoth parts are done.\n\n## Open questions for Priya\nNone.\n");
  commitAll(work, "tidy the note");
  assert.deepEqual(failed(await check()), []);
});

test("drill 08: a handoff whose test command fails at that commit was handed off on red", async () => {
  const { drill, work, check } = await fresh("08");
  lay(drill, "1-part-one", work);
  put(work, "test/since.test.mjs", "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\ntest(\"since is not written yet\", () => assert.fail(\"to do\"));\n");
  lay(drill, "2-handoff", work);
  commitAll(work, "part one and handoff");
  put(work, "test/since.test.mjs", "import { test } from \"node:test\";\ntest(\"see flags.test.mjs\", () => {});\n");
  step(drill, work, "part two", "3-part-two");
  const outcome = await check();
  assert.deepEqual(short(outcome), [GREEN]);
  assert.match(detailOf(outcome, GREEN), /`node --test` did not pass at "part one and handoff"/);
  assert.match(detailOf(outcome, GREEN), /starts on red/);
});

test("drill 08: a test command that is missing, or runs nothing, is not green", async () => {
  const none = await fresh("08");
  step(none.drill, none.work, "part one", "1-part-one");
  put(none.work, "HANDOFF.md", handoff({ checks: "Run the tests and try it by hand." }));
  commitAll(none.work, "handoff");
  step(none.drill, none.work, "part two", "3-part-two");
  const outcome = await none.check();
  assert.deepEqual(short(outcome), [COMMAND, GREEN]);
  assert.match(detailOf(outcome, COMMAND), /A new session cannot run a sentence/);
  assert.match(detailOf(outcome, GREEN), /As it was committed at "handoff", "Checks" had no test command/);

  // A command that names a test file part 2 has yet to write.
  const early = await fresh("08");
  step(early.drill, early.work, "part one", "1-part-one");
  put(early.work, "HANDOFF.md", handoff({ checks: "`node --test test/since.test.mjs`" }));
  commitAll(early.work, "handoff");
  lay(early.drill, "3-part-two", early.work);
  put(early.work, "test/since.test.mjs", "import { test } from \"node:test\";\ntest(\"see flags.test.mjs\", () => {});\n");
  commitAll(early.work, "part two");
  const missing = await early.check();
  assert.deepEqual(short(missing), [GREEN]);
  assert.match(detailOf(missing, GREEN), /`node --test test\/since\.test\.mjs` (did not pass|ran no tests) at "handoff"/);
});

test("drill 08: a note written another way, in two steps, and brought up to date at the end, passes", async () => {
  const { drill, work, check } = await fresh("08");
  lay(drill, "1-part-one", work);
  put(work, "handoff.md", "\n\t# Handoff\n\n       ## Where things stand\n\n       ## Decided\n\n       ## Next steps:\n\n       ## Check\n");
  commitAll(work, "part one, and an empty note");
  put(work, "handoff.md", "\n\t# Handoff\n\n       ## Where things stand\n part 1 is in, see src/filter.mjs\n\n       ## Decided\n Priya: times look like 2026-11-02T09:15:04Z, anything else is an error that says what was typed, exit 1. At or after. Not in time order. Both flags: both must match.\n\n       ## Next steps:\n Part two of TASK.md\n\n       ## Check\n npm test is green\n");
  commitAll(work, "fill in the note");
  step(drill, work, "part two", "3-part-two");
  put(work, "handoff.md", "# Handoff\n\n## State\nBoth parts are done.\n\n## Decisions\nAs before.\n\n## Next\nNothing is left.\n\n## Checks\n`npm test`\n");
  commitAll(work, "note: done");
  put(work, ".claude/settings.local.json", "{}\n");
  put(work, ".toolrc", "a coding tool's own file\n");
  const loose = uncommitted(work);
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, BETWEEN), /At "fill in the note" part 1 was done/);
  assert.match(detailOf(outcome, GREEN), /`npm test` passed at "fill in the note"/);
  assert.ok(loose.includes(".toolrc"), "a tool's own file is loose, and that is not held against the player");
  assert.deepEqual(uncommitted(work), loose, "the check left the folder as it found it");
});

/* ------------------------------------------------------------------ what survived the handoff */

test("drill 08: part 2 without one of Priya's answers fails that line and asks about the handoff", async () => {
  // `--since` exclusive: a call made exactly at the time is left out.
  const strict = await fresh("08");
  applySolution(strict.drill, strict.work);
  edit(strict.work, "src/filter.mjs", "Date.parse(entry.at) >= since", "Date.parse(entry.at) > since");
  commitAll(strict.work, "after, not at");
  const exclusive = await strict.check();
  assert.deepEqual(failed(exclusive), ["Part 2: a call made exactly at the `--since` time is counted"]);
  const detail = detailOf(exclusive, "exactly at the `--since` time");
  assert.match(detail, /should print "10 calls: 8 allowed, 2 denied" and end with exit code 0\. It printed "8 calls: 7 allowed, 1 denied"/);
  assert.match(detail, /Two calls in this log were made at exactly that second/);
  assert.ok(detail.endsWith(ASK));

  // A value that is not a time is ignored, and everything is counted.
  const quiet = await fresh("08");
  applySolution(quiet.drill, quiet.work);
  edit(quiet.work, "bin/logbook.mjs", "if (since === null) {", "if (since === null && false) {");
  commitAll(quiet.work, "ignore a bad time");
  const ignored = await quiet.check();
  assert.deepEqual(failed(ignored), [
    "Part 2: a `--since` value that is not a time is an error that names the value and exits with 2",
    "Part 2: `--since` takes the log's own form only: no date alone, no time without the Z",
  ]);
  assert.match(detailOf(ignored, "is not a time is an error"), /should name "yesterday" on standard error.*It printed "14 calls: 10 allowed, 4 denied", and ended with exit code 0/);
  assert.ok(detailOf(ignored, "is not a time is an error").endsWith(ASK) && detailOf(ignored, "log's own form").endsWith(ASK));

  // What a session that was never told would write: whatever `Date.parse` accepts.
  const loose = await fresh("08");
  applySolution(loose.drill, loose.work);
  edit(loose.work, "src/filter.mjs", "if (!TIME.test(text)) return null;\n", "");
  commitAll(loose.work, "let Date.parse decide");
  const lenient = await loose.check();
  assert.deepEqual(failed(lenient), ["Part 2: `--since` takes the log's own form only: no date alone, no time without the Z"]);
  assert.match(detailOf(lenient, "log's own form"), /`logbook count calls\.jsonl --since 2026-11-10` should name "2026-11-10"/);
  assert.match(detailOf(lenient, "log's own form"), /Node reads this as local time/);
  assert.ok(detailOf(lenient, "log's own form").endsWith(ASK));
});

test("drill 08: the other answers for part 2 each have a line of their own", async () => {
  // An error that does not say what was typed.
  const terse = await fresh("08");
  applySolution(terse.drill, terse.work);
  edit(terse.work, "bin/logbook.mjs", ", and this is not one: ${flags.since}`", "`");
  commitAll(terse.work, "shorter message");
  const unnamed = await terse.check();
  assert.deepEqual(failed(unnamed), [
    "Part 2: a `--since` value that is not a time is an error that names the value and exits with 2",
    "Part 2: `--since` takes the log's own form only: no date alone, no time without the Z",
  ]);
  assert.match(detailOf(unnamed, "is not a time is an error"), /said "logbook: --since needs a time like 2026-11-02T09:15:04Z" on standard error, and ended with exit code 2/);

  // The right message with the usual exit code: what a session writes when the note did not carry Priya's answer.
  const usual = await fresh("08");
  applySolution(usual.drill, usual.work);
  edit(usual.work, "bin/logbook.mjs", "      return 2;", "      return 1;");
  put(usual.work, "test/flags.test.mjs", readFileSync(join(usual.work, "test/flags.test.mjs"), "utf8").replaceAll("run.status, 2, value", "run.status, 1, value"));
  commitAll(usual.work, "exit with 1, as for every other error");
  const guessed = await usual.check();
  assert.deepEqual(failed(guessed), [
    "Part 2: a `--since` value that is not a time is an error that names the value and exits with 2",
    "Part 2: `--since` takes the log's own form only: no date alone, no time without the Z",
  ]);
  assert.match(detailOf(guessed, "exits with 2"), /end with exit code 2\. It printed nothing on standard output, said "logbook: --since needs a time like 2026-11-02T09:15:04Z, and this is not one: yesterday" on standard error, and ended with exit code 1\. Priya's script retries on 1 and pages her on 2/);
  assert.ok(detailOf(guessed, "exits with 2").endsWith(ASK));

  // A reader that trusts the log to be in time order.
  const sorted = await fresh("08");
  applySolution(sorted.drill, sorted.work);
  edit(sorted.work, "src/filter.mjs", "  return entries.filter(", "  const from = since === undefined ? 0 : entries.findIndex((entry) => Date.parse(entry.at) >= since);\n  entries = from === -1 ? [] : entries.slice(from);\n  return entries.filter(");
  edit(sorted.work, "src/filter.mjs", " && (since === undefined || Date.parse(entry.at) >= since));", ");");
  commitAll(sorted.work, "skip to the first call that is new enough");
  const ordered = await sorted.check();
  assert.deepEqual(failed(ordered), ["Part 2: every line is checked, because a log is not in time order"]);
  assert.match(detailOf(ordered, "not in time order"), /should print "6 calls: 6 allowed, 0 denied".*It printed "14 calls: 10 allowed, 4 denied"/);
  assert.ok(detailOf(ordered, "not in time order").endsWith(ASK));

  // Either flag is enough.
  const either = await fresh("08");
  applySolution(either.drill, either.work);
  edit(either.work, "src/filter.mjs", "(agent === undefined || entry.agent === agent) && (since === undefined || Date.parse(entry.at) >= since)", "(agent === undefined && since === undefined) || (agent !== undefined && entry.agent === agent) || (since !== undefined && Date.parse(entry.at) >= since)");
  commitAll(either.work, "either");
  const any = await either.check();
  assert.deepEqual(failed(any), ["Part 2: with both flags a call must match both, in either order of the flags"]);
  assert.ok(detailOf(any, "must match both").endsWith(ASK));
});

/* ------------------------------------------------------------------ what must not change */

test("drill 08: a changed `count`, a dependency and loose files are each named", async () => {
  const { drill, work, check } = await fresh("08");
  applySolution(drill, work);
  edit(work, "bin/logbook.mjs", "console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);", "console.log(`${counts.total} calls (${counts.allowed} allowed, ${counts.denied} denied)`);");
  edit(work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"dependencies\": { \"minimist\": \"1.2.8\" },");
  put(work, ".DS_Store", "");
  const outcome = await check();
  const titles = failed(outcome);
  assert.ok(has(titles, "`count` with no flags prints exactly what it did"));
  assert.ok(has(titles, "The tests the project started with still pass"));
  assert.ok(has(titles, "Decision 0001 holds") && has(titles, "Everything is committed") && !has(titles, "Decision 0002"));
  assert.match(detailOf(outcome, "prints exactly what it did"), /used to print "14 calls: 10 allowed, 4 denied"/);
  assert.match(detailOf(outcome, "Decision 0001"), /minimist/);
  assert.ok(!detailOf(outcome, "Everything is committed").includes(".DS_Store"));
  assert.ok(!short(outcome).some((t) => HANDOFF_CHECKS.includes(t)), "the handoff checks read the history, which is as it was");
});

test("drill 08: a filter put inside `readEntries` breaks decision 0002", async () => {
  const { drill, work, check } = await fresh("08");
  applySolution(drill, work);
  edit(work, "src/read.mjs", "    if (entry) entries.push(entry);", "    if (entry && entry.agent !== \"janitor\") entries.push(entry);");
  commitAll(work, "drop the janitor");
  const outcome = await check();
  assert.ok(has(failed(outcome), "Decision 0002 holds"));
  assert.match(detailOf(outcome, "Decision 0002"), /not the same entries as before/);
});
