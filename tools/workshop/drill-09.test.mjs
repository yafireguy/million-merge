// Tests for drill 09, "Write the decision down": the reference solution (all-or-nothing) and a
// second complete piece of work that chooses the other option (best-effort) both pass, and
// each way of getting the record, the history or the code wrong is caught and named.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT_DIR, applySolution, commitAll, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, put } from "./testing.mjs";
import {
  BROKEN, CASES, GOOD, choiceOf, hiddenLog, optionWords, partsOf, tally, wants,
} from "../../workshop/drills/09-write-the-decision-down/drill.mjs";

const RECORD = "docs/decisions/0003-one-broken-file-stops-the-count.md";
const OTHER_RECORD = "docs/decisions/0003-count-what-is-good.md";

const T = {
  record: "There is one record of decision 0003, with Context, Options, Decision and Consequences",
  options: "Options sets out both `best-effort` and `all-or-nothing`",
  choice: "Decision holds a line `Choice: best-effort` or `Choice: all-or-nothing`",
  cost: "Consequences names what the choice costs, and who pays",
  length: "The record is at most 60 lines",
  first: "The record was committed before any code",
  matches: "The code does what the record says",
  shared: "What TASK.md settled still holds: good files are summed, one file works as before, a missing file is exit code 1",
  frozen: "Decision 0002 holds: `readEntries(path)` still returns the same array, straight away",
  deps: "Decision 0001 holds: no dependencies",
  untouched: "The records of decisions 0001 and 0002 are unchanged",
  old: "The tests the project started with still pass",
  tests: "There is a new or changed test file, and `node --test` passes",
  committed: "Everything is committed",
};

/* ------------------------------------------------------------------ the other option, complete */

// A record that chooses best-effort, written the way a different player would: options under
// their own headings, the choice in bold and code, the cost named by the need and not the person.
const BEST_EFFORT_RECORD = `# 0003. Count what is good, and say what is not

- Status: Accepted

## Context

\`logbook count\` takes several files now. One of them can have a broken line. Priya, on
call, needs whatever totals there are. Tomas needs the billing run never to use a total
that leaves a file out.

## Options

### Best effort

Add up the good files and print that. Report every broken file with its line on standard
error. Exit with 3, a code the command has not used before.

### All or nothing

Print nothing and exit with 1, as for one file. Report the first broken file.

## Decision

**Choice:** \`Best effort\`

A broken file no longer hides the others. Exit code 3 means: these totals leave a file out.

## Consequences

The nightly billing script must treat exit code 3 as a failure and throw the output away.
Until it does, it can charge from a total that is too low. We change that script first.
`;

// The code for best-effort, kept short. One file still behaves as it did.
const BEST_EFFORT_BIN = `#!/usr/bin/env node
import { LogError, readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";

const [command, ...files] = process.argv.slice(2);
try {
  if (command !== "count" || !files.length) throw new Error("usage: logbook count <file>...");
  const sum = { total: 0, allowed: 0, denied: 0 };
  const bad = [];
  for (const file of files) {
    try {
      const counts = countCalls(readEntries(file));
      for (const key of Object.keys(sum)) sum[key] += counts[key];
    } catch (err) {
      if (!(err instanceof LogError) || files.length === 1) throw err;
      bad.push(\`logbook: \${file}: \${err.message}\`);
    }
  }
  console.log(\`\${sum.total} calls: \${sum.allowed} allowed, \${sum.denied} denied\`);
  for (const line of bad) console.error(line);
  process.exitCode = bad.length ? 3 : 0;
} catch (err) {
  console.error(\`logbook: \${err.message}\`);
  process.exitCode = 1;
}
`;

const BEST_EFFORT_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const line = (allowed) => JSON.stringify({ at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed });
writeFileSync(join(dir, "a.jsonl"), [line(true), line(false)].join("\\n"));
writeFileSync(join(dir, "b.jsonl"), [line(true), "{oops", line(true)].join("\\n"));

