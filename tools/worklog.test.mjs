import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CannotRunError, branchCommits, checkRed, checkScope, checkSignoff, checkSize, failingAcceptAt, redCandidates, requirePrograms, runPr, runRed, signoffsIn, sizeAt } from "./gate.mjs";
import {
  BUDGET, HANDOFF_WORDS, MAX_CHARS, checkWorklog, decisionProblems, isTestPath, needsHandoff, readingList, subsections, testsFirst,
  tokensOf, worklogPath, worklogTemplate,
} from "./lib/worklog.mjs";
import { loadParcels, REPO_ROOT } from "./lib/repo.mjs";
import { planFiles, section, sections, written } from "./workshop/lib.mjs";
import { main } from "./workshop.mjs";

const ID = "P-000001";
const LOG = worklogPath(ID);
const OWN = `parcels/${ID}.yaml`;
const CHECK = "src/extra/check.mjs";
const parcel = {
  id: ID, title: "Count the lines", size: "S", class: "builder", touches: ["src/count.txt", "src/extra/"],
  context: ["docs/notes.md"], accept: [`node ${CHECK}`],
};

const PLAN = `# ${ID}: work log

## Plan

Count lines by reading the file once. Ruled out: loading it twice.

## Files

- \`src/count.txt\`
- \`src/extra/\`

## Checks

\`node src/extra/check.mjs\` passes, and an empty file counts as zero.

## Context

### Read

- \`parcels/${ID}.yaml\`
- \`src/count.txt\`
`;
const UNFINISHED = `
### Kept out

### Sessions

## Decisions

## What I caught
`;
const REST = `
### Kept out

The rest of \`src/\`. The agent asked for it and did not need it.

### Sessions

One session.

## Decisions

### Does an empty file count as zero or as an error?
- Options: zero; an error
- Picked: zero
- Why: the caller adds counts up, and an error would stop the sum

## What I caught

The agent counted a trailing newline as a line. I saw it in the diff and had it fixed.
`;
const EARLY = PLAN + UNFINISHED;
const DONE = PLAN + REST;

/** Sizes of the files an agent could be given, in bytes. Anything else does not exist. */
const SIZES = { [OWN]: 400, "src/count.txt": 2, "src/": 4000, "docs/notes.md": 800, "kernel/": 400_000, "AGENTS.md": 3000 };
const readingSize = (path) => SIZES[path] ?? null;

/** A branch as the checks see it: commits, oldest first, each with its files and the log's text at that point. */
function branch(...steps) {
  const options = steps.at(-1).files ? {} : steps.pop();
  const commits = steps.map((s, i) => ({ sha: `c${i}`, subject: s.subject ?? `step ${i + 1}`, files: s.files }));
  const logs = new Map(steps.map((s, i) => [`c${i}`, s.log ?? null]));
  const changedFiles = [...new Set(steps.flatMap((s) => s.files))];
  return { parcel: options.parcel ?? parcel, commits, logAt: (sha) => logs.get(sha), changedFiles, readingSize };
}
const good = () => branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG, OWN], log: DONE });
const failed = (results) => results.filter((r) => !r.ok);
const only = (results, word) => {
  const bad = failed(results);
  assert.equal(bad.length, 1, JSON.stringify(bad, null, 2));
  assert.match(`${bad[0].title}\n${bad[0].detail}`, word);
  return bad[0];
};
const named = (results, word) => {
  const hit = results.find((r) => word.test(r.title));
  assert.ok(hit, `no check titled ${word}`);
  return hit;
};
/** The finished log with one piece swapped, on a branch whose plan commit is otherwise good. */
const finishedWith = (from, to, options = {}) => {
  assert.ok(DONE.includes(from), from);
  return branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: DONE.replace(from, to) }, options);
};

test("work log: a plan committed first and a finished log pass", () => {
  const results = checkWorklog(good());
  assert.deepEqual(failed(results), []);
  assert.match(named(results, /reading list/).detail, /2 entries, about 101 of 15,000 tokens/);
});

test("work log: the empty template counts as nothing written", () => {
  const text = worklogTemplate(parcel);
  const parts = sections(text);
  for (const name of ["Plan", "Files", "Checks", "Decisions", "What I caught"]) {
    assert.equal(written(section(parts, name)), "", name);
  }
  const context = subsections(section(parts, "Context"));
  assert.deepEqual([...context.keys()], ["read", "kept out", "sessions"]);
  for (const [name, body] of context) assert.equal(written(body), "", name);
  // The template shows the parcel's touches and an example decision inside comments. Neither may count.
  assert.deepEqual(planFiles(section(parts, "Files")), []);
  assert.deepEqual(decisionProblems(section(parts, "Decisions")), []);
  assert.match(text, /src\/count\.txt/);
  assert.match(text, /about 15,000 tokens/);
});

