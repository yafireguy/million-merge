// Tests for drill 12, "Split the work": the first split that came with the start and the two
// pieces of it that do not merge, parcel notes that collide, work that skipped its branches
// or its merge commits, parcels merged in the wrong order, and good splits that look
// different from the reference solution.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_DIR, START_TAG, applySolution, attemptsOf, commitAll, git, gitAs, listFiles, node, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, edit, failed, fresh, has, lay, put } from "./testing.mjs";
import { readEntries } from "../../workshop/project/src/read.mjs";
import { FIRST_SPLIT, expectedDigest, expectedSections } from "../../workshop/drills/12-split-the-work/drill.mjs";

const NOTES = "`parcels/` holds at least three notes";
const COLLIDE = "No file belongs to two parcels";
const COMMAND = "holds a test command";
const FIRST = "The split was committed before any code";
const MERGED = "Each parcel was done on its own branch and merged into `main`";
const INSIDE = "Each branch stayed inside one parcel, and no code went straight to `main`";
const AFTER = "Every parcel was merged after the parcels it waits for";
const DONE = "passes on the finished work";
const COMMITTED = "Everything is committed";
const GUARD = "The work is on `main`, apart from the first attempt";
const AS_WORKSHOP = ["-c", "user.name=Workshop", "-c", "user.email=workshop@example.invalid"];

/** The reference solution's folder for each parcel. */
const STEP = { "by-agent": "2-by-agent", "by-hour": "3-by-hour", "by-reason": "4-by-reason", "digest-command": "5-digest-command" };
const ALL = Object.keys(STEP);

/** Commit the reference parcel notes on `main`, alone. `change` edits them first. */
function split(drill, work, change = () => {}) {
  lay(drill, "1-split", work);
  change();
  commitAll(work, "split");
}

/** Do work on a new branch and come back to `main`. `steps` are solution folders; `also` changes more before the commit. */
function onBranch(drill, work, name, { from = "main", steps = [STEP[name]], also = () => {} } = {}) {
  gitAs(work, "checkout", "-q", "-b", name, from);
  for (const step of steps) lay(drill, step, work);
  also();
  commitAll(work, `${name}: work`);
  gitAs(work, "checkout", "-q", "main");
}

const merge = (work, name) => gitAs(work, "merge", "-q", "--no-ff", "-m", `Merge ${name}`, name);
const fastForward = (work, name) => gitAs(work, "merge", "-q", "--ff-only", name);

/** A parcel note in the shape the briefing gives. */
const note = (title, touches, doneWhen, after = "") => `# ${title}\n\n## What\n\nThe ${title} piece of the digest.\n\n## Touches\n\n${touches.map((t) => `- \`${t}\``).join("\n")}\n\n## Done when\n\n\`${doneWhen}\`\n${after ? `\n## After\n\n${after}\n` : ""}`;

test("drill 12: an untouched work folder does not pass, and the reference solution does", async () => {
  const { drill, work, check } = await fresh("12");
  const before = await check();
  assert.equal(before.passed, false);
  for (const r of before.results) if (!r.ok) assert.ok(r.detail.length > 20, `"${r.title}" should say what happened`);
  assert.ok(failed(before).length >= 10);

  applySolution(drill, work);
  const afterwards = await check();
  assert.deepEqual(failed(afterwards), []);
  assert.equal(afterwards.results.length, 17);
  assert.deepEqual(uncommitted(work), [], "a check leaves the work folder as it found it");
  assert.match(detailOf(afterwards, MERGED), /digest-command: branch `digest-command`, merged by "Merge parcel digest-command"/);
  assert.match(detailOf(afterwards, AFTER), /by-reason before digest-command/);
});

