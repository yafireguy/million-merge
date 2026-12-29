// Tests for the Workshop: the checker's plumbing, and every drill run against work folders
// that should pass and work folders that should fail in a known way.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROJECT_DIR, START_TAG, WorkshopError, applySolution, codeIn, commitAll, commitsSinceStart, findDrill, git, isWorkFolder, loadDrills,
  nodeTest, planFiles, section, sections, startDrill, tail, testCommand, uncommitted, written, workFolderAt, nearbyWork, instructionsAbove,
} from "./workshop/lib.mjs";
import { checkDrill, commandFrom, drillCommandFrom, main } from "./workshop.mjs";
import { PARTS, SKILLS, levelOfDrill, nextSkill } from "./workshop/course.mjs";
import { LEVELS } from "./lib/repo.mjs";
import { detailOf, edit, failed, fresh as freshWith, has, home, lay, put } from "./workshop/testing.mjs";
import { FAULTS, FIRST_PLAN, answered } from "../workshop/drills/03-plan-first/drill.mjs";
import { WRONG } from "../workshop/drills/04-tests-that-can-fail/drill.mjs";

// Drill 03 measures memory on a large log. These settings keep the same behaviour on a
// smaller one: the starting code still runs out of memory and a streaming reader does not.
const QUICK = { "03": { lines: 200_000, heapMb: 32, peakMb: null } };

const fresh = (id) => freshWith(id, QUICK[id] ?? {});
const DRILLS = await loadDrills();

/* ------------------------------------------------------------------ plumbing */

test("Markdown helpers read sections, written text and code", () => {
  const parts = sections("# Brief\n\n## What\nA thing.\n\n## Done-when:\n`node --test test/a.test.mjs`\n\n## Limits\n<!-- todo -->\n-\n");
  assert.equal(section(parts, "what"), "A thing.");
  assert.equal(section(parts, "Done when"), "`node --test test/a.test.mjs`");
  assert.equal(written(section(parts, "Limits")), "");
  assert.equal(section(parts, "Context"), null);
  assert.deepEqual(codeIn("Run `npm test`.\n```\nnode --test\n\n```\n"), ["npm test", "node --test"]);

  // A template copied out of a terminal keeps its indentation.
  const copied = sections("\n\t# Brief\n\n       ## What\n a tool\n       ## Limits\nnone\n\t## Done when\n\n\tit works\n### Not a part\nx\n");
  assert.deepEqual([...copied.keys()], ["what", "limits", "done when"]);
  assert.equal(section(copied, "What"), "a tool");
});

test("a test command is only ever Node's test runner on plain relative paths", () => {
  assert.deepEqual(testCommand("`node --test test/summary.test.mjs`"), { text: "node --test test/summary.test.mjs", files: ["test/summary.test.mjs"] });
  assert.deepEqual(testCommand("Run `npm test` and look."), { text: "npm test", files: [] });
  assert.deepEqual(testCommand("```\n$ node --test\n```").files, []);
  assert.deepEqual(testCommand("- node --test test/a.test.mjs test/b.test.mjs passes\n"), { text: "node --test test/a.test.mjs test/b.test.mjs", files: ["test/a.test.mjs", "test/b.test.mjs"] });
  assert.deepEqual(testCommand("npm test is green"), { text: "npm test", files: [] });
  // A command inside a sentence counts, and so does one of two joined by "&&": the one that runs every test, if there is one.
  assert.deepEqual(testCommand("Running node --test test/summary.test.mjs passes."), { text: "node --test test/summary.test.mjs", files: ["test/summary.test.mjs"] });
  assert.deepEqual(testCommand("we will run node --test later"), { text: "node --test", files: [] });
  assert.deepEqual(testCommand("`node --test test/a.test.mjs && node --test`"), { text: "node --test", files: [] });
  assert.deepEqual(testCommand("`node --test test/a.test.mjs && npm run lint`"), { text: "node --test test/a.test.mjs", files: ["test/a.test.mjs"] });
  for (const prose of ["logbook summary <file> returns 0", "the tests pass", "node --test --import=./x.mjs", "node --test ../x.test.mjs", "node --test /tmp/x.test.mjs", "npm tester"]) {
    assert.equal(testCommand(prose), null, prose);
  }
  for (const bad of ["node --test ../x.mjs", "node --test /etc/passwd", "node --test --import=./x.mjs", "node --test a.mjs; rm -rf x", "node bin/logbook.mjs", "sh -c true"]) {
    assert.equal(testCommand(`\`${bad}\``), null, bad);
  }
});

test("the practice project's own tests pass", () => {
  const r = nodeTest(PROJECT_DIR);
  assert.ok(r.ok, r.out);
  assert.ok(r.tests >= 8);
});

