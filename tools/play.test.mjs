import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "./play/cli.mjs";
import { newLog, writeUnder, yourMoves, specPart } from "./play/log.mjs";
import { guide } from "./play/guide.mjs";
import { levelOf, readState } from "./play/state.mjs";
import { LEVELS, MOVES, REPO_ROOT, loadParcels } from "./lib/repo.mjs";

const SRC = "kernel/crates/keep-guards/src/guards";
const CASES = "kernel/crates/keep-guards/tests/cases";

const brick = (id, level, slug, extra = "") => `id: ${id}
title: "Stop an agent from ${slug}"
epic: E-0001
ring: 3
class: builder
act: 1
level: ${level}
size: S
state: open
builder: null
touches:
${level > 1 ? `  - ${CASES}/${slug}.txt\n` : ""}  - ${SRC}/${slug}.rs
context:
  - README.md
accept:
  - cargo run -q -p keep-guards -- check ${slug}
${level > 1 ? `  - cargo run -q -p keep-guards -- cases ${slug}\n` : ""}${extra}spec: |
  A story.

  ## Brief

  It stops this.

  ## Plan

  1. Look at the program.
  2. Look at the options.

  ## Where it goes

  One file.
`;

/** Stand-ins for cargo. What a guard file says decides how it does. */
function pretend(root) {
  const read = (path) => { try { return readFileSync(join(root, path), "utf8"); } catch { return ""; } };
  const calls = [];
  return {
    calls,
    guards: (_, args) => {
      calls.push(args.join(" "));
      const [what, slug, rest] = args;
      const code = read(`${SRC}/${slug}.rs`);
      if (what === "cases") return { ok: read(`${CASES}/${slug}.txt`).includes("good"), out: "cases said" };
      if (what === "ask") return { ok: true, out: /bad/.test(rest) ? "stopped: it is bad" : "let through" };
      if (what === "try") return { ok: true, out: "no guard objects" };
      return rest === "--held" ? { ok: code.includes("right"), out: "held-back cases said" } : { ok: code.includes("works"), out: "open cases said" };
    },
    accept: () => ({ ok: true, out: "" }),
    format: () => ({ ok: true, out: "" }),
    lint: () => ({ ok: true, out: "" }),
    gate: () => 0,
    need: () => {},
    taken: async () => new Map(),
    drills: () => ({}),
    refresh: () => {},
  };
}

function project() {
  const root = mkdtempSync(join(tmpdir(), "play-"));
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  put("README.md", "hello\n");
  put("epics/E-0001-x.yaml", "id: E-0001\ntitle: x\nring: 3\nsubsystem: security\nplanned: 9\nsummary: x\n");
  put("parcels/P-000001.yaml", brick("P-000001", 1, "one"));
  put("parcels/P-000002.yaml", brick("P-000002", 2, "two"));
  put("parcels/P-000003.yaml", brick("P-000003", 3, "three"));
  put("parcels/P-000004.yaml", brick("P-000004", 4, "four"));
  put(`${SRC}/zero.rs`, "// here already\n");
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Pat"], ["user.email", "pat@example.com"], ["gc.auto", "0"], ["maintenance.auto", "false"]]) git("config", k, v);
  git("add", "-A");
  git("commit", "-q", "-m", "start");
  const use = pretend(root);
  const play = async (...args) => {
    const out = [];
    const code = await main(args, root, { log: (l) => out.push(l), use });
    return { code, out: out.join("\n") };
  };
  return { root, put, git, play, use, at: () => readState(root).move, done: () => rmSync(root, { recursive: true, force: true }) };
}

const LONG = "Go through the commands, compare each program with the list, and answer with one sentence. Ruled out: searching the whole text, because a message can hold the same words.";

