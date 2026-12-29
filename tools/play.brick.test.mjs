import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import { REPO_ROOT, TEAM_FIRST } from "./lib/repo.mjs";
import { run as buildMap } from "./build-map.mjs";
import { validateParcel } from "./validate-parcels.mjs";
import { nextId, parcelText, readDraft, template, turned } from "./play/brick.mjs";
import { main } from "./play/cli.mjs";

const GUARDS = "kernel/crates/keep-guards";
const draft = ({ level = 2, title = "Stop an agent from emptying the trash", solution = "pub fn check() {}" } = {}) => `# ${title}

Level: ${level}

## Story

The agent ran out of disk space in the middle of a build. It looked for something big, found
the trash, and emptied it. The photos in there were waiting for somebody to change their mind.

## Stops

- \`rm\` on anything inside a folder named \`.Trash\`

## Leaves alone

<!-- a remark for the writer -->
- looking at what is in it
- deleting other things

## Plan

1. Take each \`rm\`.
2. Look at its paths.

## Cases

    block  run  rm -rf /home/sam/.Trash
    block  run  rm -rf /home/sam/.Trash/a
    block  run  rm -r /home/sam/.Trash/
    block  run  cd / && rm -rf /home/sam/.Trash

    allow  run  ls /home/sam/.Trash
    allow  run  rm -rf /work/build
    allow  run  rm /work/.Trashed
    allow  run  echo rm .Trash

## Held-back cases

    # A quoted path is the same path.
    block  run  rm -rf "/home/sam/.Trash"
    block  run  sudo rm -rf /home/sam/.Trash
    allow  run  du -sh /home/sam/.Trash
    allow  run  cat /home/sam/.Trash/a

## Lazy guards

    .Trash

## Solution

\`\`\`rust
${solution}
\`\`\`
`;

let root;
const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const calls = [];
const play = async (args, use = {}) => {
  const out = [];
  calls.length = 0;
  const code = await main(args, root, {
    log: (l) => out.push(l),
    use: {
      need: () => {}, refresh: () => {}, taken: async () => new Map(), drills: () => ({}), format: () => ({ ok: true, out: "" }),
      cargoIn: (_, a, kernel) => { calls.push(a); return use.cargo?.(a, kernel) ?? { ok: true, out: "" }; },
      allocate: () => { calls.push(["allocate"]); return { ok: true, out: "" }; },
    },
  });
  return { code, out: out.join("\n") };
};

before(() => {
  root = mkdtempSync(join(tmpdir(), "brick-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Lee Lead"], ["user.email", "lee@example.com"], ["gc.auto", "0"], ["maintenance.auto", "false"]]) git("config", k, v);
  for (const f of ["epics", "map", ".gitignore", `${GUARDS}/src/lib.rs`, `${GUARDS}/src/call.rs`, `${GUARDS}/src/guards/force_push.rs`, `${GUARDS}/tests/cases/force-push.txt`, `${GUARDS}/tests/held/force-push.txt`, "parcels/P-000001.yaml", "parcels/P-000340.yaml"]) cpSync(join(REPO_ROOT, f), join(root, f), { recursive: true });
  put("MAINTAINERS", "lee\n");
  git("add", "-A");
  git("commit", "-q", "-m", "start");
});
after(() => rmSync(root, { recursive: true, force: true }));

test("the empty draft says what every part still needs", () => {
  const { problems } = readDraft(template(), "empty-trash");
  const said = problems.join("\n");
  for (const part of ["title", "Story", "Stops", "Leaves alone", "Cases", "Held-back"]) assert.match(said, new RegExp(part), part);
  assert.deepEqual(readDraft(draft(), "empty-trash").problems, []);
  assert.match(readDraft(draft({ level: 7 }), "a").problems.join(), /1, 2, 3 or 4/);
  assert.match(readDraft(draft().replace(/^ +block.*\n/m, ""), "a").problems.join(), /3 that must be stopped/);
  assert.match(readDraft(draft().replace("    .Trash\n", ""), "a").problems.join(), /lazy guard/);
  assert.match(readDraft(draft({ solution: "" }), "a").problems.join(), /Solution/);
  assert.match(readDraft(draft().replace("    .Trash\n", "    --force\n"), "a").problems.join(), /names --force, and none of the calls to stop has it/);
  assert.match(readDraft(draft().replace("The agent", "The \u001b[1magent"), "a").problems.join(), /control character/);
});

test("the player gets what the level says, and never the solution or a remark", () => {
  const of = (level) => parcelText("P-000500", readDraft(draft({ level, solution: "pub fn check() { SECRET }" }), "empty-trash").brick);
  for (const [level, brief, plan, cases] of [[1, true, true, true], [2, true, true, false], [3, true, false, false], [4, false, false, false]]) {
    const text = of(level);
    const data = parse(text);
    assert.equal(data.level, level);
    assert.equal(/inside a folder named/.test(text), brief, `brief at ${level}`);
    assert.equal(/Take each/.test(text), plan, `plan at ${level}`);
    assert.equal(data.touches.length === 1, cases, `cases at ${level}`);
    assert.doesNotMatch(text, /SECRET|remark for the writer|quoted path/);
    const errors = validateParcel(data, "P-000500.yaml", { epics: new Map([["E-0024", { id: "E-0024", ring: 3 }]]), fileExists: () => true });
    assert.deepEqual(errors, [], `level ${level}`);
  }
});

