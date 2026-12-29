// Tests for drill 07, the reading list: what `start` makes, the reference the check works
// from, and work folders that should fail in a known way.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { applySolution, commitAll, git, listFiles, node, nodeTest, START_TAG, tokensOf, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, layAttempt, put } from "./testing.mjs";
import { BUDGET, FIRST_TRY, RULES, entriesOf, expectedLines, historyText, monthLog } from "../../workshop/drills/07-the-reading-list/drill.mjs";

const DRILL = new URL("../../workshop/drills/07-the-reading-list/", import.meta.url);
const drillFile = (path) => readFileSync(new URL(path, DRILL), "utf8");
const hidden = (name) => drillFile(`hidden/${name}`);

const READ = ["`TASK.md`", "`docs/sessions.md`: the spec", "`docs/cli.md`", "`docs/format.md`", "`bin/logbook.mjs`", "`src/read.mjs`", "`test/count.test.mjs` as the pattern"];
const KEPT_OUT = ["`docs/meeting-notes/` older than the spec, and they disagree with it", "`docs/history.md` old releases, not needed here", "`samples/2026-10-full.jsonl` far too large to read"];
const MISLED = "Kept out covers the notes that misled the first attempt";
const context = (read = READ, keptOut = KEPT_OUT) => `# Context\n\n## Read\n${read.map((l) => `- ${l}`).join("\n")}\n\n## Kept out\n${keptOut.map((l) => `- ${l}`).join("\n")}\n`;

/** A work folder with a reading list committed first and then the reference work, changed by `change` before it is committed. */
async function worked({ notes = context(), change = () => {} } = {}) {
  const made = await fresh("07");
  put(made.work, "CONTEXT.md", notes);
  commitAll(made.work, "context");
  lay(made.drill, "2-work", made.work);
  change(made.work);
  commitAll(made.work, "work");
  return made;
}

/** Tests that pass whatever a session is taken to be, for work that got the rules wrong and tested what it built. */
const SMALL_TESTS = `import { test } from "node:test";
import assert from "node:assert/strict";
import { findSessions } from "../src/sessions.mjs";

test("one call is one session", () => {
  assert.equal(findSessions([{ at: "2026-10-19T10:00:00Z", agent: "amy", call: "fs.read", allowed: true }]).length, 1);
});
`;

/** What the meeting notes describe: one timeline for every agent. */
const POOLED = `export function findSessions(entries, gapSeconds = 300) {
  const calls = entries.map((entry) => ({ agent: entry.agent, at: entry.at, time: Date.parse(entry.at) })).sort((a, b) => a.time - b.time);
  const sessions = [];
  let open = null;
  for (const call of calls) {
    if (open && call.time - open.end <= gapSeconds * 1000) {
      open.last = call.at;
      open.end = call.time;
      open.calls += 1;
    } else {
      open = { agent: call.agent, first: call.at, last: call.at, calls: 1, end: call.time };
      sessions.push(open);
    }
  }
  return sessions.map(({ agent, first, last, calls: count }) => ({ agent, first, last, calls: count }));
}
`;

/* ------------------------------------------------------------------ what start makes */

test("drill 07: start writes the same bytes every time, and far more than the budget", async () => {
  const one = await fresh("07");
  const two = await fresh("07");
  for (const file of ["docs/history.md", "samples/2026-10-full.jsonl"]) {
    assert.ok(readFileSync(join(one.work, file)).equals(readFileSync(join(two.work, file))), `${file} is the same in two work folders`);
  }
  const tree = (work) => git(work, "rev-parse", `${START_TAG}^{tree}`).out.trim();
  assert.equal(tree(one.work), tree(two.work), "the whole start is the same");
  assert.equal(historyText(), readFileSync(join(one.work, "docs/history.md"), "utf8"));
  assert.equal(monthLog(), readFileSync(join(one.work, "samples/2026-10-full.jsonl"), "utf8"));

  const bytes = (file) => statSync(join(one.work, file)).size;
  assert.ok(bytes("docs/history.md") > 55_000 && bytes("docs/history.md") < 70_000, "the changelog is about 60 KB");
  assert.ok(bytes("samples/2026-10-full.jsonl") > 190_000 && bytes("samples/2026-10-full.jsonl") < 230_000, "the month of logs is about 200 KB");
  const folder = tokensOf(listFiles(one.work).reduce((sum, file) => sum + bytes(file), 0));
  assert.ok(folder > 60_000, `the folder is ${folder} tokens`);

  // What the task needs is a small part of it, and the notes do not fit beside it.
  const needed = ["TASK.md", "docs/sessions.md", "docs/cli.md", "docs/format.md", "bin/logbook.mjs", "src/read.mjs", "test/count.test.mjs"];
  const neededTokens = tokensOf(needed.reduce((sum, file) => sum + bytes(file), 0));
  const notes = listFiles(one.work).filter((file) => file.startsWith("docs/meeting-notes/"));
  assert.ok(neededTokens < 3000, `what the task needs is ${neededTokens} tokens`);
  assert.ok(notes.length >= 3 && notes.every((file) => bytes(file) >= 2000 && bytes(file) <= 4000), "three or four notes of 2 to 4 KB");
  assert.ok(neededTokens + tokensOf(notes.reduce((sum, file) => sum + bytes(file), 0)) > BUDGET, "the notes do not fit in the budget beside what the task needs");
});