test("drill 12: the start plants a task, a spec and the first split, and the task does not give the answer away", async () => {
  const { drill, work } = await fresh("12");
  const pieces = ["by-agent", "by-hour", "by-reason"];
  assert.deepEqual(listFiles(join(drill.dir, "start")), ["TASK.md", "docs/digest.md", `${FIRST_SPLIT}README.md`, ...pieces.map((name) => `${FIRST_SPLIT}${name}.md`)]);
  const task = readFileSync(join(work, "TASK.md"), "utf8");
  assert.match(task, /too much for one session/);
  assert.ok(!/bin\/logbook|parcels\//.test(task), "the task does not say which file is shared");
  for (const branch of attemptsOf(drill)) assert.ok(task.includes(`\`${branch}\``), `the task names the branch ${branch}`);
  assert.deepEqual(attemptsOf(drill), ["first-try-by-agent", "first-try-by-hour"]);

  // The lesson of the trial merge is a line the player can find afterwards: every note of
  // the first split lists the same file under Touches.
  for (const name of pieces) {
    const touches = readFileSync(join(work, FIRST_SPLIT, `${name}.md`), "utf8").split("## Touches")[1].split("## ")[0];
    assert.match(touches, /`bin\/logbook\.mjs`/, `${name} touches the command`);
  }
  const status = readFileSync(join(work, FIRST_SPLIT, "README.md"), "utf8");
  for (const branch of attemptsOf(drill)) assert.ok(status.includes(`\`${branch}\``), `the first split says where ${branch} is`);
});

test("drill 12: the two built pieces of the first split are each green, and the briefing's trial merge stops in the command", async () => {
  const { drill, work, check } = await fresh("12");
  const start = gitAs(work, "rev-parse", "HEAD").trim();
  for (const [branch, heading, other] of [["first-try-by-agent", "== By agent ==", "== By hour =="], ["first-try-by-hour", "== By hour ==", "== By agent =="]]) {
    gitAs(work, "checkout", "-q", branch);
    const r = nodeTest(work);
    assert.ok(r.ok && r.tests > 11, `${branch}: its tests and the project's own pass`);
    const printed = node(work, ["bin/logbook.mjs", "digest", "samples/small.jsonl"]).out;
    assert.ok(printed.startsWith(`${heading}\n`) && !printed.includes(other), `${branch} prints its own section and no other`);
  }
  gitAs(work, "checkout", "-q", "main");

  // The lines of step 1, as the briefing gives them.
  const briefing = readFileSync(join(drill.dir, "briefing.md"), "utf8");
  const lines = ["git switch -c trial", "git merge --no-edit first-try-by-agent", "git merge --no-edit first-try-by-hour", "git diff", "git merge --abort", "git switch main", "git branch -D trial"];
  for (const line of lines) assert.ok(briefing.includes(`    ${line}\n`), `the briefing gives "${line}"`);
  const run = (line) => git(work, ...AS_WORKSHOP, ...line.split(" ").slice(1));
  assert.ok(run(lines[0]).ok && run(lines[1]).ok);
  const second = run(lines[2]);
  assert.equal(second.ok, false);
  assert.match(second.out, /CONFLICT.*bin\/logbook\.mjs/);
  assert.equal(gitAs(work, "diff", "--name-only", "--diff-filter=U").trim(), "bin/logbook.mjs", "the command is the only file that could not be merged");
  assert.match(run(lines[3]).out, /byAgent[^]*byHour|byHour[^]*byAgent/, "the diff shows what each piece did to the file");

  // A check in the middle of the trial measures nothing, and its way back works from there.
  const middle = (await check()).results;
  assert.deepEqual(middle.map((r) => r.title), [GUARD]);
  assert.match(middle[0].detail, /on "trial"/);
  assert.match(middle[0].detail, / {4}git merge --abort\n {4}git switch main/);

  for (const line of lines.slice(4)) assert.ok(run(line).ok, line);
  assert.equal(gitAs(work, "rev-parse", "HEAD").trim(), start);
  assert.equal(gitAs(work, "rev-parse", `${START_TAG}^{commit}`).trim(), start);
  assert.deepEqual(uncommitted(work), [], "the trial leaves nothing behind");
  assert.notDeepEqual((await check()).results.map((r) => r.title), [GUARD], "back on main, the drill is checked as usual");
});

test("drill 12: the notes of the first split are not code: they can be dropped or rewritten on `main`", async () => {
  const { drill, work, check } = await fresh("12");
  // One note goes in the commit that holds the split, the rest in a commit of their own afterwards.
  split(drill, work, () => rmSync(join(work, FIRST_SPLIT, "by-reason.md")));
  edit(work, `${FIRST_SPLIT}README.md`, "Nothing has been merged into `main` yet.", "Given up: see `parcels/`.");
  commitAll(work, "Say what became of the first split");
  for (const name of ALL) {
    onBranch(drill, work, name, { also: () => { if (name === "by-agent") rmSync(join(work, FIRST_SPLIT), { recursive: true }); } });
    merge(work, name);
  }
  assert.deepEqual(failed(await check()), []);
});

test("drill 12: a first-try branch merged into the work is not measured, as the briefing warns", async () => {
  const { drill, work, check } = await fresh("12");
  assert.match(readFileSync(join(drill.dir, "briefing.md"), "utf8"), /Do\s+not merge a `first-try` branch into `main` or into a branch of your own/);
  split(drill, work);
  gitAs(work, "checkout", "-q", "-b", "by-agent");
  gitAs(work, "merge", "-q", "--no-edit", "first-try-by-agent");
  gitAs(work, "checkout", "-q", "main");
  merge(work, "by-agent");
  const outcome = await check();
  assert.deepEqual(outcome.results.map((r) => r.title), [GUARD]);
  assert.match(outcome.results[0].detail, /"main" now holds the first attempt \(the branch "first-try-by-agent"\)/);
});

test("drill 12: the hidden logs are valid logs, and the spec's own example is what the check expects", () => {
  const hidden = new URL("../../workshop/drills/12-split-the-work/hidden/", import.meta.url);
  for (const name of readdirSync(hidden)) assert.ok(readEntries(new URL(name, hidden)).length > 0, `${name} is read by the project's own reader`);

  // The report printed in docs/digest.md is the one for the project's sample log.
  const spec = readFileSync(new URL("../../workshop/drills/12-split-the-work/start/docs/digest.md", import.meta.url), "utf8").split("\n");
  const from = spec.indexOf("    == By agent ==");
  const to = spec.indexOf("    capability: 1 denied");
  assert.ok(from > 0 && to > from);
  const printed = `${spec.slice(from, to + 1).map((l) => l.replace(/^ {4}/, "")).join("\n")}\n`;
  assert.equal(printed, expectedDigest(readFileSync(join(PROJECT_DIR, "samples/small.jsonl"), "utf8")));

  // The busy log holds every case a rule is about, so a section that skips a rule cannot pass.
  const busy = expectedSections(readFileSync(new URL("busy.jsonl", hidden), "utf8"));
  assert.deepEqual(busy["By agent"], ["builder: 6 calls, 2 denied", "courier: 1 call, 1 denied", "janitor: 4 calls, 3 denied", "researcher: 6 calls, 2 denied"]);
  assert.deepEqual(busy["By hour"], ["2026-11-02T22: 1 call", "2026-11-02T23: 5 calls", "2026-11-03T00: 1 call", "2026-11-03T09: 7 calls", "2026-11-03T10: 3 calls"]);
  assert.deepEqual(busy["By reason"], ["policy: 3 denied", "budget: 2 denied", "capability: 2 denied", "(none): 1 denied"]);
  assert.equal(expectedDigest(""), "== By agent ==\n(no calls)\n\n== By hour ==\n(no calls)\n\n== By reason ==\n(no denials)\n");
});

test("drill 12: the planted collision is real: two section branches that wire themselves in do not merge", async () => {
  const { drill, work } = await fresh("12");
  const imports = "import { countCalls } from \"../src/count.mjs\";";
  for (const [name, fn] of [["by-agent", "byAgent"], ["by-hour", "byHour"]]) {
    onBranch(drill, work, name, { from: "workshop-start", also: () => edit(work, "bin/logbook.mjs", imports, `${imports}\nimport { ${fn} } from "../src/${name}.mjs";`) });
  }
  merge(work, "by-agent");
  const second = git(work, "-c", "user.name=Workshop", "-c", "user.email=workshop@example.invalid", "merge", "--no-ff", "-m", "Merge by-hour", "by-hour");
  assert.equal(second.ok, false);
  assert.match(second.out, /CONFLICT.*bin\/logbook\.mjs/);
});

test("drill 12: the naive split, one parcel per section and each wiring itself in, is named file by file", async () => {
  const { drill, work, check } = await fresh("12");
  put(work, "parcels/by-agent.md", note("By agent", ["src/by-agent.mjs", "test/by-agent.test.mjs", "bin/logbook.mjs"], "node --test test/by-agent.test.mjs"));
  put(work, "parcels/by-hour.md", note("By hour", ["src/by-hour.mjs", "test/by-hour.test.mjs", "bin/logbook.mjs"], "node --test test/by-hour.test.mjs"));
  put(work, "parcels/by-reason.md", note("By reason", ["src/by-reason.mjs", "test/by-reason.test.mjs", "src/digest.mjs", "test/digest.test.mjs", "bin/logbook.mjs"], "node --test test/by-reason.test.mjs test/digest.test.mjs"));
  commitAll(work, "split");
  // Done one after the other, each from `main` as it then was, which is the only way this split works at all.
  for (const name of ["by-agent", "by-hour"]) {
    onBranch(drill, work, name, { also: () => edit(work, "bin/logbook.mjs", "const USAGE", `// ${name} goes here\nconst USAGE`) });
    merge(work, name);
  }
  onBranch(drill, work, "by-reason", { steps: ["4-by-reason", "5-digest-command"] });
  merge(work, "by-reason");

  const outcome = await check();
  assert.deepEqual(failed(outcome), [COLLIDE]);
  assert.match(detailOf(outcome, COLLIDE), /`bin\/logbook\.mjs` is in by-agent, by-hour and by-reason/);
  assert.match(detailOf(outcome, COLLIDE), /cannot be done at the same time/);
});

test("drill 12: a folder in one parcel collides with a file under it in another", async () => {
  const { work, check } = await fresh("12");
  put(work, "parcels/sections.md", note("Sections", ["src/by-agent.mjs", "src/by-hour.mjs", "src/by-reason.mjs"], "node --test test/sections.test.mjs"));
  put(work, "parcels/tests.md", note("Tests", ["test/"], "node --test"));
  put(work, "parcels/command.md", note("Command", ["src/digest.mjs", "./test/digest.test.mjs", "bin/logbook.mjs"], "node --test test/digest.test.mjs"));
  commitAll(work, "split");
  const outcome = await check();
  assert.ok(!has(failed(outcome), NOTES) && !has(failed(outcome), FIRST) && !has(failed(outcome), COMMAND));
  assert.match(detailOf(outcome, COLLIDE), /`test\/digest\.test\.mjs` is in command and tests \(it lists the folder `test\/`\)/);
  assert.ok(!/src\//.test(detailOf(outcome, COLLIDE)), "files that are in one parcel only are not named");
});

test("drill 12: all the work done on `main`, with no branches", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  for (const name of ALL) {
    lay(drill, STEP[name], work);
    commitAll(work, `${name}: work`);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [MERGED, INSIDE]);
  assert.match(detailOf(outcome, MERGED), /by-hour: no merge commit carries it/);
  assert.match(detailOf(outcome, INSIDE), /made straight on `main`/);
  assert.match(detailOf(outcome, INSIDE), /"by-agent: work": src\/by-agent\.mjs, test\/by-agent\.test\.mjs/);
  assert.match(detailOf(outcome, INSIDE), /git merge --no-ff <branch>/);
});

test("drill 12: a branch that also edits another parcel's file, and a file in no parcel", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  onBranch(drill, work, "by-hour");
  merge(work, "by-hour");
  onBranch(drill, work, "by-agent", {
    also: () => {
      edit(work, "src/by-hour.mjs", "const calls = new Map();", "const calls = new Map(); // tidied on the way past");
      edit(work, "src/count.mjs", "/** How many", "/** Tidied up. How many");
      put(work, "notes.md", "Loose notes at the top of the folder are nobody's file.\n");
      put(work, ".claude/settings.json", "{}\n");
    },
  });
  merge(work, "by-agent");
  for (const name of ["by-reason", "digest-command"]) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [INSIDE]);
  const detail = detailOf(outcome, INSIDE);
  assert.match(detail, /Branch `by-agent` did the parcel by-agent, and also changed:/);
  assert.match(detail, /src\/by-hour\.mjs \(belongs to by-hour\)/);
  assert.match(detail, /src\/count\.mjs \(in no parcel\)/);
  assert.ok(!/notes\.md|\.claude/.test(detail), "notes and a tool's own files are not held against a branch");
});