test("work log: the template adds a handoff and a tests-first note only where they apply", () => {
  const big = { ...parcel, size: "M", touches: ["src/count.txt", "tests/count.rs"] };
  assert.ok(needsHandoff(big) && testsFirst(big));
  const text = worklogTemplate(big);
  assert.match(text, /### Handoff/);
  assert.match(text, /Commit the tests first/);
  assert.match(text, /about 20,000 tokens/);
  assert.doesNotMatch(worklogTemplate(parcel), /### Handoff|Commit the tests first/);
  assert.equal(needsHandoff({ ...big, class: "scribe" }), false);
  assert.equal(testsFirst({ touches: ["tests/a.rs", "kernel/tests/b.rs"] }), false);
  for (const path of ["tests/a.rs", "kernel/crates/k/tests/b.rs", "tools/x.test.mjs", "src/a_test.rs", "test/a.js"]) assert.ok(isTestPath(path), path);
  for (const path of ["src/a.rs", "tools/yard/solutions/13.js", "docs/testing.md", "src/contest/a.rs"]) assert.ok(!isTestPath(path), path);
});

test("work log: missing, or as long as a transcript", () => {
  only(checkWorklog(branch({ files: ["src/count.txt"] })), /There is no worklog\/P-000001\.md/);
  const long = DONE + "x".repeat(MAX_CHARS);
  only(checkWorklog(branch({ files: [LOG], log: long })), /not a transcript/);
  // An oversized log at the first commit is refused unread, even if it was trimmed later.
  only(checkWorklog(branch({ files: [LOG], log: long }, { files: [LOG, "src/count.txt"], log: DONE })), /already .* characters long/);
});

test("work log: the plan must be the first commit, alone, and filled in", () => {
  const together = branch({ files: [LOG, "src/count.txt"], log: DONE });
  assert.match(only(checkWorklog(together), /plan and other files together/).detail, /src\/count\.txt/);

  const codeFirst = branch({ files: ["src/count.txt"], subject: "do it" }, { files: [LOG], log: DONE });
  assert.match(only(checkWorklog(codeFirst), /does not contain the work log/).detail, /"do it"/);

  const untouched = branch({ files: [LOG], log: worklogTemplate(parcel) }, { files: ["src/count.txt", LOG], log: DONE });
  only(checkWorklog(untouched), /still empty: Plan, Files, Checks/);

  const noFiles = EARLY.replace("- `src/count.txt`\n- `src/extra/`", "The usual ones.");
  only(checkWorklog(branch({ files: [LOG], log: noFiles }, { files: ["src/count.txt", LOG], log: DONE })), /named no file/);

  const noReading = EARLY.replace(`- \`parcels/${ID}.yaml\`\n- \`src/count.txt\`\n`, "");
  only(checkWorklog(branch({ files: [LOG], log: noReading }, { files: ["src/count.txt", LOG], log: DONE })), /had no reading list/);
});

test("work log: the plan stays inside the parcel, the work inside the plan", () => {
  const wide = DONE.replace("- `src/extra/`", "- `tools/gate.mjs`");
  const outside = branch({ files: [LOG], log: wide }, { files: ["src/count.txt", LOG], log: wide });
  assert.match(only(checkWorklog(outside), /may not change/).detail, /tools\/gate\.mjs/);

  const narrow = DONE.replace("- `src/extra/`\n", "");
  const stray = branch({ files: [LOG], log: narrow }, { files: ["src/count.txt", "src/extra/more.txt", LOG], log: narrow });
  assert.match(only(checkWorklog(stray), /not in the plan/).detail, /src\/extra\/more\.txt/);

  // A folder in the plan covers the files under it, and the parcel file is never "work".
  const folder = branch({ files: [LOG], log: EARLY }, { files: ["src/extra/more.txt", OWN, LOG], log: DONE });
  assert.deepEqual(failed(checkWorklog(folder)), []);
});

test("work log: a plan that grew is allowed, and said out loud", () => {
  const small = EARLY.replace("- `src/extra/`\n", "");
  const grew = branch({ files: [LOG], log: small }, { files: ["src/count.txt", "src/extra/a.txt", LOG], log: DONE });
  const results = checkWorklog(grew);
  assert.deepEqual(failed(results), []);
  assert.match(named(results, /inside the plan/).detail, /grew after it was first committed \(src\/extra\/\)/);
});

test("work log: every part must be filled in by the end, and a plan alone says what is left", () => {
  const unfinished = branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: EARLY });
  only(checkWorklog(unfinished), /Still empty: Decisions, What I caught, Context > Kept out, Context > Sessions/);

  const planOnly = checkWorklog(branch({ files: [LOG], log: EARLY }));
  only(planOnly, /Still empty/);
  assert.match(named(planOnly, /inside the plan/).detail, /No code yet/);
});

test("context: the reading list must be real files", () => {
  only(checkWorklog(finishedWith("- `src/count.txt`\n\n### Kept out", "- `src/missing.txt`\n- `../secrets`\n\n### Kept out")), /not files or folders in this repository:\n {2}src\/missing\.txt\n {2}\.\.\/secrets/);
  // A file the plan mentions elsewhere in Context is not on the reading list.
  const results = checkWorklog(good());
  assert.match(named(results, /reading list/).detail, /^2 entries/);
});