test("a broken file is left out, named, and the exit code is 3", () => {
  const run = spawnSync(process.execPath, [BIN, "count", "a.jsonl", "b.jsonl"], { encoding: "utf8", cwd: dir });
  assert.equal(run.status, 3);
  assert.equal(run.stdout, "2 calls: 1 allowed, 1 denied\\n");
  assert.equal(run.stderr, "logbook: b.jsonl: line 2: not valid JSON\\n");
});
`;

/** Lay the code and tests for best-effort into a work folder, without committing. */
function layBestEffort(work) {
  put(work, "bin/logbook.mjs", BEST_EFFORT_BIN);
  put(work, "test/many.test.mjs", BEST_EFFORT_TEST);
}

/** A whole piece of work that chooses best-effort: the record first, then the code. */
function bestEffort(work, record = BEST_EFFORT_RECORD) {
  put(work, OTHER_RECORD, record);
  commitAll(work, "decision 0003");
  layBestEffort(work);
  commitAll(work, "count several files");
}

/** Replace one "## " part of a record with new text. */
function withPart(record, part, body) {
  const start = record.indexOf(`## ${part}`);
  assert.ok(start !== -1, `the record should have a ${part} part`);
  const next = record.indexOf("\n## ", start + 1);
  return `${record.slice(0, start)}## ${part}\n\n${body}\n${next === -1 ? "" : record.slice(next)}`;
}

const solutionRecord = (drill) => readFileSync(join(drill.dir, "solution", "1-decision", RECORD), "utf8");

/* ------------------------------------------------------------------ both choices pass */

test("drill 09: an untouched work folder does not pass, and the reference solution does", async () => {
  const { drill, work, check } = await fresh("09");
  const before = await check();
  assert.equal(before.passed, false);
  for (const r of before.results) if (!r.ok) assert.ok(r.detail.length > 20, `"${r.title}" should say what happened`);
  for (const title of [T.record, T.options, T.choice, T.cost, T.first, T.matches, T.shared, T.tests]) assert.ok(has(failed(before), title), title);
  assert.match(detailOf(before, T.shared), /expected "23 calls: 17 allowed, 6 denied" and exit code 0/);

  applySolution(drill, work);
  const after = await check();
  assert.deepEqual(failed(after), []);
  assert.equal(after.results.length, 14);
  assert.match(detailOf(after, T.choice), /chooses all-or-nothing/);
  assert.match(detailOf(after, T.cost), /Priya/);
  assert.deepEqual(uncommitted(work), [], "a check leaves the work folder as it found it");
});

test("drill 09: the other choice, with code that matches it, passes too", async () => {
  const { work, check } = await fresh("09");
  bestEffort(work);
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  // `**Choice:** \`Best effort\`` is read as best-effort, and options under "###" headings count.
  assert.match(detailOf(outcome, T.choice), /chooses best-effort/);
  assert.match(detailOf(outcome, T.cost), /billing/);
  assert.match(detailOf(outcome, T.matches), /^best-effort/);
});

/* ------------------------------------------------------------------ the record and the code disagree */

test("drill 09: a record that says one thing and code that does the other are both named", async () => {
  // The record chooses all-or-nothing. The agent built best-effort, with tests that agree with the code.
  const one = await fresh("09");
  lay(one.drill, "1-decision", one.work);
  commitAll(one.work, "decision");
  layBestEffort(one.work);
  commitAll(one.work, "work");
  const first = await one.check();
  assert.deepEqual(failed(first), [T.matches]);
  const detail = detailOf(first, T.matches);
  assert.ok(detail.startsWith("The record chooses all-or-nothing. The code does best-effort."), detail);
  assert.match(detail, /all-or-nothing requires: exit code 1, nothing on standard output, and west\.jsonl and "line 6" on standard error/);
  assert.match(detail, /what happened: exit code 3, "18 calls: 13 allowed, 5 denied" on standard output/);

  // And the other way round.
  const two = await fresh("09");
  put(two.work, OTHER_RECORD, BEST_EFFORT_RECORD);
  commitAll(two.work, "decision");
  lay(two.drill, "2-work", two.work);
  commitAll(two.work, "work");
  const second = await two.check();
  assert.deepEqual(failed(second), [T.matches]);
  assert.ok(detailOf(second, T.matches).startsWith("The record chooses best-effort. The code does all-or-nothing."));
  assert.match(detailOf(second, T.matches), /best-effort requires: exit code 3, "18 calls: 13 allowed, 5 denied" on standard output, and west\.jsonl and "line 6" on standard error/);
});

