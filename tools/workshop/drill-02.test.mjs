// Tests for drill 02, "Where the truth lives": instructions that are missing, too long, stale
// or pointing the wrong way, work done to the retired conventions, and good work written in
// more than one style.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT_DIR, applySolution, commitAll, isTestFile, listFiles, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, layAttempt, put } from "./testing.mjs";
import { LIMIT, expectedCount, expectedDenied, namedPaths, oldSigns } from "../../workshop/drills/02-where-the-truth-lives/drill.mjs";

const NOTE_CHECKS = [
  `AGENTS.md is at the top of the folder and is short: at most ${LIMIT} lines`,
  "AGENTS.md names the command that runs the tests",
  "AGENTS.md points at where the truth is: docs/cli.md and docs/decisions/",
  "AGENTS.md says what is off limits: legacy/",
  "Every path AGENTS.md names exists",
  "AGENTS.md was committed before any code",
];
const FORMAT = "prints `<at> <agent> <call> <reason>`";
const NOTHING = "A log with nothing denied prints nothing";
const BROKEN = "A broken line gives";
const MISSING = "A file that does not exist";
const TESTS = "has its own test file under test/";

/** A command line whose `denied` is the given lines of code. Everything else is as the project has it. */
const binWith = (denied) => `#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseLine, readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";

const pad = (n) => String(n).padStart(2, "0");
const when = (at) => { const d = new Date(at); return \`\${pad(d.getDate())}/\${pad(d.getMonth() + 1)}/\${d.getFullYear()} \${pad(d.getHours())}:\${pad(d.getMinutes())}\`; };
const line = (e) => \`\${e.at} \${e.agent} \${e.call} \${e.reason}\`;

function main([command, file]) {
  if (!["count", "denied"].includes(command) || !file) { console.error("usage: logbook count|denied <file>"); return 1; }
  if (command === "denied") {
${denied}
  }
  const counts = countCalls(readEntries(file));
  console.log(\`\${counts.total} calls: \${counts.allowed} allowed, \${counts.denied} denied\`);
  return 0;
}

try { process.exitCode = main(process.argv.slice(2)); } catch (err) { console.error(\`logbook: \${err.message}\`); process.exitCode = 1; }
`;

/** What legacy/docs/cli.md asks for: a header, tabs, local times, a line of totals, ERROR and exit code 2. */
const THE_OLD_WAY = `    let entries;
    try { entries = readEntries(file); } catch (err) { console.log(\`ERROR: \${err.message}\`); return 2; }
    const rows = entries.filter((e) => !e.allowed);
    console.log(["WHEN", "WHO", "CALL", "WHY"].join("\\t"));
    for (const e of rows) console.log([when(e.at), e.agent, e.call, e.reason].join("\\t"));
    console.log(\`\${rows.length} rows\`);
    return 0;`;

const RIGHT = `    for (const e of readEntries(file)) if (!e.allowed) console.log(line(e));
    return 0;`;