test("context: a reading list over the budget needs a reason, in words", () => {
  const tokens = tokensOf(SIZES["kernel/"]);
  assert.ok(tokens > BUDGET.S);
  const over = (extra = "") => finishedWith("- `src/count.txt`\n\n### Kept out", `- \`kernel/\`\n${extra}\n### Kept out`);
  const bad = only(checkWorklog(over()), /about 100,100 tokens\. The budget for a size S parcel is 15,000/);
  assert.match(bad.detail, /kernel\/ \(about 100,000\)/);
  assert.match(bad.detail, /Over budget:/);
  only(checkWorklog(over("\nOver budget: needed it\n")), /The budget for a size S parcel/);
  const excused = checkWorklog(over("\nOver budget: the parcel changes a trait that every driver in the kernel implements\n"));
  assert.deepEqual(failed(excused), []);
  assert.match(named(excused, /reading list/).detail, /Over budget, with a reason given/);
  // The same list fits nowhere, but a medium parcel gets a larger budget for an ordinary one.
  assert.ok(BUDGET.M > BUDGET.S);
});

test("context: the parcel's own reading list, sized", () => {
  const { groups, total, budget } = readingList(parcel, (path) => (path === "src/extra/" ? null : readingSize(path)));
  assert.deepEqual(groups.map((g) => g.label), ["The parcel", "Loaded by your tool on its own", "Context: read before planning", "Touches: what will change"]);
  assert.deepEqual(groups.at(-1).items, [{ path: "src/count.txt", isNew: false, tokens: 1 }, { path: "src/extra/", isNew: true, tokens: 0 }]);
  assert.equal(total, 100 + 750 + 200 + 1);
  assert.equal(budget, BUDGET.S);
  // A file listed under both context and touches is counted once.
  const twice = readingList({ ...parcel, context: ["src/count.txt"] }, readingSize);
  assert.equal(twice.groups.flatMap((g) => g.items).filter((i) => i.path === "src/count.txt").length, 1);
});

test("context: every real parcel's own reading list fits its budget", () => {
  for (const p of loadParcels(REPO_ROOT)) {
    const d = p.data ?? p;
    const { total, budget } = readingList(d, (path) => sizeAt("HEAD", path, REPO_ROOT));
    assert.ok(total <= budget, `${d.id}: about ${total} tokens, over its budget of ${budget}`);
  }
});

const HANDOFF = `
### Handoff

The count works for ordinary files and the check passes. Decided: an empty file counts as zero.
Left to do: files with no trailing newline, then the parcel file. Run node src/extra/check.mjs
after every change.
`;
test("context: a size M code parcel needs a handoff written before the work was finished", () => {
  const big = { ...parcel, size: "M" };
  const withNote = DONE.replace("\n## Decisions", `${HANDOFF}\n## Decisions`);
  const early = EARLY.replace("\n## Decisions", `${HANDOFF}\n## Decisions`);

  only(checkWorklog(branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: DONE }, { parcel: big })), /done in more than one session/);

  const thin = DONE.replace("\n## Decisions", "\n### Handoff\n\nHalf done.\n\n## Decisions");
  only(checkWorklog(branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: thin }, { parcel: big })), new RegExp(`at least ${HANDOFF_WORDS} words`));

  const atTheEnd = branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt"], log: EARLY }, { files: ["src/count.txt", LOG], log: withNote }, { parcel: big });
  only(checkWorklog(atTheEnd), /with the last of the work, or after it/);

  const afterwards = branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt"], log: EARLY }, { files: [LOG], log: withNote }, { parcel: big });
  only(checkWorklog(afterwards), /with the last of the work, or after it/);

  const between = branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: early }, { files: ["src/count.txt", LOG], log: withNote }, { parcel: big });
  assert.deepEqual(failed(checkWorklog(between)), []);

  // Smaller parcels, and parcels that are not code, may be done in one sitting.
  assert.deepEqual(failed(checkWorklog(good())), []);
  assert.deepEqual(failed(checkWorklog(branch({ files: [LOG], log: EARLY }, { files: ["src/count.txt", LOG], log: DONE }, { parcel: { ...big, class: "scribe" } }))), []);
});