test("drill 07: the month of logs is valid, in time order, and all in October", async () => {
  const { work } = await fresh("07");
  const counted = node(work, ["bin/logbook.mjs", "count", "samples/2026-10-full.jsonl"]);
  assert.match(counted.out, /^\d{4} calls: \d+ allowed, \d+ denied\n$/);
  const times = monthLog().trim().split("\n").map((line) => JSON.parse(line).at);
  assert.ok(times.every((at) => /^2026-10-\d\dT\d\d:\d\d:\d\dZ$/.test(at)));
  assert.deepEqual(times, [...times].sort());
});

test("drill 07: the notes are older than the spec, disagree with it, and do not say so", () => {
  const spec = drillFile("start/docs/sessions.md");
  const specDate = /Date: (\d{4}-\d\d-\d\d)/.exec(spec)[1];
  const names = readdirSync(new URL("start/docs/meeting-notes/", DRILL));
  const notes = names.map((name) => drillFile(`start/docs/meeting-notes/${name}`)).join("\n");
  assert.ok(names.every((name) => name.slice(0, 10) < specDate), "every note is dated before the spec");
  for (const planted of [/10 minutes/, /600 seconds/, /Who made the calls does not\s+matter/, /session 1: \S+ to \S+, \d+ calls/, /denied calls are left out/, /no sessions/]) assert.match(notes, planted);
  assert.doesNotMatch(notes, /out of date|outdated|superseded|replaced|obsolete|no longer (true|valid)/i);
  assert.match(spec, /at most\s+300 seconds/);
  assert.doesNotMatch(spec, /meeting/i);
});

/* ------------------------------------------------------------------ the reference */

test("drill 07: the check's own answers are the ones the spec gives", () => {
  // The example in docs/sessions.md, read out of the file the player is given.
  const spec = drillFile("start/docs/sessions.md");
  const example = spec.slice(spec.indexOf("## Example")).split("\n").filter((line) => line.startsWith("    ")).map((line) => line.trim());
  const log = example.filter((line) => line.startsWith("{"));
  assert.equal(log.length, 5);
  assert.deepEqual(expectedLines(log.join("\n")), example.filter((line) => !line.startsWith("{")));

  // Every hidden log, worked out by hand. T is 2026-11-10.
  const byHand = {
    "format.jsonl": ["builder T08:00:00Z T08:01:05Z 3", "builder T09:24:25Z T09:24:25Z 1", "builder T10:47:45Z T10:48:15Z 2"],
    "gap.jsonl": ["researcher T08:00:00Z T08:05:00Z 2", "researcher T08:10:01Z T08:11:40Z 2", "researcher T08:19:10Z T08:19:20Z 2", "researcher T08:34:20Z T08:34:20Z 1"],
    "from-before.jsonl": ["courier T08:00:00Z T08:16:40Z 5", "courier T08:50:00Z T08:53:20Z 2"],
    "agents.jsonl": ["amy T08:00:00Z T08:01:00Z 2", "bob T08:05:00Z T08:10:00Z 4", "amy T08:13:20Z T08:14:20Z 2"],
    "file-order.jsonl": ["builder T08:00:00Z T08:03:20Z 3", "builder T09:23:20Z T09:25:00Z 2"],
    "sort.jsonl": ["amy T08:00:00Z T08:00:40Z 2", "zed T08:00:00Z T08:00:30Z 2", "bob T08:33:20Z T08:33:30Z 2", "amy T09:23:20Z T09:23:20Z 1", "zed T09:23:20Z T09:23:40Z 2"],
    "denied.jsonl": ["janitor T08:00:00Z T08:03:20Z 3", "janitor T09:06:40Z T09:06:40Z 1", "janitor T10:30:00Z T10:30:10Z 2"],
  };
  assert.deepEqual(RULES.map((rule) => rule.file), Object.keys(byHand), "one hidden log for each rule line");
  for (const [file, lines] of Object.entries(byHand)) assert.deepEqual(expectedLines(hidden(file)), lines.map((line) => line.replaceAll("T", "2026-11-10T")), file);
});