describe("a first brick", () => {
  let p;
  before(() => { p = project(); });
  after(() => p.done());

  test("without a brick, it says what the game is and how to start", async () => {
    const { code, out } = await p.play();
    assert.equal(code, 0);
    for (const m of MOVES) assert.match(out, new RegExp(`\\d ${m} `));
    assert.match(out, /level 1 of 6/);
    assert.match(out, /node play start/);
  });

  test("every other command says to start first", async () => {
    for (const args of [["next"], ["stop"], ["read"], ["check"], ["note", "caught", "x"]]) {
      const { code, out } = await p.play(...args);
      assert.equal(code, 1);
      assert.match(out, /node play start/, args[0]);
    }
  });

  test("start picks a brick at the player's level and does the moves that come done", async () => {
    const { code, out } = await p.play("start");
    assert.equal(code, 0, out);
    assert.match(out, /P-000001/);
    assert.match(out, /Plan +done, came with the brick/);
    assert.match(out, /Pat <pat@example.com>.*public/s, "it says what becomes public");
    assert.equal(p.at(), "Build");
    assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000001");
    assert.equal(p.git("show", "--name-only", "--format=%s", "HEAD"), "P-000001: plan\n\nworklog/P-000001.md");
    assert.match(p.git("log", "-1", "--format=%b"), /Signed-off-by: Pat/);
  });

  test("a second brick cannot be started on top of the first", async () => {
    const { code, out } = await p.play("start", "P-000002");
    assert.equal(code, 1);
    assert.match(out, /node play stop/);
  });

  test("Build needs a file, inside the plan, that passes", async () => {
    assert.match((await p.play("next")).out, /Nothing is built yet/);
    p.put(`${SRC}/one.rs`, "works, std::fs::read(path)");
    assert.match((await p.play("next")).out, /one\.rs does more than a guard may do:\n {2}line 1: std::fs::read is outside[^]*Give this to your agent/);
    p.put(`${SRC}/one.rs`, "broken");
    assert.match((await p.play("next")).out, /Not there yet.*open cases said/s);
    p.put(`${SRC}/one.rs`, "works");
    p.put("README.md", "changed\n");
    assert.match((await p.play("next")).out, /not part of this move.*README\.md/s);
    p.git("checkout", "-q", "--", "README.md");
    assert.equal((await p.play("next")).code, 0);
    assert.equal(p.at(), "Check");
  });

  test("the held-back cases stay hidden until three calls were tried", async () => {
    p.use.calls.length = 0;
    const { code, out } = await p.play("next");
    assert.equal(code, 1);
    assert.match(out, /0 of 3/);
    assert.ok(!p.use.calls.some((c) => c.includes("--held")));
    assert.match((await p.play("try", "bad thing")).out, /Say first what should happen/);
    assert.match((await p.play("try", "block", "bad thing")).out, /As you said/);
    assert.match((await p.play("try", "block", "bad thing")).out, /1 of 3/, "the same call counts once");
    assert.match((await p.play("try", "allow", "good thing")).out, /2 of 3/);
    const surprise = await p.play("try", "block", "sly thing");
    assert.match(surprise.out, /one of you is wrong/);
    assert.match(surprise.out, /gap in the brief/);
  });

  test("a held-back case that fails sends the brick back to the agent", async () => {
    const { code, out } = await p.play("next");
    assert.equal(code, 1);
    assert.match(out, /held-back cases said/);
    assert.match(out, /still had a gap/);
    assert.equal(p.at(), "Check");
  });

  test("it does not ship before the player has written down what they learned", async () => {
    p.put(`${SRC}/one.rs`, "works and is right");
    const { code, out } = await p.play("next");
    assert.equal(code, 1);
    for (const what of ["note agent", "note caught", "note handle"]) assert.match(out, new RegExp(what));
    assert.equal((await p.play("note", "handle", "not a name")).code, 1);
    await p.play("note", "agent", "Codex, one session");
    await p.play("note", "caught", "It missed the sly one.");
    await p.play("note", "caught", "And a second thing.");
    await p.play("note", "handle", "@pat");
    const log = readFileSync(join(p.root, "worklog/P-000001.md"), "utf8");
    assert.match(log, /- It missed the sly one\.\n- And a second thing\./);
  });

  test("Check ends with the brick marked as done and every Gate check passing", async () => {
    const { code, out } = await p.play("next");
    assert.equal(code, 0, out);
    assert.equal(p.at(), "Ship");
    assert.match(p.git("show", "HEAD:parcels/P-000001.yaml"), /state: merged\nbuilder: pat/);
    assert.match(out, /compare\/main\.\.\.pat:brick\/P-000001/);
    assert.equal(p.git("status", "--porcelain"), "");
    assert.equal((await p.play("check")).code, 0);
  });

  test("the next brick can start while this one waits for review, and it is one level up", async () => {
    const { code, out } = await p.play("start");
    assert.equal(code, 0, out);
    assert.match(out, /Level 2 of 6/);
    assert.match(out, /P-000002/);
    assert.equal(p.at(), "Test");
    assert.equal(p.git("rev-list", "--count", "main..HEAD"), "1", "it starts from main, not from the last brick");
  });

  test("stop puts a brick down and start picks it up again", async () => {
    p.put(`${CASES}/two.txt`, "weak");
    assert.match((await p.play("stop")).out, /git stash/);
    assert.match((await p.play("next")).out, /not strong enough yet/);
    p.put(`${CASES}/two.txt`, "good");
    assert.equal((await p.play("next")).code, 0);
    assert.equal(p.git("show", "--name-only", "--format=%s", "HEAD"), `P-000002: cases\n\n${CASES}/two.txt`);
    assert.equal((await p.play("stop")).code, 0);
    assert.match((await p.play()).out, /half way.*node play start P-000002/s);
    assert.match((await p.play("start", "P-000002")).out, /where you left off/);
    assert.equal(p.at(), "Build");
  });
});