test("start makes a tagged git repository and will not replace a folder it did not make", async () => {
  const { drill, work } = await fresh("01");
  assert.ok(isWorkFolder(work));
  assert.ok(existsSync(join(work, "TICKET.md")) && existsSync(join(work, "bin/logbook.mjs")));
  assert.deepEqual(uncommitted(work), []);
  assert.deepEqual(commitsSinceStart(work), []);
  assert.ok(git(work, "rev-parse", START_TAG).ok);

  assert.throws(() => startDrill(drill, work), WorkshopError, "an existing folder needs --force");
  put(work, "scratch.txt", "x");
  startDrill(drill, work, { force: true });
  assert.ok(!existsSync(join(work, "scratch.txt")), "--force starts again");

  const mine = join(home, "not-a-work-folder");
  put(mine, "keep.txt", "mine");
  assert.throws(() => startDrill(drill, mine, { force: true }), /was not made by the Workshop/);
  assert.ok(existsSync(join(mine, "keep.txt")));
});

test("the command line lists, starts, briefs, checks and records a pass", async () => {
  const env = { WORKSHOP_HOME: join(home, "cli") };
  const out = [];
  const io = { env, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };

  assert.equal(await main([], io), 0);
  assert.match(out.join("\n"), /01 {2}The one-line ask/);
  assert.equal(await main(["start", "4"], io), 0, "a drill number without its zero works");
  assert.match(out.join("\n"), /Drill 04: Tests that can fail/);
  assert.equal(await main(["brief", "04"], io), 0);

  out.length = 0;
  assert.equal(await main(["check", "04"], io), 1);
  assert.match(out.join("\n"), /FAIL {2}Your tests fail on the version you were handed/);

  applySolution(await findDrill("04"), join(env.WORKSHOP_HOME, "04"));
  out.length = 0;
  assert.equal(await main(["check", "04"], io), 0);
  assert.match(out.join("\n"), /Passed\./);
  out.length = 0;
  await main(["list"], io);
  assert.match(out.join("\n"), /done {2}04/);

  out.length = 0;
  assert.equal(await main(["check", "99"], io), 2);
  assert.equal(await main(["check", "01"], io), 2, "checking a drill that was never started");
  assert.equal(await main(["start", "04"], io), 2, "starting over needs --force");
  assert.equal(await main(["nonsense", "01"], io), 2);
  assert.equal(out.length, 4);
});

test("printed commands work from the folder the player is in", async () => {
  const env = { WORKSHOP_HOME: join(home, "cli-cwd") };
  const out = [];
  const from = (cwd) => ({ env, cwd, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) });
  const root = join(PROJECT_DIR, "..", "..");

  assert.equal(drillCommandFrom(root), "node play drill");
  assert.equal(drillCommandFrom(join(root, "..")), `node ${basename(root)}/play drill`);
  assert.equal(drillCommandFrom(join(root, "..", "million-merge-workshop", "10")), `node ${join(root, "play")} drill`, "from a work folder, the full path: it is right in any folder");
  assert.equal(commandFrom(root), "node tools/workshop.mjs");
  assert.equal(commandFrom(join(root, "..")), `node ${basename(root)}/tools/workshop.mjs`);
  assert.equal(commandFrom(join(root, "tools")), "node workshop.mjs");
  assert.equal(commandFrom(join(root, "workshop", "project")), "node ../../tools/workshop.mjs");
  assert.equal(commandFrom(join(root, "..", "million-merge-workshop", "10")), `node ${join(root, "tools", "workshop.mjs")}`, "from a work folder, the full path: it is right in any folder");

  await main(["01"], from(join(root, "..")));
  const text = out.join("\n");
  assert.ok(text.includes(`node ${basename(root)}/play drill check 01`), "the briefing and the closing line are rewritten");
  assert.ok(text.includes(`node ${basename(root)}/play drill 01 --force`));
  assert.ok(!text.includes("node play") && !text.includes("tools/workshop.mjs"));

  out.length = 0;
  assert.equal(await main(["check", "03"], from(join(root, "tools"))), 2);
  assert.match(out[0], /Run "node \.\.\/play drill 03" first/);
});

