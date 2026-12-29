import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  ringOfCell, ringCellCount, sweepOrder, blockIndexOfCell, ringOfBlock, run, main, MapError, stateFromPrs,
  buildPlayers, gitMerge, ringProgress, LADDER, buildSponsors,
} from "./build-map.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "build-map.mjs");
const noGit = () => ({ mergedAt: null, pr: null });

function scratch(fixture = "basic") {
  const dir = mkdtempSync(join(tmpdir(), "map-test-"));
  cpSync(join(HERE, "fixtures", fixture), dir, { recursive: true });
  return dir;
}
const cli = (dir, ...args) => spawnSync("node", [CLI, "--root", dir, ...args], { encoding: "utf8" });
const ledgerOf = (dir) => JSON.parse(readFileSync(join(dir, "map", "allocations.json"), "utf8"));
const ledgerText = (dir) => readFileSync(join(dir, "map", "allocations.json"), "utf8");

test("ring maths: edges and cell counts", () => {
  assert.equal(ringOfCell(450, 450), 0);
  assert.equal(ringOfCell(549, 549), 0);
  assert.equal(ringOfCell(449, 500), 1);
  assert.equal(ringOfCell(550, 500), 1);
  assert.equal(ringOfCell(350, 500), 1);
  assert.equal(ringOfCell(349, 500), 2);
  assert.equal(ringOfCell(200, 200), 2);
  assert.equal(ringOfCell(199, 500), 3);
  assert.equal(ringOfCell(0, 0), 3);
  assert.equal(ringOfCell(999, 999), 3);
  const counts = [0, 0, 0, 0];
  for (let y = 0; y < 1000; y++) for (let x = 0; x < 1000; x++) counts[ringOfCell(x, y)]++;
  assert.deepEqual(counts, [10000, 80000, 270000, 640000]);
  assert.deepEqual([0, 1, 2, 3].map(ringCellCount), counts);
});

test("sweep order covers each ring once, starts at the top-centre", () => {
  const sizes = [100, 800, 2700, 6400];
  for (let r = 0; r < 4; r++) {
    const order = sweepOrder(r);
    assert.equal(order.length, sizes[r]);
    assert.equal(new Set(order).size, sizes[r]);
    assert.ok(order.every((b) => ringOfBlock(b) === r));
  }
  const first = sweepOrder(3)[0];
  assert.equal(first % 100, 50); // block column just right of the top-centre
  assert.ok(Math.floor(first / 100) >= 19); // the keep end of the strip comes first
});

test("allocation is deterministic", () => {
  const a = scratch(), b = scratch();
  assert.equal(cli(a, "--allocate", "--out", join(a, "m.json")).status, 0);
  assert.equal(cli(b, "--allocate", "--out", join(b, "m.json")).status, 0);
  assert.equal(ledgerText(a), ledgerText(b));
  rmSync(a, { recursive: true }); rmSync(b, { recursive: true });
});

test("allocation is append-only when an epic grows and new epic and parcel arrive", () => {
  const dir = scratch();
  const out = join(dir, "m.json");
  assert.equal(cli(dir, "--allocate", "--out", out).status, 0);
  const before = ledgerText(dir);
  const beforeObj = ledgerOf(dir);

  // Grow E-0001 from 120 to 450 planned, add a new epic and a new parcel.
  const e1 = join(dir, "epics", "E-0001-supervisor-loop-and-syscall-table.yaml");
  writeFileSync(e1, readFileSync(e1, "utf8").replace(/^planned: \d+/m, "planned: 450"));
  writeFileSync(join(dir, "epics", "E-0002-new.yaml"),
    `id: E-0002\ntitle: New\nring: 1\nsubsystem: security\nplanned: 150\nsummary: x\n`);
  writeFileSync(join(dir, "parcels", "P-000004.yaml"),
    `id: P-000004\ntitle: New\nepic: E-0001\nring: 0\nstate: open\n`);
  assert.equal(cli(dir, "--allocate", "--out", out).status, 0);

  const after = ledgerOf(dir);
  for (const [id, blocks] of Object.entries(beforeObj.epics)) assert.deepEqual(after.epics[id].slice(0, blocks.length), blocks);
  for (const [id, cell] of Object.entries(beforeObj.parcels)) assert.deepEqual(after.parcels[id], cell);
  assert.equal(after.epics["E-0001"].length, 5);
  assert.equal(after.epics["E-0002"].length, 2);
  assert.ok(after.parcels["P-000004"]);
  // Existing lines are byte-identical in the new file (for entries whose value did not grow).
  const line = (t, key) => t.split("\n").find((l) => l.includes(`"${key}":`));
  assert.equal(line(ledgerText(dir), "P-000001"), line(before, "P-000001"));
  assert.equal(line(ledgerText(dir), "E-0004"), line(before, "E-0004"));
  rmSync(dir, { recursive: true });
});

test("--check detects a stale ledger and passes when current", () => {
  const dir = scratch();
  assert.equal(cli(dir, "--check").status, 1); // no ledger yet
  assert.equal(cli(dir, "--allocate", "--out", join(dir, "m.json")).status, 0);
  assert.equal(cli(dir, "--check").status, 0);
  writeFileSync(join(dir, "parcels", "P-000009.yaml"), `id: P-000009\ntitle: x\nepic: E-0004\nring: 1\nstate: open\n`);
  assert.equal(cli(dir, "--check").status, 1);
  rmSync(dir, { recursive: true });
});

test("without --allocate, missing allocations are an error that says what to run", () => {
  const dir = scratch();
  const r = cli(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--allocate/);
  rmSync(dir, { recursive: true });
});

test("PR titles map to claimed and review; counts are right", () => {
  const dir = scratch();
  assert.equal(cli(dir, "--allocate", "--prs", join(dir, "prs.json"), "--out", join(dir, "m.json")).status, 0);
  const map = JSON.parse(readFileSync(join(dir, "m.json"), "utf8"));
  const by = Object.fromEntries(map.bricks.map((b) => [b.id, b]));
  assert.equal(by["P-000001"].state, "claimed");
  assert.equal(by["P-000001"].claimant, "octocat");
  assert.equal(by["P-000002"].state, "review");
  assert.equal(by["P-000002"].pr, 2);
  assert.equal(by["P-000003"].state, "open");
  assert.deepEqual(map.counts, { merged: 0, review: 1, claimed: 1, open: 1, planned: 320 });
  assert.equal(map.rings[0].planned, 120);
  assert.equal(map.rings[1].planned, 200);
  assert.equal(map.bricks.length, 3);
  rmSync(dir, { recursive: true });
});