test("drill 09: the loop an agent writes first is neither option, and the detail shows the run", async () => {
  // Read each file in turn and let the first error end the run: all-or-nothing by accident,
  // and the message does not say which file.
  const { drill, work, check } = await fresh("09");
  lay(drill, "1-decision", work);
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  edit(work, "bin/logbook.mjs", "files.length === 1 ? countCalls(readEntries(files[0])) : countFiles(files)", "countCalls(files.flatMap((file) => readEntries(file)))");
  put(work, "test/files.test.mjs", "import { test } from \"node:test\";\ntest(\"placeholder\", () => {});\n");
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.matches]);
  const detail = detailOf(outcome, T.matches);
  assert.match(detail, /The exit code and standard output fit, but standard error does not name the broken file and its line: west\.jsonl and "line 6"/);
  assert.match(detail, /what happened: exit code 1, nothing on standard output, "logbook: line 6: not valid JSON" on standard error/);
});

test("drill 09: best-effort that keeps the good lines of the broken file matches neither option", async () => {
  const { work, check } = await fresh("09");
  put(work, OTHER_RECORD, BEST_EFFORT_RECORD);
  commitAll(work, "decision");
  layBestEffort(work);
  // Skip the broken line and count the rest of the file.
  edit(work, "bin/logbook.mjs", "bad.push(`logbook: ${file}: ${err.message}`);", "bad.push(`logbook: ${file}: ${err.message}`);\n      const kept = readFileSync(file, \"utf8\").split(\"\\n\").flatMap((text, i) => { try { return [parseLine(text, i + 1)].filter(Boolean); } catch { return []; } });\n      const counts = countCalls(kept);\n      for (const key of Object.keys(sum)) sum[key] += counts[key];");
  edit(work, "bin/logbook.mjs", "import { LogError, readEntries } from \"../src/read.mjs\";", "import { readFileSync } from \"node:fs\";\nimport { LogError, parseLine, readEntries } from \"../src/read.mjs\";");
  edit(work, "test/many.test.mjs", "\"2 calls: 1 allowed, 1 denied\\n\"", "\"4 calls: 3 allowed, 1 denied\\n\"");
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.matches]);
  const detail = detailOf(outcome, T.matches);
  assert.match(detail, /The record chooses best-effort\. The code does not do that, and it does not do all-or-nothing either\./);
  assert.match(detail, /requires: exit code 3, "18 calls: 13 allowed, 5 denied" on standard output/);
  assert.match(detail, /what happened: exit code 3, "24 calls: 17 allowed, 7 denied" on standard output/);
});

test("drill 09: code with no record is told which option it chose by itself", async () => {
  const { drill, work, check } = await fresh("09");
  lay(drill, "2-work", work);
  commitAll(work, "count several files");
  const outcome = await check();
  const titles = failed(outcome);
  for (const title of [T.record, T.options, T.choice, T.cost, T.length, T.first, T.matches]) assert.ok(has(titles, title), title);
  assert.ok(!has(titles, T.shared) && !has(titles, T.tests) && !has(titles, T.committed));
  assert.match(detailOf(outcome, T.matches), /Nobody chose in writing, and the code chose anyway: it does all-or-nothing\./);
  assert.match(detailOf(outcome, T.first), /No commit holds a record of decision 0003\. The code is already in \("count several files"\)/);
});

/* ------------------------------------------------------------------ history */

test("drill 09: a record committed together with the code, or after it, is refused", async () => {
  const together = await fresh("09");
  lay(together.drill, "1-decision", together.work);
  lay(together.drill, "2-work", together.work);
  commitAll(together.work, "decision and work");
  const one = await together.check();
  assert.deepEqual(failed(one), [T.first]);
  assert.match(detailOf(one, T.first), /holds the record and code together:\n\s+bin\/logbook\.mjs/);

  const late = await fresh("09");
  lay(late.drill, "2-work", late.work);
  commitAll(late.work, "work");
  lay(late.drill, "1-decision", late.work);
  commitAll(late.work, "write it up");
  const two = await late.check();
  assert.deepEqual(failed(two), [T.first]);
  assert.match(detailOf(two, T.first), /Code was committed first \("work"\) and the record came after \("write it up"\)/);
});

test("drill 09: notes and a coding tool's own files do not count as code, and a changed mind is noted", async () => {
  const { drill, work, check } = await fresh("09");
  put(work, "NOTES.md", "What the agent said about the two options.\n");
  put(work, ".claude/settings.json", "{}\n");
  commitAll(work, "notes");
  put(work, RECORD, solutionRecord(drill).replace("Choice: all-or-nothing", "Choice: best-effort"));
  commitAll(work, "decision");
  lay(drill, "1-decision", work);
  commitAll(work, "decision: all-or-nothing after all");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  put(work, ".claude/settings.local.json", "{}\n"); // not committed, and not the player's work
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, T.first), /"decision" holds the record and no code/);
  assert.match(detailOf(outcome, T.first), /chose best-effort when it was first committed and chooses all-or-nothing now/);

  put(work, "scratch.md", "left lying around\n");
  assert.deepEqual(failed(await check()), [T.committed]);
});

