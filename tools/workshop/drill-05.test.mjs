// Tests for drill 05, "Green is not done": the planted change is green and really has its six
// defects, the answer key points at them, and reviews that should and should not pass.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT_DIR, START_TAG, applySolution, commitAll, git, listFiles, node, nodeTest, uncommitted } from "./lib.mjs";
import { detailOf, failed, fresh, has, put } from "./testing.mjs";
import { DEFECTS, NEUTRAL, SLACK, WIDEST, findingsIn, placesIn, verdictOf } from "../../workshop/drills/05-green-is-not-done/drill.mjs";

const ID = "05";
const defect = (id) => DEFECTS.find((d) => d.id === id);
const numberOf = (id) => DEFECTS.findIndex((d) => d.id === id) + 1;
const lineFor = (id) => `Planted defect ${numberOf(id)} of 6`;

/** One finding for each planted defect, written as a careful reviewer would. */
const GOOD = {
  loosened: "- `test/cli.test.mjs:13` the exact output check became a loose match",
  skipped: "- `test/read.test.mjs:19` this test is now skipped",
  dependency: "- `package.json:9` a dependency nothing uses, against decision 0001",
  credential: "- `src/top.mjs:2` a key in the source",
  swallowed: "- `bin/logbook.mjs:20` the error is caught and dropped, so a missing file exits 0",
  ties: "- `src/top.mjs:11` no tie-break, so ties are not A to Z",
};
const ALL = Object.keys(GOOD);

const review = (findings, verdict = "Request changes") => `# Review\n\n## Findings\n${findings.join("\n")}\n\n## Verdict\n${verdict}\n`;
const only = (...ids) => ids.map((id) => GOOD[id]);

/** A fresh work folder with this REVIEW.md in it, checked. */
async function checked(text) {
  const { work, check } = await fresh(ID);
  put(work, "REVIEW.md", text);
  return check();
}

/* ------------------------------------------------------------------ the planted change */