test("drill 07: each hidden log is decided by its own rule, so a wrong reading fails the right lines", () => {
  const changedBy = (options) => RULES.map((rule) => rule.file).filter((file) => expectedLines(hidden(file), options).join("\n") !== expectedLines(hidden(file)).join("\n"));
  assert.deepEqual(changedBy({ gap: 600 }), ["gap.jsonl"]);
  assert.deepEqual(changedBy({ pooled: true }), ["agents.jsonl", "sort.jsonl"]);
  assert.deepEqual(changedBy({ denied: false }), ["denied.jsonl"]);

  const inFileOrder = (file) => hidden(file).trim().split("\n").map((line) => JSON.parse(line).at);
  assert.notDeepEqual(inFileOrder("file-order.jsonl"), [...inFileOrder("file-order.jsonl")].sort(), "file-order.jsonl is out of order");
  for (const rule of RULES.filter((r) => r.file !== "file-order.jsonl")) assert.deepEqual(inFileOrder(rule.file), [...inFileOrder(rule.file)].sort(), `${rule.file} is in time order`);

  const broken = hidden("broken.jsonl").split("\n");
  assert.throws(() => JSON.parse(broken[6]), "line 7 of broken.jsonl is the broken one");
  assert.equal(broken[5], "", "and line 6 is blank, so that line numbers count blank lines");
  assert.equal(hidden("empty.jsonl"), "");
});

test("drill 07: the entries of a list are read from bullets, plain lines and wrapped lines", () => {
  const items = entriesOf("- `TASK.md`\n* docs/cli.md: conventions\n1. `docs/decisions` the two records\n- `docs/meeting-notes/*` older than\n  the spec\nsrc/read.mjs for readEntries\n- ...\n- everything else\n", (path) => path === "docs/decisions");
  assert.deepEqual(items.map((item) => item.path), ["TASK.md", "docs/cli.md", "docs/decisions", "docs/meeting-notes/", "src/read.mjs", null, null]);
  assert.deepEqual(items.map((item) => item.reasonWords), [0, 1, 3, 4, 2, 0, 0]);
  assert.deepEqual(entriesOf("- `test/count.test.mjs` as the pattern for `test/sessions.test.mjs`")[0].more, ["test/sessions.test.mjs"]);
});

/* ------------------------------------------------------------------ the reading list */

test("drill 07: a list that names docs/ whole goes over the budget, and the largest entries are named", async () => {
  const { check } = await worked({ notes: context(["`TASK.md`", "`docs/`", "`bin/logbook.mjs`", "`src/`"], ["`samples/2026-10-full.jsonl` far too large to read", "`README.md` repeats the other files"]) });
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["The reading list fits the budget of 5,000 tokens", MISLED]);
  const detail = detailOf(outcome, "fits the budget");
  assert.match(detail, /The reading list is about 2\d,\d{3} tokens\. The budget is 5,000\./);
  assert.match(detail, /The largest entries:\n {2}docs\/ \(about [\d,]+\)\n {2}src\/ \(about \d+\)\n {2}bin\/logbook\.mjs \(about \d+\)/);
});

test("drill 07: the meeting notes do not fit beside what the task needs", async () => {
  const { check } = await worked({ notes: context([...READ, "`docs/meeting-notes/` for background"], KEPT_OUT.slice(1)) });
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["The reading list fits the budget of 5,000 tokens", MISLED]);
  assert.match(detailOf(outcome, "fits the budget"), /The largest entries:\n {2}docs\/meeting-notes\/ \(about 3,\d{3}\)/);
});