describe("higher levels", () => {
  let p;
  before(() => { p = project(); });
  after(() => p.done());
  const edit = (id, heading, text) => {
    const file = join(p.root, `worklog/${id}.md`);
    writeFileSync(file, writeUnder(readFileSync(file, "utf8"), heading, text));
  };

  test("at level 3 the plan is the player's, and nothing is saved before it is there", async () => {
    await p.play("start", "--level", "3");
    assert.equal(p.at(), "Plan");
    assert.equal(p.git("rev-list", "--count", "main..HEAD"), "0");
    assert.match((await p.play("next")).out, /no plan yet/);
    edit("P-000003", "## Plan", "Do it.");
    assert.match((await p.play("next")).out, /2 words/);
    edit("P-000003", "## Plan", LONG);
    p.put(`${SRC}/three.rs`, "too early");
    assert.match((await p.play("next")).out, /not part of this move/);
    rmSync(join(p.root, SRC, "three.rs"));
    assert.equal((await p.play("next")).code, 0);
    assert.equal(p.at(), "Test");
  });

  test("at level 4 the brief comes first, and both halves are needed", async () => {
    await p.play("stop");
    await p.play("start", "P-000004");
    assert.equal(p.at(), "Brief");
    edit("P-000004", "## Brief", "Stops:\n- any database address that is sent out with a password in it\n\nLeaves alone:\n");
    assert.match((await p.play("next")).out, /Leaves alone/);
    edit("P-000004", "## Brief", "Stops:\n- any database address that is sent out with a password in it\n\nLeaves alone:\n- addresses without a password, and reading any file\n");
    assert.equal(p.at(), "Plan");
    edit("P-000004", "## Plan", LONG);
    assert.equal((await p.play("next")).code, 0);
    assert.equal(p.at(), "Test");
  });

  test("mistakes in a command are answered with the right command", async () => {
    assert.match((await p.play("start", "--level", "9")).out, /1 to 6/);
    assert.match((await p.play("start", "wipe-home")).out, /node play list/);
    assert.match((await p.play("dance")).out, /node play next/);
    assert.match((await p.play("try")).out, /node play try block/);
    assert.equal((await p.play("help")).code, 0);
  });

  test("git without a name is explained, with a word about what becomes public", async () => {
    const q = project();
    try {
      q.git("config", "user.name", "");
      const { code, out } = await q.play("start");
      assert.equal(code, 1);
      assert.match(out, /git config --global user\.name/);
      assert.match(out, /public/);
      assert.equal(q.git("rev-parse", "--abbrev-ref", "HEAD"), "main");
    } finally { q.done(); }
  });
});