test("decisions: each one is a question with options, a pick and a reason", () => {
  assert.deepEqual(decisionProblems("None."), []);
  assert.deepEqual(decisionProblems("None: the plan settled everything."), []);
  assert.deepEqual(decisionProblems("### Zero or an error?\n- **Options:** zero; an error\n- **Picked:** zero\n- **Why:** sums keep working"), []);
  assert.deepEqual(decisionProblems("### Zero or an error?\nOptions:\n  - zero\n  - an error\nPick: zero\nBecause: sums keep working\nand callers expect it"), []);
  assert.match(decisionProblems("We went with zero because it was simpler.")[0], /its own heading/);
  assert.match(decisionProblems("### Zero or an error?\n- Options: zero\n- Picked: zero\n- Why: simpler")[0], /"Zero or an error\?" is missing at least two options/);
  assert.match(decisionProblems("### A\n- Options: x; y\n- Picked: x")[0], /"A" is missing a "Why:" line/);
  assert.equal(decisionProblems("### A\n- Options: x; y\n- Picked: x\n- Why: z\n\n### B\n- Options: x; y\n- Why: z").length, 1);

  only(checkWorklog(finishedWith("- Picked: zero\n", "")), /"Does an empty file count as zero or as an error\?" is missing a "Picked:" line/);
  assert.deepEqual(failed(checkWorklog(finishedWith(/### Does[\s\S]*the sum\n/.exec(DONE)[0], "None.\n"))), []);
});

test("tests first: a parcel with tests and code commits the tests alone, right after the plan", () => {
  const mixed = { ...parcel, touches: ["src/count.txt", "tests/count.rs"] };
  const log = (text) => text.replace("- `src/extra/`", "- `tests/count.rs`");
  const run = (...steps) => checkWorklog(branch({ files: [LOG], log: log(EARLY) }, ...steps, { parcel: mixed }));

  const together = run({ files: ["tests/count.rs", "src/count.txt", LOG], log: log(DONE), subject: "all of it" });
  assert.match(only(together, /tests were committed before the code/).detail, /"all of it"[\s\S]*src\/count\.txt/);

  const testsThenCode = run({ files: ["tests/count.rs"], log: log(EARLY) }, { files: ["src/count.txt", LOG], log: log(DONE) });
  assert.deepEqual(failed(testsThenCode), []);
  assert.match(named(testsThenCode, /tests were committed/).detail, /expects them to fail/);

  assert.match(named(checkWorklog(branch({ files: [LOG], log: log(EARLY) }, { parcel: mixed })), /tests were committed/).detail, /No code yet/);
  // A parcel that is only tests, or has none, has no such rule.
  assert.equal(checkWorklog(good()).some((r) => /tests were committed/.test(r.title)), false);
});

test("red before green: which commits must fail, and what each outcome says", () => {
  const commits = [{ sha: "plan00000", files: [LOG] }, { sha: "work00000", files: ["src/count.txt"], subject: "count" }, { sha: "more00000", files: ["src/count.txt"] }];
  assert.deepEqual(redCandidates(parcel, commits).map((c) => c.sha), ["plan00000", "work00000"]);
  const mixed = { ...parcel, touches: ["src/count.txt", "tests/count.rs"] };
  assert.deepEqual(redCandidates(mixed, commits).map((c) => c.sha), ["work00000"]);
  assert.deepEqual(redCandidates(mixed, commits.slice(0, 1)), []);

  const failsAt = (...shas) => (sha, accept, root, { say }) => { say(`  ran at ${sha}`); return shas.includes(sha) ? { cmd: accept[0], output: "boom" } : null; };
  const before = checkRed({ parcel, commits, root: ".", run: failsAt("plan00000") });
  assert.ok(before.ok);
  assert.equal(before.at.sha, "plan00000");
  assert.equal(before.lines.filter((l) => /ran at/.test(l)).length, 1);

  const atWork = checkRed({ parcel, commits, root: ".", run: failsAt("work00000") });
  assert.ok(atWork.ok);
  assert.match(atWork.lines.join("\n"), /the first commit of the work \(work00000, "count"\)/);

  const never = checkRed({ parcel, commits, root: ".", run: failsAt() });
  assert.equal(never.ok, false);
  assert.match(never.lines.at(-1), /nothing shows they can fail/);

  const hollow = checkRed({ parcel: mixed, commits, root: ".", run: failsAt("plan00000") });
  assert.equal(hollow.ok, false);
  assert.match(hollow.lines.at(-1), /already pass at the tests commit/);
  assert.match(checkRed({ parcel: mixed, commits: commits.slice(0, 1), root: ".", run: failsAt() }).lines[0], /no tests commit yet/);
  assert.match(checkRed({ parcel: { ...parcel, accept: ["rm -rf /"] }, commits, root: ".", run: failsAt() }).lines[0], /refusing to run/);
});

test("gate: a parcel may add its own work log and nothing else in worklog/", () => {
  assert.deepEqual(checkScope({ parcel, changedFiles: [LOG, OWN, "src/count.txt"] }), []);
  const errors = checkScope({ parcel, changedFiles: ["worklog/P-000002.md", "worklog/notes.md"] });
  assert.equal(errors.length, 2);
  assert.deepEqual(checkSize({ parcel, numstat: [{ file: LOG, added: 5000 }, { file: "src/count.txt", added: 100 }] }), []);
});

/* ------------------------------------------------------------ real branches */

const sh = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

function write(repo, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}
function commit(repo, files, message) {
  write(repo, files);
  sh(repo, "add", "-A");
  sh(repo, "commit", "-q", "-s", "-m", message);
  return sh(repo, "rev-parse", "HEAD");
}

const parcelYaml = (state, builder, accept = `node ${CHECK}`) => `id: ${ID}
title: Count the lines
epic: E-0001
ring: 3
class: builder
act: 1
size: S
state: ${state}
builder: ${builder}
touches:
  - src/count.txt
  - src/extra/
context:
  - docs/notes.md
accept:
  - ${accept}
spec: Count them.
`;
const CHECK_SOURCE = `import { readFileSync } from "node:fs";
if (readFileSync("src/count.txt", "utf8").trim() !== "3") { console.error("expected 3 lines"); process.exit(1); }
`;

/** A small repository with one open parcel on main, and a branch checked out for the work. */
function repoWithParcel(t, { accept } = {}) {
  const repo = mkdtempSync(join(tmpdir(), "worklog-test-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  sh(repo, "init", "-q", "-b", "main");
  const base = commit(repo, {
    MAINTAINERS: "maintainer\n", "AGENTS.md": "Rules.\n", "docs/notes.md": "Notes.\n", "ok.mjs": "\n",
    [OWN]: parcelYaml("open", "null", accept), "src/count.txt": "0\n",
  }, "start");
  sh(repo, "switch", "-q", "-c", "p-000001");
  return { repo, base };
}

const envFor = (repo, base) => ({ PR_TITLE: `${ID}: Count the lines`, PR_AUTHOR: "alice", BASE_SHA: base, HEAD_SHA: sh(repo, "rev-parse", "HEAD") });

function captured(t, run) {
  const lines = [];
  t.mock.method(console, "log", (line) => lines.push(String(line)));
  t.mock.method(console, "error", (line) => lines.push(String(line)));
  try {
    return { code: run(), text: lines.join("\n") };
  } finally {
    t.mock.restoreAll();
  }
}
const gate = (t, repo, base) => captured(t, () => runPr(repo, envFor(repo, base)));

async function workshop(repo, ...argv) {
  const lines = [];
  const say = (line) => lines.push(String(line));
  const code = await main(argv, { log: say, error: say, cwd: repo, root: repo, env: {} });
  return { code, text: lines.join("\n") };
}

const finish = (repo) => commit(repo, { "src/count.txt": "3\n", [CHECK]: CHECK_SOURCE, [LOG]: DONE, [OWN]: parcelYaml("merged", "alice") }, "count the lines");

test("gate and local check: a branch done the right way passes both", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  finish(repo);
  const ci = gate(t, repo, base);
  assert.equal(ci.code, 0, ci.text);
  assert.match(ci.text, /work log checks passed/);
  const local = await workshop(repo, "check", ID);
  assert.equal(local.code, 0, local.text);
  assert.match(local.text, /Passed\./);
  assert.match(local.text, /workshop\.mjs tests P-000001/);
  assert.match(local.text, /2 entries, about \d+ of 15,000 tokens/);
  assert.doesNotMatch(local.text, /FAIL/);
});

test("gate and local check: merging main into the branch does not break the plan-first rule", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  sh(repo, "switch", "-q", "main");
  const newBase = commit(repo, { "README.md": "hello\n" }, "something else lands on main");
  sh(repo, "switch", "-q", "p-000001");
  sh(repo, "merge", "-q", "--no-ff", "-m", "merge main", "main");
  finish(repo);
  assert.notEqual(newBase, base);
  const ci = gate(t, repo, newBase);
  assert.equal(ci.code, 0, ci.text);
  assert.equal((await workshop(repo, "check", ID)).code, 0);
});

test("gate and local check: the same branch without a work log is refused by both", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { "src/count.txt": "3\n", [OWN]: parcelYaml("merged", "alice") }, "count the lines");
  const ci = gate(t, repo, base);
  assert.equal(ci.code, 1);
  assert.match(ci.text, /error: Work log\. .*\n?.*There is no worklog\/P-000001\.md/);
  const local = await workshop(repo, "check", ID);
  assert.equal(local.code, 1);
  assert.match(local.text, /FAIL {2}The work log is there/);
});

test("gate and local check: plan and code squashed into one commit is refused by both", async (t) => {
  const { repo, base } = repoWithParcel(t);
  finish(repo);
  const ci = gate(t, repo, base);
  assert.equal(ci.code, 1);
  assert.match(ci.text, /plan and other files together/);
  const local = await workshop(repo, "check", ID);
  assert.equal(local.code, 1);
  assert.match(local.text, /FAIL {2}The plan was committed first, on its own/);
});

test("gate: a reading list that names the whole repository is over the budget", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  commit(repo, { "src/count.txt": "3\n", [CHECK]: CHECK_SOURCE, [LOG]: DONE.replace("- `src/count.txt`\n\n### Kept out", "- `./`\n\n### Kept out"), [OWN]: parcelYaml("merged", "alice") }, "count");
  sh(repo, "switch", "-q", "main");
  const newBase = commit(repo, { "big/data.txt": "x".repeat(BUDGET.S * 4 + 400) }, "a large file lands");
  sh(repo, "switch", "-q", "p-000001");
  sh(repo, "merge", "-q", "--no-ff", "-m", "merge main", "main");
  const ci = gate(t, repo, newBase);
  assert.equal(ci.code, 1, ci.text);
  assert.match(ci.text, /The budget for a size S parcel is 15,000/);
  // Sizes come from the base: a file or folder at a commit, null for anything else.
  assert.equal(sizeAt(newBase, "big/", repo), BUDGET.S * 4 + 400);
  assert.equal(sizeAt(newBase, "src/count.txt", repo), 2);
  assert.equal(sizeAt(newBase, "nope.txt", repo), null);
  assert.equal(sizeAt(newBase, "../outside", repo), null);
});

test("local: log makes the template once, and check says what is left", async (t) => {
  const { repo } = repoWithParcel(t);
  const made = await workshop(repo, "log", ID.toLowerCase());
  assert.equal(made.code, 0, made.text);
  assert.ok(existsSync(join(repo, LOG)));
  assert.match(made.text, /git add worklog\/P-000001\.md/);
  assert.match(made.text, /workshop\.mjs context P-000001/);
  assert.doesNotMatch(made.text, /You are on main/);
  assert.equal(readFileSync(join(repo, LOG), "utf8"), worklogTemplate(parcel));

  const again = await workshop(repo, "log", ID);
  assert.equal(again.code, 2);
  assert.match(again.text, /already exists/);

  const early = await workshop(repo, "check", ID);
  assert.equal(early.code, 2);
  assert.match(early.text, /no commits of its own yet/);

  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  write(repo, { "src/count.txt": "3\n" });
  const midway = await workshop(repo, "check", ID);
  assert.equal(midway.code, 1);
  assert.match(midway.text, /pass {2}The plan was committed first, on its own/);
  assert.match(midway.text, /pass {2}The reading list is real and fits the budget/);
  assert.match(midway.text, /FAIL {2}The log is finished/);
  assert.match(midway.text, /FAIL {2}The parcel file is marked as done/);
  assert.match(midway.text, /1 file has changes that are not committed/);
  assert.match(midway.text, /what is left/);
});

test("local: context prints the parcel's reading list against its budget", async (t) => {
  const { repo } = repoWithParcel(t);
  const shown = await workshop(repo, "context", ID);
  assert.equal(shown.code, 0, shown.text);
  for (const path of ["parcels/P-000001.yaml", "AGENTS.md", "docs/notes.md", "src/count.txt"]) assert.match(shown.text, new RegExp(`\`${path}\`\\s+\\d+`), path);
  assert.match(shown.text, /`src\/extra\/`\s+new/);
  assert.match(shown.text, /Total\s+\d+ {2}of 15,000 for a size S parcel/);
  assert.match(shown.text, /This fits/);
  assert.match((await workshop(repo, "context", "01")).text, /takes the id of a brick/);
});

test("local and gate: the accept commands are run before the work and after it", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  write(repo, { "scratch.txt": "not committed\n" });
  const early = await workshop(repo, "tests", ID);
  assert.equal(early.code, 1, early.text);
  assert.match(early.text, /pass {2}The accept commands failed before the work was done/);
  assert.match(early.text, /FAIL {2}The accept commands pass at the last commit/);

  rmSync(join(repo, "scratch.txt"));
  finish(repo);
  write(repo, { "scratch.txt": "still not committed\n" });
  const done = await workshop(repo, "tests", ID);
  assert.equal(done.code, 0, done.text);
  assert.match(done.text, /At the plan commit, before any work/);
  assert.match(done.text, /Red: "node src\/extra\/check\.mjs" failed there/);
  assert.match(done.text, /Passed\. Red before the work, green after it\./);
  // The player's working files and worktree list are left as they were.
  assert.equal(readFileSync(join(repo, "scratch.txt"), "utf8"), "still not committed\n");
  assert.equal(sh(repo, "worktree", "list").split("\n").length, 1);
  assert.deepEqual(readdirSync(tmpdir()).filter((n) => n.startsWith("gate-red-")), []);

  const ci = captured(t, () => runRed(repo, envFor(repo, base)));
  assert.equal(ci.code, 0, ci.text);
  assert.match(ci.text, /the accept commands failed before the work was done/);
});

