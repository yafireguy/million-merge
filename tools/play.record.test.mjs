// "node play me", "team", "take" and "protect": the game outside your own brick.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "./play/cli.mjs";
import { CAN, csv, factsOf } from "./play/record.mjs";
import { homeOf, PUBLIC_REPO } from "./play/team.mjs";
import { LEVELS, REPO_ROOT } from "./lib/repo.mjs";

const GUARDS = "kernel/crates/keep-guards";
const parcel = (id, level, slug, builder = null) => `id: ${id}
title: "Stop an agent from ${slug}"
epic: E-0001
ring: 3
class: builder
act: 1
level: ${level}
size: S
state: ${builder ? "merged" : "open"}
builder: ${builder}
touches:
  - ${GUARDS}/src/guards/${slug}.rs
context:
  - README.md
accept:
  - cargo run -q -p keep-guards -- check ${slug}
spec: |
  A story.
`;
const worklog = (id, caught) => `# ${id}

## Plan

The plan.

## Tried

- should block: \`one\` (stopped)
- should allow: \`two\` (stopped, not what I said)

## Decisions

### Where is it checked?
- Options: here; there
- Picked: here
- Why: one place to test

## What I caught

${caught.map((c) => `- ${c}`).join("\n")}
`;

let root;
let git;
let commit;
const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
let passed = {};
const play = async (...args) => {
  const out = [];
  const use = {
    need: () => {}, refresh: () => {}, drills: () => passed, taken: async () => { throw new Error("a team does not ask the public project"); },
    buildHook: () => ({ ok: true, out: "" }),
    hook: (_, a) => ({
      ok: true,
      out: {
        list: "force-push\none",
        look: `hit\tforce-push\t2026-01-02T03:04:05Z\t${a[1]}:3\nhit\tforce-push\t2026-02-02T03:04:05Z\t${a[1]}:9\nlooked\t1\t120`,
        settings: `settings for ${a.slice(1).join(" ")}`,
      }[a[0]],
    }),
  };
  const code = await main(args, root, { log: (l) => out.push(l), use });
  return { code, out: out.join("\n") };
};

before(() => {
  root = mkdtempSync(join(tmpdir(), "record-"));
  git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  commit = (author, message) => { git("add", "-A"); git("-c", `user.name=${author}`, "commit", "-q", "-m", message); };
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Lee Lead"], ["user.email", "lee@example.com"], ["gc.auto", "0"], ["maintenance.auto", "false"]]) git("config", k, v);
  put("README.md", "hello\n");
  put("take-home/six-moves/SKILL.md", readFileSync(join(REPO_ROOT, "take-home/six-moves/SKILL.md"), "utf8"));
  // pat has a merged brick, and one in progress that was pushed without a name in the branch.
  put("parcels/P-000001.yaml", parcel("P-000001", 1, "one", "pat"));
  put("worklog/P-000001.md", worklog("P-000001", ["It only looked at the first word.", "=cmd, a \"formula\""]));
  put("parcels/P-000002.yaml", parcel("P-000002", 2, "two"));
  put("parcels/P-000003.yaml", parcel("P-000003", 1, "three"));
  commit("Pat Smith", "start");
  const base = git("rev-parse", "HEAD");
  const branch = (author, ref, id, slug, handle) => {
    git("switch", "-q", "--detach", base);
    put(`worklog/${id}.md`, worklog(id, handle ? [`${handle} caught this`] : []));
    commit(author, "plan");
    if (handle) {
      put(`${GUARDS}/src/guards/${slug}.rs`, "// built\n");
      put(`parcels/${id}.yaml`, parcel(id, 1, slug, handle));
      commit(author, "check");
    }
    git("update-ref", ref, "HEAD");
    git("switch", "-q", "main");
  };
  // Two people with the same brick: only a team's copy has that, and the name is in the branch.
  branch("Ana", "refs/remotes/origin/ana/brick/P-000003", "P-000003", "three", "ana");
  branch("Bo", "refs/remotes/origin/bo/brick/P-000003", "P-000003", "three", "bo");
  branch("Pat Smith", "refs/remotes/origin/pat/brick/P-000002", "P-000002", "two", null);
  branch("Lee Lead", "refs/heads/brick/P-000002", "P-000002", "two", null);
  git("update-ref", "refs/heads/brick/P-000003", "refs/remotes/origin/ana/brick/P-000003");
});
after(() => rmSync(root, { recursive: true, force: true }));