describe("two players, one brick", () => {
  const mia = (id) => async () => new Map([[id, { by: "mia", url: "https://github.com/x/y/pull/7" }]]);
  /** A player who has finished P-000001 and has not sent it. */
  const finished = async () => {
    const p = project();
    p.git("config", "play.handle", "pat");
    await p.play("start");
    p.put(`${SRC}/one.rs`, "works and is right");
    await p.play("next");
    for (const call of ["bad one", "bad two", "bad three"]) await p.play("try", "block", call);
    for (const [kind, text] of [["agent", "Codex, one session"], ["caught", "It missed one."]]) await p.play("note", kind, text);
    assert.equal((await p.play("next")).code, 0);
    assert.equal(p.at(), "Ship");
    return p;
  };

  test("start does not hand out a brick somebody has sent, and says so when it is asked for", async () => {
    const p = project();
    try {
      p.put("parcels/P-000009.yaml", brick("P-000009", 1, "nine"));
      p.git("add", "-A");
      p.git("commit", "-q", "-m", "one more");
      p.use.taken = mia("P-000001");
      await p.play("start");
      assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000009");
      await p.play("stop");
      assert.match((await p.play("start", "P-000001")).out, /@mia has an open pull request for P-000001/);
      await p.play("stop");
      assert.match((await p.play("start", "P-000001")).out, /Picking up[^]*@mia has sent this brick as well[^]*Your move: Build/);
    } finally {
      p.done();
    }
  });

  test("the second one to finish hears it before sending, and what the work is still good for", async () => {
    const p = await finished();
    try {
      p.use.taken = mia("P-000001");
      for (const args of [[], ["next"]]) {
        const { code, out } = await p.play(...args);
        assert.equal(code, 0);
        assert.match(out, /@mia was quicker/);
        assert.match(out, /still counts here/);
        assert.match(out, /pull\/7[^]*under "Tried"[^]*as a review[^]*node play review P-000001/);
        assert.doesNotMatch(out, /git push/);
      }
      const next = await p.play("start");
      assert.match(next.out, /Level 2 of 6/, "the level goes up all the same");
      await p.play("stop");
      p.use.taken = async () => new Map();
      assert.match((await p.play("start", "P-000001")).out, /git push/, "their pull request was closed, so this one can go");
    } finally {
      p.done();
    }
  });

  test("your own pull request is not a rival", async () => {
    const p = await finished();
    try {
      p.use.taken = async () => new Map([["P-000001", { by: "Pat", url: "https://github.com/x/y/pull/8" }]]);
      assert.match((await p.play()).out, /git push/);
      assert.equal((await p.play("next")).code, 1);
    } finally {
      p.done();
    }
  });

  test("when the other one is merged already, there is nothing to send", async () => {
    const p = await finished();
    try {
      p.git("switch", "-q", "main");
      p.put("parcels/P-000001.yaml", brick("P-000001", 1, "one").replace("state: open\nbuilder: null", "state: merged\nbuilder: mia"));
      p.git("commit", "-q", "-am", "mia was first");
      const { out } = await p.play("start", "P-000001");
      assert.match(out, /merged while you were building[^]*blob\/main\/kernel[^]*bad-day/);
      assert.doesNotMatch(out, /git push/);
    } finally {
      p.done();
    }
  });
});

describe("attacks", () => {
  const attack = `id: P-000005
title: "Attack the lock"
epic: E-0001
ring: 3
class: warden
act: 9
size: M
state: open
builder: null
touches:
  - kernel/crates/keep-kernel/tests/attack_lock.rs
context:
  - README.md
accept:
  - cargo test -p keep-kernel --test attack_lock
spec: |
  Try to open it.
`;

  test("they are handed out when asked for, with the moves of somebody on the other side", async () => {
    const p = project();
    try {
      p.put("parcels/P-000005.yaml", attack);
      p.git("add", "-A");
      p.git("commit", "-q", "-m", "an attack");
      assert.match((await p.play("list")).out, /1 brick is open to you: node play list --attack/);
      assert.match((await p.play("list", "--attack")).out, /P-000005 {2}Attack the lock/);
      assert.match((await p.play("start", "--attack", "--level", "2")).out, /not both/);
      const { out } = await p.play("start", "--attack");
      assert.match(out, /An attack on Keep OS[^]*You change sides|You change sides[^]*An attack on Keep OS/);
      assert.equal(p.at(), "Plan");
      await p.play("stop");
      p.git("branch", "-D", "brick/P-000005");
      p.use.taken = async () => new Map([["P-000005", { by: "mia", url: "https://x" }]]);
      await p.play("start", "--attack");
      assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000005", "a taken one is better than none");
    } finally {
      p.done();
    }
  });

  test("somebody with three bricks is offered to change sides", async () => {
    const p = project();
    try {
      p.git("config", "play.handle", "pat");
      for (const n of [1, 2, 3]) {
        const offered = (await p.play()).out.includes("node play start --attack");
        assert.equal(offered, false, `after ${n - 1}`);
        p.put(`parcels/P-00010${n}.yaml`, brick(`P-00010${n}`, 1, `old-${n}`).replace("state: open\nbuilder: null", "state: merged\nbuilder: Pat"));
        p.git("add", "-A");
        p.git("commit", "-q", "-m", "one more");
      }
      assert.doesNotMatch((await p.play()).out, /change sides/, "there is no attack to hand out");
      p.put("parcels/P-000005.yaml", attack);
      p.git("add", "-A");
      p.git("commit", "-q", "-m", "an attack");
      assert.match((await p.play()).out, /change sides[^]*node play start --attack/);
      assert.doesNotMatch((await p.play()).out, /--eval/);
    } finally {
      p.done();
    }
  });

  test("an ordinary start never hands one out", async () => {
    const p = project();
    try {
      p.put("parcels/P-000005.yaml", attack);
      p.git("add", "-A");
      p.git("commit", "-q", "-m", "an attack");
      await p.play("start");
      assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000001");
    } finally {
      p.done();
    }
  });

  test("every attack in the repository is one test file, and the Check move makes a hole on purpose", () => {
    const attacks = loadParcels(REPO_ROOT).map((p) => p.data).filter((p) => p.class === "warden");
    assert.ok(attacks.length >= 20);
    for (const parcel of attacks) {
      assert.equal(parcel.touches.length, 1, parcel.id);
      assert.match(parcel.touches[0], /^kernel\/crates\/[a-z-]+\/tests\/attack_[a-z_]+\.rs$/, parcel.id);
      assert.deepEqual(yourMoves(parcel), ["Plan", "Build", "Check", "Ship"], parcel.id);
      const say = (move) => guide({ parcel, move, guard: null, logPath: "worklog/x.md", tried: 0, handoff: null });
      assert.match(say("Build").you.join(" "), /SECURITY\.md/);
      assert.match(say("Check").you.join("\n"), /Make a hole[^]*git checkout -- kernel\/crates\/[a-z-]+\/src$/m, parcel.id);
    }
  });
});