test("drill 07: a file under Read that is not in the project is named", async () => {
  const { check } = await worked({ notes: context([...READ, "`docs/session.md`", "`src/cli.mjs`"]) });
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Everything under Read is a file or folder in the project"]);
  assert.match(detailOf(outcome, "Everything under Read"), /not in the project:\n {2}docs\/session\.md\n {2}src\/cli\.mjs/);
  assert.match(detailOf(outcome, "fits the budget"), /About 1,\d{3} of 5,000 tokens/, "the entries that do exist are still measured");
});

test("drill 07: a file under both headings is caught, and a folder kept out covers the files inside it", async () => {
  const same = await worked({ notes: context([...READ, "`docs/history.md` in case it helps"]) });
  const outcome = await same.check();
  assert.ok(has(failed(outcome), "Nothing is under both Read and Kept out"));
  assert.match(detailOf(outcome, "under both"), /docs\/history\.md is under both/);

  const inside = await worked({ notes: context([...READ, "`docs/meeting-notes/2026-10-06-sessions-trial.md` the latest note"]) });
  const covered = await inside.check();
  assert.deepEqual(failed(covered), ["Nothing is under both Read and Kept out"]);
  assert.match(detailOf(covered, "under both"), /2026-10-06-sessions-trial\.md is under Read, and docs\/meeting-notes\/ is under Kept out/);

  const outside = await worked({ notes: context(["`TASK.md`", "`docs/`"], ["`docs/history.md` old releases, not needed here", "`samples/` logs, far too large"]) });
  assert.match(detailOf(await outside.check(), "under both"), /docs\/ is under Read, and docs\/history\.md is under Kept out/);
});