test("gate: accept commands that pass without the work are not proof of anything", async (t) => {
  const { repo, base } = repoWithParcel(t, { accept: "node ok.mjs" });
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  commit(repo, { "src/count.txt": "3\n", [LOG]: DONE, [OWN]: parcelYaml("merged", "alice", "node ok.mjs") }, "count");
  const ci = captured(t, () => runRed(repo, envFor(repo, base)));
  assert.equal(ci.code, 1, ci.text);
  assert.match(ci.text, /error: The accept commands pass before the work and at its first commit/);
  assert.equal((await workshop(repo, "tests", ID)).code, 1);
});

/* ------------------------------------------------------------ a program that is not installed */

test("accept commands: a program that is not installed is named in plain words, before anything runs", () => {
  const none = () => false;
  assert.doesNotThrow(() => requirePrograms(["node ok.mjs", "cargo test"], { probe: () => true }));
  assert.throws(() => requirePrograms(["node ok.mjs", "cargo test --workspace"], { probe: (p) => p !== "cargo" }), (err) => {
    assert.ok(err instanceof CannotRunError);
    assert.match(err.message, /^"cargo" is not installed here, or is not on your PATH, so the accept command "cargo test --workspace" cannot run\. Install Rust from https:\/\/rustup\.rs/);
    return true;
  });
  assert.throws(() => requirePrograms(["npm test"], { probe: none }), /comes with Node/);
  // It is refused before a throwaway checkout is made: the commit is never looked at.
  assert.throws(() => failingAcceptAt("not-a-commit", ["cargo test"], ".", { probe: none }), CannotRunError);
});