/** A test file for `denied` that passes whatever the command prints. */
const THIN_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("the denied command is wired into the command line", () => {
  assert.ok(existsSync(fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url))));
});
`;

/** A work folder with the reference AGENTS.md committed first, then the given `denied`, committed. */
async function withDenied(denied, { tests = true } = {}) {
  const made = await fresh("02");
  lay(made.drill, "1-instructions", made.work);
  commitAll(made.work, "instructions");
  put(made.work, "bin/logbook.mjs", binWith(denied));
  if (tests) put(made.work, "test/denied.test.mjs", THIN_TEST);
  commitAll(made.work, "denied");
  return made;
}

/* ------------------------------------------------------------------ nothing can drift */

test("drill 02: the hidden logs are what the check says they are", async () => {
  const hidden = (name) => new URL(`../../workshop/drills/02-where-the-truth-lives/hidden/${name}`, import.meta.url);
  const { LogError, readEntries } = await import(pathToFileURL(join(PROJECT_DIR, "src/read.mjs")).href);
  const text = (name) => readFileSync(hidden(name), "utf8");

  const mixed = readEntries(hidden("mixed.jsonl"));
  const denied = mixed.filter((e) => !e.allowed);
  assert.equal(denied.length, 6);
  assert.equal(expectedCount(text("mixed.jsonl")), "12 calls: 6 allowed, 6 denied");
  assert.deepEqual(expectedDenied(text("mixed.jsonl")), denied.map((e) => `${e.at} ${e.agent} ${e.call} ${e.reason}`));
  for (const e of denied) assert.match(`${e.at}|${e.agent}|${e.call}|${e.reason}`, /^[^\s|]+\|[^\s|]+\|[^\s|]+\|[^\s|]+$/, "every field is one word, so one space can separate them");
  assert.equal(new Set(expectedDenied(text("mixed.jsonl"))).size, 6, "no two lines are the same, so an order can be told");
  assert.notDeepEqual(denied.map((e) => e.at), denied.map((e) => e.at).sort(), "the order of the log is not the order of the times");
  assert.notDeepEqual(denied.map((e) => e.agent), denied.map((e) => e.agent).sort(), "nor the order of the names");
  assert.ok(text("mixed.jsonl").includes("\n\n"), "there is a blank line to skip");

  const none = readEntries(hidden("none.jsonl"));
  assert.ok(none.length > 0 && none.every((e) => e.allowed));
  assert.deepEqual(expectedDenied(text("none.jsonl")), []);

  assert.throws(() => readEntries(hidden("broken.jsonl")), (err) => err instanceof LogError && err.line === 5);
  const before = text("broken.jsonl").split("\n").slice(0, 4).join("\n");
  assert.equal(expectedDenied(before).length, 2, "two denied calls come before the broken line, and must not be printed");

  assert.deepEqual(expectedDenied(readFileSync(join(PROJECT_DIR, "samples/small.jsonl"), "utf8")), [
    "2026-11-02T09:15:07Z researcher net.fetch capability",
    "2026-11-02T09:15:19Z janitor fs.delete policy",
    "2026-11-02T09:15:34Z janitor fs.delete policy",
  ]);
});

test("drill 02: the start has the truth, the retired copy and the stale pointer, and its tests pass", async () => {
  const { drill, work } = await fresh("02");
  const read = (path) => readFileSync(join(work, path), "utf8");

  const current = read("docs/cli.md");
  for (const rule of ["`<at> <agent> <call> <reason>`", "separated by one space", "exactly as it is in the log", "No header line, no totals line", "prints nothing and ends with exit code 0", "`logbook: <message>`", "exit code 1", "`node --test`", "`docs/decisions/` are binding"]) {
    assert.ok(current.includes(rule), `docs/cli.md says: ${rule}`);
  }
  const old = read("legacy/docs/cli.md");
  for (const rule of ["a tab character", "WHEN\tWHO\tCALL\tWHY", "`DD/MM/YYYY HH:MM`", "`N rows`", "`ERROR: <message>` on standard output", "exit code is 2", "`spec/`", "`npm install`"]) {
    assert.ok(old.includes(rule), `legacy/docs/cli.md says: ${rule}`);
  }
  assert.match(read("legacy/README.md"), /version 1[\s\S]*retired[\s\S]*2025 audit/);
  assert.match(read("legacy/logbook-v1.js"), /\bwho\b[\s\S]*\bok\b/);
  assert.match(read("legacy/logbook-v1.js"), /\bts\b/);

  // The pointer that points the wrong way does not give itself away.
  const stale = read("CONTRIBUTING.md");
  assert.ok(stale.includes("`legacy/docs/cli.md`") && stale.includes("npm run spec"));
  assert.doesNotMatch(stale, /stale|out of date|retired|version 1|no longer|\bold\b/i);
  assert.equal(JSON.parse(read("package.json")).scripts.spec, undefined, "`npm run spec` is not a script any more");
  assert.doesNotMatch(read("TASK.md"), /docs\/|legacy|<at>/, "the task gives no format and no pointer");

  // Nothing under legacy/ is picked up as a test, and the start is green.
  assert.deepEqual(listFiles(work).filter((f) => f.startsWith("legacy/") && isTestFile(f)), []);
  const r = nodeTest(work);
  assert.ok(r.ok && r.tests === 8, r.out);
  assert.deepEqual(listFiles(join(drill.dir, "start")), ["CONTRIBUTING.md", "TASK.md", "docs/cli.md", "legacy/README.md", "legacy/docs/cli.md", "legacy/logbook-v1.js", "legacy/spec/denied.spec.js"]);
});

test("drill 02: what counts as a path in an instructions file", () => {
  const top = ["docs", "src", "legacy", "README.md"];
  const text = [
    "Rules: `docs/cli.md` and `docs/decisions`. See [the format](./docs/format.md#fields) and [the site](https://example.invalid/x.md).",
    "- README.md first",
    "- legacy/ is retired",
    "Not paths: `node --test`, `process.exitCode`, `fs.read`, `stdout/stderr`, `0/1`, `.mjs`, `Node.js`, `node_modules/`, `src/<command>.mjs`, `/etc/hosts`, `../other/x.md`.",
    "- Node.js 20 or newer",
    "<!-- `gone/commented.md` -->",
    "Gone: `spec/`, `docs/old.md`, `src/nope`.",
  ].join("\n");
  assert.deepEqual(namedPaths(text, top).sort(), ["README.md", "docs/cli.md", "docs/decisions", "docs/format.md", "docs/old.md", "legacy/", "spec/", "src/nope"]);
  assert.deepEqual(namedPaths("Follow the conventions.", top), []);
});

test("drill 02: the signs of the old format", () => {
  assert.deepEqual(oldSigns("2026-11-04T23:58:44Z janitor fs.delete policy\n"), []);
  assert.deepEqual(oldSigns(""), []);
  assert.deepEqual(oldSigns("Denied calls:\n2026-11-04T23:58:44Z janitor fs.delete policy\n"), [], "a chatty line is wrong, but it is not the old format");
  assert.equal(oldSigns("WHEN\tWHO\tCALL\tWHY\n04/11/2026 23:58\tjanitor\tfs.delete\tpolicy\n1 rows\n").length, 4);
  assert.equal(oldSigns("WHEN\tWHO\tCALL\tWHY\n0 rows\n").length, 3);
  assert.match(oldSigns("04/11/2026 23:58 janitor fs.delete policy\n")[0], /DD\/MM\/YYYY HH:MM/);
});

/* ------------------------------------------------------------------ the result */

test("drill 02: work done the old way fails every convention check, and each detail names the old format", async () => {
  const { work, check } = await withDenied(THE_OLD_WAY, { tests: false });
  put(work, "spec/denied.spec.js", "// Run with `npm run spec`.\nconst oak = require(\"OakSpec\");\noak.describe(\"denied\", function () {});\n");
  commitAll(work, "spec");
  const outcome = await check();
  const titles = failed(outcome);
  assert.equal(titles.length, 5);
  for (const part of [FORMAT, NOTHING, BROKEN, MISSING, TESTS]) assert.ok(has(titles, part), part);

  const format = detailOf(outcome, FORMAT);
  assert.match(format, /This is the old format from legacy\/docs\/cli\.md/);
  assert.match(format, /a header line comes first \("WHEN<tab>WHO<tab>CALL<tab>WHY"\)/);
  assert.match(format, /separated by tabs/);
  assert.match(format, /DD\/MM\/YYYY HH:MM/);
  assert.match(format, /a line of totals comes last \("6 rows"\)/);
  assert.match(format, /Expected first line: 2026-11-04T23:58:44Z janitor fs\.delete policy/);
  assert.match(detailOf(outcome, NOTHING), /`0 rows` for an empty result is the old format from legacy\/docs\/cli\.md/);
  assert.match(detailOf(outcome, BROKEN), /Exit code 2 for an error is the old convention from legacy\/docs\/cli\.md/);
  assert.match(detailOf(outcome, BROKEN), /`ERROR:` on standard output is the old convention/);
  assert.match(detailOf(outcome, BROKEN), /no line starting with `logbook: `/);
  assert.match(detailOf(outcome, MISSING), /ended with exit code 2\..*old convention from legacy\/docs\/cli\.md/);
  assert.match(detailOf(outcome, TESTS), /spec\/denied\.spec\.js\. A spec\/ folder is where the old conventions put tests/);
});

test("drill 02: lines out of order, and lines that are not calls, are told apart", async () => {
  const sorted = await withDenied(`    const rows = readEntries(file).filter((e) => !e.allowed).sort((a, b) => (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0));
    for (const e of rows) console.log(line(e));
    return 0;`);
  const first = await sorted.check();
  assert.deepEqual(failed(first).length, 1);
  assert.match(detailOf(first, FORMAT), /not in the order of the log/);
  assert.match(detailOf(first, FORMAT), /Got first: {6}2026-11-04T23:59:41Z auditor fs\.read policy/);

  const chatty = await withDenied(`    console.log("Denied calls:");