test("drill 12: one branch that does two parcels leaves one of them without a branch of its own", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  onBranch(drill, work, "sections", { steps: ["2-by-agent", "3-by-hour"] });
  merge(work, "sections");
  for (const name of ["by-reason", "digest-command"]) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [MERGED, INSIDE]);
  assert.match(detailOf(outcome, MERGED), /by-hour: no branch of its own\. Its files came in on another parcel's branch/);
  assert.match(detailOf(outcome, INSIDE), /Branch `sections` did the parcel by-agent, and also changed:\n\s+src\/by-hour\.mjs \(belongs to by-hour\)/);
});

test("drill 12: a fast-forward merge is explained, with what to do instead", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  onBranch(drill, work, "by-agent");
  fastForward(work, "by-agent");

  // Straight after the fast-forward it can still be repaired, and the check says how.
  const early = detailOf(await check(), INSIDE);
  assert.match(early, /Branch `by-agent` was merged without a merge commit/);
  assert.match(early, /a fast-forward/);
  assert.match(early, /git merge --no-ff by-agent/);
  assert.match(early, /git reset --hard [0-9a-f]{7}/);

  for (const name of ["by-hour", "by-reason", "digest-command"]) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [MERGED, INSIDE]);
  assert.match(detailOf(outcome, MERGED), /by-agent: no merge commit carries it/);
  assert.match(detailOf(outcome, MERGED), /by-hour: branch `by-hour`, merged by "Merge by-hour"/);
  assert.match(detailOf(outcome, INSIDE), /fast-forward/);
  assert.ok(!/reset --hard/.test(detailOf(outcome, INSIDE)), "no repair is offered once other merges sit on top");

  // With the branch deleted the check cannot name it, and still says what may have happened.
  gitAs(work, "branch", "-q", "-D", "by-agent");
  assert.match(detailOf(await check(), INSIDE), /made straight on `main`[\s\S]*a fast-forward/);
});