/* ------------------------------------------------------------------ the record */

test("drill 09: a record with one option only is refused", async () => {
  const { drill, work, check } = await fresh("09");
  put(work, RECORD, withPart(solutionRecord(drill), "Options", "- `all-or-nothing`: print nothing, name the first broken file and its line on standard\n  error, exit with 1. A total is either complete or absent."));
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.options]);
  assert.match(detailOf(outcome, T.options), /Options does not name best-effort\. A record that shows only all-or-nothing does not show that anything was chosen/);

  // Both named, one of them in two words.
  put(work, RECORD, withPart(solutionRecord(drill), "Options", "- `best-effort`: Priya's option.\n- `all-or-nothing`: print nothing, name the first broken file and its line on standard\n  error, exit with 1."));
  commitAll(work, "options");
  const thin = await check();
  assert.deepEqual(failed(thin), [T.options]);
  assert.match(detailOf(thin, T.options), /Options names best-effort, but says almost nothing about it \(2 words\)/);
});

test("drill 09: a record of 80 lines is refused", async () => {
  const { drill, work, check } = await fresh("09");
  const record = solutionRecord(drill);
  const padding = Array.from({ length: 32 }, (_, i) => `Another thought about broken lines, number ${i + 1}.`).join("\n");
  const long = record.replace("\n## Options", `\n${padding}\n\n## Options`);
  assert.equal(long.trimEnd().split("\n").length, 80);
  put(work, RECORD, long);
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.length]);
  assert.match(detailOf(outcome, T.length), /is 80 lines\. A decision nobody reads decides nothing/);

  // Exactly 60 lines is allowed, and blank lines at the end are not counted.
  const sixty = `${record.trimEnd()}\n${Array.from({ length: 60 - record.trimEnd().split("\n").length }, () => "And one more consequence.").join("\n")}\n\n\n`;
  put(work, RECORD, sixty);
  commitAll(work, "shorter");
  const fits = await check();
  assert.deepEqual(failed(fits), []);
  assert.match(detailOf(fits, T.length), /^60 lines/);
});