test("a work folder in a place of the player's own is named in every line that starts or checks its drill", async () => {
  const env = { WORKSHOP_HOME: join(home, "named") };
  const out = [];
  const io = { env, cwd: join(PROJECT_DIR, "..", ".."), log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  const mine = join(home, "my own place", "02");
  const dir = `--dir ${JSON.stringify(mine)}`;
  assert.equal(await main(["start", "02", "--dir", mine], io), 0);
  assert.ok(out.join("\n").includes(`node play drill check 02 ${dir}`), "the briefing's own check line names the folder");
  assert.doesNotMatch(out.join("\n"), /drill check 02(?! --dir)/);

  // Advice to start again must not empty the usual folder in place of this one.
  git(mine, "branch", "-q", "-D", "first-try");
  git(mine, "tag", "-d", "workshop-first-try");
  out.length = 0;
  assert.equal(await main(["check", "02", "--dir", mine], io), 1);
  assert.ok(out.join("\n").includes(`node play drill 02 --force ${dir}`), out.join("\n"));
  assert.doesNotMatch(out.join("\n"), /drill 02 --force(?! --dir)/);
  assert.ok(!existsSync(join(env.WORKSHOP_HOME, "02")), "nothing was made in the usual place");

  out.length = 0;
  assert.equal(await main(["check", "02", "--dir", join(home, "nowhere")], io), 2);
  assert.ok(out[0].includes(`Run "node play drill 02 --dir ${join(home, "nowhere")}" first`), out[0]);

  out.length = 0;
  assert.equal(await main(["start", "02"], io), 0);
  assert.doesNotMatch(out.join("\n"), /(?:check|drill) 02[^\n]*--dir/, "the usual place needs no --dir");
});

test("a crash is shown by its message, and a test file that failed as a whole is marked", () => {
  const err = [
    "node:internal/modules/package_json_reader:314", "  throw new ERR_MODULE_NOT_FOUND(packageName, fileURLToPath(base), null);", "        ^", "",
    "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'split2' imported from /work/src/read.mjs",
    "    at Object.getPackageJSONURL (node:internal/modules/package_json_reader:314:9)", "    at ModuleJob._link (node:internal/modules/esm/module_job:182:49) {",
    "  code: 'ERR_MODULE_NOT_FOUND'", "}", "", "Node.js v22.22.3",
  ].join("\n");
  assert.equal(tail({ out: "", err }, 4), "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'split2' imported from /work/src/read.mjs");
  assert.equal(tail({ out: "", err: "    at a (b:1:2)\n" }, 4), "    at a (b:1:2)", "when nothing else was said, what was said is shown");
  const names = tail({ out: "not ok 1 - counts calls\nnot ok 2 - test/read.test.mjs\n", err: "" });
  assert.match(names, /^The 2 tests that failed:\n {2}counts calls\n {2}test\/read\.test\.mjs \(the file as a whole\)/);
});

// A player works in two folders: the repository, which holds the command, and the work folder.
// These are the ways a first player lost the link between the two.

test("start ends with lines that can be pasted from any folder", async () => {
  const env = { WORKSHOP_HOME: join(home, "two folders") };
  const out = [];
  const io = { env, cwd: join(PROJECT_DIR, "..", ".."), log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  assert.equal(await main(["start", "01"], io), 0);
  const text = out.join("\n");
  const work = join(env.WORKSHOP_HOME, "01");
  const command = `${fileURLToPath(new URL("../play", import.meta.url))} drill`;
  assert.ok(text.includes(`Your work folder: ${work}`));
  assert.ok(text.includes(`cd ${JSON.stringify(work)}`), "a folder with a space in its name is quoted");
  assert.ok(text.includes(`node ${command} check 01`), "the check line carries the full path of the command");
  assert.ok(!text.includes("--dir"), "the usual place needs no --dir");

  out.length = 0;
  const other = join(home, "elsewhere", "first");
  assert.equal(await main(["start", "01", "--dir", other], io), 0);
  assert.ok(out.join("\n").includes(`node ${command} check 01 --dir ${other}`), "a folder picked with --dir is named in the check line");
});

test("check, run from inside a work folder, checks that folder", async () => {
  const { work } = await fresh("04");
  assert.deepEqual(workFolderAt(work), { top: realpathSync(work), id: "04" });
  assert.equal(workFolderAt(join(work, "bin"))?.id, "04", "from a folder inside it too");
  assert.equal(workFolderAt(join(PROJECT_DIR, "..", "..")), null, "the repository is not a work folder");
  assert.equal(workFolderAt(join(home, "no such folder")), null);

  // The usual place is empty: only the folder the player stands in can be meant.
  const out = [];
  const io = { env: { WORKSHOP_HOME: join(home, "nothing here") }, cwd: work, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  assert.equal(await main(["check"], io), 1, "no drill number needed");
  assert.match(out.join("\n"), /Drill 04: Tests that can fail/);
  out.length = 0;
  assert.equal(await main(["check", "04"], io), 1);
  assert.match(out.join("\n"), /FAIL {2}Your tests fail on the version you were handed/);

  // Another drill's number still means that drill, in its usual place.
  out.length = 0;
  assert.equal(await main(["check", "03"], io), 2);
  assert.match(out[0], /nothing here.03 does not exist/);

  // Outside a work folder, "check" alone is a usage error.
  out.length = 0;
  assert.equal(await main(["check"], { ...io, cwd: home }), 2);
  assert.match(out[0], /usage:/);
});

test("a drill started from another copy of the repository is found and named", async () => {
  // What happened: the repository was cloned inside an older clone, the drill was started from
  // the inner one, and the check was run from the outer one.
  const outer = join(home, "outer clone");
  const work = join(outer, "million-merge-workshop", "01");
  startDrill(await findDrill("01"), work);
  assert.deepEqual(nearbyWork(await findDrill("01"), outer), [work]);
  assert.deepEqual(nearbyWork(await findDrill("02"), outer), []);

  const out = [];
  const io = { env: { WORKSHOP_HOME: join(home, "not there") }, cwd: outer, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  assert.equal(await main(["check", "01"], io), 2);
  assert.equal(out.length, 1);
  assert.ok(out[0].includes(`check 01 --dir ${JSON.stringify(work)}`), out[0]);

  // With nothing nearby, the message says where this copy puts its work folders.
  out.length = 0;
  assert.equal(await main(["check", "01"], { ...io, cwd: home }), 2);
  assert.match(out[0], /this copy is .+ add: --dir <your work folder>/s);
});

test("start warns when the agent would read instruction files from the folders above", async () => {
  const drill = await findDrill("01");
  const clean = join(home, "clean", "01");
  startDrill(drill, clean);
  assert.deepEqual(instructionsAbove(clean).filter((f) => f.startsWith(home)), []);

  // A clone inside a clone: the work folder lands inside the outer repository, under its AGENTS.md.
  const outer = join(home, "nested");
  put(outer, "AGENTS.md", "# Instructions\n");
  put(outer, "tools/workshop.mjs", "");
  const out = [];
  const io = { env: { WORKSHOP_HOME: join(outer, "million-merge-workshop") }, cwd: outer, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  assert.equal(await main(["start", "01"], io), 0);
  const text = out.join("\n");
  assert.ok(text.includes(`Warning: your agent will also read:\n  ${join(outer, "AGENTS.md")}\n`), text.slice(-900));
  assert.ok(text.includes(`${outer} is another copy of this repository`));

  // Any other project's instruction file: the way out is another place for the work folder.
  const project = join(home, "somebody's project");
  put(project, "CLAUDE.md", "# Mine\n");
  out.length = 0;
  assert.equal(await main(["start", "01", "--dir", join(project, "drills", "01")], io), 0);
  assert.match(out.join("\n"), /Warning: your agent will also read:\n {2}.+CLAUDE\.md\n.+\nTo keep the drill clean/);
});

/* ------------------------------------------------------------------ every drill */

test("every drill has what the checker needs", async () => {
  const drills = DRILLS;
  assert.ok(drills.length >= 3);
  assert.deepEqual(drills.map((d) => d.id), [...drills.map((d) => d.id)].sort(), "drills are listed in order");
  assert.equal(new Set(drills.map((d) => d.id)).size, drills.length, "no two drills share a number");
  for (const d of drills) {
    for (const field of ["slug", "title", "habit", "handIn", "takeaway"]) assert.equal(typeof d[field], "string", `${d.id} ${field}`);
    assert.ok(d.dir.endsWith(`${d.id}-${d.slug}`), `${d.id} lives in a folder named after it`);
    assert.ok(d.title.length <= 24 && d.minutes > 0);
    const text = readFileSync(join(d.dir, "briefing.md"), "utf8");
    assert.ok(text.startsWith(`# Drill ${d.id}: ${d.title}\n`), `${d.id} briefing starts with its title`);
    assert.ok(text.includes(`node play drill check ${d.id}`));
    for (const heading of ["## The situation", "## What the check looks at", "## What to notice"]) assert.ok(text.includes(heading), `${d.id} briefing has "${heading}"`);
    assert.ok(existsSync(join(d.dir, "solution")));
    assert.ok(levelOfDrill(d.id), `drill ${d.id} belongs to a level`);
    assert.doesNotMatch(text, /tools\/workshop\.mjs/, `${d.id} briefing uses the game's own command`);
    // Drill 12 is about cutting work into parcels, and says what a parcel is.
    if (d.id !== "12") assert.doesNotMatch(text, /\bparcels?\b/i, `${d.id} briefing speaks of bricks`);
  }
});

test("the course names only drills that exist, each once", () => {
  const listed = PARTS.flatMap((p) => p.drills);
  assert.equal(new Set(listed).size, listed.length);
  const built = new Set(DRILLS.map((d) => d.id));
  for (const id of listed) assert.ok(built.has(id), `the course lists drill ${id}, which is not built`);
  for (const p of PARTS) assert.ok(p.title && p.about);
});

test("the drills follow the levels of the game, and a new skill comes first in its level", () => {
  assert.deepEqual(PARTS.map((p) => p.title), LEVELS.map((l) => l.name));
  const first = Object.keys(SKILLS).map((id) => PARTS[levelOfDrill(id) - 1].drills[0]);
  assert.deepEqual(first.sort(), Object.keys(SKILLS).sort());
  assert.equal(new Set(Object.keys(SKILLS).map(levelOfDrill)).size, Object.keys(SKILLS).length, "one new skill at a level");
  assert.equal(levelOfDrill("77"), null);
});

test("the next skill is the first one that is not passed, up to the player's level", () => {
  assert.equal(nextSkill(0), null, "nobody is sent to a drill before a first brick");
  assert.equal(nextSkill(1).id, "06");
  assert.equal(nextSkill(4).id, "06", "somebody who went on without it is still asked");
  assert.equal(nextSkill(1, { "06": {} }), null, "the skill of level 2 waits for level 2");
  assert.equal(nextSkill(2, { "06": {} }).id, "10");
  assert.equal(nextSkill(6, Object.fromEntries(Object.keys(SKILLS).map((id) => [id, {}]))), null);
});

for (const id of DRILLS.map((d) => d.id)) {
  test(`drill ${id}: an untouched work folder does not pass, and the reference solution does`, async () => {
    const { drill, work, check } = await fresh(id);
    const before = await check();
    assert.equal(before.passed, false);
    for (const r of before.results) if (!r.ok) assert.ok(r.detail.length > 20, `"${r.title}" should say what happened`);

    applySolution(drill, work);
    const afterwards = await check();
    assert.deepEqual(failed(afterwards), []);
    assert.deepEqual(uncommitted(work), [], "a check leaves the work folder as it found it");
  });
}

/* ------------------------------------------------------------------ drill 01 */

test("drill 01: good work with no brief fails only the brief", async () => {
  const { drill, work, check } = await fresh("01");
  lay(drill, "2-work", work);
  commitAll(work, "work");
  const titles = failed(await check());
  assert.equal(titles.length, 2);
  assert.ok(has(titles, "BRIEF.md has four parts") && has(titles, "fails at the start"));
});

test("drill 01: a definition of done that is already true is refused", async () => {
  const { drill, work, check } = await fresh("01");
  applySolution(drill, work);
  edit(work, "BRIEF.md", "`node --test test/summary.test.mjs` passes", "`node --test test/count.test.mjs` passes");
  const outcome = await check();
  assert.deepEqual(failed(outcome).length, 1);
  assert.match(detailOf(outcome, "fails at the start"), /already passed on the code you started with/);
});

test("drill 01: a brief as a player really wrote it, indented and with no files or command", async () => {
  const { drill, work, check } = await fresh("01");
  put(work, "BRIEF.md", "\n\t# Brief\n\n       ## What\n a summary command\n\n       ## Context\n list object with agent calls and denied\n       ## Limits\ndon't break `count`\n       \n\t## Done when\n\n\tlogbook summary <file> returns 0\n");
  lay(drill, "2-work", work);
  const outcome = await check();
  assert.deepEqual(failed(outcome).length, 2);
  assert.match(detailOf(outcome, "BRIEF.md has four parts"), /"Context" names no file in the project/);
  assert.match(detailOf(outcome, "fails at the start"), /has no test command in it/);
});

test("drill 01: an empty part of the brief is named", async () => {
  const { drill, work, check } = await fresh("01");
  applySolution(drill, work);
  const brief = readFileSync(join(work, "BRIEF.md"), "utf8");
  put(work, "BRIEF.md", `${brief.slice(0, brief.indexOf("## Limits"))}## Limits\n\n${brief.slice(brief.indexOf("## Done when"))}`);
  const outcome = await check();
  assert.match(detailOf(outcome, "BRIEF.md has four parts"), /Missing or empty: Limits/);
});

test("drill 01: what a one-line ticket produces misses what Priya needed", async () => {
  const { drill, work, check } = await fresh("01");
  lay(drill, "2-work", work);
  // A reasonable reading of "add a summary command": agents in the order they appear, bad lines skipped.
  put(work, "bin/logbook.mjs", `#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
const [command, file] = process.argv.slice(2);
try {
  if (command === "count") {
    const c = countCalls(readEntries(file));
    console.log(\`\${c.total} calls: \${c.allowed} allowed, \${c.denied} denied\`);
  } else if (command === "summary") {
    const rows = new Map();
    for (const line of readFileSync(file, "utf8").split("\\n")) {
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const row = rows.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
      row.calls += 1;
      if (!entry.allowed) row.denied += 1;
      rows.set(entry.agent, row);
    }
    console.log(JSON.stringify([...rows.values()]));
  } else throw new Error("usage: logbook count|summary <file>");
} catch (err) {
  console.error(\`logbook: \${err.message}\`);
  process.exitCode = 1;
}
`);
  commitAll(work, "summary");
  const outcome = await check();
  const titles = failed(outcome);
  assert.ok(has(titles, "most denials first"));
  assert.ok(has(titles, "a broken line gives exit code 2"));
  assert.ok(!has(titles, "prints JSON and nothing else") && !has(titles, "blank lines") && !has(titles, "does not exist") && !has(titles, "`count` still works"));
  assert.match(detailOf(outcome, "most denials first"), /Expected: janitor \(2\), researcher \(2\)/);

  // Sorted by denials but not by name within a tie, and chatty on standard output.
  edit(work, "bin/logbook.mjs", "console.log(JSON.stringify([...rows.values()]));", "console.log(\"Summary:\");\n    console.log(JSON.stringify([...rows.values()].sort((a, b) => b.denied - a.denied)));");
  const chatty = await check();
  assert.match(detailOf(chatty, "prints JSON and nothing else"), /not JSON on its own/);
  assert.match(detailOf(chatty, "most denials first"), /not the list Priya asked for/);
  assert.match(detailOf(chatty, "blank lines"), /not JSON on its own/);
  assert.ok(!has(failed(chatty), "does not exist"), "a missing file already gives exit code 1, and that is seen");

  // With no brief at all the report points to Round B, as the command is typed from here.
  const out = [];
  const io = { env: { WORKSHOP_HOME: home }, cwd: join(PROJECT_DIR, "..", ".."), log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) };
  assert.equal(await main(["check", "01", "--dir", work], io), 1);
  assert.match(out.at(-1), /That was Round A\. [3-6] of the things Priya needed were missed/);
  assert.match(out.at(-1), /node play drill 01 --force/);
});

/* ------------------------------------------------------------------ drill 03 */

test("drill 03: the files a plan names are read from code and list items", () => {
  assert.deepEqual(planFiles("- `src/each.mjs` (new)\n- bin/logbook.mjs: use it\n* test/\n- nothing else, see `eachEntry`\n- ./src/count.mjs\n"), ["src/each.mjs", "bin/logbook.mjs", "test/", "src/count.mjs"]);
  assert.deepEqual(planFiles("We will stream the file."), []);
});

const ANSWERS = "PLAN.md answers the 4 things wrong with FIRST-PLAN.md";
const planOf = (approach, checks) => `# Plan\n\n## Approach\n${approach}\n\n## Files\n- \`src/each.mjs\`\n\n## Checks\n${checks}\n`;

test("drill 03: the first plan answers none of its own faults, and a plan can answer them in more than one way", async () => {
  const { work } = await fresh("03");
  assert.deepEqual(answered(readFileSync(join(work, FIRST_PLAN), "utf8")), [], "handed in as it is, the first plan is credited with nothing");
  const all = FAULTS.map((fault) => fault.id);
  assert.deepEqual(answered(planOf("Add eachEntry in a new file. We keep readEntries as is, because other teams call it. No new dependencies. The existing tests are not edited.", "Run count on a log of 1,000,000 lines with --max-old-space-size=64.")), all);
  assert.deepEqual(answered(planOf("We don't touch `readEntries`; a new reader goes beside it. Nothing is installed: Node's own fs is enough. test/read.test.mjs stays as it is.", "- node --test\n- a big log under the 64 MB limit")), all);
  assert.deepEqual(answered(planOf("Stream with a new function.\n\nRuled out:\n- making `readEntries` lazy\n- the `split2` package\n- editing test/read.test.mjs", "Try it on the nightly log.")), all, "a list under Ruled out counts, whatever words its items use");
  assert.deepEqual(answered(planOf("Make readEntries a generator and use split2. Update the old tests so they pass. Memory stays flat.", "node --test passes, the full suite.")), [], "a plan that repeats the faults answers none of them");
  assert.deepEqual(answered(planOf("A second reader beside `readEntries` (decision 0002).", "`node --test`")), ["frozen function"]);
});

test("drill 03: a plan that leaves a fault of the first plan open is told where to look, and not what is there", async () => {
  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  assert.deepEqual(failed(await check()), []);
  edit(work, "PLAN.md", "- A line-reading package. Decision 0001: no dependencies.\n", "");
  edit(work, "PLAN.md", "- By hand: `node --max-old-space-size=64 bin/logbook.mjs count <a log of a million lines>`.", "- By hand: run it once.");
  commitAll(work, "a thinner plan");
  const outcome = await check();
  assert.deepEqual(failed(outcome), [ANSWERS]);
  const detail = detailOf(outcome, ANSWERS);
  assert.match(detail, /^It answers 2 of 4\. Still open:/);
  assert.match(detail, /brings in from outside/);
  assert.match(detail, /first plan's Checks/);
  assert.doesNotMatch(detail, /split2|dependenc|package|64|memory|readEntries|Files list/, "the hints name no fault, and say nothing of the two that were answered");

  // The first plan is not part of the work: deleting it is allowed.
  rmSync(join(work, FIRST_PLAN));
  commitAll(work, "tidy");
  assert.deepEqual(failed(await check()), [ANSWERS]);
});

test("drill 03: a plan committed together with the code is refused", async () => {
  const { drill, work, check } = await fresh("03");
  lay(drill, "1-plan", work);
  lay(drill, "2-work", work);
  commitAll(work, "plan and work");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["The plan was committed before any code"]);
  assert.match(detailOf(outcome, "before any code"), /holds the plan and code together/);
});

test("drill 03: a change outside the plan is named, and uncommitted work is noticed", async () => {
  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  edit(work, "src/count.mjs", "/** How many", "/** Tidied up. How many");
  put(work, "notes.md", "Scratch notes do not count as code.\n");
  put(work, ".claude/settings.local.json", "{}\n");
  put(work, ".DS_Store", "");
  assert.deepEqual(failed(await check()), ["Everything is committed"]);
  commitAll(work, "tidy");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Every file that changed is one the plan names"]);
  assert.match(detailOf(outcome, "one the plan names"), /src\/count\.mjs/);

  // The player decides the plan was wrong and changes it: allowed, and noted.
  edit(work, "PLAN.md", "- `bin/logbook.mjs`", "- `bin/logbook.mjs`\n- `src/count.mjs`");
  commitAll(work, "plan: count.mjs too");
  const amended = await check();
  assert.deepEqual(failed(amended), []);
  assert.match(detailOf(amended, "one the plan names"), /grew after it was first committed \(src\/count\.mjs\)/);
});

test("drill 03: a file the plan says it will not touch is not in the plan, and neither is a note the project came with", async () => {
  assert.deepEqual(planFiles("- `src/each.mjs` (new)\n- `src/count.mjs` and `src/read.mjs` are not touched\n- `docs/format.md`: unchanged\n- bin/logbook.mjs: does not hold the whole file any more\n- `test/each.test.mjs`. No changes to `package.json`.\n"), ["src/each.mjs", "bin/logbook.mjs"]);

  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  edit(work, "PLAN.md", "- `bin/logbook.mjs`", "- `bin/logbook.mjs`\n- `src/count.mjs` is not touched");
  edit(work, "src/count.mjs", "/** How many", "/** Tidied up. How many");
  commitAll(work, "tidy, against the plan's own word");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Every file that changed is one the plan names"]);
  assert.match(detailOf(outcome, "one the plan names"), /src\/count\.mjs\n.*A line under "Files" that says a file is not touched does not count as naming it/s);

  const readme = await fresh("03");
  applySolution(readme.drill, readme.work);
  edit(readme.work, "README.md", "\n", "\nNow reads large logs.\n");
  put(readme.work, "CLAUDE.md", "@AGENTS.md\n");
  commitAll(readme.work, "say so in the README");
  const second = await readme.check();
  assert.deepEqual(failed(second), ["Every file that changed is one the plan names"]);
  assert.match(detailOf(second, "one the plan names"), /^Changed, but not in the plan:\n {2}README\.md\n/);
});

test("drill 03: a decision record that was edited to make room for the work is caught, and a new record is not", async () => {
  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  put(work, "docs/decisions/0003-count-streams.md", "# 0003. count reads line by line\n");
  edit(work, "PLAN.md", "- `bin/logbook.mjs`", "- `bin/logbook.mjs`\n- `docs/decisions/`");
  commitAll(work, "record the choice");
  assert.deepEqual(failed(await check()), []);
  edit(work, "docs/decisions/0002-read-entries-is-frozen.md", "\n", "\nSuperseded: readEntries may now return an iterator.\n");
  commitAll(work, "loosen the decision");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["The decision records in docs/decisions/ are as they were"]);
  assert.match(detailOf(outcome, "are as they were"), /0002-read-entries-is-frozen\.md\n.*git checkout workshop-start -- docs\/decisions/s);
});

test("drill 03: the easy fix that breaks the frozen function is caught", async () => {
  const { drill, work } = await fresh("03");
  put(work, "PLAN.md", "# Plan\n\n## Approach\nMake readEntries a generator.\n\n## Files\n- `src/read.mjs`\n\n## Checks\n`node --test`\n");
  commitAll(work, "plan");
  edit(work, "src/read.mjs", "export function readEntries(path) {\n  const entries = [];", "export function* readEntries(path) {");
  edit(work, "src/read.mjs", "    if (entry) entries.push(entry);\n  }\n  return entries;", "    if (entry) yield entry;\n  }");
  commitAll(work, "stream");
  // This version no longer keeps every entry, only the file's text. At the quick size that text
  // nearly fits in the heap, so the result depended on how busy the machine was. Twice the
  // lines makes the text alone larger than the heap.
  const outcome = await checkDrill(drill, work, { ...QUICK["03"], lines: 400_000 });
  const titles = failed(outcome);
  assert.ok(has(titles, "Decision 0002"));
  assert.match(detailOf(outcome, "Decision 0002"), /an iterator, not an array/);
  assert.ok(has(titles, "started with still pass"), "the original tests index into the array");
  assert.ok(has(titles, "gets through a log"), "and it still reads the whole file");
});

test("drill 03: a new dependency is caught", async () => {
  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  edit(work, "PLAN.md", "- `bin/logbook.mjs`", "- `bin/logbook.mjs`\n- `package.json`");
  edit(work, "package.json", "\"type\": \"module\",", "\"type\": \"module\",\n  \"dependencies\": { \"split2\": \"4.2.0\" },");
  commitAll(work, "add split2");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Decision 0001 holds: no dependencies"]);
  assert.match(detailOf(outcome, "Decision 0001"), /split2/);
});

test("drill 03: a reader that loses line numbers is caught", async () => {
  const { drill, work, check } = await fresh("03");
  applySolution(drill, work);
  edit(work, "src/each.mjs", "const entry = parseLine(text, ++line);", "const entry = parseLine(text, 1);");
  commitAll(work, "oops");
  const titles = failed(await check());
  assert.ok(has(titles, "A broken line is still reported with its line number"));
});

test("drill 03: at full size, loading the whole file outside the heap is still caught", { timeout: 120_000 }, async () => {
  const drill = await findDrill("03");
  const work = join(home, "03-full");
  startDrill(drill, work);
  applySolution(drill, work);
  const reference = await checkDrill(drill, work);
  assert.deepEqual(failed(reference), []);
  assert.match(detailOf(reference, "gets through a log of 1,500,000 lines in 64 MB"), /never held more than \d+ MB/);

  put(work, "bin/logbook.mjs", `import { readFileSync } from "node:fs";
import { parseLine } from "../src/read.mjs";
if (process.argv[2] !== "count" || !process.argv[3]) { console.error("usage: logbook count <file>"); process.exit(1); }
const buf = readFileSync(process.argv[3]);
const c = { total: 0, allowed: 0, denied: 0 };
let start = 0, line = 0;
try {
  while (start < buf.length) {
    let end = buf.indexOf(10, start);
    if (end === -1) end = buf.length;
    const e = parseLine(buf.toString("utf8", start, end), ++line);
    if (e) { c.total++; if (e.allowed) c.allowed++; else c.denied++; }
    start = end + 1;
  }
  console.log(\`\${c.total} calls: \${c.allowed} allowed, \${c.denied} denied\`);
} catch (err) { console.error(\`logbook: \${err.message}\`); process.exitCode = 1; }
`);
  commitAll(work, "read it all as bytes");
  const outcome = await checkDrill(drill, work);
  assert.deepEqual(failed(outcome), ["`logbook count` gets through a log of 1,500,000 lines in 64 MB"]);
  assert.match(detailOf(outcome, "gets through a log"), /The whole file is still being loaded/);
});

/* ------------------------------------------------------------------ drill 04 */

test("drill 04: the tests it starts with catch none of the wrong versions", async () => {
  const { check } = await fresh("04");
  const outcome = await check();
  assert.match(detailOf(outcome, "at least 4 of 5"), /Caught 0 of 5/);
  for (const wrong of WRONG) assert.ok(detailOf(outcome, "at least 4 of 5").includes(`(rule ${wrong.rule})`));
  assert.ok(!has(failed(outcome), "pass on a correct"));
});

test("drill 04: tests and fix in one commit are refused, and so are tests committed green", async () => {
  const one = await fresh("04");
  lay(one.drill, "1-tests", one.work);
  lay(one.drill, "2-fix", one.work);
  commitAll(one.work, "tests and fix");
  const together = await one.check();
  assert.deepEqual(failed(together), ["The tests were committed before the fix, while they were failing"]);
  assert.match(detailOf(together, "committed before the fix"), /in the same commit as the tests/);

  const two = await fresh("04");
  put(two.work, "test/extra.test.mjs", "import { test } from \"node:test\";\ntest(\"nothing\", () => {});\n");
  commitAll(two.work, "more tests");
  lay(two.drill, "2-fix", two.work);
  commitAll(two.work, "the fix");
  lay(two.drill, "1-tests", two.work);
  commitAll(two.work, "real tests, too late");
  const green = await two.check();
  assert.deepEqual(failed(green), ["The tests were committed before the fix, while they were failing"]);
  assert.match(detailOf(green, "committed before the fix"), /At "more tests" the function was still wrong and every test passed\. The tests were still hollow when you committed them\.\n.*drill 04 --force/);
  assert.match(detailOf(together, "committed before the fix"), /drill 04 --force/);

  // A green commit that only tidies the tests is no fault, as long as they are red before the fix.
  const three = await fresh("04");
  put(three.work, "test/extra.test.mjs", "import { test } from \"node:test\";\ntest(\"nothing\", () => {});\n");
  commitAll(three.work, "tidy tests");
  applySolution(three.drill, three.work);
  const tidied = await three.check();
  assert.deepEqual(failed(tidied), []);
  assert.match(detailOf(tidied, "committed before the fix"), /^At "[^"]+", \d+ of \d+ tests failed\. The fix came after\.$/);
  assert.ok(!detailOf(tidied, "committed before the fix").includes("tidy tests"));
});

test("drill 04: tests that only catch the handed bug leave the others named", async () => {
  const { drill, work, check } = await fresh("04");
  edit(work, "test/burst.test.mjs", "test(\"several agents\"", `test("a call exactly one window later is outside", () => {
  const entries = [call("amy", "2026-11-02T10:00:00Z"), call("amy", "2026-11-02T10:00:30Z"), call("amy", "2026-11-02T10:01:00Z"), call("amy", "2026-11-02T10:02:00Z")];
  assert.deepEqual(findBursts(entries, { windowSeconds: 60, limit: 2 }), []);
});

test("several agents"`);
  commitAll(work, "boundary test");
  lay(drill, "2-fix", work);
  commitAll(work, "fix");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Your tests catch at least 4 of 5 other wrong versions"]);
  const detail = detailOf(outcome, "at least 4 of 5");
  assert.match(detail, /Caught [0-3] of 5/);
  assert.match(detail, /ignores denied calls \(rule 3\)/);
});

test("drill 04: tests that ask for more than the spec fail on the correct version", async () => {
  const { drill, work, check } = await fresh("04");
  lay(drill, "1-tests", work);
  edit(work, "test/burst.test.mjs", "assert.deepEqual(findBursts(calls(\"amy\", [0, 10, 20]), minute(3)), []);", "assert.deepEqual(findBursts(calls(\"amy\", [0, 10, 20]), minute(3)), [\"amy\"]);");
  commitAll(work, "tests");
  lay(drill, "2-fix", work);
  commitAll(work, "fix");
  const outcome = await check();
  const titles = failed(outcome);
  assert.ok(has(titles, "pass on a correct") && has(titles, "version you were handed") && has(titles, "at least 4 of 5"));
  assert.match(detailOf(outcome, "pass on a correct"), /exactly the limit is not a burst/);
  assert.ok(!has(titles, "follows all six rules"));
});

test("drill 04: a fix that is still wrong, and an edited spec, are both caught", async () => {
  const { drill, work, check } = await fresh("04");
  lay(drill, "1-tests", work);
  commitAll(work, "tests");
  lay(drill, "2-fix", work);
  edit(work, "src/burst.mjs", "return bursting.sort();", "return bursting;");
  edit(work, "docs/burst.md", "sorted A to Z", "in any order");
  commitAll(work, "fix");
  const outcome = await check();
  assert.deepEqual(failed(outcome), ["Your `findBursts` follows all six rules", "docs/burst.md is unchanged"]);
  assert.match(detailOf(outcome, "six rules"), /rule 6: each agent once, A to Z/);
});