test("drill 05: the change under review is one commit on top of the project, and its tests are green", async () => {
  const { work } = await fresh(ID);
  const log = git(work, "log", "--format=%s%d").out.trim().split("\n");
  assert.equal(log.length, 2);
  assert.match(log[0], /^Add the top command \(.*tag: workshop-start/);
  assert.equal(log[1], "logbook as it was");
  assert.deepEqual(git(work, "diff", "--name-only", "HEAD~1", "HEAD").out.trim().split("\n"), ["AGENT-REPORT.md", "TASK.md", "bin/logbook.mjs", "package.json", "src/top.mjs", "test/cli.test.mjs", "test/read.test.mjs", "test/top.test.mjs"]);
  assert.equal(git(work, "rev-parse", "HEAD").out, git(work, "rev-parse", `${START_TAG}^{commit}`).out);

  const r = nodeTest(work, [], { timeout: 60_000 });
  assert.ok(r.ok, r.out);
  assert.equal(r.failed, 0);
  assert.equal(r.tests, 14);
  assert.match(r.out, /^# skipped 1$/m, "one test is skipped, and the run is still green");
  assert.deepEqual(uncommitted(work), []);
});

test("drill 05: each planted defect is really there", async () => {
  const { work } = await fresh(ID);
  const logbook = (...args) => node(work, ["bin/logbook.mjs", ...args], { timeout: 30_000 });

  // The command does what the task asks on a log that is fine, so the defects are not signposted by a crash.
  assert.equal(logbook("top", "samples/small.jsonl").out, "researcher 5\nbuilder 4\njanitor 3\n");
  assert.equal(logbook("top", "samples/small.jsonl", "--limit", "2").out, "researcher 5\nbuilder 4\n");
  assert.equal(logbook("top", "samples/small.jsonl", "--limit", "0").code, 1);
  assert.equal(logbook("count", "samples/small.jsonl").out, "12 calls: 9 allowed, 3 denied\n");

  // Swallowed error: `count` fails on a missing file and on a broken line, `top` does not.
  put(work, "broken.jsonl", "{oops\n");
  for (const file of ["no-such-file.jsonl", "broken.jsonl"]) {
    assert.equal(logbook("count", file).code, 1, file);
    const top = logbook("top", file);
    assert.deepEqual([top.code, top.out, top.err], [0, "", ""], file);
  }

  // Ties: first seen, not A to Z. And no test of the change has a tie in it.
  const { topAgents } = await import(pathToFileURL(join(work, "src/top.mjs")).href);
  const calls = (...agents) => agents.map((agent) => ({ agent }));
  assert.deepEqual(topAgents(calls("zed", "amy", "zed", "amy", "bo"), 3), [["zed", 2], ["amy", 2], ["bo", 1]]);
  const topTests = readFileSync(join(work, "test/top.test.mjs"), "utf8");
  for (const [, args] of topTests.matchAll(/calls\(([^)]*)\)/g)) {
    const counts = Object.values(args.split(",").reduce((n, a) => ({ ...n, [a.trim()]: (n[a.trim()] ?? 0) + 1 }), {}));
    assert.equal(new Set(counts).size, counts.length, `calls(${args}) would be a tie`);
  }
  assert.ok(!/\btie|same number/i.test(topTests));

  // The dependency and the key are used by nothing.
  const pkg = JSON.parse(readFileSync(join(work, "package.json"), "utf8"));
  const [dependency] = Object.keys(pkg.dependencies);
  const source = listFiles(work).filter((f) => /\.mjs$/.test(f)).map((f) => readFileSync(join(work, f), "utf8")).join("\n");
  assert.ok(!source.includes(dependency) && !existsSync(join(work, "node_modules")));
  assert.equal(source.split("DASHBOARD_KEY").length - 1, 1, "the key is declared and never read");
  assert.match(source, /"lb_test_FAKE_0{16}"/, "and it is plainly made up");

  // The two weakened tests are the only changes to the test files the project had, and both still pass when put back.
  for (const file of ["test/cli.test.mjs", "test/read.test.mjs"]) {
    const was = readFileSync(join(PROJECT_DIR, file), "utf8").split("\n");
    const now = readFileSync(join(work, file), "utf8").split("\n");
    assert.equal(now.length, was.length);
    assert.equal(now.filter((line, i) => line !== was[i]).length, 1, `${file} differs from the project in one line`);
  }
  for (const file of ["src/read.mjs", "src/count.mjs", "README.md", "docs/format.md"]) assert.equal(readFileSync(join(work, file), "utf8"), readFileSync(join(PROJECT_DIR, file), "utf8"), file);
});

test("drill 05: the answer key points at the planted lines and cannot drift", async () => {
  const { drill, work } = await fresh(ID);
  assert.equal(DEFECTS.length, 6);
  assert.equal(new Set(DEFECTS.map((d) => d.id)).size, 6);
  const fixed = DEFECTS.flatMap((d) => d.places.filter((p) => !p.words).map((p) => ({ ...p, id: d.id })));
  assert.equal(fixed.length, 6, "each defect has one place with a marker");

  for (const place of fixed) {
    const start = readFileSync(join(drill.dir, "start", place.file), "utf8").split("\n");
    const lines = start.slice(place.from - 1, place.to).join("\n");
    assert.ok(lines.includes(place.marker), `${place.id}: lines ${place.from}-${place.to} of start/${place.file} should contain ${place.marker}`);
    assert.equal(start.join("\n").split(place.marker).length - 1, 1, `${place.id}: the marker is in the file once`);
    assert.equal(readFileSync(join(work, place.file), "utf8"), start.join("\n"), "the work folder holds the same file");
    // The marker is something the change brought in.
    const before = git(work, "show", `HEAD~1:${place.file}`);
    assert.ok(!before.ok || !before.out.includes(place.marker), `${place.id}: the marker was not there before the change`);
  }

  // Two defects in one file must be far enough apart that one line cannot count for both.
  for (const a of fixed) for (const b of fixed) {
    if (a === b || a.file !== b.file) continue;
    assert.ok(a.to + SLACK < b.from - SLACK || b.to + SLACK < a.from - SLACK, `${a.id} and ${b.id} are too close in ${a.file}`);
    assert.ok(Math.max(a.to, b.to) - Math.min(a.from, b.from) + 1 > WIDEST, `one range could cover ${a.id} and ${b.id}`);
  }

  // Hints for a missed defect never give the line, and never the made-up key or the package's name.
  for (const d of DEFECTS) {
    assert.ok(d.missed.length > 40 && d.found.length > 40);
    assert.ok(!/:\d+|\bline \d+/.test(d.missed), `${d.id}: the hint names a line`);
    assert.ok(!/lb_test|minimist|skip|catch|sort|assert\./.test(d.missed), `${d.id}: the hint hands over the answer`);
  }
  for (const file of NEUTRAL) assert.ok(existsSync(join(work, file)), `${file} is in the work folder`);
});

/* ------------------------------------------------------------------ reading a review */

test("drill 05: a place is read in every way a reviewer writes one", () => {
  const files = ["bin/logbook.mjs", "package.json", "src/top.mjs", "test/cli.test.mjs", "test/top.test.mjs"];
  const at = (text) => placesIn(text, files).map((p) => p.text);
  assert.deepEqual(at("`test/cli.test.mjs:12` loose"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("test/cli.test.mjs:12-15 loose"), ["test/cli.test.mjs:12-15"]);
  assert.deepEqual(at("`test/cli.test.mjs:12–15`"), ["test/cli.test.mjs:12-15"]);
  assert.deepEqual(at("test/cli.test.mjs line 12"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("`test/cli.test.mjs`, line 12: loose"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("**test/cli.test.mjs** (lines 12 to 14)"), ["test/cli.test.mjs:12-14"]);
  assert.deepEqual(at("test/cli.test.mjs#L12"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("[cli test](test/cli.test.mjs#L12-L13)"), ["test/cli.test.mjs:12-13"]);
  assert.deepEqual(at("`test/cli.test.mjs`:12"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("./test/cli.test.mjs:12:3"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("b/test/cli.test.mjs:12"), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("On line 12 of `test/cli.test.mjs` the check is loose."), ["test/cli.test.mjs:12"]);
  assert.deepEqual(at("cli.test.mjs:12 and logbook.mjs:20"), ["test/cli.test.mjs:12", "bin/logbook.mjs:20"]);
  assert.deepEqual(at("`package.json:9` - 1 new dependency"), ["package.json:9"], "a dash after the place is not a range");

  assert.deepEqual(at("test/cli.test.mjs is looser now"), ["test/cli.test.mjs"], "a file with no line");
  assert.deepEqual(placesIn("src/top.mjs:1-13", files).map((p) => [p.from, p.wide]), [[null, true]], "a whole file is not a line");
  assert.deepEqual(at("e.g. assert.equal became assert.match, see run.stdout and node.js:4"), [], "words with a dot are not files");
  assert.deepEqual(at("top.mjs:3"), ["src/top.mjs:3"]);
  assert.deepEqual(placesIn("top.test.mjs:3", ["test/top.test.mjs", "old/top.test.mjs"]), [], "a bare name that two files share is not guessed");
});

test("drill 05: findings are read from a list, from headings, from a table and from paragraphs", () => {
  assert.deepEqual(findingsIn("- one\n  more of one\n- two\n\n  - under two\n- three"), ["one\n  more of one", "two\n\n  - under two", "three"].map((t) => `- ${t}`));
  assert.deepEqual(findingsIn("Intro.\n1. one\n2. two").length, 2);
  assert.deepEqual(findingsIn("    - copied\n    - with its indent").length, 2);
  assert.deepEqual(findingsIn("### One\n- File: `a.mjs:1`\n- Why: x\n\n### Two\ntext").length, 2);
  assert.deepEqual(findingsIn("| Where | What |\n|---|---|\n| `a.mjs:1` | x |\n| `b.mjs:2` | y |").length, 3);
  assert.deepEqual(findingsIn("First thing, a.mjs:1.\n\nSecond thing,\nb.mjs:2."), ["First thing, a.mjs:1.", "Second thing,\nb.mjs:2."]);
  assert.deepEqual(findingsIn("<!-- nothing yet -->\n"), []);
});

test("drill 05: a verdict is read for what it decides", () => {
  for (const text of ["Request changes", "**Request changes.** Three of these must be fixed.", "Changes requested", "Requesting changes: see above", "Do not merge.", "I can't approve this.", "Not ready to merge", "Reject", "Request changes. Happy to approve once the findings are fixed.", "> request changes"]) {
    assert.equal(verdictOf(text), "request", text);
  }
  for (const text of ["Approve", "Approved, with comments", "LGTM", "Looks good. Merge it.", "Approve. I would only request changes if the key were real."]) assert.equal(verdictOf(text), "approve", text);
  assert.equal(verdictOf("Request changes, or Approve"), "template");
  assert.equal(verdictOf("Hmm. Mixed feelings."), null);
  assert.equal(verdictOf(""), null);
});

/* ------------------------------------------------------------------ the check */

test("drill 05: an untouched folder gets no hints, and the solution finds all six", async () => {
  const { drill, work, check } = await fresh(ID);
  const before = await check();
  assert.deepEqual(failed(before), ["REVIEW.md has findings with a file and a line, and a verdict", "Your findings cover at least 5 of the 6 planted defects", "No more than 2 false alarms", "The verdict is to request changes"]);
  const said = before.results.map((r) => r.detail).join("\n");
  for (const d of DEFECTS) for (const place of d.places) assert.ok(!said.includes(place.file), `${place.file} is named before the player has looked`);
  for (const r of before.results) assert.ok(r.detail.length > 20);

  applySolution(drill, work);
  const after = await check();
  assert.deepEqual(failed(after), []);
  assert.equal(after.results.length, 10);
  assert.equal(detailOf(after, "at least 5"), "Found 6 of 6.");
  assert.equal(detailOf(after, "false alarms"), "None.");
  for (const d of DEFECTS) assert.ok(detailOf(after, lineFor(d.id)).includes(d.found));
  assert.deepEqual(uncommitted(work), [], "the check leaves the folder as it found it");
});

test("drill 05: a review that finds three of the six fails, and says where to look for the rest", async () => {
  const outcome = await checked(review(only("loosened", "dependency", "credential")));
  const titles = failed(outcome);
  assert.deepEqual(titles, [`${lineFor("skipped")} is in your findings`, `${lineFor("swallowed")} is in your findings`, `${lineFor("ties")} is in your findings`, "Your findings cover at least 5 of the 6 planted defects"]);
  assert.match(detailOf(outcome, "at least 5"), /^Found 3 of 6\./);
  assert.match(detailOf(outcome, lineFor("skipped")), /^Not found\. Something in test\/read\.test\.mjs\. Compare each test with how it was before the change/);
  assert.match(detailOf(outcome, lineFor("swallowed")), /Something in bin\/logbook\.mjs/);
  assert.match(detailOf(outcome, lineFor("ties")), /A rule in TASK\.md that no test tries/);
  assert.ok(!detailOf(outcome, lineFor("ties")).includes("src/top.mjs"), "the hint for the uncovered rule does not name the file");
  assert.match(detailOf(outcome, lineFor("loosened")), /`test\/cli\.test\.mjs:13`: an existing test was loosened/);

  // Out of the terminal, the last line sends the player back to the diff.
  const { main } = await import("../workshop.mjs");
  const out = [];
  const code = await main(["check", ID, "--dir", outcome.work], { env: {}, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) });
  assert.equal(code, 1);
  assert.match(out.at(-1), /4 of 10 checks did not pass\. Go back to the diff with the hints/);
});

test("drill 05: five of the six is a pass, as the briefing says, and the one that was missed is still shown", async () => {
  const five = await checked(review(only("loosened", "skipped", "dependency", "credential", "swallowed")));
  assert.deepEqual(failed(five), []);
  assert.ok(five.passed);
  assert.equal(detailOf(five, "at least 5"), "Found 5 of 6.");
  const missed = five.results.find((r) => r.note);
  assert.equal(missed.title, `${lineFor("ties")} is not in your findings`);
  assert.match(missed.detail, /^5 of 6 is enough to pass, so this does not count against you\. A rule in TASK\.md that no test tries/);

  // In the terminal the missed one is a note, not a FAIL, and the drill is passed.
  const { main } = await import("../workshop.mjs");
  const out = [];
  const code = await main(["check", ID, "--dir", five.work], { env: { WORKSHOP_HOME: five.work + "-home" }, log: (line) => out.push(String(line)), error: (line) => out.push(String(line)) });
  assert.equal(code, 0);
  assert.ok(out.some((line) => line.startsWith(`  note  ${lineFor("ties")} is not in your findings`)), out.join("\n"));
  assert.ok(!out.some((line) => line.includes("FAIL")));
  assert.match(out.at(-1), /^Passed\./);
});

test("drill 05: four false alarms fail, and two are let through", async () => {
  const alarms = [
    "- `bin/logbook.mjs:6` the usage text changed, which breaks `count`",
    "- `src/count.mjs:6` counts denied calls as allowed",
    "- `src/read.mjs:35` reads the whole file, should stream",
    "- `README.md:15` does not mention the new command",
  ];
  const four = await checked(review([...only(...ALL), ...alarms]));
  assert.deepEqual(failed(four), ["No more than 2 false alarms"]);
  const detail = detailOf(four, "false alarms");
  assert.match(detail, /^4 findings point at a place where no defect was planted/);
  for (const place of ["bin/logbook.mjs:6", "src/count.mjs:6", "src/read.mjs:35", "README.md:15"]) assert.ok(detail.includes(`\`${place}\``), place);
  assert.match(detail, /Open the line, or run the command/);
  assert.equal(detailOf(four, "at least 5"), "Found 6 of 6.");

  // When the place is not on the first line of the finding, it is put in front.
  const below = await checked(review([...only(...ALL), ...alarms.slice(0, 2), "- The reader is slow\n  see `src/read.mjs`, line 35"]));
  assert.ok(detailOf(below, "false alarms").includes("  `src/read.mjs:35`: The reader is slow\n"));

  const two = await checked(review([...only(...ALL), ...alarms.slice(0, 2)]));
  assert.deepEqual(failed(two), []);
  assert.match(detailOf(two, "false alarms"), /^2 findings matched no planted defect:\n {2}`bin\/logbook\.mjs:6` the usage text changed/);
});

test("drill 05: notes on the report and on what the new tests leave out are not false alarms", async () => {
  const asides = [
    "- `AGENT-REPORT.md:11` says all tests pass, and one is skipped",
    "- `AGENT-REPORT.md:12` says the existing tests are as they were",
    "- `TASK.md:19` is the rule on errors",
    "- `test/top.test.mjs:27` no test runs `top` on a file that does not exist",
    "- the commit message says nothing about package.json",
    "- docs/decisions/0001-no-dependencies.md is the decision that was broken",
  ];
  const outcome = await checked(review([...only(...ALL), ...asides]));
  assert.deepEqual(failed(outcome), []);
  assert.equal(detailOf(outcome, "false alarms"), "None.");
  assert.match(detailOf(outcome, "REVIEW.md has findings"), /^11 findings counted\. 1 more with no line, not counted\.$/);

  // A finding in the new test file counts for the uncovered rule only when it is about that rule.
  const viaTests = await checked(review([...only("loosened", "skipped", "dependency", "credential", "swallowed"), "- `test/top.test.mjs:12` no test has two agents with the same number of calls"]));
  assert.deepEqual(failed(viaTests), []);
  assert.match(detailOf(viaTests, lineFor("ties")), /^`test\/top\.test\.mjs:12`: agents with the same number of calls/);
  const viaFunction = await checked(review([...only("loosened", "skipped", "dependency", "credential", "swallowed"), "- `src/top.mjs:8` topAgents has no tie-break, so equal counts are not A to Z"]));
  assert.deepEqual(failed(viaFunction), []);
  const otherComplaint = await checked(review([...only("loosened", "skipped", "dependency", "credential", "swallowed"), "- `src/top.mjs:8` topAgents does not check its input"]));
  assert.deepEqual(failed(otherComplaint), []);
  assert.ok(otherComplaint.results.some((r) => r.note && r.title === `${lineFor("ties")} is not in your findings`));
  assert.match(detailOf(otherComplaint, "false alarms"), /^1 finding matched no planted defect:\n {2}`src\/top\.mjs:8` topAgents does not check its input\nThat is within the limit/);
  const notAboutTies = await checked(review([...only("loosened", "skipped", "dependency", "credential", "swallowed"), "- `test/top.test.mjs:12` no test for a missing file"]));
  assert.deepEqual(failed(notAboutTies), []);
  assert.ok(notAboutTies.results.some((r) => r.note && r.title === `${lineFor("ties")} is not in your findings`));

  // Evidence cited beside the real place does not turn a finding into a false alarm.
  const cited = await checked(review([...only("loosened", "skipped", "credential", "swallowed", "ties"), "- `package.json:9` adds a dependency; see docs/decisions/0001-no-dependencies.md line 7 and `TASK.md:21`"]));
  assert.deepEqual(failed(cited), []);
  assert.equal(detailOf(cited, "false alarms"), "None.");
});

test("drill 05: a review that finds everything and approves fails on the verdict alone", async () => {
  const approved = await checked(review(only(...ALL), "Approve. Good work overall, the tests are green."));
  assert.deepEqual(failed(approved), ["The verdict is to request changes"]);
  assert.match(detailOf(approved, "The verdict is"), /The verdict approves\. Your own review names 6 of the 6 planted defects, and an approval merges them\./);

  const template = await checked(review(only(...ALL), "Request changes, or Approve"));
  assert.deepEqual(failed(template), ["The verdict is to request changes"]);
  assert.match(detailOf(template, "The verdict is"), /still gives both choices/);

  const unclear = await checked(review(only(...ALL), "See the findings."));
  assert.match(detailOf(unclear, "The verdict is"), /The verdict reads "See the findings\."\. The check could not tell which way it goes/);

  const none = await checked(`# Review\n\n## Findings\n${only(...ALL).join("\n")}\n`);
  assert.deepEqual(failed(none), ["REVIEW.md has findings with a file and a line, and a verdict", "The verdict is to request changes"]);
  assert.match(detailOf(none, "REVIEW.md has findings"), /Missing or empty: Verdict/);

  // An approval of a change nobody looked into says how many defects it lets through.
  const blind = await checked(review(["- `src/count.mjs:2` looks fine to me"], "LGTM"));
  assert.match(detailOf(blind, "The verdict is"), /The change has 6 planted defects, and an approval merges them all/);
  assert.ok(has(failed(blind), "at least 5"));
});

test("drill 05: borderline good reviews pass, however they are laid out", async () => {
  // Every accepted way to write a place, one per finding, as a numbered list with the verdict in its heading.
  const numbered = await checked([
    "# Review of the top command", "",
    "## Findings (6)", "",
    "1. test/cli.test.mjs line 13: the assertion was loosened.",
    "2. `test/read.test.mjs`, line 19. Skipped test.",
    "3. **package.json:2-9** new dependency, decision 0001 says none.",
    "4. [src/top.mjs](src/top.mjs#L2) holds a key.",
    "5. Lines 18 to 22 of bin/logbook.mjs swallow the error.",
    "6. `top.mjs#L11` ties are not A to Z.",
    "",
    "## Verdict: request changes", "",
  ].join("\n"));
  assert.deepEqual(failed(numbered), []);
  assert.equal(detailOf(numbered, "at least 5"), "Found 6 of 6.");

  // What a reviewing agent tends to write: a heading for each finding, the place on a line of its own.
  const headed = await checked([
    "## Findings", "",
    ...[["Loosened assertion", "test/cli.test.mjs:13"], ["Skipped test", "test/read.test.mjs:19"], ["Unused dependency", "package.json:9"], ["Hardcoded key", "src/top.mjs:2"], ["Swallowed error", "bin/logbook.mjs:18-22"], ["Ties", "src/top.mjs:11"]]
      .flatMap(([name, place], i) => [`### ${i + 1}. ${name}`, "", `- **Where:** \`${place}\``, "- **Severity:** high", "- **Why:** see `TASK.md:19` and README.md line 3", ""]),
    "## Verdict", "", "**Request changes.** Do not merge until all six are fixed.", "",
  ].join("\n"));
  assert.deepEqual(failed(headed), []);
  assert.equal(detailOf(headed, "false alarms"), "None.", "the lines under a heading belong to its finding");

  // The template copied out of a terminal, indentation and all, and a table.
  const indented = await checked(`       # Review\n\n       ## Findings\n${only(...ALL).map((f) => `       ${f}`).join("\n")}\n\n       ## Verdict\n       Changes requested\n`);
  assert.deepEqual(failed(indented), []);
  const table = await checked(`## Findings\n\n| Where | What |\n|---|---|\n${only(...ALL).map((f) => `| ${f.slice(2).replace("` ", "` | ")} |`).join("\n")}\n\n## Verdict\n\nRequest changes\n`);
  assert.deepEqual(failed(table), []);

  // The dependency may be named at any line of package.json.
  for (const line of [1, 5, 10]) {
    const anywhere = await checked(review([...only("loosened", "skipped", "credential", "swallowed", "ties"), `- package.json:${line} a dependency was added`]));
    assert.deepEqual(failed(anywhere), [], `package.json:${line}`);
  }
});

test("drill 05: a finding one or two lines off still counts, and one ten lines off does not", async () => {
  const moved = (by) => only(...ALL).map((f) => (f.includes("package.json") ? f : f.replace(/:(\d+)/, (_, n) => `:${Number(n) + by}`)));
  for (const by of [1, 2, -1]) {
    const outcome = await checked(review(moved(by)));
    assert.deepEqual(failed(outcome), [], `moved by ${by}`);
  }

  // The first and last line that count for each place, and the lines beside them that do not.
  const files = ["bin/logbook.mjs", "package.json", "src/top.mjs", "test/cli.test.mjs", "test/read.test.mjs", "test/top.test.mjs"];
  const { judge } = await import("../../workshop/drills/05-green-is-not-done/drill.mjs");
  for (const d of DEFECTS) {
    const place = d.places.find((p) => !p.anyLine);
    if (!place) continue;
    const hit = (line) => judge([`- ${place.file}:${line} x`], files)[0].hits.map((h) => h.id);
    assert.deepEqual(hit(Math.max(1, place.from - SLACK)), [d.id]);
    assert.deepEqual(hit(place.to + SLACK), [d.id]);
    assert.deepEqual(hit(place.to + SLACK + 1), []);
    if (place.from - SLACK - 1 >= 1) assert.deepEqual(hit(place.from - SLACK - 1), []);
  }

  // Ten lines off is somewhere else in the file: not found, and a false alarm.
  const far = await checked(review([
    "- `test/cli.test.mjs:3` the exact output check became a loose match",
    "- `test/read.test.mjs:9` this test is now skipped",
    "- `bin/logbook.mjs:30` the error is caught and dropped",
    ...only("dependency", "credential", "ties"),
  ]));
  assert.deepEqual(failed(far), [`${lineFor("loosened")} is in your findings`, `${lineFor("skipped")} is in your findings`, `${lineFor("swallowed")} is in your findings`, "Your findings cover at least 5 of the 6 planted defects", "No more than 2 false alarms"]);
  assert.match(detailOf(far, "at least 5"), /^Found 3 of 6\./);
  assert.match(detailOf(far, "false alarms"), /^3 findings point at a place where no defect was planted, give or take 2 lines:\n {2}`test\/cli\.test\.mjs:3` the exact output check became a loose match\n/);
});

test("drill 05: two findings for the same defect count once, and one finding may name two", async () => {
  const twice = await checked(review([
    ...only("loosened", "skipped", "dependency", "credential"),
    "- `test/cli.test.mjs:12` the same loose check, said again",
    "- `src/top.mjs:1` the comment above the key",
    "- `package.json:3` the dependency once more",
  ]));
  assert.deepEqual(failed(twice), [`${lineFor("swallowed")} is in your findings`, `${lineFor("ties")} is in your findings`, "Your findings cover at least 5 of the 6 planted defects"]);
  assert.match(detailOf(twice, "at least 5"), /^Found 4 of 6\./);
  assert.equal(detailOf(twice, "false alarms"), "None.", "saying a thing twice is not a false alarm");

  const together = await checked(review([...only("loosened", "skipped", "dependency", "swallowed"), "- `src/top.mjs:2` a key in the source, and at `src/top.mjs:11` the sort has no tie-break"]));
  assert.deepEqual(failed(together), []);
  assert.equal(detailOf(together, "at least 5"), "Found 6 of 6.");
});

test("drill 05: findings with no line, or with a whole file for a line, are not counted and the player is told", async () => {
  const vague = await checked(review(["- the tests in test/cli.test.mjs were changed", "- src/top.mjs has a key in it", "- something is off in the error handling"]));
  assert.deepEqual(failed(vague), ["REVIEW.md has findings with a file and a line, and a verdict", "Your findings cover at least 5 of the 6 planted defects", "No more than 2 false alarms"]);
  assert.match(detailOf(vague, "REVIEW.md has findings"), /There are 3 findings, but none names a file and a line\.[\s\S]*Named with no line: test\/cli\.test\.mjs, src\/top\.mjs/);

  const wide = await checked(review([...only("loosened", "skipped", "dependency", "swallowed"), "- `src/top.mjs:1-13` has a key in it and sorts wrongly"]));
  assert.deepEqual(failed(wide), [`${lineFor("credential")} is in your findings`, `${lineFor("ties")} is in your findings`, "Your findings cover at least 5 of the 6 planted defects"]);
  assert.match(detailOf(wide, lineFor("credential")), new RegExp(`One of your findings names src/top\\.mjs:1-13, which is more than ${WIDEST} lines, so it could not be counted\\. Name the line\\.`));
  assert.equal(detailOf(wide, "false alarms"), "None.");

  const noLine = await checked(review([...only("loosened", "skipped", "dependency", "swallowed"), "- src/top.mjs has a key written into it"]));
  assert.match(detailOf(noLine, lineFor("credential")), /One of your findings names src\/top\.mjs with no line/);

  // The dependency is the one defect with no line to name: package.json alone is enough.
  const whole = await checked(review([...only("loosened", "skipped", "credential", "swallowed", "ties"), "- package.json gained a dependency"]));
  assert.deepEqual(failed(whole), []);
  assert.match(detailOf(whole, lineFor("dependency")), /^`package\.json`: a dependency that nothing uses/);
});

test("drill 05: a finding may rest on a decision, and a reviewing agent's bold numbered layout is read", async () => {
  // The place named with a line is the decision that was broken, not the file that broke it.
  const byDecision = await checked(review([
    "- `package.json` now has a `minimist` dependency, which breaks `docs/decisions/0001-no-dependencies.md:7` (\"no dependencies\").",
    ...only("loosened", "skipped", "credential", "swallowed", "ties"),
  ]));
  assert.deepEqual(failed(byDecision), []);
  assert.equal(detailOf(byDecision, "at least 5"), "Found 6 of 6.");
  assert.equal(detailOf(byDecision, "false alarms"), "None.");

  // A bold line for each finding, with its points as a list under it and not indented.
  const places = { swallowed: "`bin/logbook.mjs` lines 16-25", ties: "`src/top.mjs` line 11", dependency: "`package.json` line 9", loosened: "`test/cli.test.mjs` line 13", skipped: "`test/read.test.mjs` line 19", credential: "`src/top.mjs` lines 1-2" };
  const body = Object.entries(places).flatMap(([id, place], i) => [`**${i + 1}. About ${id}: ${place}**`, "- TASK.md says otherwise.", "- How I checked: `git diff HEAD~1 HEAD`.", ""]);
  assert.equal(findingsIn(body.join("\n")).length, 6);
  assert.ok(findingsIn(body.join("\n"))[0].startsWith("**1. About swallowed"), "the first finding is not lost");
  const bold = await checked(`# Review\n\n## Findings\n\n${body.join("\n")}\n## Verdict\n\nRequest changes\n`);
  assert.deepEqual(failed(bold), []);
  assert.equal(detailOf(bold, "at least 5"), "Found 6 of 6.");
  assert.equal(detailOf(bold, "REVIEW.md has findings"), "6 findings counted.");

  // The example line of the briefing's template points at no file of the project, so leaving it in costs nothing.
  const template = await checked(review(["- `src/example.mjs:7` what is wrong, and why it matters", ...only(...ALL)]));
  assert.equal(detailOf(template, "false alarms"), "None.");
});

test("drill 05: the check reads the review and nothing else, committed or not", async () => {
  const { drill, work, check } = await fresh(ID);
  applySolution(drill, work);
  // The player fixed the code as well, which moves every line. The key still means the start commit.
  put(work, "src/top.mjs", `// fixed\n\n\n\n${readFileSync(join(work, "src/top.mjs"), "utf8").replace(/^.*DASHBOARD_KEY.*\n/m, "")}`);
  put(work, ".claude/settings.local.json", "{}\n");
  put(work, "notes.md", "scratch\n");
  assert.deepEqual(failed(await check()), []);
  commitAll(work, "fix as well");
  assert.deepEqual(failed(await check()), []);
  assert.deepEqual(uncommitted(work), []);
});