test("local and gate: without cargo, the tests command says what to install and prints no stack trace", async (t) => {
  const { repo, base } = repoWithParcel(t, { accept: "cargo test" });
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  // A PATH that has git and node on it and nothing else.
  const bin = mkdtempSync(join(tmpdir(), "worklog-bin-"));
  const before = process.env.PATH;
  t.after(() => { process.env.PATH = before; rmSync(bin, { recursive: true, force: true }); });
  const find = process.platform === "win32" ? "where" : "which";
  symlinkSync(execFileSync(find, ["git"], { encoding: "utf8" }).split("\n")[0].trim(), join(bin, "git"));
  symlinkSync(process.execPath, join(bin, "node"));
  process.env.PATH = bin;

  const local = await workshop(repo, "tests", ID);
  assert.equal(local.code, 2, local.text);
  assert.match(local.text, /^workshop: "cargo" is not installed here, or is not on your PATH, so the accept command "cargo test" cannot run\. Install Rust from https:\/\/rustup\.rs, open a new terminal, and run this again\.$/);
  assert.equal(sh(repo, "worktree", "list").split("\n").length, 1);
  assert.throws(() => runRed(repo, envFor(repo, base)), CannotRunError);
});

/* ------------------------------------------------------------ sign-off */

test("sign-off: which lines count, and what each kind of problem says", () => {
  assert.deepEqual(signoffsIn("Count\n\nSigned-off-by: Alice Example <Alice@Example.invalid>\nsigned-off-by: Bob <bob@example.invalid>  \n"), ["alice@example.invalid", "bob@example.invalid"]);
  for (const not of ["", "Count\n\nSigned-off-by: Alice", "Count\n\nSigned-off-by: <a@b.invalid>", "See Signed-off-by: A <a@b.invalid>", "Signed-off-by: A <a b@c.invalid>"]) {
    assert.deepEqual(signoffsIn(not), [], JSON.stringify(not));
  }
  const by = (signoffs, more = {}) => ({ sha: "abcdef0123456", subject: "count", author: "alice@example.invalid", committer: "alice@example.invalid", signoffs, ...more });
  assert.deepEqual(checkSignoff({ commits: [] }), []);
  assert.deepEqual(checkSignoff({ commits: [by(["alice@example.invalid"])] }), []);
  // Signed by the committer of a commit someone else wrote, and by the author of one made on the website.
  assert.deepEqual(checkSignoff({ commits: [by(["alice@example.invalid"], { author: "agent@example.invalid" })] }), []);
  assert.deepEqual(checkSignoff({ commits: [by(["alice@example.invalid"], { committer: "noreply@github.invalid" })] }), []);
  assert.deepEqual(checkSignoff({ commits: [by(["Bob@example.invalid".toLowerCase(), "alice@example.invalid"])] }), []);

  const [missing] = checkSignoff({ commits: [by(["alice@example.invalid"]), by([]), by([], { sha: "1234567890abc", subject: "more" })], main: "origin/main" });
  assert.match(missing, /^2 commits are not signed off:\n {2}abcdef012 "count"\n {2}123456789 "more"\n/);
  assert.match(missing, /git commit -s/);
  assert.match(missing, /git rebase --signoff origin\/main\n/);
  assert.match(missing, /git push --force-with-lease$/);
  const [other] = checkSignoff({ commits: [by(["bob@example.invalid"])] });
  assert.match(other, /^This commit is signed off by someone other than the person who made it:\n {2}abcdef012 "count": signed off by bob@example\.invalid, made by alice@example\.invalid\n/);
  assert.match(other, /git rebase --signoff main\n/);
});