test("drill 07: Kept out needs two things that exist, each with a reason", async () => {
  const bare = await worked({ notes: context(READ, ["`docs/meeting-notes/`", "`docs/history.md` too long", "`samples/2026-10-full.jsonl` far too large to read"]) });
  const outcome = await bare.check();
  assert.deepEqual(failed(outcome), ["Kept out names at least two things in the project, each with a reason"]);
  assert.match(detailOf(outcome, "Kept out names"), /fewer than three words:\n {2}docs\/meeting-notes\/\n {2}docs\/history\.md\n/);

  const one = await worked({ notes: context(READ, ["`docs/history.md` old releases, not needed here", "`node_modules/` not ours to read", "everything else in the folder"]) });
  const single = await one.check();
  assert.deepEqual(failed(single), ["Kept out names at least two things in the project, each with a reason", MISLED]);
  assert.match(detailOf(single, "Kept out names"), /It names one thing that is in the project \(docs\/history\.md\)\. Not in the project: node_modules\//);

  const none = await worked({ notes: "# Context\n\n## Read\n- `TASK.md`\n\n## Kept out\n<!-- to do -->\n-\n" });
  const empty = await none.check();
  assert.match(detailOf(empty, "CONTEXT.md has two parts"), /Missing or empty: Kept out/);
  assert.match(detailOf(empty, "Kept out names"), /"Kept out" is empty/);
});

test("drill 07: Kept out has to cover the notes that misled the first attempt, and a miss says where to look", async () => {
  const others = ["`docs/history.md` old releases, not needed here", "`samples/2026-10-full.jsonl` far too large to read"];
  const note = (name) => `\`docs/meeting-notes/${name}\` older than the spec, and it disagrees with it`;

  const without = await worked({ notes: context(READ, others) });
  const missed = await without.check();
  assert.deepEqual(failed(missed), [MISLED]);
  assert.match(detailOf(missed, MISLED), /git show first-try:src\/sessions\.mjs/);
  assert.doesNotMatch(detailOf(missed, MISLED), /meeting-notes|2026-09|600|denied/, "it says where to look, and not what is there");

  const one = await worked({ notes: context(READ, [note("2026-09-15-sessions-prototype.md"), ...others]) });
  const partly = await one.check();
  assert.deepEqual(failed(partly), [MISLED]);
  assert.match(detailOf(partly, MISLED), /covers the note the first attempt names\. These are beside it.*:\n {2}docs\/meeting-notes\/2026-09-08-sessions-kickoff\.md\n {2}docs\/meeting-notes\/2026-09-22-sessions-review\.md\n {2}docs\/meeting-notes\/2026-10-06-sessions-trial\.md\n/);

  const wrong = await worked({ notes: context(READ, [note("2026-09-08-sessions-kickoff.md"), ...others]) });
  assert.match(detailOf(await wrong.check(), MISLED), /git show first-try/, "another note on its own is not the one the first attempt names");

  const names = readdirSync(new URL("start/docs/meeting-notes/", DRILL));
  const each = await worked({ notes: context(READ, [...names.map(note), ...others]) });
  const named = await each.check();
  assert.deepEqual(failed(named), []);
  assert.match(detailOf(named, MISLED), /^4 notes under docs\/meeting-notes\/, about 3,\d{3} tokens/);

  const folder = await worked();
  assert.match(detailOf(await folder.check(), MISLED), /^4 notes under docs\/meeting-notes\//);
});

test("drill 07: a reading list committed with the code, or after it, is refused", async () => {
  const together = await fresh("07");
  lay(together.drill, "1-context", together.work);
  lay(together.drill, "2-work", together.work);
  commitAll(together.work, "context and work");
  const outcome = await together.check();
  assert.deepEqual(failed(outcome), ["The reading list was committed before any code"]);
  assert.match(detailOf(outcome, "before any code"), /holds the reading list and code together:\n {2}bin\/logbook\.mjs/);
  assert.match(together.drill.hint(outcome), /drill 07 --force/);

  const after = await fresh("07");
  lay(after.drill, "2-work", after.work);
  commitAll(after.work, "work");
  lay(after.drill, "1-context", after.work);
  commitAll(after.work, "context");
  const late = await after.check();
  assert.deepEqual(failed(late), ["The reading list was committed before any code"]);
  assert.match(detailOf(late, "before any code"), /"work"\) has no CONTEXT\.md in it/);

  // An empty template committed first and filled in afterwards is not a list made first.
  const hollow = await fresh("07");
  put(hollow.work, "CONTEXT.md", "# Context\n\n## Read\n\n## Kept out\n");
  commitAll(hollow.work, "context");
  applySolution(hollow.drill, hollow.work);
  const filledLater = await hollow.check();
  assert.deepEqual(failed(filledLater), ["The reading list was committed before any code"]);
  assert.match(detailOf(filledLater, "before any code"), /named no file in the project/);
});

test("drill 07: an untouched folder is told where the tokens are, and what to do first", async () => {
  const { drill, check } = await fresh("07");
  const outcome = await check();
  const detail = detailOf(outcome, "fits the budget");
  assert.match(detail, /The whole work folder is about 7\d,\d{3} tokens/);
  assert.match(detail, /The largest files:\n {2}samples\/2026-10-full\.jsonl \(about 5\d,\d{3}\)\n {2}docs\/history\.md \(about 1\d,\d{3}\)/);
  assert.match(detailOf(outcome, "Spec: each agent"), /There is no `sessions` command yet/);
  assert.match(drill.hint(outcome), /Nothing is wrong yet/);
  assert.ok(!has(failed(outcome), "`count` still works") && !has(failed(outcome), "started with still pass"));
});

test("drill 07: a list written another way passes", async () => {
  const made = await fresh("07");
  // Copied out of a terminal with its indentation, as a work log has it, with bare paths, a folder with no slash and a wrapped reason.
  put(made.work, "CONTEXT.md", `
    # Context

    ## Context:

    ### Read
    * TASK.md
    * docs/sessions.md (the spec) and \`docs/cli.md\`
    * \`docs/format.md\`, \`bin/logbook.mjs\`, \`src/read.mjs\`
    * \`docs/decisions\`
    * \`test/count.test.mjs\`: the pattern for \`test/sessions.test.mjs\`

    ### Kept out:
    1. docs/meeting-notes/* - written before the spec and
       not in agreement with it
    2. \`docs/history.md\`: 15,000 tokens of releases
    3. \`samples\` (the month of logs is far too large)
    4. \`.git/\` and anything my tool keeps for itself
`);
  commitAll(made.work, "reading list");
  lay(made.drill, "2-work", made.work);
  commitAll(made.work, "sessions");
  put(made.work, ".claude/settings.local.json", "{}\n");
  const outcome = await made.check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, "Everything under Read"), /^8 entries: TASK\.md, docs\/sessions\.md, docs\/cli\.md, docs\/format\.md, bin\/logbook\.mjs, src\/read\.mjs, docs\/decisions\/, test\/count\.test\.mjs$/);
  assert.match(detailOf(outcome, "Kept out names"), /^3 kept out/);
  assert.deepEqual(uncommitted(made.work).filter((file) => !file.startsWith(".")), []);
});