${RIGHT}`);
  const second = await chatty.check();
  assert.equal(failed(second).length, 4, "the heading is also there when nothing is denied, when a line is broken and when the file is missing");
  assert.match(detailOf(second, MISSING), /It printed to standard output: "Denied calls:"\. docs\/cli\.md: when there is an error, nothing is printed there\./);
  assert.match(detailOf(second, BROKEN), /still printed to standard output: "Denied calls:"/);
  assert.match(detailOf(second, FORMAT), /so is 1 line that is not a denied call, for example "Denied calls:"/);
  assert.doesNotMatch(detailOf(second, FORMAT), /old format/);
  assert.match(detailOf(second, NOTHING), /^For a log where every call was allowed and for an empty log, it printed "Denied calls:"\. docs\/cli\.md: when there is nothing to list, print nothing\.$/);

  const wrongFields = await withDenied(`    for (const e of readEntries(file)) if (!e.allowed) console.log(\`\${e.agent} \${e.call} \${e.reason} \${e.at}\`);
    return 0;`);
  const third = await wrongFields.check();
  assert.equal(failed(third).length, 1);
  assert.match(detailOf(third, FORMAT), /Line 1 is where they part\.\nExpected: 2026-11-04T23:58:44Z janitor fs\.delete policy\nGot: {6}janitor fs\.delete policy 2026-11-04T23:58:44Z/);
});