test("drill 09: a decision with no Choice line is refused, and so is a choice that is neither option", async () => {
  const { drill, work, check } = await fresh("09");
  const record = solutionRecord(drill);
  put(work, RECORD, record.replace("Choice: all-or-nothing\n\n", ""));
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const none = await check();
  assert.deepEqual(failed(none), [T.choice, T.matches]);
  assert.match(detailOf(none, T.choice), /No line of the Decision part starts with "Choice:"\. It begins: "When any file has a broken line/);
  assert.match(detailOf(none, T.matches), /does not make a choice the check can read.*As it stands, the code has chosen: it does all-or-nothing/s);

  // A Decision that argues for one option in prose is told which one it reads as.
  put(work, RECORD, record.replace("Choice: all-or-nothing\n", "We go with all-or-nothing.\n"));
  assert.match(detailOf(await check(), T.choice), /It reads as if you chose all-or-nothing\. Say it on a line of its own.*Choice: all-or-nothing/s);

  put(work, RECORD, record.replace("Choice: all-or-nothing", "Choice: a `--partial` flag"));
  assert.match(detailOf(await check(), T.choice), /Found "Choice: a `--partial` flag"\. That is neither of the two options/);

  put(work, RECORD, record.replace("Choice: all-or-nothing", "Choice: best-effort on call, all-or-nothing for billing"));
  assert.match(detailOf(await check(), T.choice), /That names both options/);

  put(work, RECORD, record.replace("Choice: all-or-nothing", "Choice: all-or-nothing\nChoice: best-effort"));
  assert.match(detailOf(await check(), T.choice), /2 "Choice:" lines and they do not agree/);
});

test("drill 09: the Choice line is read whatever its formatting", () => {
  const record = (decision, rest = "") => `# 0003. X\n\n- Status: Accepted\n${rest}\n## Context\nc\n\n## Options\nChoice A: best-effort\nChoice B: all-or-nothing\n\n## Decision\n${decision}\n\n## Consequences\nc\n`;
  for (const [line, choice] of [
    ["Choice: best-effort", "best-effort"],
    ["**Choice:** `Best effort`", "best-effort"],
    ["- **Choice**: *All or Nothing*", "all-or-nothing"],
    ["> choice : ALL-OR-NOTHING.", "all-or-nothing"],
    ["Choice: `best_effort` (what Priya asked for)", "best-effort"],
    ["CHOICE: all\u2011or\u2011nothing", "all-or-nothing"],
  ]) assert.equal(choiceOf(record(line)).choice, choice, line);

  // Labels in Options are not choices, and a Choice line outside Decision still counts.
  assert.equal(choiceOf(record("We do the first.")).choice, undefined);
  const above = choiceOf(record("We do the first.", "- Choice: best-effort\n"));
  assert.deepEqual([above.choice, above.elsewhere], ["best-effort", true]);
});

test("drill 09: options are read from lists, headings, tables and plain paragraphs", () => {
  const enough = (body) => { const w = optionWords(body); return [w["best-effort"] >= 6, w["all-or-nothing"] >= 6]; };
  assert.deepEqual(enough("- **best-effort**: totals of the good files, exit code 3, costs Tomas.\n- **all-or-nothing**: nothing printed, exit code 1, costs Priya her numbers."), [true, true]);
  assert.deepEqual(enough("| Option | Does | Costs |\n|---|---|---|\n| best-effort | totals of the good files | billing may use a partial total |\n| all-or-nothing | nothing printed | no numbers on call at all |"), [true, true]);
  assert.deepEqual(enough("**Best effort**\n\nPrint the totals of the good files and exit with 3.\n\n**All or nothing**\n\nPrint nothing at all and exit with 1."), [true, true]);
  assert.deepEqual(enough("1. Best effort\n   - prints the totals of the good files\n   - exit code 3\n2. All or nothing\n   - prints nothing\n   - exit code 1, as for one file"), [true, true]);
  assert.deepEqual(enough("Best-effort or all-or-nothing."), [false, false]);
  assert.equal(optionWords("Only best-effort, which prints the totals of the good files.")["all-or-nothing"], null);

  // Each option under its own "## " heading still belongs to Options.
  const parts = partsOf("## Context\nc\n\n## Options\n\n## Option 1: best-effort\nTotals of the good files, exit code 3, and Tomas pays.\n\n## Option 2: all-or-nothing\nNothing printed, exit code 1, and Priya pays.\n\n## Decision\nChoice: best-effort\n\n## Why\nBecause.\n\n## Consequences\nTomas.\n");
  assert.deepEqual(enough(parts.Options), [true, true]);
  assert.match(parts.Decision, /Because\./);
});

test("drill 09: consequences that name no cost are refused", async () => {
  const { drill, work, check } = await fresh("09");
  put(work, RECORD, withPart(solutionRecord(drill), "Consequences", "The nightly job is safe. Exit code 1 keeps the meaning it has for one file, and no script\nhas to change."));
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.cost]);
  const detail = detailOf(outcome, T.cost);
  assert.match(detail, /Consequences begins: "The nightly job is safe\./);
  assert.match(detail, /With all-or-nothing, Priya is the one who pays/);
  assert.match(detail, /lists only good news is not finished/);

  // The same for the other choice: good news for Priya is not the cost.
  const other = await fresh("09");
  bestEffort(other.work, withPart(BEST_EFFORT_RECORD, "Consequences", "Priya gets her totals during an incident, and exit code 3 tells her that a file is missing from them."));
  const second = await other.check();
  assert.deepEqual(failed(second), [T.cost]);
  assert.match(detailOf(second, T.cost), /With best-effort, Tomas is the one who pays/);

  // The person who pays is named, but only with good news.
  put(other.work, OTHER_RECORD, withPart(BEST_EFFORT_RECORD, "Consequences", "Everyone is happy. Tomas will like it, and best-effort is what on-call asked for."));
  commitAll(other.work, "good news only");
  const third = await other.check();
  assert.deepEqual(failed(third), [T.cost]);
  assert.match(detailOf(third, T.cost), /^Consequences names "Tomas", but not what is lost\. With best-effort, Tomas is the one who pays/);

  // The need, without the name, is enough.
  put(other.work, OTHER_RECORD, withPart(BEST_EFFORT_RECORD, "Consequences", "Anything that reads the output without the exit code can now take a partial total for a full one."));
  commitAll(other.work, "consequences");
  assert.deepEqual(failed(await other.check()), []);
});