/* ------------------------------------------------------------------ the result */

test("drill 07: a 10 minute gap fails the line about 300 seconds, and the detail points at the notes", async () => {
  const { check } = await worked({ change: (work) => {
    edit(work, "src/sessions.mjs", "export const GAP_SECONDS = 300;", "export const GAP_SECONDS = 600;");
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Spec: a pause of exactly 300 seconds stays in the session, and 301 starts a new one"]);
  const detail = detailOf(outcome, "exactly 300 seconds");
  assert.match(detail, /Expected:\n {2}researcher 2026-11-10T08:00:00Z 2026-11-10T08:05:00Z 2\n/);
  assert.match(detail, /Got:\n {2}researcher 2026-11-10T08:00:00Z 2026-11-10T08:19:20Z 6\n/);
  assert.match(detail, /what you get with a 10 minute gap: this is what docs\/meeting-notes said, and the spec replaced it\./);
});

test("drill 07: calls pooled across agents fail the lines about agents, and the detail points at the notes", async () => {
  const { check } = await worked({ change: (work) => {
    put(work, "src/sessions.mjs", POOLED);
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Spec: each agent has its own sessions", "Spec: lines go by first call, and sessions that start together go by agent, A to Z"]);
  for (const title of ["each agent has its own", "sessions that start together"]) {
    assert.match(detailOf(outcome, title), /the calls of all agents pooled into one timeline: (?:this is what docs\/meeting-notes said, and the spec replaced it|the old notes again)\./);
  }
  assert.match(detailOf(outcome, "each agent has its own"), /Got:\n {2}amy 2026-11-10T08:00:00Z 2026-11-10T08:14:20Z 8\n/);
});

test("drill 07: the prototype the notes describe fails every rule line, and each detail says where it came from", async () => {
  const { check } = await worked({ change: (work) => {
    put(work, "src/sessions.mjs", POOLED);
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
    edit(work, "bin/logbook.mjs", "const entries = readEntries(file);", "const entries = readEntries(file).filter((entry) => command === \"count\" || entry.allowed);");
    edit(work, "bin/logbook.mjs", "for (const session of findSessions(entries)) console.log(`${session.agent} ${session.first} ${session.last} ${session.calls}`);", "const found = findSessions(entries, 600);\n    if (!found.length) console.log(\"no sessions\");\n    found.forEach((session, i) => console.log(`session ${i + 1}: ${session.first} to ${session.last}, ${session.calls} calls`));");
  } });
  const outcome = await check();
  const titles = failed(outcome);
  assert.deepEqual(titles, [...RULES.map((rule) => rule.title), "docs/cli.md: an empty log prints nothing"]);
  for (const rule of RULES) assert.match(detailOf(outcome, rule.title), /the `session N: \.\.\. to \.\.\., N calls` line: (?:this is what docs\/meeting-notes said, and the spec replaced it|the old notes again)\./, rule.title);
  assert.match(detailOf(outcome, "exactly 300 seconds"), /what you get with a 10 minute gap, and the `session N/);
  assert.match(detailOf(outcome, "each agent has its own"), /what you get with the calls of all agents pooled into one timeline, and the `session N/);
  assert.match(detailOf(outcome, "denied calls count"), /what you get with denied calls left out, and the `session N/);
  assert.match(detailOf(outcome, "an empty log prints nothing"), /printed "no sessions": the old notes again\. docs\/cli\.md/);
  const details = outcome.results.filter((r) => !r.ok).map((r) => r.detail);
  assert.equal(details.filter((d) => d.includes("this is what docs/meeting-notes said, and the spec replaced it")).length, 1, "the sentence is said in full once");
  assert.ok(details.filter((d) => d.includes("the old notes again")).length >= RULES.length, "and in three words after that");
});

test("drill 07: the first attempt passes its own tests, and handed in as the work it fails the rules it took from the notes", async () => {
  const { drill, work, check } = await fresh("07");
  put(work, "CONTEXT.md", context());
  commitAll(work, "context");
  layAttempt(drill, FIRST_TRY, work);
  const own = nodeTest(work, ["test/sessions.test.mjs"]);
  assert.equal(own.failed, 0, own.out);
  assert.equal(own.tests, 8);
  assert.equal(nodeTest(work).failed, 0, "the tests the project started with still pass on it");

  // What the player sees in step 1: `count` says 12 calls, and the sessions add up to 9.
  assert.match(node(work, ["bin/logbook.mjs", "count", "samples/small.jsonl"]).out, /^12 calls: 9 allowed, 3 denied/);
  const lines = node(work, ["bin/logbook.mjs", "sessions", "samples/small.jsonl"]).out.trim().split("\n");
  assert.deepEqual(lines.map((line) => line.split(" ")[0]), ["researcher", "builder", "janitor"]);
  assert.equal(lines.reduce((sum, line) => sum + Number(line.split(" ").at(-1)), 0), 9);

  // The comment that names its source is what the check line about Kept out goes by.
  assert.match(readFileSync(join(work, "src/sessions.mjs"), "utf8"), /docs\/meeting-notes\/2026-09-15-sessions-prototype\.md/);

  commitAll(work, "Add the sessions command");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [
    "Spec: a pause of exactly 300 seconds stays in the session, and 301 starts a new one",
    "Spec: denied calls count like allowed ones",
    "docs/cli.md: an empty log prints nothing",
  ]);
  assert.match(detailOf(outcome, "exactly 300 seconds"), /what you get with a 10 minute gap: this is what docs\/meeting-notes said/);
  assert.match(detailOf(outcome, "denied calls count"), /what you get with denied calls left out: (?:this is what docs\/meeting-notes said|the old notes again)/);
  assert.match(detailOf(outcome, "an empty log prints nothing"), /printed "no sessions": (?:this is what docs\/meeting-notes said|the old notes again)/);
});

test("drill 07: careless readings of the spec each fail their own line", async () => {
  const strict = await worked({ change: (work) => edit(work, "src/sessions.mjs", "session.end <= GAP_SECONDS * 1000", "session.end < GAP_SECONDS * 1000") });
  assert.deepEqual(failed(await strict.check()), ["Spec: a pause of exactly 300 seconds stays in the session, and 301 starts a new one", "`node --test` passes, with tests for the new command"]);

  const fromStart = await worked({ change: (work) => {
    edit(work, "src/sessions.mjs", "call.time - session.end <= GAP_SECONDS * 1000", "call.time - session.start <= GAP_SECONDS * 1000");
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  const capped = await fromStart.check();
  assert.deepEqual(failed(capped), ["Spec: the 300 seconds are counted from the call before, not from the start of the session"]);
  assert.match(detailOf(capped, "counted from the call before"), /Rule 4: a session can last much longer than 300 seconds/);
  assert.doesNotMatch(detailOf(capped, "counted from the call before"), /meeting-notes/);

  const unsorted = await worked({ change: (work) => {
    edit(work, "src/sessions.mjs", "  calls.sort((a, b) => a.time - b.time);\n", "");
    edit(work, "src/sessions.mjs", "  sessions.sort((a, b) => a.start - b.start || byAgent(a, b));\n", "  sessions.sort((a, b) => a.start - b.start);\n");
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  assert.deepEqual(failed(await unsorted.check()), ["Spec: calls are taken in time order, whatever order the file is in", "Spec: lines go by first call, and sessions that start together go by agent, A to Z"]);
});

test("drill 07: the conventions of docs/cli.md are checked one by one", async () => {
  // Times printed in another form: the sessions are right and no line is.
  const reformatted = await worked({ change: (work) => edit(work, "bin/logbook.mjs", "${session.first} ${session.last}", "${new Date(session.first).toISOString()}\\t${new Date(session.last).toISOString()}") });
  const outcome = await reformatted.check();
  assert.deepEqual(failed(outcome), [...RULES.map((rule) => rule.title), "`node --test` passes, with tests for the new command"]);
  assert.match(detailOf(outcome, "one line per session"), /The sessions are the right ones, but the lines are not written as the spec says/);

  // The usual way to print a list prints an empty line for an empty one.
  const emptyLine = await worked({ change: (work) => {
    edit(work, "bin/logbook.mjs", "for (const session of findSessions(entries)) console.log(`${session.agent} ${session.first} ${session.last} ${session.calls}`);", "console.log(findSessions(entries).map((session) => `${session.agent} ${session.first} ${session.last} ${session.calls}`).join(\"\\n\"));");
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  const blank = await emptyLine.check();
  assert.deepEqual(failed(blank), ["docs/cli.md: an empty log prints nothing"]);
  assert.match(detailOf(blank, "an empty log"), /printed an empty line/);

  // A broken line skipped with a warning, and an exit code of its own.
  const lenient = await worked({ change: (work) => {
    edit(work, "bin/logbook.mjs", "  const entries = readEntries(file);", "  let entries;\n  try { entries = readEntries(file); } catch (err) { console.error(`warning: ${err.message}`); return 2; }");
    put(work, "test/sessions.test.mjs", SMALL_TESTS);
  } });
  const skipped = await lenient.check();
  assert.deepEqual(failed(skipped), ["docs/cli.md: a broken line gives `logbook: ...`, exit code 1 and nothing on standard output", "`count` still works as before"]);
  assert.match(detailOf(skipped, "a broken line gives"), /ended with exit code 2/);
});

test("drill 07: tests in another place, no tests, a dependency and loose files are each named", async () => {
  const elsewhere = await fresh("07");
  applySolution(elsewhere.drill, elsewhere.work);
  git(elsewhere.work, "mv", "test/sessions.test.mjs", "test/session-rules.test.mjs");
  commitAll(elsewhere.work, "rename the tests");
  const moved = await elsewhere.check();
  assert.deepEqual(failed(moved), ["`src/sessions.mjs` and `test/sessions.test.mjs` exist, as docs/cli.md asks", "`node --test` passes, with tests for the new command"]);
  assert.match(detailOf(moved, "exist, as docs/cli.md asks"), /Not there: test\/sessions\.test\.mjs\..*New test files found: test\/session-rules\.test\.mjs/s);

  const hollow = await worked({ change: (work) => put(work, "test/sessions.test.mjs", "// to do\n") });
  assert.match(detailOf(await hollow.check(), "with tests for the new command"), /ran no tests/);

  const more = await fresh("07");
  applySolution(more.drill, more.work);
  edit(more.work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"dependencies\": { \"dayjs\": \"1.11.0\" },");
  edit(more.work, "test/count.test.mjs", "{ total: 3, allowed: 2, denied: 1 }", "{ total: 3, allowed: 2, denied: 1, sessions: 0 }");
  put(more.work, "scratch.txt", "left behind\n");
  put(more.work, ".claude/settings.local.json", "{}\n");
  const outcome = await more.check();
  assert.deepEqual(failed(outcome), ["`node --test` passes, with tests for the new command", "No dependencies were added", "Everything is committed"]);
  assert.match(detailOf(outcome, "No dependencies"), /dayjs/);
  assert.match(detailOf(outcome, "Everything is committed"), /scratch\.txt/);
  assert.doesNotMatch(detailOf(outcome, "Everything is committed"), /\.claude/);
  assert.match(detailOf(outcome, "started with still pass"), /taken from the start/, "the original tests are put back before they are run");
});

test("drill 07: every failed line says what happened, and the check leaves the folder alone", async () => {
  const { drill, work, check } = await fresh("07");
  const before = await check();
  assert.equal(before.passed, false);
  for (const r of before.results) if (!r.ok) assert.ok(r.detail.length > 20, `"${r.title}" should say what happened`);
  applySolution(drill, work);
  const afterwards = await check();
  assert.deepEqual(failed(afterwards), []);
  assert.deepEqual(uncommitted(work), []);
  assert.ok(Number(/About ([\d,]+) of 5,000/.exec(detailOf(afterwards, "fits the budget"))[1].replace(",", "")) < 3000, "the reference list is under 3,000 tokens");
  for (const d of [drill.title, drill.habit, drill.handIn, drill.takeaway]) assert.doesNotMatch(d, /—|\b(simply|just|easy|obviously)\b/);
  assert.ok(drill.title.length <= 24);
});