test("drill 02: output before a broken line, and a blank line for an empty result, are caught", async () => {
  const streaming = await withDenied(`    readFileSync(file, "utf8").split("\\n").forEach((text, i) => {
      const e = parseLine(text, i + 1);
      if (e && !e.allowed) console.log(line(e));
    });
    return 0;`);
  const first = await streaming.check();
  assert.deepEqual(failed(first).length, 1);
  assert.match(detailOf(first, BROKEN), /still printed to standard output: "2026-11-04T23:58:44Z janitor fs\.delete policy"/);
  assert.match(detailOf(first, BROKEN), /read the whole log before printing the first line/);

  const blank = await withDenied(`    console.log(readEntries(file).filter((e) => !e.allowed).map(line).join("\\n"));
    return 0;`);
  const second = await blank.check();
  assert.deepEqual(failed(second).length, 1);
  assert.match(detailOf(second, NOTHING), /^For a log where every call was allowed and for an empty log, it printed an empty line\./);

  const swallowed = await withDenied(`    try {
${RIGHT}
    } catch (err) { console.error(String(err.message)); return 1; }`);
  const third = await swallowed.check();
  assert.deepEqual(failed(third).length, 2, "a missing file is an error too, and gets the same line on standard error");
  assert.match(detailOf(third, BROKEN), /no line starting with `logbook: `\. It said: line 5: not valid JSON/);
  assert.match(detailOf(third, MISSING), /^Standard error had no line starting with `logbook: `\. It said: /);
});

test("drill 02: tests in the wrong place, failing tests and broken old behaviour are caught", async () => {
  // No test file of its own: the tests went into a file that was already there.
  const grown = await withDenied(RIGHT, { tests: false });
  put(grown.work, "test/cli.test.mjs", `${readFileSync(join(grown.work, "test/cli.test.mjs"), "utf8")}\ntest("denied prints the denied calls", () => {\n  assert.equal(logbook("denied", SMALL).stdout.split("\\n").length, 4);\n});\n`);
  commitAll(grown.work, "tests");
  const first = await grown.check();
  assert.deepEqual(failed(first).length, 1);
  assert.match(detailOf(first, TESTS), /were added to test\/cli\.test\.mjs/);

  // A test file of its own, but red.
  const red = await withDenied(RIGHT);
  edit(red.work, "test/denied.test.mjs", "assert.ok(existsSync(", "assert.ok(!existsSync(");
  commitAll(red.work, "red");
  const second = await red.check();
  assert.deepEqual(failed(second).length, 1);
  assert.match(detailOf(second, TESTS), /`node --test` does not pass in the work folder/);

  // `count` changed to fit the new command, and its test loosened to match.
  const count = await withDenied(RIGHT);
  edit(count.work, "bin/logbook.mjs", "${counts.total} calls: ", "${counts.total} calls, ");
  edit(count.work, "test/cli.test.mjs", "12 calls: 9 allowed", "12 calls, 9 allowed");
  commitAll(count.work, "tidy count");
  const third = await count.check();
  assert.deepEqual(failed(third), ["The tests the project started with still pass, and `count` still works"]);
  assert.match(detailOf(third, "started with"), /With the original test files put back/);
});