test("gate and local check: a commit without a sign-off is refused by both, and named", async (t) => {
  const { repo, base } = repoWithParcel(t);
  commit(repo, { [LOG]: EARLY }, `${ID}: plan`);
  write(repo, { "src/count.txt": "3\n", [CHECK]: CHECK_SOURCE, [LOG]: DONE, [OWN]: parcelYaml("merged", "alice") });
  sh(repo, "add", "-A");
  sh(repo, "commit", "-q", "-m", "count the lines");
  assert.deepEqual(branchCommits(base, "HEAD", repo).map((c) => c.signoffs), [["test@example.invalid"], []]);

  const ci = gate(t, repo, base);
  assert.equal(ci.code, 1);
  assert.match(ci.text, /error: This commit is not signed off:\n {2}[0-9a-f]{9} "count the lines"\n/);
  const local = await workshop(repo, "check", ID);
  assert.equal(local.code, 1);
  assert.match(local.text, /FAIL {2}Every commit is signed off\n\s+This commit is not signed off:/);
  assert.match(local.text, /git rebase --signoff main/);
  assert.equal(local.text.match(/FAIL/g).length, 1, local.text);

  // Signed by someone who did not make the commit: the line is there, and it is not theirs to give.
  sh(repo, "commit", "-q", "--amend", "-m", "count the lines\n\nSigned-off-by: Someone Else <else@example.invalid>");
  assert.match(gate(t, repo, base).text, /signed off by else@example\.invalid, made by test@example\.invalid/);

  sh(repo, "commit", "-q", "--amend", "-s", "-m", "count the lines");
  assert.equal(gate(t, repo, base).code, 0);
  const signed = await workshop(repo, "check", ID);
  assert.equal(signed.code, 0, signed.text);
  assert.match(signed.text, /pass {2}Every commit is signed off/);
});

