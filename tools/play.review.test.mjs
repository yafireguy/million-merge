// `node play review`: the Check move on somebody else's brick.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main, programs } from "./play/cli.mjs";
import { textOf } from "./play/review.mjs";
import { plain } from "./play/screen.mjs";

const SRC = "kernel/crates/keep-guards/src/guards";
const parcel = (id, slug, over = {}) => `id: ${id}
title: "Stop an agent from ${slug}"
epic: E-0001
ring: ${over.ring ?? 3}
class: ${over.touches ? "scribe" : "builder"}
act: 1
${over.touches ? "" : `level: ${over.level ?? 1}\n`}size: S
state: ${over.state ?? "open"}
builder: ${over.builder ?? "null"}
touches:
  - ${over.touches ?? `${SRC}/${slug}.rs`}
context:
  - README.md
accept:
  - ${over.touches ? "node ok.mjs" : `cargo run -q -p keep-guards -- check ${slug}`}
spec: |
  A story about ${slug}.
`;

/** A clone with an upstream, a queue of pull requests, and stand-ins for GitHub and cargo. */
function project(t) {
  const top = mkdtempSync(join(tmpdir(), "play-review-"));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const up = join(top, "up");
  const root = join(top, "clone");
  mkdirSync(up);
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Pat", "-c", "user.email=pat@example.com", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const put = (cwd, path, text) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text); };
  git(up, "init", "-q", "-b", "main");
  git(up, "config", "gc.auto", "0");
  for (const [path, text] of Object.entries({
    "README.md": "hello\n", ".gitignore": "drafts/\n", MAINTAINERS: "boss\n", "kernel/Cargo.toml": "[workspace]\n", [`${SRC}/zero.rs`]: "// here already\n",
    "epics/E-0001-x.yaml": "id: E-0001\ntitle: x\nring: 3\nsubsystem: security\nplanned: 9\nsummary: x\n",
    "parcels/P-000001.yaml": parcel("P-000001", "one"), "parcels/P-000002.yaml": parcel("P-000002", "two"), "parcels/P-000003.yaml": parcel("P-000003", "three", { ring: 2, level: 6 }),
    "parcels/P-000004.yaml": parcel("P-000004", "four", { touches: "docs/four.md" }), "parcels/P-000009.yaml": parcel("P-000009", "nine", { state: "merged", builder: "ann" }),
  })) put(up, path, text);
  git(up, "add", "-A");
  git(up, "commit", "-q", "-s", "-m", "start");
  git(top, "clone", "-q", up, root);
  git(root, "config", "play.handle", "me");

  const pulls = [];
  const reviews = {};
  const calls = [];
  /** Somebody sends a brick. */
  const send = (number, id, by, path, text, { draft = false } = {}) => {
    git(up, "switch", "-q", "-C", `work-${number}`, "main");
    put(up, `worklog/${id}.md`, `# ${id}\n\nplanned by ${by}\n`);
    git(up, "add", "-A");
    git(up, "commit", "-q", "-s", "-m", `${id}: plan`);
    put(up, path, text);
    put(up, `parcels/${id}.yaml`, readFileSync(join(up, `parcels/${id}.yaml`), "utf8").replace("state: open", "state: merged").replace("builder: null", `builder: ${by}`));
    git(up, "add", "-A");
    git(up, "commit", "-q", "-s", "-m", `${id}: build`);
    const head = git(up, "rev-parse", "HEAD");
    git(up, "update-ref", `refs/pull/${number}/head`, head);
    git(up, "switch", "-q", "main");
    const at = pulls.findIndex((p) => p.number === number);
    const pull = { number, title: `${id}: x`, draft, user: by, url: `https://github.com/x/y/pull/${number}`, head, reviews: null };
    if (at < 0) pulls.push(pull); else pulls[at] = pull;
    return head;
  };
  const use = {
    ...programs, drills: () => ({}), refresh() {},
    pulls: async () => pulls, reviewsOf: async (n) => reviews[n] ?? [],
    main: () => { git(root, "fetch", "-q", up, "+refs/heads/main:refs/play/main"); return "refs/play/main"; },
    pull: (_, n) => { git(root, "fetch", "-q", up, `+refs/pull/${n}/head:refs/play/review`); return "refs/play/review"; },
    buildGuards: (_, kernel) => { calls.push(kernel); return { ok: existsSync(join(kernel, "Cargo.toml")), out: "" }; },
    askGuard: (_, program, guard, call) => /harm/.test(call) ? { result: "stopped", reason: "no \u001b[31mharm" } : /loop/.test(call) ? { result: "silent" } : { result: "through" },
  };
  const play = async (...args) => {
    const out = [];
    const code = await main(args, root, { log: (l) => out.push(l), use });
    return { code, out: out.join("\n") };
  };
  return { root, up, git, put, send, pulls, reviews, calls, use, play, file: (path) => readFileSync(join(root, path), "utf8") };
}