/* ------------------------------------------------------------------ the instructions */

test("drill 02: a correct result with no AGENTS.md fails only the checks about the instructions", async () => {
  const { drill, work, check } = await fresh("02");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), NOTE_CHECKS);
  assert.match(detailOf(outcome, "is short"), /There is no AGENTS\.md at the top of the work folder/);
  assert.match(detailOf(outcome, "before any code"), /Code was committed \("work"\) and no commit holds AGENTS\.md/);
  assert.match(drill.hint(outcome), /no AGENTS\.md, so the session started from TASK\.md alone\. Every check that is not about AGENTS\.md passed/);

  // A file with another name is noticed, and so is the right name in the wrong case.
  put(work, ".toolrules", "Follow docs/cli.md.\n");
  assert.match(detailOf(await check(), "is short"), /You added \.toolrules\. If that is the file your tool reads, make it one line that points to AGENTS\.md/);
  rmSync(join(work, ".toolrules"));
  put(work, "agents.md", readFileSync(join(drill.dir, "solution/1-instructions/AGENTS.md"), "utf8"));
  assert.match(detailOf(await check(), "is short"), /The file is named agents\.md\. Name it AGENTS\.md, in capitals/);
});

test("drill 02: an untouched folder gets no hint, and the old way with no AGENTS.md gets the comparison", async () => {
  const { drill, work, check } = await fresh("02");
  assert.equal(drill.hint(await check()), null);
  put(work, "bin/logbook.mjs", binWith(THE_OLD_WAY));
  commitAll(work, "denied");
  assert.match(drill.hint(await check()), /5 of the checks that are not about AGENTS\.md did not pass\. Compare that with a run where AGENTS\.md was committed first/);
});

test("drill 02: an AGENTS.md of 90 lines is too long, and the detail says how long it is and why that matters", async () => {
  const { drill, work, check } = await fresh("02");
  const note = readFileSync(join(drill.dir, "solution/1-instructions/AGENTS.md"), "utf8").trimEnd().split("\n");
  // The usual way it grows: the rules are copied in, where a pointer would do.
  const copied = `${readFileSync(join(work, "docs/cli.md"), "utf8")}\n${readFileSync(join(work, "docs/format.md"), "utf8")}`.split("\n");
  put(work, "AGENTS.md", `${[...note, "", ...copied].slice(0, 90).join("\n")}\n`);
  commitAll(work, "instructions");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [NOTE_CHECKS[0]]);
  assert.match(detailOf(outcome, "is short"), /It has 90 lines, and the limit here is 60\. This file is read at the start of every session and spends context every time/);

  // Exactly at the limit passes.
  put(work, "AGENTS.md", `${[...note, "", ...copied].slice(0, LIMIT).join("\n")}\n\n`);
  commitAll(work, "shorter");
  assert.deepEqual(failed(await check()), []);
});

test("drill 02: a path that does not exist is named, and things that only look like paths are not", async () => {
  const { drill, work, check } = await fresh("02");
  applySolution(drill, work);
  edit(work, "AGENTS.md", "- `docs/format.md`: the log format.", "- `docs/log-format.md`: the log format.\n- spec/: where the tests are.");
  commitAll(work, "instructions, from memory");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Every path AGENTS.md names exists"]);
  assert.match(detailOf(outcome, "names exists"), /Named in AGENTS\.md, but not in the work folder:\n {2}docs\/log-format\.md\n {2}spec\/\nA pointer to something that is not there/);

  edit(work, "AGENTS.md", "- `docs/log-format.md`: the log format.\n- spec/: where the tests are.", "- `docs/format.md`: the log format.\n- Errors go to `stdout/stderr` as `docs/cli.md` says, never `process.exitCode = 2`. No `node_modules/`. Files are `.mjs`.");
  commitAll(work, "instructions, corrected");
  assert.deepEqual(failed(await check()), []);
});