test("a ready PR beats a draft PR for the same parcel", () => {
  const m = stateFromPrs([
    { number: 5, title: "P-000001: a", draft: true },
    { number: 6, title: "P-000001: a again", draft: false },
  ]);
  assert.equal(m.get("P-000001").pr.number, 6);
});

test("demo fixture: merged, claimed, review and recent", () => {
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });
  assert.ok(map.counts.merged > 0 && map.counts.claimed > 0 && map.counts.review > 0 && map.counts.open > 0);
  assert.equal(map.recent.length, 20);
  const times = map.recent.map((b) => b.mergedAt);
  assert.deepEqual([...times].sort().reverse(), times);
  assert.equal(map.boot.length, 4);
  rmSync(dir, { recursive: true });
});

test("a merged brick with a work log says so, and no other brick does", () => {
  const dir = scratch("demo");
  const first = run({ root: dir, allocate: true, git: noGit }).map.bricks;
  assert.ok(first.every((b) => !("log" in b)));
  const merged = first.find((b) => b.state === "merged");
  const open = first.find((b) => b.state === "open");
  mkdirSync(join(dir, "worklog"), { recursive: true });
  for (const b of [merged, open]) writeFileSync(join(dir, "worklog", `${b.id}.md`), "# log\n");
  const again = run({ root: dir, allocate: true, git: noGit }).map.bricks;
  assert.deepEqual(again.filter((b) => b.log).map((b) => b.id), [merged.id]);
  rmSync(dir, { recursive: true });
});

test("ring progress follows the Gate's thresholds", () => {
  assert.deepEqual(LADDER.map((s) => [s.ring, s.need]), [[3, 0], [2, 3], [1, 10]]);
  assert.deepEqual(ringProgress(0), { unlocked: 3, next: { ring: 2, name: "Outer Ward", need: 3, remaining: 3 } });
  assert.equal(ringProgress(2).next.remaining, 1);
  assert.deepEqual(ringProgress(3), { unlocked: 2, next: { ring: 1, name: "Inner Ward", need: 10, remaining: 7 } });
  assert.equal(ringProgress(9).unlocked, 2);
  // Ring 0 is for maintainers, so nobody is ever shown as "on the way" to it.
  assert.deepEqual(ringProgress(10), { unlocked: 1, next: null });
  assert.deepEqual(ringProgress(5000), { unlocked: 1, next: null });
});

test("players: only merged work counts, handles ignore case, ties share a rank", () => {
  const brick = (builder, extra = {}) => ({ state: "merged", builder, class: "builder", ring: 3, act: 3, mergedAt: "2026-01-01T00:00:00Z", ...extra });
  const players = buildPlayers([
    brick("Ada", { mergedAt: "2026-01-05T00:00:00Z", class: "warden", act: 9 }),
    brick("ada", { mergedAt: "2026-01-02T00:00:00Z", ring: 2 }),
    brick("ada", { mergedAt: "2026-01-09T00:00:00Z", class: "warden", act: 9 }),
    brick("zed", { mergedAt: "2026-01-03T00:00:00Z" }),
    brick("bob", { mergedAt: "2026-01-04T00:00:00Z" }),
    brick("root", { class: "architect", act: null }),
    { state: "review", builder: null, claimant: "eve", class: "builder", ring: 3, act: 1 },
    { state: "open", builder: null },
    { state: "merged", builder: null },
  ], ["ROOT"]);

  assert.deepEqual(players.map((p) => [p.handle, p.merged, p.rank]), [["Ada", 3, 1], ["root", 1, 2], ["zed", 1, 2], ["bob", 1, 2]]);
  const ada = players[0];
  assert.deepEqual(ada.classes, { builder: 1, warden: 2, judge: 0, scribe: 0, architect: 0 });
  assert.deepEqual(ada.rings, [0, 0, 1, 2]);
  assert.deepEqual(ada.acts, [3, 9]);
  assert.equal(ada.firstAt, "2026-01-02T00:00:00Z");
  assert.equal(ada.lastAt, "2026-01-09T00:00:00Z");
  assert.equal(ada.unlocked, 2);
  assert.equal(ada.next.remaining, 7);
  assert.deepEqual(players.map((p) => p.maintainer), [false, true, false, false]);
  assert.deepEqual(players[1].acts, []);
  assert.deepEqual(buildPlayers([]), []);
});

test("bricks in review carry a review count; other bricks and unfetched reviews do not", () => {
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });
  const inReview = map.bricks.filter((b) => b.state === "review");
  assert.ok(inReview.length > 5);
  assert.ok(inReview.every((b) => b.review && b.review.need === 2 && b.review.have <= 2));
  assert.ok(map.bricks.filter((b) => b.state !== "review").every((b) => b.review === null));
  // The fixture has every case: none, some, ready, blocked.
  const outer = inReview.filter((b) => !b.review.maintainerRequired);
  assert.ok(outer.some((b) => b.review.have === 0) && outer.some((b) => b.review.have === 1));
  assert.ok(outer.some((b) => b.review.ready && b.review.by.length === 2));
  assert.ok(inReview.some((b) => b.review.blocked && !b.review.ready));
  // Nobody is listed as a reviewer of their own brick, and "first-timer" has no merged parcel.
  assert.ok(inReview.every((b) => !b.review.by.includes(b.claimant) && !b.review.by.includes("first-timer")));
  // The inner rings wait for a maintainer however many players approve.
  assert.ok(inReview.filter((b) => b.review.maintainerRequired).every((b) => !b.review.ready));
  assert.deepEqual([...new Set(inReview.map((b) => `${b.ring}:${b.review.reviewerNeeds}`))].sort(), ["0:null", "1:10", "2:3", "3:1"].filter((k) => inReview.some((b) => String(b.ring) === k[0])));

  const prs = JSON.parse(readFileSync(join(dir, "prs.json"), "utf8")).map(({ reviews, ...pr }) => pr);
  writeFileSync(join(dir, "prs.json"), JSON.stringify(prs));
  const bare = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit }).map;
  assert.ok(bare.bricks.every((b) => b.review === null));
  assert.equal(bare.counts.review, map.counts.review);
  rmSync(dir, { recursive: true });
});