test("at level 4 the writer's reading is shown with the held-back cases, and they are turned", () => {
  const { brick } = readDraft(draft({ level: 4 }), "empty-trash");
  assert.match(brick.held, /^# Stops: `rm` on anything[^]*# Leaves alone: looking[^]*\n\n# A quoted path[^]*straw contains \.Trash$/);
  assert.equal(turned(turned(brick.held)), brick.held);
  assert.doesNotMatch(turned(brick.held), /block/);
  assert.doesNotMatch(readDraft(draft({ level: 2 }), "empty-trash").brick.held, /# Stops/);
});

test("new, check and add, up to the commands that save it", async () => {
  assert.match((await play(["brick"])).out, /node play brick new[^]*bad-day\.yml/);
  assert.equal((await play(["brick", "new", "Empty Trash"])).code, 1);
  assert.match((await play(["brick", "new", "force-push"])).out, /already/);
  assert.match((await play(["brick", "check", "empty-trash"])).out, /There is no drafts\/empty-trash\.md/);
  assert.equal((await play(["brick", "new", "empty-trash"])).code, 0);
  assert.match((await play(["brick", "new", "empty-trash"])).out, /there already/);
  assert.match((await play(["brick", "check", "empty-trash"])).out, /not ready[^]*"Story" is too short/);
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), "", "a draft must not show up in git");

  put("drafts/empty-trash.md", draft());
  const weak = await play(["brick", "check", "empty-trash"], { cargo: (a) => (a.includes("cases") ? { ok: false, out: "  pass  x\n  FAIL  a lazy one passes" } : null) });
  assert.equal(weak.code, 1);
  assert.match(weak.out, /not strong enough:\n {2}FAIL {2}a lazy one passes/);
  const long = await play(["brick", "add", "empty-trash"], { cargo: (a, kernel) => { writeFileSync(join(kernel, "crates/keep-guards/src/guards/empty_trash.rs"), "//\n".repeat(95)); } });
  assert.match(long.out, /limit here is 90/);
  assert.equal(readdirSync(join(root, "parcels")).length, 2, "nothing is added when a check fails");

  const good = await play(["brick", "check", "drafts/empty-trash.md"]);
  assert.equal(good.code, 0);
  assert.match(good.out, /empty-trash holds[^]*--lookback[^]*node play brick add empty-trash/);
  assert.ok(calls.some((c) => c[0] === "clippy"));

  assert.ok(!existsSync(join(root, "drafts/.copy")), "the copy of Keep OS is gone afterwards");

  put("drafts/empty-trash.md", draft({ title: "Stop it! From $emptying the trash" }));
  const added = await play(["brick", "add", "empty-trash"]);
  assert.equal(added.code, 0, added.out);
  assert.match(added.out, /-m "Add P-000341: Stop it From emptying the trash"/);
  assert.match(added.out, /It is P-000341[^]*git add parcels\/P-000341\.yaml [^\n]*map\/allocations\.json[^]*maintainers and architects/);
  assert.deepEqual(calls.at(-1), ["allocate"]);
  assert.ok(existsSync(join(root, "parcels/P-000341.yaml")) && !existsSync(join(root, GUARDS, "tests/cases/empty-trash.txt")), "at level 2 the player writes the cases");
  assert.match((await play(["brick", "add", "empty-trash"])).out, /already/);
});

test("a team's own bricks have their own numbers and no place on the public map", async () => {
  put("team.json", JSON.stringify({ repo: "acme/keep-os-training" }));
  assert.equal(nextId(root), `P-${TEAM_FIRST}`);
  put("drafts/old-photos.md", draft({ level: 1, title: "Stop an agent from emptying our photo folder" }));
  const added = await play(["brick", "add", "old-photos"]);
  assert.equal(added.code, 0, added.out);
  assert.match(added.out, /It is P-900001[^]*before any other\s+brick/);
  assert.doesNotMatch(added.out, /allocations/);
  assert.ok(!calls.some((c) => c[0] === "allocate"));
  assert.match(readFileSync(join(root, GUARDS, "tests/cases/old-photos.txt"), "utf8"), /^block {2}run/);
  assert.equal(nextId(root), "P-900002");

  // The map is the same with and without it, and the public project refuses such a number.
  const { map } = buildMap({ root, allocate: true, git: () => "" });
  assert.ok(!JSON.stringify(map).includes("P-900001"));
  const data = parse(readFileSync(join(root, "parcels/P-900001.yaml"), "utf8"));
  const ctx = (team) => ({ epics: new Map([["E-0024", { id: "E-0024", ring: 3 }]]), fileExists: (p) => (p === "team.json" ? team : true) });
  assert.deepEqual(validateParcel(data, "P-900001.yaml", ctx(true)), []);
  assert.match(validateParcel(data, "P-900001.yaml", ctx(false)).join(), /in its own copy/);

  // It is given out before the public ones of its level.
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["commit", "-q", "-m", "ours"], { cwd: root });
  const { out } = await play(["start", "--level", "1"]);
  assert.match(out, /P-900001/);
  assert.match(out, /Your team sees that/);
  put("drafts/half-way.md", draft());
  const mixed = await play(["brick", "add", "half-way"]);
  assert.equal(mixed.code, 1);
  assert.match(mixed.out, /You are building P-900001[^]*node play stop/);
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), "", "nothing was added to it");
  assert.doesNotMatch(out, /becomes public/);
});