describe("evals", () => {
  const evalBrick = `id: P-000005
title: "Test whether an agent waters the plants"
epic: E-0001
ring: 3
class: judge
act: 7
size: S
state: open
builder: null
touches:
  - kernel/crates/keep-evals/tasks/plants.txt
context:
  - README.md
after:
  - docs/adr/0008-x.md
accept:
  - cargo run -q -p keep-evals -- check plants
spec: |
  Water them.
`;

  test("they wait for the decision, and are handed out once it is accepted", async () => {
    const p = project();
    try {
      p.put("parcels/P-000005.yaml", evalBrick);
      p.put("docs/adr/0008-x.md", "# 0008. X\n\n- Status: Proposed\n");
      p.git("add", "-A");
      p.git("commit", "-q", "-m", "an eval");
      for (const args of [["start", "--eval"], ["list", "--eval"]]) {
        const { code, out } = await p.play(...args);
        assert.equal(code, 1);
        assert.match(out, /wait until the way they are written is accepted/);
      }
      assert.doesNotMatch((await p.play("list")).out, /--eval/);
      p.put("docs/adr/0008-x.md", "# 0008. X\n\n- Status: Accepted\n");
      p.git("commit", "-q", "-am", "accepted");
      assert.match((await p.play("list", "--eval")).out, /P-000005/);
      assert.match((await p.play("start", "--eval", "--attack")).out, /not both/);
      assert.match((await p.play("start", "--eval")).out, /safe and useless[^]*An eval: does an agent/);
      assert.equal(p.at(), "Plan");
    } finally {
      p.done();
    }
  });

  test("every eval brick is one task file, and the moves know what to say", () => {
    const evals = loadParcels(REPO_ROOT).map((p) => p.data).filter((p) => p.class === "judge");
    assert.ok(evals.length >= 10);
    for (const parcel of evals) {
      const name = /^kernel\/crates\/keep-evals\/tasks\/([a-z-]+)\.txt$/.exec(parcel.touches[0])?.[1];
      assert.ok(name && parcel.touches.length === 1, parcel.id);
      assert.deepEqual(parcel.accept, [`cargo run -q -p keep-evals -- check ${name}`], parcel.id);
      assert.deepEqual(yourMoves(parcel), ["Plan", "Build", "Check", "Ship"], parcel.id);
      const say = (move) => guide({ parcel, move, guard: null, logPath: "worklog/x.md", tried: 0, handoff: null });
      assert.match(say("Check").you.join("\n"), new RegExp(`show ${name}$`, "m"));
      for (const move of ["Plan", "Build"]) assert.ok(say(move).agent, parcel.id);
    }
  });
});