test("a team sees who built what, also when two people have the same brick", async () => {
  const { code, out } = await play("team");
  assert.equal(code, 0);
  assert.match(out, /^ {2}ana +1 +1 +1$/m);
  assert.match(out, /^ {2}bo +1 +1 +1$/m);
  assert.match(out, /^ {2}pat +1 +1 +2 +P-000002, Build$/m);
  assert.doesNotMatch(out, /Lee/, "what is only on this machine is nobody's business but the player's");
  assert.match(out, /not a score/);
});

test("what people caught is one list to talk about", async () => {
  const { out } = await play("team", "caught");
  assert.match(out, /P-000003 {2}Stop an agent from three\n {2}ana: ana caught this\n {2}bo: bo caught this/);
  assert.match(out, /pat: It only looked at the first word\./);
});

test("one person's bricks can be read, and an unknown name lists the known ones", async () => {
  const { out } = await play("team", "PAT");
  assert.match(out, /^# What pat has built/);
  assert.match(out, /Where is it checked\? here, because one place to test\./);
  assert.match(out, /in progress/i);
  const none = await play("team", "zoe");
  assert.equal(none.code, 1);
  assert.match(none.out, /ana, bo, pat/);
});

test("the spreadsheet has a line per brick and cannot run a formula", async () => {
  const { out } = await play("team", "--csv");
  assert.equal(out.split("\n").length, 5);
  assert.match(out, /^pat,P-000001,/m);
  const [, line] = csv([{ person: "=x", id: "P-1", parcel: { title: "a, \"b\"" }, state: "merged", move: null, tried: [], surprises: [], decisions: [], caught: ["@y"] }]).split("\n");
  assert.equal(line, `'=x,P-1,"a, ""b""",,merged,,0,0,0,'@y`);
});

test("your own page holds what is on this machine, and says that it is no certificate", async () => {
  const lee = await play("me");
  assert.match(lee.out, /^# What Lee Lead has built/);
  assert.match(lee.out, /0 bricks/);
  assert.doesNotMatch(lee.out, /from three/, "ana's branch, here for a review, is ana's work");
  assert.match(lee.out, /Stop an agent from two \(P-000002\), at Build/);
  git("config", "play.handle", "pat");
  const pat = await play("me");
  git("config", "play.handle", "ana");
  const ana = await play("me");
  git("config", "--unset", "play.handle");
  assert.match(ana.out, /Stop an agent from three\n\nLevel 1\. Sent, waiting for review\./);
  assert.match(pat.out, new RegExp(`Level 1, check what the agent built: ${CAN[1]}\\. 1 brick\\.`));
  assert.match(pat.out, new RegExp(`https://github.com/${PUBLIC_REPO}/blob/main/worklog/P-000001.md`));
  assert.match(pat.out, /with 2 calls\. One did not do what was expected\./);
  assert.match(pat.out, /not a certificate/);
  assert.doesNotMatch(pat.out, /Workshop/);
});

test("your own page lists the drills you passed, also before a first finished brick", async () => {
  git("config", "play.handle", "nobody-yet");
  try {
    passed = { "11": { passed: "2026-12-29" }, "06": { passed: "2026-12-29" }, "05": { passed: "2026-12-29" } };
    const { code, out } = await play("me");
    assert.equal(code, 0, out);
    assert.match(out, /0 bricks[^]*## In the Workshop[^]*on this machine:\n\n- Set a limit your agent cannot argue with\n- Change old code without breaking it\n- 1 drill on a move from the levels, made harder\n/);
  } finally {
    passed = {};
    git("config", "--unset", "play.handle");
  }
});

test("every level says what a person can do after it", () => {
  assert.deepEqual(Object.keys(CAN).map(Number), LEVELS.map((l) => l.level));
  assert.deepEqual(factsOf(null), { caught: [], tried: [], surprises: [], decisions: [] });
});

test("a team's own copy sends bricks to the team, on GitHub or elsewhere", async () => {
  assert.equal(homeOf(root).team, false);
  assert.equal(homeOf(root, { repo: "https://github.com/acme/keep.git" }).github, "acme/keep");
  assert.equal(homeOf(root, { repo: PUBLIC_REPO }).team, false);
  assert.deepEqual(homeOf(root, { repo: "https://git.acme.example/x/keep" }), { team: true, github: null, url: "https://git.acme.example/x/keep" });
  assert.equal((await play("team", "setup")).code, 1);
  assert.equal((await play("team", "setup", "javascript:alert(1)")).code, 1);
  const { code, out } = await play("team", "setup", "acme/keep");
  assert.equal(code, 0);
  assert.match(out, /git push origin main/);
  assert.equal(homeOf(root).github, "acme/keep");
  assert.equal((await play("team", "setup", "acme/other")).code, 1, "it does not replace the file");
  rmSync(join(root, "team.json"));
});

test("the six moves go into another project, and never over something that is there", async () => {
  const mine = mkdtempSync(join(tmpdir(), "mine-"));
  try {
    const first = await play("take", mine);
    assert.equal(first.code, 0);
    for (const place of [".claude", ".agents"]) assert.ok(existsSync(join(mine, place, "skills/six-moves/SKILL.md")));
    assert.match((await play("take", mine)).out, /has the six moves already/);
    writeFileSync(join(mine, ".claude/skills/six-moves/SKILL.md"), "my own version");
    assert.match((await play("take", mine)).out, /Left as it was/);
    assert.equal(readFileSync(join(mine, ".claude/skills/six-moves/SKILL.md"), "utf8"), "my own version");
  } finally {
    rmSync(mine, { recursive: true, force: true });
  }
  assert.equal((await play("take", "/no/such/folder")).code, 1);
  assert.equal((await play("take", root)).code, 1);
});

test("the guards can be switched on, and the page says what they do not do", async () => {
  const { code, out } = await play("protect");
  assert.equal(code, 0);
  assert.match(out, /force-push, one/);
  assert.match(out, /settings for claude[\s\S]*settings for codex/);
  assert.match(out, /cannot see what a\s+script does inside/);
  assert.match(out, /leave that one out[\s\S]*protect --without force-push/);
  const less = await play("protect", "--without", "force-push");
  assert.match(less.out, /in any\s+project: one\. Left out: force-push\./);
  assert.match(less.out, /settings for claude --without force-push[\s\S]*settings for codex --without force-push/);
  assert.match((await play("protect", "--without", "forcepush")).out, /no guard named forcepush[\s\S]*force-push, one/);
  assert.equal((await play("protect", "--without", "one,force-push")).code, 1);
  assert.match((await play("protect", "--without")).out, /which guard to leave out/);
});

test("a look back counts per guard, says where, and names what it does not read", async () => {
  const past = mkdtempSync(join(tmpdir(), "past-"));
  try {
    assert.match((await play("lookback", past)).out, /no Claude Code sessions .* does not read Codex/);
    mkdirSync(join(past, "a-project"));
    writeFileSync(join(past, "a-project", "s.jsonl"), "{}\n");
    const { code, out } = await play("lookback", past, "--days", "7");
    assert.equal(code, 0);
    assert.match(out, /made 120 calls\. 2 guards/);
    assert.match(out, /force-push {2}2, last on 2026-02-02, .*s\.jsonl:9/);
    assert.match(out, /one {7} {2}0/);
    assert.match(out, /nothing is\s+sent anywhere/);
    assert.equal((await play("lookback", past, "--days", "soon")).code, 1);
  } finally {
    rmSync(past, { recursive: true, force: true });
  }
});