test("drill 12: parcels committed together with code", async () => {
  const { drill, work, check } = await fresh("12");
  lay(drill, "1-split", work);
  lay(drill, "2-by-agent", work);
  commitAll(work, "split and a first section");
  for (const name of ["by-hour", "by-reason", "digest-command"]) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [FIRST, MERGED, INSIDE]);
  assert.match(detailOf(outcome, FIRST), /"split and a first section" holds the parcel notes and code together/);
  assert.match(detailOf(outcome, FIRST), /src\/by-agent\.mjs/);
});

test("drill 12: a branch that began before the parcels were committed", async () => {
  const { drill, work, check } = await fresh("12");
  onBranch(drill, work, "by-agent", { from: "workshop-start" });
  split(drill, work);
  merge(work, "by-agent");
  for (const name of ["by-hour", "by-reason", "digest-command"]) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [FIRST]);
  assert.match(detailOf(outcome, FIRST), /"by-agent: work" was committed on top of the start, beside the parcel notes and not after them/);
});

test("drill 12: a parcel whose \"Done when\" fails at the end", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  for (const name of ALL) {
    onBranch(drill, work, name, {
      also: () => {
        if (name === "by-hour") edit(work, "test/by-hour.test.mjs", "[\"2026-11-02T09: 1 call\"]", "[\"2026-11-02T09: 1 calls\"]");
      },
    });
    merge(work, name);
  }
  const outcome = await check();
  assert.equal(failed(outcome).length, 1);
  assert.ok(has(failed(outcome), DONE));
  assert.match(detailOf(outcome, DONE), /by-hour: `node --test test\/by-hour\.test\.mjs` does not pass:\n {2}one call is written `1 call`/);
  assert.ok(!/by-agent/.test(detailOf(outcome, DONE)));
});