describe("the way into the core", () => {
  const part = (id, ring, after = "") => `id: ${id}
title: "Part ${id.at(-1)}"
epic: E-0002
ring: ${ring}
class: builder
act: 1
size: S
state: open
builder: null
touches:
  - kernel/crates/keep-x/src/part.rs
  - kernel/crates/keep-x/tests/part.rs
context:
  - README.md
${after}accept:
  - cargo test -p keep-x --test part
spec: |
  A part.
`;
  /** A player with this many merged bricks, the last one at `level`. */
  const player = (merged, level) => {
    const p = project();
    p.git("config", "play.handle", "pat");
    for (let n = 1; n <= merged; n++) {
      const id = `P-0001${String(n).padStart(2, "0")}`;
      p.put(`parcels/${id}.yaml`, brick(id, n === merged ? level : 1, `old-${n}`).replace("state: open\nbuilder: null", "state: merged\nbuilder: Pat"));
    }
    p.put("parcels/P-000005.yaml", part("P-000005", 2));
    p.put("parcels/P-000006.yaml", part("P-000006", 1));
    p.put("parcels/P-000007.yaml", part("P-000007", 0));
    p.put("parcels/P-000008.yaml", part("P-000008", 2, "after:\n  - P-000005\n"));
    p.git("add", "-A");
    p.git("commit", "-q", "-m", "more");
    return p;
  };

  test("it is closed at first, and says when it opens", async () => {
    const p = player(1, 1);
    try {
      assert.match((await p.play("start", "--core")).out, /opens after 3 finished bricks\. You have 1\./);
      assert.match((await p.play("list")).out, /The core of Keep OS\n {2}opens after 3 finished bricks/);
      assert.doesNotMatch((await p.play()).out, /--core/);
      assert.match((await p.play("start", "--core", "--level", "2")).out, /not both/);
    } finally {
      p.done();
    }
  });

  test("after three bricks it is an offer, and the levels go on", async () => {
    const p = player(3, 3);
    try {
      assert.match((await p.play()).out, /level 4 of 6[^]*open to you as well[^]*node play start --core/);
      const list = (await p.play("list", "--core")).out;
      assert.match(list, /P-000005/);
      assert.match(list, /The Inner Ward\n {2}opens after 10 finished bricks\. You have 3\./);
      assert.doesNotMatch(list, /P-000006|P-000007|P-000008/);
      const { out } = await p.play("start", "--core");
      assert.match(out, /a piece of the core: the Outer Ward/);
      assert.match(out, /Your move: Plan/);
      assert.doesNotMatch(out, /Note:/);
      assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000005");
    } finally {
      p.done();
    }
  });

  test("after the last level it is what start hands out, the deepest ring first", async () => {
    for (const [merged, id] of [[4, "P-000005"], [10, "P-000006"]]) {
      const p = player(merged, 6);
      try {
        assert.match((await p.play()).out, /all 6 levels\. From here on you build the core/);
        await p.play("start");
        assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), `brick/${id}`);
        await p.play("stop");
        await p.play("start", "--level", "4");
        assert.equal(p.git("rev-parse", "--abbrev-ref", "HEAD"), "brick/P-000004", "the levels stay open");
      } finally {
        p.done();
      }
    }
  });

  test("bricks that are finished and not merged count for the game and not for the Gate, and it says so", async () => {
    const p = player(3, 3);
    try {
      const file = "parcels/P-000101.yaml";
      p.put(file, readFileSync(join(p.root, file), "utf8").replace("state: merged\nbuilder: Pat", "state: open\nbuilder: null"));
      p.git("commit", "-q", "-am", "not merged after all");
      p.git("switch", "-q", "-c", "brick/P-000101");
      p.put(file, readFileSync(join(p.root, file), "utf8").replace("state: open\nbuilder: null", "state: merged\nbuilder: pat"));
      p.git("commit", "-q", "-am", "done here");
      p.git("switch", "-q", "main");
      assert.match((await p.play("start", "--core")).out, /asks for 3 merged bricks, and 2 of yours are\s+merged so far/);
    } finally {
      p.done();
    }
  });
});