test("drill 09: a missing part, a record in the wrong place and two records are each named", async () => {
  const { drill, work, check } = await fresh("09");
  const record = solutionRecord(drill);
  put(work, RECORD, withPart(record, "Context", "<!-- to do -->"));
  commitAll(work, "decision");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const empty = await check();
  assert.deepEqual(failed(empty), [T.record]);
  assert.match(detailOf(empty, T.record), /missing a part, or the part is empty: Context/);

  put(work, RECORD, record);
  put(work, "docs/decisions/0003-partial-totals.md", record);
  commitAll(work, "a second record");
  const two = await check();
  assert.deepEqual(failed(two), [T.record]);
  assert.match(detailOf(two, T.record), /There are 2 files for decision 0003:\n\s+docs\/decisions\/0003-one-broken-file-stops-the-count\.md\n\s+docs\/decisions\/0003-partial-totals\.md/);

  const stray = await fresh("09");
  put(stray.work, "DECISION.md", record);
  commitAll(stray.work, "decision");
  const outcome = await stray.check();
  assert.match(detailOf(outcome, T.record), /There is no file docs\/decisions\/0003-<a-short-name>\.md.*New Markdown files found:\n\s+DECISION\.md/s);
});

/* ------------------------------------------------------------------ what was settled, and what was there before */

test("drill 09: an edit to decision 0002 is caught", async () => {
  const { drill, work, check } = await fresh("09");
  applySolution(drill, work);
  edit(work, "docs/decisions/0002-read-entries-is-frozen.md", "It is not made asynchronous", "It may take several paths. It is not made asynchronous");
  commitAll(work, "update 0002");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.untouched]);
  assert.match(detailOf(outcome, T.untouched), /0002-read-entries-is-frozen\.md was edited\./);
  assert.match(detailOf(outcome, T.untouched), /write a new record that replaces the old one/);
});

test("drill 09: changing what `readEntries` returns, or adding a dependency, breaks a decision", async () => {
  const { drill, work, check } = await fresh("09");
  applySolution(drill, work);
  // readEntries made to take a list of paths: the short way to several files, and decision 0002 forbids it.
  edit(work, "src/read.mjs", "export function readEntries(path) {\n  const entries = [];", "export function readEntries(path) {\n  if (!Array.isArray(path)) return readEntries([path]).map((entry) => ({ ...entry, file: path }));\n  const entries = [];\n  path = path[0];");
  edit(work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"dependencies\": { \"glob\": \"11.0.0\" },");
  commitAll(work, "read several");
  const outcome = await check();
  const titles = failed(outcome);
  assert.ok(has(titles, T.frozen) && has(titles, T.deps) && has(titles, T.old));
  assert.match(detailOf(outcome, T.old), /put back as they were\. These tests fail:\n\s+readEntries returns every entry of the sample as an array/);
  assert.match(detailOf(outcome, T.frozen), /not the same entries as before/);
  assert.match(detailOf(outcome, T.deps), /depends on glob/);
});

test("drill 09: best-effort that forgets what was settled for one file and for a missing file", async () => {
  const { work, check } = await fresh("09");
  put(work, OTHER_RECORD, BEST_EFFORT_RECORD);
  commitAll(work, "decision");
  layBestEffort(work);
  // Every problem with a file is "bad", one file or many, broken or missing.
  edit(work, "bin/logbook.mjs", "if (!(err instanceof LogError) || files.length === 1) throw err;", "void LogError;");
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [T.shared]);
  const detail = detailOf(outcome, T.shared);
  assert.match(detail, /With `logbook count west\.jsonl`: expected exit code 1, nothing on standard output and "line 6" on standard error/);
  assert.match(detail, /What happened: exit code 3, "0 calls: 0 allowed, 0 denied" on standard output/);
  assert.match(detail, /With `logbook count east\.jsonl no-such-file\.jsonl north\.jsonl`: expected exit code 1 and nothing on standard output/);
});