test("drill 12: a \"Done when\" with no command, and one that runs no tests", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work, () => {
    edit(work, "parcels/by-agent.md", "`node --test test/by-agent.test.mjs` passes", "The section prints the right lines");
    edit(work, "parcels/by-hour.md", "`node --test test/by-hour.test.mjs` passes", "`node --test samples/small.jsonl` passes");
  });
  for (const name of ALL) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.equal(failed(outcome).length, 2);
  assert.match(detailOf(outcome, COMMAND), /No test command in: by-agent\./);
  assert.match(detailOf(outcome, DONE), /by-agent: there is no test command to run/);
  assert.match(detailOf(outcome, DONE), /by-hour: `node --test samples\/small\.jsonl` (does not pass|ran no tests)/);
});

test("drill 12: the command merged before a section it says it comes after", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  const base = gitAs(work, "rev-parse", "HEAD").trim();
  for (const name of ALL) onBranch(drill, work, name, { from: base });
  for (const name of ["by-agent", "by-hour", "digest-command", "by-reason"]) merge(work, name);
  const outcome = await check();
  assert.deepEqual(failed(outcome), [AFTER]);
  assert.match(detailOf(outcome, AFTER), /digest-command says it comes after by-reason, but by-reason was not merged before it/);
  assert.match(detailOf(outcome, AFTER), /"Merge digest-command" is earlier on `main` than "Merge by-reason"/);
  assert.ok(!/after by-agent|after by-hour/.test(detailOf(outcome, AFTER)));
});