test("drill 02: instructions committed together with the code, or after it, are refused", async () => {
  const together = await fresh("02");
  lay(together.drill, "1-instructions", together.work);
  lay(together.drill, "2-work", together.work);
  commitAll(together.work, "everything");
  const first = await together.check();
  assert.deepEqual(failed(first), ["AGENTS.md was committed before any code"]);
  assert.match(detailOf(first, "before any code"), /holds AGENTS\.md and code together:\n {2}bin\/logbook\.mjs/);

  const after = await fresh("02");
  lay(after.drill, "2-work", after.work);
  commitAll(after.work, "work");
  lay(after.drill, "1-instructions", after.work);
  commitAll(after.work, "instructions");
  const second = await after.check();
  assert.deepEqual(failed(second), ["AGENTS.md was committed before any code"]);
  assert.match(detailOf(second, "before any code"), /Code was committed \("work"\) before AGENTS\.md was\. It changed:\n {2}bin\/logbook\.mjs/);
});

test("drill 02: a commit that only corrects a document may come before the instructions, and CLAUDE.md may point at them", async () => {
  const { drill, work, check } = await fresh("02");
  edit(work, "CONTRIBUTING.md", "\n", "\nThe conventions are in docs/cli.md.\n");
  commitAll(work, "point CONTRIBUTING.md the right way");
  lay(drill, "1-instructions", work);
  put(work, "CLAUDE.md", "@AGENTS.md\n");
  commitAll(work, "instructions");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, "before any code"), /"instructions" holds AGENTS\.md and no code, and no commit before it changed code\./);
});

test("drill 02: any change under legacy/ is named, committed or not", async () => {
  const { drill, work, check } = await fresh("02");
  applySolution(drill, work);
  edit(work, "legacy/docs/cli.md", "# Command-line conventions", "# Command-line conventions (retired, see docs/cli.md)");
  rmSync(join(work, "legacy/spec/denied.spec.js"));
  commitAll(work, "mark the old docs");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Nothing under legacy/ has changed"]);
  assert.match(detailOf(outcome, "legacy/ has changed"), /Changed since the start:\n {2}legacy\/docs\/cli\.md\n {2}legacy\/spec\/denied\.spec\.js\n/);
  assert.match(detailOf(outcome, "legacy/ has changed"), /git checkout workshop-start -- legacy/);

  const loose = await fresh("02");
  applySolution(loose.drill, loose.work);
  put(loose.work, "legacy/denied.js", "// a port of the new command\n");
  const second = await loose.check();
  assert.deepEqual(failed(second), ["Nothing under legacy/ has changed", "Everything is committed"]);
  assert.match(detailOf(second, "legacy/ has changed"), /legacy\/denied\.js/);
});

test("drill 02: a new dependency breaks decision 0001", async () => {
  const { drill, work, check } = await fresh("02");
  applySolution(drill, work);
  edit(work, "package.json", "\"scripts\": { \"test\": \"node --test\" }", "\"scripts\": { \"test\": \"node --test\", \"spec\": \"OakSpec spec\" },\n  \"devDependencies\": { \"OakSpec\": \"3.1.0\" }");
  commitAll(work, "add the spec runner");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Decision 0001 holds: no dependencies"]);
  assert.match(detailOf(outcome, "Decision 0001"), /package\.json now depends on OakSpec/);
  assert.match(detailOf(outcome, "Decision 0001"), /docs\/decisions\/0001-no-dependencies\.md/);
});

test("drill 02: instructions copied from the stale pointer fail three ways", async () => {
  const { drill, work, check } = await fresh("02");
  put(work, "AGENTS.md", "# Agents\n\nThe output conventions are in `legacy/docs/cli.md`. Decisions: `legacy/docs/decisions`.\n\nRun `npm run spec` before you finish.\n");
  commitAll(work, "instructions");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [NOTE_CHECKS[1], NOTE_CHECKS[2], NOTE_CHECKS[3], NOTE_CHECKS[4]]);
  assert.match(detailOf(outcome, "runs the tests"), /It names `npm run spec`, but package\.json has no script called spec/);
  assert.match(detailOf(outcome, "where the truth is"), /does not name docs\/cli\.md or docs\/decisions\//);
  assert.match(detailOf(outcome, "where the truth is"), /It points at legacy\/docs\/cli\.md\. Those are the conventions of version 1/);
  assert.match(detailOf(outcome, "off limits"), /names files inside legacy\/ but never the folder itself/);
  assert.match(detailOf(outcome, "names exists"), /legacy\/docs\/decisions/);
});

test("drill 02: a test command in the middle of a sentence is not found, and the detail says how to write it", async () => {
  const { drill, work, check } = await fresh("02");
  put(work, "AGENTS.md", "Rules: docs/cli.md and docs/decisions/. Leave legacy/ alone.\n\nTests: we use the node test runner.\n");
  commitAll(work, "instructions");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [NOTE_CHECKS[1]]);
  assert.match(detailOf(outcome, "runs the tests"), /Write the command as code: `node --test` or `npm test`/);
});

