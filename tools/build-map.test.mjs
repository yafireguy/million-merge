import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  ringOfCell, ringCellCount, sweepOrder, blockIndexOfCell, ringOfBlock, run, main, MapError, stateFromPrs,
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