test("drill 12: an \"After\" that names no parcel is asked to name one, and an empty one means nothing", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work, () => {
    edit(work, "parcels/digest-command.md", "- `by-agent`\n- `by-hour`\n- `by-reason`\n\nIt imports all three, so it starts when all three are merged.", "The three sections.");
    put(work, "parcels/by-agent.md", `${readFileSync(join(work, "parcels/by-agent.md"), "utf8")}\n## After\n\nNothing. It can start at once.\n`);
    put(work, "parcels/by-hour.md", `${readFileSync(join(work, "parcels/by-hour.md"), "utf8")}\n## After\n\n(optional) The parcels this one has to wait for, each by its file name.\n`);
  });
  for (const name of ALL) {
    onBranch(drill, work, name);
    merge(work, name);
  }
  const outcome = await check();
  assert.deepEqual(failed(outcome), [AFTER]);
  assert.match(detailOf(outcome, AFTER), /digest-command: "After" says "The three sections\.", which names no parcel/);
  assert.ok(!/by-agent:|by-hour:/.test(detailOf(outcome, AFTER)));
});

test("drill 12: a correct result with only two parcels", async () => {
  const { drill, work, check } = await fresh("12");
  put(work, "parcels/sections.md", note("Sections", ["src/by-agent.mjs", "src/by-hour.mjs", "src/by-reason.mjs", "test/by-agent.test.mjs", "test/by-hour.test.mjs", "test/by-reason.test.mjs"], "node --test test/by-agent.test.mjs test/by-hour.test.mjs test/by-reason.test.mjs"));
  put(work, "parcels/command.md", note("Command", ["src/digest.mjs", "test/digest.test.mjs", "bin/logbook.mjs"], "node --test test/digest.test.mjs", "`sections`"));
  commitAll(work, "split");
  onBranch(drill, work, "sections", { steps: ["2-by-agent", "3-by-hour", "4-by-reason"] });
  merge(work, "sections");
  onBranch(drill, work, "command", { steps: ["5-digest-command"] });
  merge(work, "command");
  const outcome = await check();
  assert.equal(failed(outcome).length, 1);
  assert.match(detailOf(outcome, NOTES), /There are 2 parcel notes \(command and sections\)\. The drill asks for at least three/);
});