test("a review from the first line to the text to send", async (t) => {
  const p = project(t);
  p.send(7, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() { /* pat's guard */ }\n");
  const first = await p.play("review");
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /You are reviewing: Stop an agent from one \(P-000001\), by @pat/);
  assert.match(first.out, /counts once 1 of your own bricks is merged/);
  assert.match(first.out, /something to look at, not something to do/);
  assert.match(p.file("drafts/review/brick.md"), /A story about one/);
  assert.match(p.file("drafts/review/worklog.md"), /planned by pat/);
  assert.match(p.file("drafts/review/change.diff"), /\+pub fn check\(\)/);
  assert.doesNotMatch(p.file("drafts/review/change.diff"), /worklog|parcels/, "the diff is the work, without the paperwork");

  assert.match((await p.play("review", "try", "the harm")).out, /Say what should happen, then the call/);
  const good = await p.play("review", "try", "block", "the harm");
  assert.match(good.out, /stopped\. The guard says: "no \[31mharm"\nAs you said it should\.\n\n1 of 3 tried/, "nothing a terminal would act on is shown");
  assert.equal(p.calls.length, 1);
  assert.match(p.file(`drafts/review/${SRC}/one.rs`), /pat's guard/, "their guard goes into the copy");
  assert.ok(existsSync(join(p.root, `drafts/review/${SRC}/zero.rs`)), "next to what main has");
  assert.ok(!existsSync(join(p.root, SRC, "one.rs")), "and not into the player's own folder");

  assert.match((await p.play("review", "try", "block", "the same with a space")).out, /let through\n\nYou said "block", so one of you is wrong[^]*a gap in @pat's guard/);
  assert.match((await p.play("review", "approve", "this is all very good")).out, /Not yet\. You have tried 2 of 3 calls/);
  assert.match((await p.play("review", "try", "allow", "a loop")).out, /no answer within ten seconds\nThat is a finding/);
  assert.equal(p.calls.length, 1, "built once");
  assert.match((await p.play("review", "approve", "this is all very good")).out, /You have not asked the author anything/);
  assert.match((await p.play("review")).out, /ask @pat one question/);
  assert.match((await p.play("review", "ask", "Why the last word?")).out, /You decide:[^]*2 calls did not go the way you said/);
  assert.match((await p.play("review", "change", "no")).out, /what would satisfy you/);

  const done = await p.play("review", "change", "The call with a space goes through. It should not.");
  assert.match(done.out, /1\. Open https:\/\/github\.com\/x\/y\/pull\/7\/files[^]*choose "Request changes"[^]*holds the merge until you look again/);
  assert.equal(p.file("drafts/reviews/P-000001.md"), `The call with a space goes through. It should not.

**What I tried**

- \`the harm\` should be stopped: it is
- \`the same with a space\` should be stopped: **let through**
- \`a loop\` should be left alone: **no answer within ten seconds**

**A question for you**

Why the last word?
`);
  assert.equal(p.git(p.root, "status", "--porcelain"), "", "the player's own folder is as it was");
  assert.equal(p.git(p.root, "rev-parse", "--abbrev-ref", "HEAD"), "main");

  // The same commit is not offered twice. A new one is.
  assert.match((await p.play("review", "list")).out, /P-000001 {2}Stop an agent from one, by @pat \* \(you have reviewed this\)/);
  assert.match((await p.play("review")).out, /Nothing waits for your review right now/);
  assert.match(p.file("drafts/reviews/P-000001.md"), /Why the last word/, "the text stays");
  p.send(7, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() { /* better */ }\n");
  assert.match((await p.play("review")).out, /You are reviewing: Stop an agent from one/);
  assert.match(p.file("drafts/review/change.diff"), /better/);
  assert.doesNotMatch((await p.play("review", "list")).out, /you have reviewed this/);
});

test("which brick comes first, and which ones do not come at all", async (t) => {
  const p = project(t);
  p.send(1, "P-000004", "pat", "docs/four.md", "Text.\n");
  p.send(2, "P-000003", "pat", `${SRC}/three.rs`, "pub fn check() {}\n");
  p.send(3, "P-000002", "me", `${SRC}/two.rs`, "pub fn check() {}\n");
  p.send(4, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() {}\n");
  const list = await p.play("review", "list");
  assert.deepEqual([...list.out.matchAll(/^ {2}(P-\d+)/gm)].map((m) => m[1]), ["P-000001", "P-000003", "P-000004"], "a guard at my level, a guard, the rest. Never my own");
  assert.match(list.out, /by @pat \*[^]*does not count towards the merge here yet/);

  // Enough reviews already: two people with a merged brick. A review of an older commit does not count.
  const head = p.pulls.find((x) => x.number === 4).head;
  p.reviews[4] = [{ user: "boss", state: "APPROVED", commit: "older", at: "1" }];
  assert.match((await p.play("review")).out, /\(P-000001\)/);
  await p.play("review", "stop");
  p.reviews[4] = [{ user: "boss", state: "APPROVED", commit: head, at: "1" }];
  assert.match((await p.play("review")).out, /\(P-000003\)/);
  await p.play("review", "stop");
  p.reviews[4] = [{ user: "Me", state: "CHANGES_REQUESTED", commit: head, at: "1" }];
  assert.match((await p.play("review", "p-000001")).out, /not open for your review: you have reviewed it already/);
  assert.match((await p.play("review", "#3")).out, /Nothing by the name 3 waits for your review/, "my own");
});

test("whose approval counts is said before the work starts", async (t) => {
  const p = project(t);
  p.send(2, "P-000003", "pat", `${SRC}/three.rs`, "pub fn check() {}\n");
  p.git(p.root, "config", "play.handle", "ann");
  assert.match((await p.play("review")).out, /counts once 3 of your own bricks\s+are merged/);
  await p.play("review", "stop");
  p.git(p.root, "config", "play.handle", "boss");
  assert.match((await p.play("review")).out, /Your approval\s+counts towards the merge/);
});

test("what the Gate would refuse is not reviewed, and nothing of it runs", async (t) => {
  const p = project(t);
  p.send(1, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() { std::fs::read(\"x\"); }\n");
  p.send(2, "P-000002", "pat", "README.md", "mine now\n");
  assert.match((await p.play("review")).out, /Nothing waits for your review/);
  assert.match((await p.play("review", "P-000001")).out, /the Gate refuses it as it is:\n {4}\S+one\.rs does more than a guard may do:\n {4}line 1: std::fs::read is outside[^]*"What\s+a\s+guard\s+may\s+use"/);
  assert.match((await p.play("review", "P-000002")).out, /README\.md/);
  assert.equal(p.calls.length, 0);
  assert.ok(!existsSync(join(p.root, "drafts/review")));
});

test("the text is read again from the commit before it is built", async (t) => {
  const p = project(t);
  p.send(1, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() {}\n");
  await p.play("review");
  const bad = p.send(1, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() { std::process::exit(0) }\n");
  p.use.pull(null, 1);
  const file = join(p.root, "drafts/review/review.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), head: bad }));
  assert.match((await p.play("review", "try", "block", "the harm")).out, /std::process::exit is outside[^]*does not run on your machine/);
  assert.equal(p.calls.length, 0);
});

test("a brick that is not a guard is read, and nothing of it runs", async (t) => {
  const p = project(t);
  p.send(1, "P-000004", "pat", "docs/four.md", "Text.\n");
  const { out } = await p.play("review");
  assert.match(out, /Nothing of this brick runs on your machine/);
  assert.doesNotMatch(out, /review try/);
  assert.match((await p.play("review", "try", "block", "x")).out, /not a guard, so there is nothing to try/);
  assert.match((await p.play("review", "approve", "it reads very well")).out, /You have not said what you checked/);
  await p.play("review", "checked", "Every command in it, by typing it");
  await p.play("review", "ask", "Who is this for?");
  const done = await p.play("review", "approve", "It is true and it is short.");
  assert.match(done.out, /choose "Approve"/);
  assert.match(p.file("drafts/reviews/P-000004.md"), /\*\*What I checked\*\*\n\n- Every command in it/);
});

test("one review at a time, and it can be put down", async (t) => {
  const p = project(t);
  assert.match((await p.play("review", "ask", "Why?")).out, /not reviewing anything yet/);
  p.send(1, "P-000001", "pat", `${SRC}/one.rs`, "pub fn check() {}\n");
  p.send(2, "P-000002", "pat", `${SRC}/two.rs`, "pub fn check() {}\n");
  await p.play("review");
  assert.match((await p.play("review", "P-000002")).out, /You are reviewing P-000001[^]*To put it down: node play review stop/);
  assert.match((await p.play()).out, /half way through reviewing P-000001/, "and the game remembers");
  assert.match((await p.play("review", "dance")).out, /not a part of a review/);
  assert.match((await p.play("review", "stop")).out, /put down/);
  assert.match((await p.play("review", "P-000002")).out, /\(P-000002\)/);
});

test("without a name, and without GitHub, it says what to do", async (t) => {
  const p = project(t);
  p.use.pulls = async () => null;
  assert.match((await p.play("review")).out, /GitHub cannot be reached[^]*themillionmerge\.com\/review/);
  p.git(p.root, "config", "--unset", "play.handle");
  const { code, out } = await p.play("review");
  assert.equal(code, 1);
  assert.match(out, /node play note handle/);
});

test("in a team's own copy, the finished branches are the queue", async (t) => {
  const p = project(t);
  p.put(p.up, "team.json", '{ "repo": "acme/keep-os-training" }\n');
  p.git(p.up, "add", "-A");
  p.git(p.up, "commit", "-q", "-m", "team");
  const head = p.send(1, "P-000001", "Pat", `${SRC}/one.rs`, "pub fn check() {}\n");
  p.git(p.up, "update-ref", "refs/heads/pat/brick/P-000001", head);
  p.git(p.up, "update-ref", "refs/heads/me/brick/P-000001", head);
  p.git(p.root, "pull", "-q");
  p.use.pulls = async () => assert.fail("a team's copy does not ask the public project");
  const { out } = await p.play("review");
  assert.match(out, /by @Pat\nThis is the Check move on a teammate's work/);
  for (const c of ["harm", "x", "y"]) await p.play("review", "try", "allow", c);
  await p.play("review", "ask", "Why this one?");
  assert.match((await p.play("review", "approve", "I would look after this.")).out, /https:\/\/github\.com\/acme\/keep-os-training\/pulls\?q=is%3Apr%20P-000001/);
});

describe("somebody else's guard, as a program", () => {
  let dir;
  const program = (name, text) => { const file = join(dir, name); writeFileSync(file, `#!/bin/sh\n${text}\n`); chmodSync(file, 0o755); return file; };
  before(() => { dir = mkdtempSync(join(tmpdir(), "play-ask-")); });
  after(() => rmSync(dir, { recursive: true, force: true }));
  test("what it says, a crash, and one that never ends", { skip: process.platform === "win32" }, () => {
    const ask = (file, wait) => programs.askGuard(dir, file, "g", "call", wait);
    assert.deepEqual(ask(program("a", 'echo "stopped: because"')), { result: "stopped", reason: "because\n" });
    assert.deepEqual(ask(program("b", 'echo "let through"')), { result: "through" });
    assert.deepEqual(ask(program("c", "exit 101")), { result: "crash" });
    assert.deepEqual(ask(program("d", "exec sleep 20"), 300), { result: "silent" });
  });
});

test("words from outside stay on one line, and backticks stay inside", () => {
  assert.equal(plain("a\u001b[2J\nb\u202ec"), "a [2J b c");
  assert.equal(plain("x".repeat(300)).length, 203);
  assert.match(textOf({ why: "w", tried: [{ call: "echo `id`", said: "allow", result: "through", right: true }], checked: [], question: null }), /- `echo 'id'` should be left alone: it is/);
});

test("the game offers a review to somebody with a brick behind them, and shows the credit", async (t) => {
  const p = project(t);
  const offer = /check a brick somebody else has built[^]*node play review/i;
  assert.doesNotMatch((await p.play()).out, offer, "not before the first brick");
  assert.match((await p.play("me")).out, /nothing to show yet/);

  p.put(p.up, "map/reviews.json", '{ "version": 1, "reviews": [{ "id": "P-000009", "pr": 45, "by": ["Me", "bo"] }] }');
  p.git(p.up, "add", "-A");
  p.git(p.up, "commit", "-q", "-m", "credit");
  p.git(p.root, "pull", "-q");
  const { code, out } = await p.play("me");
  assert.equal(code, 0, out);
  assert.match(out, /## Reviewed\n\nRead 1 brick that somebody else had built, tried to break it[^]*- Stop an agent from nine \(\[P-000009\]\(https:\/\/github\.com\/yafireguy\/million-merge\/pull\/45\)\)/);

  p.git(p.root, "config", "play.handle", "ann");
  assert.match((await p.play()).out, offer);
});