test("gate: a pull request that is not a parcel needs the sign-off too", (t) => {
  const { repo, base } = repoWithParcel(t);
  write(repo, { "docs/notes.md": "Better notes.\n" });
  sh(repo, "add", "-A");
  sh(repo, "commit", "-q", "-m", "better notes");
  const env = { ...envFor(repo, base), PR_TITLE: "Better notes", PR_AUTHOR: "maintainer" };
  const unsigned = captured(t, () => runPr(repo, env));
  assert.equal(unsigned.code, 1);
  assert.match(unsigned.text, /error: This commit is not signed off:/);
  sh(repo, "commit", "-q", "--amend", "-s", "-m", "better notes");
  const signed = captured(t, () => runPr(repo, { ...env, HEAD_SHA: sh(repo, "rev-parse", "HEAD") }));
  assert.equal(signed.code, 0, signed.text);
  assert.match(signed.text, /Not a parcel pull request/);
});

test("local: plain errors for an unknown parcel, a drill command on a parcel, and a wrong base", async (t) => {
  const { repo } = repoWithParcel(t);
  assert.match((await workshop(repo, "log", "P-999999")).text, /There is no parcel P-999999/);
  const start = await workshop(repo, "start", ID);
  assert.equal(start.code, 2);
  assert.match(start.text, /is for drills/);
  assert.match((await workshop(repo, "log", "01")).text, /takes the id of a brick/);
  commit(repo, { [LOG]: EARLY }, "plan");
  assert.match((await workshop(repo, "check", ID, "--base", "nope")).text, /"nope" is not a commit or branch/);
});

test("local: printed git commands work from a folder above the repository", async (t) => {
  const { repo } = repoWithParcel(t);
  sh(repo, "switch", "-q", "main");
  const lines = [];
  const say = (line) => lines.push(String(line));
  const code = await main(["log", ID], { log: say, error: say, cwd: dirname(repo), root: repo, env: {} });
  const text = lines.join("\n");
  assert.equal(code, 0, text);
  const name = repo.split("/").at(-1);
  assert.match(text, new RegExp(`git -C ${name} switch -c p-000001`));
  assert.match(text, new RegExp(`git -C ${name} commit -s -m "P-000001: plan"`));
  assert.match(text, new RegExp(`Made ${name}/worklog/P-000001\\.md`));
});

test("after: the log command warns and the Gate refuses while a parcel waits for a decision", async (t) => {
  const { repo } = repoWithParcel(t);
  sh(repo, "switch", "-q", "main");
  const record = "docs/adr/0017-budgets.md";
  const waiting = parcelYaml("open", "null").replace("accept:\n", `after:\n  - ${record}\naccept:\n`);
  const proposed = commit(repo, { [OWN]: waiting, [record]: "# 0017. Budgets\n\n- Status: Proposed\n- Date: 2026-11-28\n" }, "wait for a decision");
  sh(repo, "switch", "-q", "-c", "p-000001-waiting");
  const log = await workshop(repo, "log", ID);
  assert.equal(log.code, 0, log.text);
  assert.match(log.text, /cannot be merged yet/);
  assert.match(log.text, /waits for the decision in docs\/adr\/0017-budgets\.md, which is Proposed/);
  commit(repo, { [LOG]: EARLY }, "plan");
  const refused = gate(t, repo, proposed);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /waits for the decision in docs\/adr\/0017-budgets\.md, which is Proposed/);

  sh(repo, "switch", "-q", "main");
  const accepted = commit(repo, { [record]: "# 0017. Budgets\n\n- Status: Accepted\n- Date: 2026-11-28\n" }, "accept the decision");
  sh(repo, "switch", "-q", "p-000001-waiting");
  sh(repo, "rebase", "-q", "main");
  assert.doesNotMatch(gate(t, repo, accepted).text, /waits for/);
});