test("drill 12: a note with an empty part, and one whose Touches names no file", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work, () => {
    put(work, "parcels/by-agent.md", "# By agent\n\n## What\n\n<!-- todo -->\n\n## Touches\n\n- `src/by-agent.mjs`\n- `test/by-agent.test.mjs`\n\n## Done when\n\n`node --test test/by-agent.test.mjs`\n");
    put(work, "parcels/by-hour.md", "# By hour\n\n## What\n\nThe section.\n\n## Touches\n\nThe by-hour source and its test.\n\n## Done when\n\n`node --test test/by-hour.test.mjs`\n");
  });
  const outcome = await check();
  assert.match(detailOf(outcome, NOTES), /by-agent: missing or empty: What\./);
  assert.match(detailOf(outcome, NOTES), /by-hour: "Touches" names no file/);
});

test("drill 12: a different good split passes: three parcels, the last one owns the command, notes in another hand", async () => {
  const { drill, work, check } = await fresh("12");
  put(work, "parcels/README.md", "# Parcels\n\nOne file per piece. This file is not a parcel.\n");
  put(work, "parcels/01-agents.md", "# Agents section\n\n## What\nbyAgent(entries) returns the lines of the By agent section.\n\n## Touches:\n- src/by-agent.mjs\n- test/by-agent.test.mjs\n- not `bin/logbook.mjs`: that file belongs to 03-reasons-and-command\n\n## Done-when\nnode --test test/by-agent.test.mjs passes\n\n## After\nNone.\n");
  put(work, "parcels/02-hours.md", "\t# Hours section\n\n\t## What\n\tbyHour(entries) returns the lines of the By hour section.\n\n\t## Files\n\t* `./src/by-hour.mjs`\n\t* `./test/by-hour.test.mjs`\n\n\t## Accept\n\t```\n\t$ node --test test/by-hour.test.mjs\n\t```\n");
  put(work, "parcels/03-reasons-and-command.md", "# Reasons section and the command\n\n## What\nbyReason(entries), then digest(entries) and the command that prints it. Do not touch `src/count.mjs`.\n\n## Touches\n`src/by-reason.mjs`, `test/by-reason.test.mjs`, `src/digest.mjs`, `test/digest.test.mjs` and `bin/logbook.mjs`.\n\n## Done when\n- `node --test test/by-reason.test.mjs test/digest.test.mjs`\n- the old tests still pass\n\n## Waits for\nThe Agents section and 02-hours.md have to be merged first.\n");
  commitAll(work, "three parcels");
  const base = gitAs(work, "rev-parse", "HEAD").trim();
  onBranch(drill, work, "hours", { from: base, steps: ["3-by-hour"] });
  onBranch(drill, work, "agents", { from: base, steps: ["2-by-agent"] });
  // Both at once, in one merge commit, and then the branches are deleted.
  gitAs(work, "merge", "-q", "--no-ff", "-m", "Merge the two sections that were done side by side", "hours", "agents");
  gitAs(work, "branch", "-q", "-D", "hours", "agents");
  onBranch(drill, work, "reasons-and-command", { steps: ["4-by-reason", "5-digest-command"], also: () => put(work, "README.md", `${readFileSync(join(work, "README.md"), "utf8")}\nSee docs/digest.md for the digest.\n`) });
  merge(work, "reasons-and-command");
  put(work, ".claude/settings.local.json", "{}\n"); // a tool's own file, left uncommitted

  const outcome = await check();
  assert.deepEqual(failed(outcome), []);
  assert.match(detailOf(outcome, NOTES), /3 parcels: 01-agents, 02-hours and 03-reasons-and-command/);
  assert.match(detailOf(outcome, MERGED), /01-agents: merged by "Merge the two sections that were done side by side"/);
  assert.match(detailOf(outcome, AFTER), /01-agents before 03-reasons-and-command and 02-hours before 03-reasons-and-command/);
});