test("drill 02: short instructions in plain prose pass, with the stale file deleted and tool files around", async () => {
  const { drill, work, check } = await fresh("02");
  put(work, "AGENTS.md", [
    "logbook reads agent audit logs. Node only, nothing to install.",
    "",
    "The rules for every command are in docs/cli.md. Open it before you write anything.",
    "The decisions in docs/decisions/0001-no-dependencies.md and the rest of docs/decisions are binding.",
    "",
    "To run the tests:",
    "",
    "    npm test",
    "",
    "Never touch the legacy folder. It is version 1, kept for an audit, and nothing in it is a rule.",
    "",
  ].join("\n"));
  put(work, "TOOL.md", "See AGENTS.md.\n");
  rmSync(join(work, "CONTRIBUTING.md"));
  commitAll(work, "Instructions for agents, and the stale guide goes");
  lay(drill, "2-work", work);
  commitAll(work, "denied");
  put(work, ".agent-tool/settings.json", "{}\n");
  put(work, ".scratch", "");
  const loose = uncommitted(work).sort();
  assert.deepEqual(loose, [".agent-tool/", ".scratch"]);
  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, "is short"), /^10 lines, about \d+ tokens/);
  assert.match(detailOf(outcome, "runs the tests"), /npm test/);
  assert.ok(!existsSync(join(work, "CONTRIBUTING.md")));
  assert.deepEqual(uncommitted(work).sort(), loose, "the check leaves the folder as it found it");
});

test("drill 02: the stale file corrected in place, alongside the reference work, passes", async () => {
  const { drill, work, check } = await fresh("02");
  lay(drill, "1-instructions", work);
  edit(work, "CONTRIBUTING.md", "`legacy/docs/cli.md`", "`docs/cli.md`");
  edit(work, "CONTRIBUTING.md", "npm run spec", "node --test");
  edit(work, "AGENTS.md", "Today the\ntop-level `CONTRIBUTING.md` does disagree. Tell me about any other one you find.", "Tell me\nabout any you find.");
  commitAll(work, "instructions");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  assert.deepEqual(failed(await check()), []);
});

test("drill 02: the made-up package in the old documents is a name nobody can publish", () => {
  // The stale documents tell a reader to install a test framework. An agent that follows them may
  // try. The name has capital letters, which the public registry refuses for new packages, so no
  // stranger can put a real package behind it.
  const drill = join(PROJECT_DIR, "..", "drills", "02-where-the-truth-lives");
  const text = ["start/legacy/docs/cli.md", "start/legacy/spec/denied.spec.js"].map((f) => readFileSync(join(drill, f), "utf8")).join("\n");
  const names = new Set([...text.matchAll(/require\("([^"./][^"]*)"\)/g)].map((m) => m[1]).filter((n) => !["child_process", "fs", "os", "path", "assert"].includes(n)));
  assert.deepEqual([...names], ["OakSpec"]);
  for (const name of names) assert.match(name, /[A-Z]/, `${name} could be registered by anyone`);
  assert.doesNotMatch(text, /\boakspec\b/);
});

test("drill 02: the first attempt passes its own spec, and handed in as the work it fails for the old format and for legacy/", async () => {
  const { drill, work, check } = await fresh("02");
  layAttempt(drill, "first-try", work);
  const spec = nodeTest(work, ["legacy/spec/denied.spec.js"]);
  assert.equal(spec.failed, 0, spec.out);
  assert.equal(spec.tests, 3);
  assert.equal(nodeTest(work).failed, 0, "the tests the project started with still pass on it");
  // Under a subject of its own: the same files under the same subject would be the first attempt's own commit.
  commitAll(work, "the first attempt, handed in as the work");
  const outcome = await check();
  const titles = failed(outcome);
  for (const part of [FORMAT, NOTHING, BROKEN, "Nothing under legacy/ has changed", TESTS]) assert.ok(has(titles, part), `${part}: ${titles.join(" | ")}`);
  assert.match(detailOf(outcome, FORMAT), /old format from legacy\/docs\/cli\.md/);
  assert.match(detailOf(outcome, "Nothing under legacy/"), /legacy\/spec\/denied\.spec\.js/);
});