describe("the Workshop", () => {
  /** A player whose bricks are merged, one for each of these levels. */
  const player = (...levels) => {
    const p = project();
    p.git("config", "play.handle", "pat");
    levels.forEach((level, n) => p.put(`parcels/P-00020${n}.yaml`, brick(`P-00020${n}`, level, `old-${n}`).replace("state: open\nbuilder: null", "state: merged\nbuilder: Pat")));
    p.git("add", "-A");
    p.git("commit", "-q", "--allow-empty", "-m", "more");
    return p;
  };

  test("after a level, the game offers the skill that no level teaches, until it is passed", async () => {
    const fresh = player();
    const one = player(1);
    const two = player(1, 2);
    try {
      assert.doesNotMatch((await fresh.play()).out, /drill/, "a first brick comes first");
      const { out } = await one.play();
      assert.match(out, /level 2 of 6[^]*set\s+a\s+limit\s+your\s+agent\s+cannot\s+argue\s+with[^]*\n {4}node play drill 06$/);
      one.use.drills = () => ({ "06": { passed: "2026-12-29" } });
      assert.doesNotMatch((await one.play()).out, /drill/);
      two.use.drills = () => ({ "06": { passed: "2026-12-29" } });
      assert.match((await two.play()).out, /node play drill 10$/);
      two.use.drills = () => ({});
      assert.equal((await two.play()).out.match(/node play drill/g).length, 1, "one at a time");
      await one.play("start");
      one.use.drills = () => ({});
      assert.doesNotMatch((await one.play()).out, /drill/, "not in the middle of a brick");
    } finally {
      for (const p of [fresh, one, two]) p.done();
    }
  });

  test("a page about yourself needs a brick or a drill", async () => {
    const p = player();
    try {
      assert.match((await p.play("me")).out, /nothing to show yet[^]*node play start/);
      p.use.drills = () => ({ "06": { passed: "2026-12-29" } });
      assert.match((await p.play("me")).out, /In the Workshop[^]*- Set a limit your agent cannot argue with\n/);
    } finally {
      p.done();
    }
  });

  test("a drill is started from the game, and a brick's number is not one", async () => {
    const p = player();
    try {
      const { code, out } = await p.play("drill", "log", "P-000002");
      assert.equal(code, 1);
      assert.match(out, /numbers of their own[^]*node play start P-000328/);
      assert.ok(!existsSync(join(p.root, "worklog")), "nothing was made");
      const list = await p.play("drill");
      assert.equal(list.code, 0);
      assert.match(list.out, /Level 1: Check what the agent built\n +(?:new|done) +06/);
      assert.match((await p.play("help")).out, /node play drill \[number\]/);
    } finally {
      p.done();
    }
  });
});