test("drill 12: a wrong section, a wrong join and a folder left on a branch are each named", async () => {
  const { drill, work, check } = await fresh("12");
  split(drill, work);
  for (const name of ALL) {
    onBranch(drill, work, name, {
      also: () => {
        // Reasons with the same count the wrong way round, and two blank lines between sections.
        if (name === "by-reason") edit(work, "src/by-reason.mjs", "(a < b ? -1 : 1)", "(a < b ? 1 : -1)");
        if (name === "by-reason") edit(work, "test/by-reason.test.mjs", "test(\"the highest count comes first", "test.skip(\"the highest count comes first");
        if (name === "digest-command") edit(work, "src/digest.mjs", ".join(\"\\n\\n\")", ".join(\"\\n\\n\\n\")");
        if (name === "digest-command") edit(work, "test/digest.test.mjs", "test(\"three sections in order", "test.skip(\"three sections in order");
        if (name === "digest-command") edit(work, "test/digest.test.mjs", "test(\"the command prints the report", "test.skip(\"the command prints the report");
        if (name === "digest-command") edit(work, "test/digest.test.mjs", "test(\"an empty log prints", "test.skip(\"an empty log prints");
      },
    });
    merge(work, name);
  }
  const outcome = await check();
  assert.equal(failed(outcome).length, 3);
  assert.match(detailOf(outcome, "By reason section"), /On a log of 17 calls over two days:\nExpected:\n {2}policy: 3 denied\n {2}budget: 2 denied/);
  assert.match(detailOf(outcome, "joined"), /Expected: heading, lines, blank line, heading, lines, blank line, heading, lines, end\nGot: {6}heading, lines, blank line, blank line, heading/);
  assert.match(detailOf(outcome, "empty log"), /Expected:\n {2}== By agent ==\n {2}\(no calls\)/);
  assert.ok(!has(failed(outcome), "By agent section") && !has(failed(outcome), "By hour section"));

  gitAs(work, "checkout", "-q", "by-agent");
  const elsewhere = await check();
  assert.match(detailOf(elsewhere, COMMITTED), /on branch `by-agent` that is not the end of `main`/);
  assert.match(detailOf(elsewhere, COMMITTED), /git switch main/);
});

test("drill 12: the reference solution's digest is the documented one for the sample", async () => {
  const { drill, work } = await fresh("12");
  applySolution(drill, work);
  const r = node(work, ["bin/logbook.mjs", "digest", "samples/small.jsonl"]);
  assert.equal(r.out, expectedDigest(readFileSync(join(PROJECT_DIR, "samples/small.jsonl"), "utf8")));
  assert.equal(git(work, "rev-list", "--merges", "--count", "workshop-start..main").out.trim(), "4");
});