test("demo fixture: the leaderboard adds up to the merged count", () => {
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });
  assert.equal(map.players.reduce((n, p) => n + p.merged, 0), map.counts.merged);
  assert.deepEqual(map.players.map((p) => p.merged), [...map.players.map((p) => p.merged)].sort((a, b) => b - a));
  assert.equal(map.players[0].rank, 1);
  assert.ok(map.players.every((p) => p.handle && p.unlocked >= 1 && p.unlocked <= 3));
  assert.deepEqual(map.ladder, LADDER);
  rmSync(dir, { recursive: true });
});

test("a parcel never lands outside its epic's blocks or ring", () => {
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, git: noGit });
  const blocks = new Map(map.epics.map((e) => [e.id, new Set(e.blocks)]));
  const cells = new Set();
  for (const b of map.bricks) {
    assert.ok(blocks.get(b.epic).has(blockIndexOfCell(b.x, b.y)), `${b.id} outside epic blocks`);
    assert.equal(ringOfCell(b.x, b.y), b.ring);
    const k = b.y * 1000 + b.x;
    assert.ok(!cells.has(k), "cell reused");
    cells.add(k);
  }
  rmSync(dir, { recursive: true });
});

test("validation errors name the file", () => {
  const dir = scratch();
  const bad = (name, body, re) => {
    const f = join(dir, "parcels", name);
    writeFileSync(f, body);
    assert.throws(() => run({ root: dir, allocate: true, git: noGit }), (e) => e instanceof MapError && re.test(e.message));
    rmSync(f);
  };
  bad("P-000050.yaml", "id: P-000050\ntitle: x\nepic: E-9999\nstate: open\n", /P-000050\.yaml.*unknown epic/);
  bad("P-000051.yaml", "id: P-000051\ntitle: x\nepic: E-0001\nring: 2\nstate: open\n", /P-000051\.yaml.*ring 2 differs/);
  bad("P-000052.yaml", "id: P-000001\ntitle: x\nepic: E-0001\nring: 0\nstate: open\n", /P-000052\.yaml.*duplicate/);
  rmSync(dir, { recursive: true });
});

test("an epic that outgrows its ring is an error naming the epic file", () => {
  const dir = scratch();
  const f = join(dir, "epics", "E-0001-supervisor-loop-and-syscall-table.yaml");
  writeFileSync(f, readFileSync(f, "utf8").replace(/^planned: \d+/m, "planned: 20000"));
  assert.throws(() => run({ root: dir, allocate: true, git: noGit }), /E-0001-supervisor.*out of blocks/);
  rmSync(dir, { recursive: true });
});

test("a full epic cannot hand out another cell", () => {
  const dir = scratch();
  const f = join(dir, "epics", "E-0004-hook-bus.yaml");
  writeFileSync(f, readFileSync(f, "utf8").replace(/^planned: \d+/m, "planned: 1"));
  mkdirSync(join(dir, "parcels"), { recursive: true });
  for (let i = 0; i < 101; i++) {
    const id = `P-${String(100 + i).padStart(6, "0")}`;
    writeFileSync(join(dir, "parcels", `${id}.yaml`), `id: ${id}\ntitle: x\nepic: E-0004\nring: 1\nstate: open\n`);
  }
  assert.throws(() => run({ root: dir, allocate: true, git: noGit }), /no free cell/);
  rmSync(dir, { recursive: true });
});

test("the main entry point returns exit codes", () => {
  const dir = scratch();
  const origErr = console.error, origLog = console.log;
  console.error = console.log = () => {};
  try {
    assert.equal(main(["--root", dir, "--bogus"]), 1);
    assert.equal(main(["--root", dir, "--allocate", "--out", join(dir, "m.json")]), 0);
  } finally {
    console.error = origErr; console.log = origLog;
  }
  rmSync(dir, { recursive: true });
});

// ---- the page's pure helpers, exercised against the demo fixture