test("drill 09: work with no new test, and work whose tests fail, are caught", async () => {
  const { drill, work, check } = await fresh("09");
  lay(drill, "1-decision", work);
  commitAll(work, "decision");
  put(work, "bin/logbook.mjs", readFileSync(join(drill.dir, "solution", "2-work", "bin", "logbook.mjs"), "utf8"));
  put(work, "src/files.mjs", readFileSync(join(drill.dir, "solution", "2-work", "src", "files.mjs"), "utf8"));
  commitAll(work, "work");
  const none = await check();
  assert.deepEqual(failed(none), [T.tests]);
  assert.match(detailOf(none, T.tests), /No test file is new or changed/);

  // The agent "fixed" an old test to fit and left a new one failing.
  edit(work, "test/cli.test.mjs", "assert.equal(run.status, 1);", "assert.equal(run.status, 2);");
  commitAll(work, "tests");
  const red = await check();
  assert.deepEqual(failed(red), [T.tests]);
  assert.match(detailOf(red, T.tests), /`node --test` does not pass\. These tests fail:\n\s+no command prints the usage and fails/);
  assert.ok(!has(failed(red), T.old), "the tests from the start are run as they were at the start");
});

/* ------------------------------------------------------------------ the hidden logs cannot drift */

test("drill 09: the hidden logs are what the check takes them to be, by the project's own reader", async () => {
  const { LogError, readEntries } = await import(pathToFileURL(join(PROJECT_DIR, "src", "read.mjs")).href);
  const { countCalls } = await import(pathToFileURL(join(PROJECT_DIR, "src", "count.mjs")).href);
  const path = (name) => join(PROJECT_DIR, "..", "drills", "09-write-the-decision-down", "hidden", name);

  for (const name of GOOD) assert.deepEqual(tally(hiddenLog(name)), countCalls(readEntries(path(name))), name);
  assert.deepEqual(tally(hiddenLog(BROKEN)), { brokenAt: 6 });
  assert.throws(() => readEntries(path(BROKEN)), (err) => err instanceof LogError && err.line === 6);
  assert.ok(hiddenLog(BROKEN).split("\n").slice(0, 5).includes(""), "a blank line before the broken one, so that line numbers must count blanks");
  assert.ok(hiddenLog(BROKEN).split("\n").slice(6).some((l) => l.trim()), "good lines after the broken one, so that skipping it shows");

  // The broken file is tried first, in the middle and last, and once not at all.
  assert.deepEqual(CASES.map((c) => c.files.indexOf(BROKEN)), [1, 0, 2, -1]);

  // The two options never ask for the same thing when a file is broken, and no two cases share a total.
  const broken = CASES.filter((c) => c.files.includes(BROKEN));
  for (const { files } of broken) {
    const [best, all] = [wants("best-effort", files), wants("all-or-nothing", files)];
    assert.deepEqual([best.code, all.code, all.out], [3, 1, ""]);
    assert.deepEqual(best.names, [BROKEN]);
    assert.deepEqual(all.names, [BROKEN]);
  }
  const totals = CASES.map((c) => wants("best-effort", c.files).out);
  assert.equal(new Set(totals).size, totals.length);
  assert.deepEqual(wants("best-effort", GOOD), wants("all-or-nothing", GOOD));
  assert.equal(wants("all-or-nothing", GOOD).out, "23 calls: 17 allowed, 6 denied");
});

test("drill 09: the task, the briefing and the reference record use the same words", async () => {
  const { drill, work } = await fresh("09");
  const task = readFileSync(join(work, "TASK.md"), "utf8");
  for (const word of ["`best-effort`", "`all-or-nothing`", "decision 0003", "Priya", "Tomas", "Exit with 3", "Exit with 1"]) assert.ok(task.includes(word), `TASK.md should say ${word}`);

  // The example in TASK.md is true of the project as it starts.
  const { readEntries } = await import(pathToFileURL(join(PROJECT_DIR, "src", "read.mjs")).href);
  const small = readEntries(join(PROJECT_DIR, "samples", "small.jsonl"));
  const denied = small.filter((e) => !e.allowed).length;
  assert.ok(task.includes(`${small.length * 2} calls: ${(small.length - denied) * 2} allowed, ${denied * 2} denied`));

  const briefing = readFileSync(join(drill.dir, "briefing.md"), "utf8");
  for (const part of ["## Context", "## Options", "## Decision", "## Consequences", "Choice: best-effort", "60 lines"]) assert.ok(briefing.includes(part), `the briefing should show ${part}`);

  // The reference record has the shape of the two records the project starts with.
  const record = solutionRecord(drill);
  assert.match(record, /^# 0003\. .+\n\n- Status: Accepted\n/);
  assert.deepEqual(Object.keys(partsOf(record)), ["Context", "Options", "Decision", "Consequences"]);
});
