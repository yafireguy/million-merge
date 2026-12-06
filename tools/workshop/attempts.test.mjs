// Tests for first attempts: the branches `start` makes for a drill that ships work done
// badly, and what `check` says when the player is still standing on one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { START_TAG, attemptsOf, commitAll, git, gitAs, loadDrills, uncommitted } from "./lib.mjs";
import { fresh, put } from "./testing.mjs";
import { main } from "../workshop.mjs";

const out = (work, ...args) => git(work, ...args).out.trim();
const GUARD = "The work is on `main`, apart from the first attempt";

test("start makes one branch for each first attempt and leaves the work folder on main, untouched", async () => {
  const withAttempts = (await loadDrills()).filter((drill) => attemptsOf(drill).length > 0);
  assert.ok(withAttempts.length > 0, "at least one drill ships a first attempt");
  for (const drill of withAttempts) {
    const { work } = await fresh(drill.id);
    assert.equal(out(work, "rev-parse", "--abbrev-ref", "HEAD"), "main", drill.id);
    assert.equal(out(work, "rev-parse", "HEAD"), out(work, "rev-parse", `${START_TAG}^{commit}`), `${drill.id}: main is the start`);
    assert.deepEqual(uncommitted(work), [], `${drill.id}: nothing is left lying in the folder`);
    for (const branch of attemptsOf(drill)) {
      assert.equal(out(work, "rev-parse", `${branch}~1`), out(work, "rev-parse", "main"), `${drill.id}: ${branch} is one commit on top of the start`);
      assert.notEqual(out(work, "diff", "--name-only", "main", branch), "", `${drill.id}: ${branch} changes something`);
    }
  }
});

test("a drill with no first attempt gets no extra branch", async () => {
  const { drill, work } = await fresh("01");
  assert.deepEqual(attemptsOf(drill), []);
  assert.equal(out(work, "branch", "--format=%(refname:short)"), "main");
});

test("check on a first-attempt branch checks nothing and says how to get back", async () => {
  const { work, check } = await fresh("02");
  gitAs(work, "checkout", "-q", "first-try");
  const outcome = await check();
  assert.equal(outcome.passed, false);
  assert.deepEqual(outcome.results.map((r) => r.title), [GUARD]);
  assert.match(outcome.results[0].detail, /on the branch "first-try"/);
  assert.match(outcome.results[0].detail, /git switch main/);
  assert.doesNotMatch(outcome.results[0].detail, /--force/);

  const lines = [];
  const code = await main(["check", "02", "--dir", work], { log: (line) => lines.push(line), error: (line) => lines.push(line) });
  assert.notEqual(code, 0);
  assert.match(lines.join("\n"), /Nothing else was checked/);
  assert.doesNotMatch(lines.join("\n"), /AGENTS\.md/, "the drill's own hint is not printed");

  gitAs(work, "checkout", "-q", "main");
  assert.notDeepEqual((await check()).results.map((r) => r.title), [GUARD], "back on main, the drill is checked as usual");
});

test("check says so when the player's commits stand on a first attempt, or main holds one", async () => {
  const onTop = await fresh("02");
  gitAs(onTop.work, "checkout", "-q", "first-try");
  put(onTop.work, "AGENTS.md", "# logbook\n");
  commitAll(onTop.work, "Add AGENTS.md");
  const stood = (await onTop.check()).results[0];
  assert.equal(stood.title, GUARD);
  assert.match(stood.detail, /holds the first attempt/);
  assert.match(stood.detail, /git switch main/);
  assert.match(stood.detail, /Commits you made here do not come with you/);
  assert.doesNotMatch(stood.detail, /--force/, "main is as it was, so nothing has to be thrown away");

  const merged = await fresh("02");
  put(merged.work, "notes.txt", "mine\n");
  commitAll(merged.work, "Add my notes");
  const mine = out(merged.work, "rev-parse", "--short", "HEAD");
  gitAs(merged.work, "merge", "-q", "--no-ff", "first-try", "-m", "Merge first-try");
  put(merged.work, "more.txt", "later\n");
  commitAll(merged.work, "Add more");
  const held = (await merged.check()).results[0];
  assert.equal(held.title, GUARD);
  assert.match(held.detail, /"main" now holds the first attempt/);
  assert.ok(held.detail.includes(`from before it came in is ${mine}, "Add my notes". To go back to it:\n    git reset --hard ${mine}\n`), held.detail);
  assert.match(held.detail, /Or start the drill again with "node tools\/workshop\.mjs start 02 --force": that throws away the work folder/);
  assert.doesNotMatch(held.detail, /git switch main/);
  gitAs(merged.work, "reset", "-q", "--hard", mine);
  assert.notEqual((await merged.check()).results[0].title, GUARD, "after that reset the drill is checked as usual");

  const forward = await fresh("02");
  gitAs(forward.work, "merge", "-q", "first-try");
  assert.match((await forward.check()).results[0].detail, /from before it came in is [0-9a-f]{7,}, "Start of drill 02: /, "a merge that only moved main forward goes back to the start");
});

test("a work folder made before the drill had a first attempt is checked, with a note that says how to get one", async () => {
  const { work, check } = await fresh("02");
  gitAs(work, "branch", "-q", "-D", "first-try");
  gitAs(work, "tag", "-d", "workshop-first-try");
  const [first, ...rest] = (await check()).results;
  assert.equal(first.note, true);
  assert.equal(first.title, "This work folder was made before the drill had a first attempt");
  assert.match(first.detail, /the branch "first-try", and this work folder does not have it/);
  assert.match(first.detail, /start 02 --force/);
  assert.ok(rest.length > 5 && rest.some((r) => !r.ok), "the drill itself is checked as usual");
  assert.ok(!(await (await fresh("02")).check()).results.some((r) => r.note && r.title === first.title), "a fresh folder gets no such note");
});

test("a work folder on a bare commit of a first attempt is told so in those words", async () => {
  const { work, check } = await fresh("02");
  put(work, "notes.txt", "mine\n");
  gitAs(work, "checkout", "-q", "--detach", "first-try");
  gitAs(work, "add", "notes.txt");
  gitAs(work, "commit", "-q", "-m", "a commit on no branch");
  const [line] = (await check()).results;
  assert.equal(line.title, GUARD);
  assert.match(line.detail, /^The work folder is not on a branch\. It is on a commit that holds the first attempt \("first-try"\)/);
  assert.match(line.detail, /git switch main/);
});