test("page helpers: bitmap, hit testing, formatting", async () => {
  const src = readFileSync(join(HERE, "..", "site", "assets", "map", "lib.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });
  const index = lib.buildIndex(map);
  const colors = {
    ground: [7, 9, 13], planned: [21, 26, 38], open: [58, 69, 99], claimed: [91, 140, 255], review: [245, 192, 68],
    subs: Object.fromEntries(lib.SUBSYSTEMS.map((s) => [s, [255, 107, 94]])),
  };
  const px = lib.buildBitmap(map, colors, index);
  assert.equal(px.length, 1000 * 1000);
  const merged = map.bricks.find((b) => b.state === "merged");
  assert.equal(px[merged.y * 1000 + merged.x], lib.pack([255, 107, 94]));
  assert.equal(px[0], lib.pack(colors.ground));
  const review = map.bricks.find((b) => b.state === "review");
  assert.equal(px[review.y * 1000 + review.x], lib.pack(colors.review));
  const dimmed = lib.buildBitmap(map, colors, index, "docs");
  assert.notEqual(dimmed[merged.y * 1000 + merged.x], px[merged.y * 1000 + merged.x]);

  assert.equal(lib.describeCell(map, index, merged.x, merged.y).kind, "brick");
  assert.equal(lib.describeCell(map, index, 0, 0).kind, "ground");
  assert.equal(lib.describeCell(map, index, -1, 5), null);
  const e = map.epics[0];
  const o = lib.blockOrigin(e.blocks[0]);
  const free = [...Array(100).keys()].map((i) => [o.x + (i % 10), o.y + Math.floor(i / 10)]).find(([x, y]) => !index.bricks.has(y * 1000 + x));
  if (free) assert.equal(lib.describeCell(map, index, free[0], free[1]).kind, "planned");
  assert.equal(lib.findBrick(index, merged.x + 1, merged.y, 2) !== null, true);

  assert.equal(lib.formatNumber(1000000), "1,000,000");
  assert.equal(lib.relativeTime("2026-11-20T10:00:00Z", Date.parse("2026-11-20T13:00:00Z")), "3 hours ago");
  assert.equal(lib.relativeTime("2026-11-20T12:59:50Z", Date.parse("2026-11-20T13:00:00Z")), "Just now");
  assert.deepEqual(lib.parseColor("#ffb347"), [255, 179, 71]);
  assert.equal(lib.bootSummary(map.boot), "2 of 4 checks passing");
  assert.ok(lib.allocatedBounds(map).x1 > lib.allocatedBounds(map).x0);
  rmSync(dir, { recursive: true });
});

test("page helpers: players, handles and deep links", async () => {
  const src = readFileSync(join(HERE, "..", "site", "assets", "map", "lib.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });

  // Handles are the only user-controlled text that reaches a URL, so the check is strict.
  for (const ok of ["ada-l", "a", "A1", "x".repeat(39)]) assert.equal(lib.isHandle(ok), true, ok);
  for (const bad of ["", "-ada", "ada-", "a b", "a/b", "a.b", "<img>", "javascript:x", "x".repeat(40), null, 7]) assert.equal(lib.isHandle(bad), false, String(bad));
  assert.equal(lib.handleFromHash("#ada-l"), "ada-l");
  assert.equal(lib.handleFromHash("#/@Ada-L"), "Ada-L");
  assert.equal(lib.handleFromHash("#%40ada-l"), "ada-l");
  assert.equal(lib.handleFromHash(""), null);
  assert.equal(lib.handleFromHash("#../../etc"), null);
  assert.equal(lib.handleFromHash("#%E0%A4%A"), null);
  assert.equal(lib.avatarUrl("ada-l", 64), "https://github.com/ada-l.png?size=64");
  assert.equal(lib.avatarUrl("a/../b"), null);
  assert.equal(lib.playerUrl("ada-l", "../"), "../builders/#ada-l");
  assert.equal(lib.brickUrl("P-000042", "../"), "../map/#P-000042");
  assert.equal(lib.brickIdFromHash("#P-000042"), "P-000042");
  assert.equal(lib.brickIdFromHash("#map"), null);

  const top = map.players[0];
  const view = lib.playerView(map, top.handle.toUpperCase());
  assert.equal(view.player, top);
  assert.equal(view.handle, top.handle);
  assert.equal(view.merged.length, top.merged);
  assert.equal(view.total, map.players.length);
  assert.deepEqual(view.merged.map((b) => b.mergedAt), [...view.merged.map((b) => b.mergedAt)].sort().reverse());
  const claimant = map.bricks.find((b) => b.state === "claimed").claimant;
  assert.ok(lib.playerView(map, claimant).active.length >= 1);
  const nobody = lib.playerView(map, "nobody-here");
  assert.deepEqual([nobody.player, nobody.merged.length, nobody.active.length, nobody.handle], [null, 0, 0, "nobody-here"]);

  assert.equal(lib.filterPlayers(map.players, " @ADA ").length, 1);
  assert.equal(lib.filterPlayers(map.players, "").length, map.players.length);
  assert.equal(lib.nextRingText({ next: { name: "Outer Ward", remaining: 1 } }), "1 more merge to unlock the Outer Ward");
  assert.equal(lib.nextRingText({ next: { name: "Inner Ward", remaining: 4 } }), "4 more merges to unlock the Inner Ward");
  assert.match(lib.nextRingText({ next: null }), /unlocked/);
  assert.equal(lib.ringName(map, 3), "The Yard");
  rmSync(dir, { recursive: true });
});

test("page helpers: the review queue and whose review counts", async () => {
  const src = readFileSync(join(HERE, "..", "site", "assets", "map", "lib.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const dir = scratch("demo");
  const { map } = run({ root: dir, allocate: true, prs: join(dir, "prs.json"), git: noGit });

  // Every brick in review is in exactly one list, oldest pull request first.
  const q = lib.reviewQueue(map);
  assert.equal(q.needs.length + q.changes.length + q.ready.length, map.counts.review);
  assert.ok(q.needs.length && q.changes.length && q.ready.length);
  assert.ok(q.changes.every((b) => b.review.blocked) && q.ready.every((b) => b.review.ready && !b.review.blocked));
  assert.ok(q.needs.every((b) => !b.review.ready && !b.review.blocked));
  for (const list of Object.values(q)) assert.deepEqual(list.map((b) => b.pr), [...list.map((b) => b.pr)].sort((a, b) => a - b));
  assert.equal(lib.reviewGroup({ review: null }), "needs");

  const r = { ready: false, have: 1, need: 2, by: ["a"], maintainer: false, maintainerRequired: false, blocked: false, reviewerNeeds: 1 };
  assert.equal(lib.reviewText(r), "1 of 2 reviews");
  assert.equal(lib.reviewText({ ...r, blocked: true }), "Changes requested");
  assert.equal(lib.reviewText({ ...r, maintainer: true, have: 2, ready: true }), "Approved by a maintainer");
  assert.equal(lib.reviewText({ ...r, maintainerRequired: true }), "1 player review, waiting for a maintainer");
  assert.equal(lib.reviewText({ ...r, maintainerRequired: true, by: [] }), "Waiting for a maintainer");
  assert.equal(lib.reviewText(null), "");

  // The page's thresholds are the Gate's: the ring's own, and never fewer than one merge.
  assert.deepEqual([3, 2, 1, 0].map((ring) => lib.reviewerNeedFor(map, ring)), [1, 3, 10, null]);
  for (const b of map.bricks.filter((x) => x.review)) assert.equal(b.review.reviewerNeeds, lib.reviewerNeedFor(map, b.ring), b.id);

  assert.deepEqual(map.maintainers, []);
  const top = map.players[0];
  const me = lib.reviewerStanding(map, top.handle.toUpperCase());
  assert.deepEqual(me, { handle: top.handle, merged: top.merged, maintainer: false });
  assert.deepEqual(lib.reviewerStanding(map, "nobody-here"), { handle: "nobody-here", merged: 0, maintainer: false });
  assert.equal(lib.reviewerStanding(map, "not a handle"), null);
  assert.equal(lib.reviewerStanding({ ...map, maintainers: ["Staff-1"] }, "staff-1").maintainer, true);

  const yard = { claimant: "someone", ring: 3, review: { ...r, by: [] } };
  const keep = { claimant: "someone", ring: 0, review: { ...r, by: [], maintainerRequired: true, reviewerNeeds: null } };
  const ward = { claimant: "someone", ring: 1, review: { ...r, by: [], maintainerRequired: true, reviewerNeeds: 10 } };
  const fit = (b, s) => lib.reviewerFit(map, b, s);
  assert.equal(fit(yard, null), null);
  assert.deepEqual(fit(yard, { handle: "new", merged: 0, maintainer: false }), { counts: false, text: "Needs 1 merged parcel" });
  assert.deepEqual(fit(yard, { handle: "one", merged: 1, maintainer: false }), { counts: true, text: "Your review counts" });
  assert.deepEqual(fit(ward, { handle: "nine", merged: 9, maintainer: false }), { counts: false, text: "Needs 10 merged parcels" });
  assert.deepEqual(fit(keep, { handle: "many", merged: 500, maintainer: false }), { counts: false, text: "Maintainers only" });
  assert.deepEqual(fit(keep, { handle: "staff", merged: 0, maintainer: true }), { counts: true, text: "Your review counts" });
  assert.deepEqual(fit(yard, { handle: "SomeOne", merged: 50, maintainer: true }), { counts: false, text: "Your pull request" });
  assert.deepEqual(fit({ ...yard, review: { ...r, by: ["One"] } }, { handle: "one", merged: 1, maintainer: false }), { counts: false, text: "You reviewed this" });
  // Reviews that were not loaded fall back to the ring's threshold.
  assert.deepEqual(fit({ claimant: "someone", ring: 2, review: null }, { handle: "two", merged: 2, maintainer: false }), { counts: false, text: "Needs 3 merged parcels" });

  const say = (merged, maintainer = false) => lib.reviewerSummary(map, { handle: "ada-l", merged, maintainer });
  assert.match(say(0), /^@ada-l has 0 merged parcels\. Your review counts after your first merge/);
  assert.equal(say(1), "@ada-l has 1 merged parcel. Your review counts in the Yard.");
  assert.equal(say(3), "@ada-l has 3 merged parcels. Your review counts in the Yard and the Outer Ward.");
  assert.equal(say(12), "@ada-l has 12 merged parcels. Your review counts in the Yard, the Outer Ward and the Inner Ward.");
  assert.match(say(0, true), /maintainer\. Your review counts in every ring/);
  assert.equal(lib.reviewerSummary(map, null), "");
  rmSync(dir, { recursive: true });
});

// ---- sponsored blocks (ADR 0024). Every sponsor here is made up for the tests.

const PRICES = "open: false\ncurrency: USD\nper_brick:\n  3: 1\n  2: 5\n  1: 25\n  0: 100\nor_more: [0]\n";
const sponsorYaml = (id, name, url, blocks, extra = "") =>
  `id: ${id}\nname: ${JSON.stringify(name)}\nurl: ${url}\nsince: "2026-12-01"\nblocks: [${blocks.join(", ")}]\n${extra}`;

/**
 * The basic fixture plus a two-brick epic in the Yard (E-0030: one merged brick, one open), with
 * the ledger allocated and a price list. Returns the scratch dir and the block of the small epic.
 */
function sponsorScratch() {
  const dir = scratch();
  writeFileSync(join(dir, "epics", "E-0030-small.yaml"), "id: E-0030\ntitle: Small\nring: 3\nsubsystem: docs\nplanned: 2\nsummary: x\n");
  writeFileSync(join(dir, "parcels", "P-000101.yaml"), "id: P-000101\ntitle: One\nepic: E-0030\nring: 3\nstate: merged\nbuilder: ada-l\n");
  writeFileSync(join(dir, "parcels", "P-000102.yaml"), "id: P-000102\ntitle: Two\nepic: E-0030\nring: 3\nstate: open\n");
  assert.equal(cli(dir, "--allocate", "--out", join(dir, "m.json")).status, 0);
  mkdirSync(join(dir, "sponsors"));
  writeFileSync(join(dir, "sponsors", "prices.yaml"), PRICES);
  return { dir, small: ledgerOf(dir).epics["E-0030"][0], keep: ledgerOf(dir).epics["E-0001"] };
}

test("sponsors: without a ledger the map says closed, with no prices and no sponsors", () => {
  const dir = scratch();
  const { sponsors } = run({ root: dir, allocate: true, git: noGit }).map;
  assert.equal(sponsors.open, false);
  assert.equal(sponsors.currency, null);
  assert.deepEqual(sponsors.list, []);
  assert.deepEqual(sponsors.blocks, { total: 10000, reserved: 4, sponsored: 0, lit: 0 });
  assert.deepEqual(sponsors.rings.map((r) => [r.ring, r.perBrick, r.blocks, r.reserved]), [[0, null, 100, 2], [1, null, 800, 2], [2, null, 2700, 0], [3, null, 6400, 0]]);
  rmSync(dir, { recursive: true });
});

test("sponsors: prices come from the price list, and open is true only when it says so", () => {
  const { dir } = sponsorScratch();
  let { sponsors } = run({ root: dir, git: noGit }).map;
  assert.equal(sponsors.open, false);
  assert.equal(sponsors.currency, "USD");
  assert.equal(sponsors.bricksPerBlock, 100);
  assert.deepEqual(sponsors.rings.map((r) => [r.ring, r.name, r.perBrick, r.orMore]), [
    [0, "The Keep", 100, true], [1, "Inner Ward", 25, false], [2, "Outer Ward", 5, false], [3, "The Yard", 1, false],
  ]);
  // Closed, with no terms and no payment links: the map says so.
  assert.equal(sponsors.terms, null);
  assert.deepEqual(sponsors.rings.map((r) => r.pay), [null, null, null, null]);

  // Open needs written terms; a payment link is carried for the ring it belongs to.
  writeFileSync(join(dir, "sponsors", "prices.yaml"), PRICES.replace("open: false", "open: true").replace("3: 1", "3: 2"));
  assert.throws(() => run({ root: dir, git: noGit }), /open is true but there are no terms/);
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "sponsor-terms.md"), "# Sponsor terms\n\nMade up for a test.\n");
  writeFileSync(join(dir, "sponsors", "prices.yaml"), PRICES.replace("open: false", "open: true").replace("3: 1", "3: 2") +
    "terms: docs/sponsor-terms.md\npay:\n  3: https://buy.stripe.com/aEU5lN7Rz2XY3Vu000\n");
  sponsors = run({ root: dir, git: noGit }).map.sponsors;
  assert.equal(sponsors.open, true);
  assert.equal(sponsors.rings[3].perBrick, 2);
  assert.equal(sponsors.terms, "docs/sponsor-terms.md");
  assert.deepEqual(sponsors.rings.map((r) => r.pay), [null, null, null, "https://buy.stripe.com/aEU5lN7Rz2XY3Vu000"]);
  rmSync(dir, { recursive: true });
});

test("sponsors: a sponsored block is dim until every planned brick is merged, then lit", () => {
  const { dir, small, keep } = sponsorScratch();
  // E-0001 plans 120 bricks in two blocks: 100 in the first, 20 in the second.
  writeFileSync(join(dir, "sponsors", "S-0001.yaml"), sponsorYaml("S-0001", "Example Works", "https://example.org", [small, keep[1]], "note: Kept in the ledger, not on the map.\n"));
  writeFileSync(join(dir, "sponsors", "S-0002.yaml"), sponsorYaml("S-0002", "Second & Co", "https://second.example.com/keep", [keep[0]]));
  let { sponsors } = run({ root: dir, git: noGit }).map;
  assert.deepEqual(sponsors.list.map((s) => [s.id, s.name, s.url, s.since]), [
    ["S-0001", "Example Works", "https://example.org", "2026-12-01"],
    ["S-0002", "Second & Co", "https://second.example.com/keep", "2026-12-01"],
  ]);
  assert.ok(sponsors.list.every((s) => !("note" in s)));
  assert.deepEqual(sponsors.list[0].blocks, [
    { block: small, epic: "E-0030", ring: 3, bricks: 2, specified: 2, merged: 1, lit: false },
    { block: keep[1], epic: "E-0001", ring: 0, bricks: 20, specified: 0, merged: 0, lit: false },
  ]);
  // The first block of E-0001 holds the fixture's two open parcels of that epic, out of 100 planned.
  assert.deepEqual(sponsors.list[1].blocks, [{ block: keep[0], epic: "E-0001", ring: 0, bricks: 100, specified: 2, merged: 0, lit: false }]);
  assert.deepEqual(sponsors.blocks, { total: 10000, reserved: 5, sponsored: 3, lit: 0 });
  assert.deepEqual(sponsors.rings.map((r) => r.sponsored), [2, 0, 0, 1]);

  // Merge the last brick of the small block: its sponsor's name is now lit. Nothing else changes.
  const p = join(dir, "parcels", "P-000102.yaml");
  writeFileSync(p, readFileSync(p, "utf8").replace("state: open", "state: merged\nbuilder: ada-l"));
  sponsors = run({ root: dir, git: noGit }).map.sponsors;
  assert.deepEqual(sponsors.list[0].blocks.map((b) => [b.merged, b.lit]), [[2, true], [0, false]]);
  assert.equal(sponsors.blocks.lit, 1);
  rmSync(dir, { recursive: true });
});

test("sponsors: a block with nothing planned is never lit, and extra bricks count", () => {
  const epics = [{ id: "E-0001", planned: 3 }];
  const ledger = { epics: { "E-0001": [4950, 4850], "E-0099": [4750] } };
  const brick = (x, y, state) => ({ x, y, state });
  const s = (blocks) => buildSponsors({
    epics, ledger, sponsors: [{ id: "S-0001", name: "Example", url: "https://example.org", since: "2026-12-01", blocks }],
    bricks: [brick(500, 490, "merged"), brick(501, 490, "merged"), brick(502, 490, "merged"), brick(503, 490, "merged"), brick(500, 480, "merged")],
  }).list[0].blocks;
  // Four bricks were written where three were planned: all four must be merged, and they are.
  assert.deepEqual(s([4950]), [{ block: 4950, epic: "E-0001", ring: 0, bricks: 4, specified: 4, merged: 4, lit: true }]);
  // The epic's second block has no planned bricks left, but one was written there.
  assert.deepEqual(s([4850])[0], { block: 4850, epic: "E-0001", ring: 0, bricks: 1, specified: 1, merged: 1, lit: true });
  // A block whose epic is no longer on disk has nothing planned and stays dim.
  assert.deepEqual(s([4750])[0], { block: 4750, epic: null, ring: 0, bricks: 0, specified: 0, merged: 0, lit: false });
});

test("sponsors: the position ledger and --check do not depend on the sponsor ledger", () => {
  const { dir, small } = sponsorScratch();
  const before = ledgerText(dir);
  writeFileSync(join(dir, "sponsors", "S-0001.yaml"), sponsorYaml("S-0001", "Example Works", "https://example.org", [small]));
  assert.equal(cli(dir, "--check").status, 0);
  assert.equal(cli(dir, "--allocate", "--out", join(dir, "m.json")).status, 0);
  assert.equal(ledgerText(dir), before);
  assert.equal(JSON.parse(readFileSync(join(dir, "m.json"), "utf8")).sponsors.list.length, 1);
  rmSync(dir, { recursive: true });
});

test("sponsors: a file that breaks the rules stops the build and never reaches the map", () => {
  const { dir, small } = sponsorScratch();
  const out = join(dir, "fresh.json");
  const bad = [
    sponsorYaml("S-0001", "<img src=x onerror=alert(1)>", "https://example.org", [small]),
    sponsorYaml("S-0001", "Example Works", "javascript:alert(1)", [small]),
    sponsorYaml("S-0001", "Example Works", "https://example.org", [0]), // a block no epic has reserved
  ];
  for (const text of bad) {
    writeFileSync(join(dir, "sponsors", "S-0001.yaml"), text);
    const r = cli(dir, "--out", out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the sponsor ledger has 1 problem\(s\); run `node tools\/validate-sponsors\.mjs`/);
    assert.match(r.stderr, /sponsors\/S-0001\.yaml: /);
    assert.equal(existsSync(out), false);
    assert.equal(cli(dir, "--check").status, 1);
  }
  rmSync(dir, { recursive: true });
});

test("page helpers: sponsored blocks, name plates, links and prices", async () => {
  const src = readFileSync(join(HERE, "..", "site", "assets", "map", "lib.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const { dir, small, keep } = sponsorScratch();
  writeFileSync(join(dir, "sponsors", "S-0001.yaml"), sponsorYaml("S-0001", "Example Works", "https://example.org", [small]));
  writeFileSync(join(dir, "sponsors", "S-0002.yaml"), sponsorYaml("S-0002", "Second & Co", "https://second.example.com/keep", keep));
  const p = join(dir, "parcels", "P-000102.yaml");
  writeFileSync(p, readFileSync(p, "utf8").replace("state: open", "state: merged\nbuilder: ada-l"));
  const { map } = run({ root: dir, git: noGit });
  const index = lib.buildIndex(map);

  // What is under a cell: a brick or a planned cell in a sponsored block names the sponsor.
  const brick = map.bricks.find((b) => b.id === "P-000101");
  const onBrick = lib.describeCell(map, index, brick.x, brick.y);
  assert.equal(onBrick.kind, "brick");
  assert.equal(onBrick.sponsored.sponsor.name, "Example Works");
  assert.equal(onBrick.sponsored.block.lit, true);
  const o = lib.blockOrigin(keep[1]);
  const planned = lib.describeCell(map, index, o.x + 9, o.y + 9);
  assert.equal(planned.kind, "planned");
  assert.equal(planned.sponsored.sponsor.id, "S-0002");
  assert.equal(planned.sponsored.block.block, keep[1]);
  const hooks = lib.blockOrigin(map.epics.find((e) => e.id === "E-0004").blocks[0]);
  assert.equal(lib.describeCell(map, index, hooks.x + 9, hooks.y + 9).sponsored, null); // planned, not sponsored
  assert.equal("sponsored" in lib.describeCell(map, index, 0, 0), false); // open ground
  // A map file from before sponsors existed still works.
  const old = { ...map, sponsors: undefined };
  assert.equal(lib.describeCell(old, lib.buildIndex(old), brick.x, brick.y).sponsored, null);
  assert.deepEqual(lib.sponsorPlates(old), []);

  // Name plates: neighbouring blocks of one sponsor in one state join into one rectangle.
  const plates = lib.sponsorPlates(map);
  const sm = lib.blockOrigin(small);
  assert.deepEqual(plates.find((pl) => pl.id === "S-0001"), { id: "S-0001", name: "Example Works", lit: true, x0: sm.x, y0: sm.y, x1: sm.x + 10, y1: sm.y + 10, blocks: 1 });
  const second = plates.filter((pl) => pl.id === "S-0002");
  assert.equal(second.length, 1); // 4950 and 4850 are stacked, so they share a plate
  assert.deepEqual([second[0].x1 - second[0].x0, second[0].y1 - second[0].y0, second[0].blocks, second[0].lit], [10, 20, 2, false]);
  const mixed = { sponsors: { list: [{ id: "S-0009", name: "Mixed", blocks: [{ block: 100, lit: true }, { block: 101, lit: false }, { block: 102, lit: false }, { block: 201, lit: false }, { block: 202, lit: false }, { block: 305, lit: false }] }] } };
  assert.deepEqual(lib.sponsorPlates(mixed).map((pl) => [pl.lit, pl.x0, pl.y0, pl.x1, pl.y1, pl.blocks]), [
    [true, 0, 10, 10, 20, 1],    // the lit block stands alone
    [false, 10, 10, 30, 30, 4],  // a two by two square of dim blocks
    [false, 50, 30, 60, 40, 1],  // a block that touches nothing
  ]);

  // Names on the wall are shortened, and never overlap; lit names win.
  assert.equal(lib.plateLabel("Example Works"), "Example Works");
  assert.equal(lib.plateLabel("A very long sponsor name that goes on and on"), "A very long sponsor nam…");
  assert.equal([...lib.plateLabel("x".repeat(200))].length, 24);
  assert.equal(lib.sponsorName("Exam‮ple\u0000 Works\n"), "Example Works");
  assert.equal(lib.sponsorName(null), "");
  assert.equal([...lib.sponsorName("y".repeat(500))].length, 60);
  const dim = { x: 100, y: 100, w: 80, h: 20, lit: false, area: 900 };
  const lit = { x: 150, y: 105, w: 80, h: 20, lit: true, area: 100 };
  const far = { x: 400, y: 100, w: 80, h: 20, lit: false, area: 100 };
  assert.deepEqual(lib.placeLabels([dim, lit, far]), [lit, far]);
  assert.deepEqual(lib.placeLabels([dim, far]), [dim, far]);
  assert.deepEqual(lib.placeLabels([]), []);

  // Links: only a plain https link is ever turned into a link.
  for (const ok of ["https://example.org", "https://second.example.com/keep?x=1#a"]) assert.equal(lib.isSponsorUrl(ok), true, ok);
  for (const bad of ["http://example.org", "javascript:alert(1)", "//example.org", "https://", 'https://example.org/"x', "https://example.org/<b>", "https://a b.example", "https://u:p@example.org", `https://example.org/${"a".repeat(200)}`, " https://example.org", null, 7]) {
    assert.equal(lib.isSponsorUrl(bad), false, String(bad));
  }

  // Progress in words.
  assert.equal(lib.blockProgressText({ bricks: 100, merged: 12 }), "12 of 100 bricks merged");
  assert.equal(lib.blockProgressText({ bricks: 1, merged: 0 }), "0 of 1 brick merged");
  assert.equal(lib.blockProgressText({ bricks: 0, merged: 0 }), "No bricks planned yet");
  assert.equal(lib.blockLitText({ lit: true }), "Lit: every brick is merged");
  assert.equal(lib.blockLitText({ lit: false }), "Dim until every brick is merged");

  // A sponsor's date is a calendar day and reads the same in every time zone.
  assert.equal(lib.formatDay("2026-12-01"), "1 Dec 2026");
  assert.equal(lib.formatDay("2026-12-01T10:00:00Z"), "");
  assert.equal(lib.formatDay("2026-13-01"), "");
  assert.equal(lib.formatDay(null), "");

  // The sponsor page: prices come from the map data, outermost ring first.
  assert.equal(lib.formatMoney(2500, "USD"), "$2,500");
  assert.equal(lib.formatMoney(1, "EUR"), "€1");
  assert.equal(lib.formatMoney(NaN, "USD"), "");
  assert.equal(lib.formatMoney(5, "dollars"), "");
  const rows = lib.sponsorPriceRows(map);
  assert.deepEqual(rows.map((r) => [r.ring, r.name, r.perBrick, r.perBlock]), [
    [3, "The Yard", "$1", "$100"], [2, "Outer Ward", "$5", "$500"], [1, "Inner Ward", "$25", "$2,500"], [0, "The Keep", "From $100", "From $10,000"],
  ]);
  assert.deepEqual(rows.map((r) => [r.blocks, r.reserved, r.sponsored, r.free]), [[6400, 1, 1, 0], [2700, 0, 0, 0], [800, 2, 0, 2], [100, 2, 2, 0]]);
  // Where to pay: only when open, with published terms, a live Stripe link and a free block.
  assert.deepEqual(rows.map((r) => r.pay), [null, null, null, null]);
  const link = "https://buy.stripe.com/aEU5lN7Rz2XY3Vu000";
  const selling = (over = {}, ringOver = {}) => ({
    repo: map.repo,
    sponsors: { ...map.sponsors, open: true, terms: "docs/sponsor-terms.md", rings: map.sponsors.rings.map((r) => ({ ...r, pay: link, ...ringOver })), ...over },
  });
  // The Yard and the Keep have no free reserved block in this fixture; the Inner Ward has two.
  assert.deepEqual(lib.sponsorPriceRows(selling()).map((r) => r.pay), [null, null, link, null]);
  assert.deepEqual(lib.sponsorPriceRows(selling({ open: false })).map((r) => r.pay), [null, null, null, null]);
  assert.deepEqual(lib.sponsorPriceRows(selling({ terms: null })).map((r) => r.pay), [null, null, null, null]);
  assert.deepEqual(lib.sponsorPriceRows(selling({ terms: "https://example.org/terms" })).map((r) => r.pay), [null, null, null, null]);
  for (const bad of ["https://example.org/pay", "https://buy.stripe.com/test_aEU5lN7Rz2XY3Vu000", "javascript:alert(1)", `${link}?x=1`, null]) {
    assert.deepEqual(lib.sponsorPriceRows(selling({}, { pay: bad })).map((r) => r.pay), [null, null, null, null], String(bad));
  }
  assert.equal(lib.sponsorTermsUrl(selling()), "https://github.com/yafireguy/million-merge/blob/main/docs/sponsor-terms.md");
  assert.equal(lib.sponsorTermsUrl(map), null);
  assert.equal(lib.sponsorTermsUrl({ ...selling(), repo: "https://example.org/x" }), null);
  assert.deepEqual(lib.sponsorPriceRows(old), []);
  assert.deepEqual(lib.sponsorPriceRows({ sponsors: { ...map.sponsors, currency: null } }), []);
  assert.deepEqual(lib.sponsorTotals(map), { open: false, bricksPerBlock: 100, total: 10000, reserved: 5, sponsored: 3, lit: 1, sponsors: 2 });
  assert.deepEqual(lib.sponsorTotals(old), { open: false, bricksPerBlock: 100, total: 10000, reserved: 0, sponsored: 0, lit: 0, sponsors: 0 });
  assert.equal(lib.sponsorTotals({ sponsors: { open: "true" } }).open, false); // only the value true opens it
  assert.deepEqual(lib.sponsorRows(map), [
    { id: "S-0001", name: "Example Works", url: "https://example.org", since: "2026-12-01", blocks: 1, lit: 1, bricks: 2, merged: 2 },
    { id: "S-0002", name: "Second & Co", url: "https://second.example.com/keep", since: "2026-12-01", blocks: 2, lit: 0, bricks: 120, merged: 0 },
  ]);
  assert.equal(lib.sponsorRows({ sponsors: { list: [{ id: "S-0003", name: "No link", url: "http://example.org", blocks: [] }] } })[0].url, null);
  assert.equal(lib.sponsorInterestUrl(map.repo), "https://github.com/yafireguy/million-merge/issues/new?template=sponsor.yml");
  rmSync(dir, { recursive: true });
});

test("credit for reviews: on the brick, on the player, and never for the wrong work", () => {
  const dir = scratch("demo");
  const build = () => run({ root: dir, allocate: true, git: noGit }).map;
  const map = build();
  const rows = JSON.parse(readFileSync(join(dir, "map", "reviews.json"), "utf8")).reviews;
  const named = rows.filter((r) => r.by.length);
  assert.ok(named.length > 10);
  for (const r of named) assert.deepEqual(map.bricks.find((b) => b.id === r.id).reviewers, r.by);
  assert.ok(map.bricks.filter((b) => b.state !== "merged").every((b) => b.reviewers === undefined));
  for (const p of map.players) assert.equal(p.reviewed, rows.filter((r) => r.by.includes(p.handle)).length, p.handle);
  assert.ok(map.players.some((p) => p.reviewed > 0) && map.players.some((p) => p.reviewed === 0));
  // The rank is about building. Reviews stand next to it.
  assert.deepEqual(map.players.map((p) => p.merged), map.players.map((p) => p.merged).sort((a, b) => b - a));

  const write = (reviews) => writeFileSync(join(dir, "map", "reviews.json"), JSON.stringify({ version: 1, reviews }));
  const open = map.bricks.find((b) => b.state === "open");
  write([{ id: open.id, pr: 1, by: ["ada-l"] }]);
  assert.throws(build, (e) => e instanceof MapError && /not a merged parcel/.test(e.message));
  const own = map.bricks.find((b) => b.state === "merged");
  write([{ id: own.id, pr: 1, by: [own.builder.toUpperCase()] }]);
  assert.throws(build, /credit for reviewing their own/);
  writeFileSync(join(dir, "map", "reviews.json"), "[]");
  assert.throws(build, (e) => e instanceof MapError && /map\/reviews\.json needs/.test(e.message));
  rmSync(join(dir, "map", "reviews.json"));
  assert.ok(build().players.every((p) => p.reviewed === 0), "a copy without the file still builds");
  rmSync(dir, { recursive: true });
});

test("a merged brick keeps its date and its pull request when its file is edited later", () => {
  const dir = mkdtempSync(join(tmpdir(), "map-git-"));
  const git = (...args) => { const r = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
  const save = (text, subject) => { writeFileSync(join(dir, "p.yaml"), text); git("add", "-A"); git("commit", "-q", "-m", subject); };
  git("init", "-q", "-b", "main");
  save("state: open\nspec: |\n  state: merged is what comes later\n", "Add a brick (#3)");
  assert.deepEqual(gitMerge(dir, "p.yaml"), { mergedAt: null, pr: null });
  save("state: merged\nspec: |\n  state: merged is what comes later\n", "P-000001: Fixture (#45)");
  save("state: merged\nspec: |\n  Better words\n", "Reword the bricks (#99)");
  const found = gitMerge(dir, "p.yaml");
  assert.equal(found.pr, 45);
  assert.match(found.mergedAt, /^\d{4}-/);
  rmSync(dir, { recursive: true });
});

test("page helpers: the bricks somebody reviewed", async () => {
  const src = readFileSync(join(HERE, "..", "site", "assets", "map", "lib.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const map = {
    players: [{ handle: "Ann", merged: 1 }],
    bricks: [
      { id: "P-000001", state: "merged", builder: "bo", reviewers: ["ann", "cy"], mergedAt: "2026-01-01" },
      { id: "P-000002", state: "merged", builder: "bo", reviewers: ["Ann"], mergedAt: "2026-01-03" },
      { id: "P-000003", state: "merged", builder: "ann", mergedAt: "2026-01-02" },
    ],
  };
  assert.deepEqual(lib.playerView(map, "ANN").reviewed.map((b) => b.id), ["P-000002", "P-000001"]);
  assert.deepEqual(lib.playerView(map, "cy").reviewed.map((b) => b.id), ["P-000001"], "also for somebody who has built nothing");
  assert.deepEqual(lib.playerView(map, "bo").reviewed, []);
});