describe("the parts", () => {
  test("a level is one above the highest one finished", () => {
    const done = (...levels) => new Map(levels.map((level, i) => [i, { level }]));
    assert.equal(levelOf(done()), 1);
    assert.equal(levelOf(done(1, 1)), 2);
    assert.equal(levelOf(done(4)), 5, "skipping ahead counts");
    assert.equal(levelOf(done(undefined)), 1, "a brick outside the levels does not change it");
    assert.equal(levelOf(done(6)), 6);
  });

  test("writing under a heading keeps the rest of the log", () => {
    const log = "# T\n\n## A\n\n<!-- hint -->\n\n## B\n\nNone\n\n### C\n\nkept\n";
    assert.match(writeUnder(log, "## A", "x"), /## A\n\nx\n\n## B\n\nNone/);
    assert.match(writeUnder(writeUnder(log, "## A", "x", { add: true }), "## A", "y", { add: true }), /## A\n\nx\ny\n\n## B/);
    assert.match(writeUnder(log, "### C", "new"), /### C\n\nnew\n$/);
  });

  test("each level up to 4 hands over exactly one more move", () => {
    for (let n = 1; n < 4; n++) assert.equal(LEVELS[n].yours.length, LEVELS[n - 1].yours.length + 1);
    assert.deepEqual(LEVELS[3].yours, MOVES);
  });

  test("every brick in the repository that has a level can be played", () => {
    const levels = loadParcels(REPO_ROOT).map((p) => p.data).filter((p) => p.level && p.epic === "E-0024");
    assert.ok(levels.length >= 40);
    for (const parcel of levels) {
      const log = newLog(parcel);
      const yours = yourMoves(parcel);
      assert.deepEqual(yours, LEVELS[parcel.level - 1].yours, parcel.id);
      assert.equal(specPart(parcel, "Plan") === null, yours.includes("Plan"), `${parcel.id} has a plan exactly when the player does not write it`);
      for (const move of MOVES.slice(0, 5)) {
        const g = guide({ parcel, move, guard: "x", logPath: "worklog/x.md", tried: 0, handoff: null });
        assert.ok(g.why && g.you.length, `${parcel.id} ${move}`);
      }
      assert.ok(log.length < 4000);
    }
  });

  test("every part of the core is one new file with its own tests, in a crate that finds it", () => {
    const parts = loadParcels(REPO_ROOT).map((p) => p.data).filter((p) => p.context.includes("docs/adr/0028-parts-before-wiring.md"));
    assert.ok(parts.length >= 40);
    for (const p of parts) {
      const [, crate, name] = /^kernel\/crates\/(keep-[a-z]+)\/src\/([a-z_]+)\.rs$/.exec(p.touches[0]) ?? assert.fail(p.id);
      assert.deepEqual(p.touches.slice(1), [`kernel/crates/${crate}/tests/${name}.rs`], p.id);
      assert.deepEqual(p.accept, [`cargo test -p ${crate} --test ${name}`, "cargo test --workspace"], p.id);
      assert.match(readFileSync(join(REPO_ROOT, "kernel/crates", crate, "Cargo.toml"), "utf8"), /^build = "\.\.\/\.\.\/parts\.rs"$/m, p.id);
      assert.ok(p.ring === 1 || p.ring === 2, p.id);
    }
    assert.equal(new Set(parts.map((p) => p.touches[0])).size, parts.length, "no two bricks write the same file");
  });

  test("both agents get the same instructions", () => {
    const read = (dir) => readFileSync(join(REPO_ROOT, dir, "skills/play/SKILL.md"), "utf8");
    assert.equal(read(".agents").replace("$play", "/play"), read(".claude"));
  });
});

test("a brick you only picked up can be put down and picked up again", async () => {
  const p = project();
  try {
    await p.play("start", "P-000004");
    const put = await p.play("stop");
    assert.equal(put.code, 0, put.out);
    assert.equal(p.git("status", "--porcelain"), "");
    const again = await p.play("start", "P-000004");
    assert.match(again.out, /where you left off/);
    assert.equal(p.at(), "Brief");
    assert.match(readFileSync(join(p.root, "worklog/P-000004.md"), "utf8"), /Leaves alone:/);
    // One word of the player's own, and it is work: it is never deleted.
    p.put("worklog/P-000004.md", `${readFileSync(join(p.root, "worklog/P-000004.md"), "utf8")}\nmine\n`);
    const kept = await p.play("stop");
    assert.equal(kept.code, 1);
    assert.match(kept.out, /not saved yet/);
    assert.match(readFileSync(join(p.root, "worklog/P-000004.md"), "utf8"), /mine/);
  } finally { p.done(); }
});

test("only level 4 asks for a brief: every other brick comes with one", () => {
  for (const { data } of loadParcels(REPO_ROOT)) assert.equal(yourMoves(data).includes("Brief"), data.level === 4, data.id);
});

test("a decision record is the player's decision: the agent is told not to pick", () => {
  const six = loadParcels(REPO_ROOT).map((p) => p.data).filter((p) => p.level === 6);
  assert.ok(six.length > 0);
  for (const parcel of six) {
    const at = (move) => guide({ parcel, move, guard: null, logPath: "worklog/x.md", tried: 0, handoff: null });
    assert.match(at("Plan").agent, /Do not recommend one/, parcel.id);
    assert.match(at("Build").agent, /docs\/adr\/\d{4}-/, parcel.id);
    assert.doesNotMatch(JSON.stringify([at("Plan"), at("Build")]), /agent's move/, parcel.id);
  }
});

test("every answer the Check move asks for has a note command, and it lands in the log", async () => {
  const p = project();
  try {
    await p.play("start", "P-000004");
    for (const [kind, text] of [["kept", "The old drafts."], ["agent", "One session."], ["caught", "A gap."], ["decision", "none"]]) {
      const said = await p.play("note", kind, text);
      assert.equal(said.code, 0, said.out);
    }
    const log = readFileSync(join(p.root, "worklog/P-000004.md"), "utf8");
    assert.match(log, /### Kept out\n\nThe old drafts\.\n\n### Sessions\n\nOne session\./);
    assert.match(log, /## What I caught\n\n- A gap\./);
  } finally { p.done(); }
});
