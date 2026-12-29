#!/usr/bin/env node
// The map builder: reads epics/, parcels/ and sponsors/, keeps the append-only position ledger
// (map/allocations.json) up to date, and writes site/data/map.json for the public page.
//
//   node tools/build-map.mjs [--root <dir>] [--allocate] [--check]
//                            [--prs <file.json>] [--boot <file.json>] [--out <file>]

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadEpics, loadParcels, RINGS, RING_THRESHOLDS, CLASSES, REPO_ROOT, isTeamBrick } from "./lib/repo.mjs";
import { CREDIT_FILE, readCredit, mergedCounts, reviewVerdict, reviewerNeed } from "./lib/reviews.mjs";
import { readSponsorLedger } from "./lib/sponsors.mjs";

export const GRID = 1000;
export const BLOCK = 10; // cells per block edge
export const BLOCKS = GRID / BLOCK; // blocks per grid edge
export const CELLS_PER_BLOCK = BLOCK * BLOCK;
export const GOAL = GRID * GRID;
export const REPO_URL = "https://github.com/yafireguy/million-merge";

export class MapError extends Error {}

// ---------------------------------------------------------------- geometry

/** Ring (0-3) of a cell, by Chebyshev distance from the centre line between cells 499 and 500. */
export function ringOfCell(x, y) {
  const m = Math.max(Math.abs(2 * x - (GRID - 1)), Math.abs(2 * y - (GRID - 1))); // odd, 1..999
  for (const r of RINGS) if (m < 2 * r.half) return r.ring;
  return RINGS[RINGS.length - 1].ring;
}

export const blockIndexOfCell = (x, y) => Math.floor(y / BLOCK) * BLOCKS + Math.floor(x / BLOCK);
export const blockOrigin = (index) => ({ x: (index % BLOCKS) * BLOCK, y: Math.floor(index / BLOCKS) * BLOCK });
export const ringOfBlock = (index) => {
  const o = blockOrigin(index);
  return ringOfCell(o.x, o.y);
};

export function ringCellCount(ring) {
  const half = RINGS[ring].half;
  const inner = ring === 0 ? 0 : (RINGS[ring - 1].half * 2) ** 2;
  return (half * 2) ** 2 - inner;
}

const sweepCache = new Map();
/**
 * Blocks of a ring in the order epics are laid out: start at the top-centre and walk clockwise
 * around the square. Each step is one strip of blocks running from the inner wall outwards, so an
 * epic becomes a compact district and early construction forms one wedge from the keep to the yard.
 */
export function sweepOrder(ring) {
  if (sweepCache.has(ring)) return sweepCache.get(ring);
  const R = BLOCKS / 2;
  const items = [];
  for (let index = 0; index < BLOCKS * BLOCKS; index++) {
    if (ringOfBlock(index) !== ring) continue;
    const dx = (index % BLOCKS) + 0.5 - R;
    const dy = Math.floor(index / BLOCKS) + 0.5 - R;
    let s; // position along the perimeter walk, 0 to 8R
    if (Math.abs(dy) >= Math.abs(dx)) {
      if (dy < 0) s = dx > 0 ? dx : 8 * R + dx; // top side
      else s = 4 * R - dx; // bottom side
    } else {
      s = dx > 0 ? 2 * R + dy : 6 * R - dy; // right side, left side
    }
    items.push({ index, s, depth: Math.max(Math.abs(dx), Math.abs(dy)) });
  }
  items.sort((a, b) => a.s - b.s || a.depth - b.depth || a.index - b.index);
  const order = items.map((i) => i.index);
  sweepCache.set(ring, order);
  return order;
}

// ---------------------------------------------------------------- inputs

const rel = (root, file) => relative(root, file) || file;

/** Validate and normalise epics and parcels. Throws MapError naming the offending file. */
export function normalise(root, epicFiles, parcelFiles) {
  const epics = [];
  const epicById = new Map();
  for (const f of epicFiles) {
    const d = f.data ?? {};
    const where = rel(root, f.file);
    if (typeof d.id !== "string" || !/^E-\d{4}$/.test(d.id)) throw new MapError(`${where}: epic id must look like E-0001`);
    if (epicById.has(d.id)) throw new MapError(`${where}: duplicate epic id ${d.id} (also in ${epicById.get(d.id).where})`);
    if (!Number.isInteger(d.ring) || d.ring < 0 || d.ring >= RINGS.length) throw new MapError(`${where}: ring must be 0-3`);
    if (typeof d.planned !== "number" || !(d.planned >= 0)) throw new MapError(`${where}: planned must be a number`);
    const e = {
      id: d.id,
      title: String(d.title ?? d.id),
      ring: d.ring,
      subsystem: String(d.subsystem ?? ""),
      summary: String(d.summary ?? ""),
      planned: d.planned,
      where,
    };
    epics.push(e);
    epicById.set(e.id, e);
  }
  epics.sort((a, b) => (a.id < b.id ? -1 : 1));

  const parcels = [];
  const seen = new Map();
  for (const f of parcelFiles) {
    const d = f.data ?? {};
    const where = rel(root, f.file);
    if (typeof d.id !== "string" || !/^P-\d{6}$/.test(d.id)) throw new MapError(`${where}: parcel id must look like P-000001`);
    if (seen.has(d.id)) throw new MapError(`${where}: duplicate parcel id ${d.id} (also in ${seen.get(d.id)})`);
    seen.set(d.id, where);
    const epic = epicById.get(d.epic);
    if (!epic) throw new MapError(`${where}: unknown epic ${JSON.stringify(d.epic)}`);
    if (d.ring !== undefined && d.ring !== epic.ring) {
      throw new MapError(`${where}: ring ${d.ring} differs from ring ${epic.ring} of epic ${epic.id}`);
    }
    const state = d.state ?? "open";
    if (state !== "open" && state !== "merged") throw new MapError(`${where}: state must be open or merged`);
    parcels.push({
      id: d.id,
      title: String(d.title ?? d.id),
      epic: epic.id,
      ring: epic.ring,
      cls: d.class ?? null,
      act: d.act ?? null,
      level: d.level ?? null,
      size: d.size ?? null,
      state,
      builder: d.builder ?? null,
      mergedAtField: d.mergedAt ?? null,
      file: f.file,
      where,
    });
  }
  parcels.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { epics, parcels };
}

// ---------------------------------------------------------------- allocation ledger

export function emptyLedger() {
  return { version: 1, epics: {}, parcels: {} };
}

export function readLedger(root) {
  const file = join(root, "map", "allocations.json");
  if (!existsSync(file)) return { ledger: emptyLedger(), text: null, file };
  const text = readFileSync(file, "utf8");
  let ledger;
  try {
    ledger = JSON.parse(text);
  } catch (err) {
    throw new MapError(`${rel(root, file)}: not valid JSON (${err.message})`);
  }
  if (ledger.version !== 1 || typeof ledger.epics !== "object" || typeof ledger.parcels !== "object") {
    throw new MapError(`${rel(root, file)}: expected { version: 1, epics: {}, parcels: {} }`);
  }
  return { ledger, text, file };
}

/** Stable text form: sorted keys, one line per epic and per parcel. */
export function serializeLedger(ledger) {
  const section = (obj) => {
    const keys = Object.keys(obj).sort();
    if (!keys.length) return "{}";
    return "{\n" + keys.map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(obj[k]).replace(/,/g, ", ")}`).join(",\n") + "\n  }";
  };
  return `{\n  "version": 1,\n  "epics": ${section(ledger.epics)},\n  "parcels": ${section(ledger.parcels)}\n}\n`;
}

/**
 * Fill in missing allocations. Never moves or removes an existing one.
 * @returns {{ledger: object, missing: string[]}} missing is non-empty only when allocate is false
 */
export function allocate({ epics, parcels }, existing, { allocate: doAllocate = true } = {}) {
  const ledger = {
    version: 1,
    epics: Object.fromEntries(Object.entries(existing.epics).map(([k, v]) => [k, [...v]])),
    parcels: Object.fromEntries(Object.entries(existing.parcels).map(([k, v]) => [k, [...v]])),
  };
  const missing = [];
  const epicById = new Map(epics.map((e) => [e.id, e]));

  // Blocks already taken, per ring (from the whole ledger, including epics no longer on disk).
  const takenBlocks = new Set();
  for (const [id, blocks] of Object.entries(ledger.epics)) {
    for (const b of blocks) {
      if (takenBlocks.has(b)) throw new MapError(`map/allocations.json: block ${b} is assigned twice (epic ${id})`);
      takenBlocks.add(b);
    }
  }
  for (const e of epics) {
    for (const b of ledger.epics[e.id] ?? []) {
      if (ringOfBlock(b) !== e.ring) throw new MapError(`map/allocations.json: block ${b} of ${e.id} is outside ring ${e.ring} (${e.where})`);
    }
  }

  const cursor = new Map(); // ring -> position in sweep order
  for (const e of epics) {
    const need = Math.ceil(e.planned / CELLS_PER_BLOCK);
    const have = ledger.epics[e.id] ?? (ledger.epics[e.id] = []);
    if (have.length >= need) continue;
    if (!doAllocate) {
      missing.push(`${e.id}: needs ${need - have.length} more block(s) (${e.where})`);
      continue;
    }
    const order = sweepOrder(e.ring);
    let pos = cursor.get(e.ring) ?? 0;
    while (have.length < need) {
      while (pos < order.length && takenBlocks.has(order[pos])) pos++;
      if (pos >= order.length) {
        throw new MapError(`${e.where}: epic ${e.id} is out of blocks in ring ${e.ring} (${RINGS[e.ring].name} has ${order.length} blocks)`);
      }
      have.push(order[pos]);
      takenBlocks.add(order[pos]);
      pos++;
    }
    cursor.set(e.ring, pos);
  }

  // Cells.
  const usedCells = new Set();
  for (const [id, cell] of Object.entries(ledger.parcels)) {
    const key = cell[1] * GRID + cell[0];
    if (usedCells.has(key)) throw new MapError(`map/allocations.json: cell [${cell}] is assigned twice (parcel ${id})`);
    usedCells.add(key);
  }
  const pointer = new Map();
  const cellAt = (blocks, i) => {
    const o = blockOrigin(blocks[Math.floor(i / CELLS_PER_BLOCK)]);
    const k = i % CELLS_PER_BLOCK;
    return [o.x + (k % BLOCK), o.y + Math.floor(k / BLOCK)];
  };
  for (const p of parcels) {
    const e = epicById.get(p.epic);
    const blocks = ledger.epics[e.id];
    const have = ledger.parcels[p.id];
    if (have) {
      if (!blocks.includes(blockIndexOfCell(have[0], have[1]))) {
        throw new MapError(`${p.where}: allocated cell [${have}] is not inside the blocks of epic ${e.id}`);
      }
      continue;
    }
    if (!doAllocate) {
      missing.push(`${p.id}: no cell (${p.where})`);
      continue;
    }
    let i = pointer.get(e.id) ?? 0;
    const capacity = blocks.length * CELLS_PER_BLOCK;
    let cell;
    while (i < capacity) {
      const c = cellAt(blocks, i++);
      if (!usedCells.has(c[1] * GRID + c[0])) {
        cell = c;
        break;
      }
    }
    pointer.set(e.id, i);
    if (!cell) {
      throw new MapError(`${p.where}: epic ${e.id} has no free cell left for ${p.id} (its ${blocks.length} blocks are full; raise planned in ${e.where})`);
    }
    usedCells.add(cell[1] * GRID + cell[0]);
    ledger.parcels[p.id] = cell;
  }
  return { ledger, missing };
}

// ---------------------------------------------------------------- state from pull requests and git

export function stateFromPrs(prs) {
  const byParcel = new Map();
  for (const pr of prs ?? []) {
    const m = /^(P-\d{6})\b/.exec(String(pr.title ?? "").trim());
    if (!m) continue;
    const rank = pr.draft ? 1 : 2; // ready beats draft
    const cur = byParcel.get(m[1]);
    if (!cur || rank > cur.rank || (rank === cur.rank && pr.number < cur.pr.number)) byParcel.set(m[1], { rank, pr });
  }
  return byParcel;
}

/**
 * What the map says about a brick in review: how many counting reviews it has, who gave
 * them, and what a reviewer needs. Null when the reviews were not fetched, so the page shows
 * no count instead of a wrong one. The rules are in lib/reviews.mjs (ADR 0006).
 */
export function reviewSummary(ring, pr, mergedBy, maintainers) {
  if (!Array.isArray(pr.reviews)) return null;
  const v = reviewVerdict({ ring, author: pr.user, head: pr.head, reviews: pr.reviews, merged: mergedBy, maintainers });
  const reviewerNeeds = reviewerNeed(ring);
  return {
    ready: v.ready, have: v.have, need: v.need,
    by: v.counting, maintainer: v.maintainerApproved, maintainerRequired: v.maintainerRequired,
    blocked: v.blocking.length > 0,
    reviewerNeeds: Number.isFinite(reviewerNeeds) ? reviewerNeeds : null,
  };
}

/** When a parcel was merged, and by which pull request: the last commit that changed its state, whatever was edited since. */
export function gitMerge(root, file) {
  try {
    const out = execFileSync("git", ["log", "-1", "-G^state: *merged", "--format=%cI%x1f%s", "--", file], {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
    if (!out) return { mergedAt: null, pr: null };
    const [mergedAt, subject = ""] = out.split("\x1f");
    const m = /\(#(\d+)\)\s*$/.exec(subject);
    return { mergedAt: mergedAt || null, pr: m ? Number(m[1]) : null };
  } catch {
    return { mergedAt: null, pr: null };
  }
}

// ---------------------------------------------------------------- players

/** The rings a player can earn, outermost first, with the merged parcels each one needs. */
export const LADDER = RINGS
  .map((r) => ({ ring: r.ring, name: r.name, need: RING_THRESHOLDS[r.ring] }))
  .filter((r) => Number.isFinite(r.need))
  .sort((a, b) => a.need - b.need);

/** The innermost ring that `merged` parcels unlock, and the next one to aim for (null at the top). */
export function ringProgress(merged) {
  let unlocked = LADDER[0];
  let next = null;
  for (const step of LADDER) {
    if (merged >= step.need) unlocked = step;
    else if (!next) next = step;
  }
  return {
    unlocked: unlocked.ring,
    next: next ? { ring: next.ring, name: next.name, need: next.need, remaining: next.need - merged } : null,
  };
}

/**
 * The leaderboard. It is built only from merged parcels, which are files in the repository, so
 * there is no account system and nothing to keep in sync: a merge is the only way onto it.
 * Handles are compared without case, as GitHub does. Ties share a rank.
 */
export function buildPlayers(bricks, maintainers = []) {
  const staff = new Set(maintainers.map((m) => m.toLowerCase()));
  const byKey = new Map();
  for (const b of bricks) {
    if (b.state !== "merged" || typeof b.builder !== "string" || !b.builder) continue;
    const key = b.builder.toLowerCase();
    let p = byKey.get(key);
    if (!p) {
      p = { handle: b.builder, merged: 0, classes: Object.fromEntries(CLASSES.map((c) => [c, 0])), rings: RINGS.map(() => 0), acts: new Set(), firstAt: null, lastAt: null };
      byKey.set(key, p);
    }
    p.merged++;
    if (b.class in p.classes) p.classes[b.class]++;
    if (Number.isInteger(b.ring) && b.ring in p.rings) p.rings[b.ring]++;
    if (Number.isInteger(b.act)) p.acts.add(b.act);
    if (b.mergedAt) {
      if (!p.firstAt || b.mergedAt < p.firstAt) p.firstAt = b.mergedAt;
      if (!p.lastAt || b.mergedAt > p.lastAt) p.lastAt = b.mergedAt;
    }
  }
  const reviewed = new Map();
  for (const u of bricks.flatMap((b) => b.reviewers ?? [])) reviewed.set(u.toLowerCase(), (reviewed.get(u.toLowerCase()) ?? 0) + 1);
  const players = [...byKey.entries()].map(([key, p]) => ({
    handle: p.handle,
    merged: p.merged,
    reviewed: reviewed.get(key) ?? 0,
    rank: 0,
    maintainer: staff.has(key),
    ...ringProgress(p.merged),
    classes: p.classes,
    rings: p.rings,
    acts: [...p.acts].sort((a, b) => a - b),
    firstAt: p.firstAt,
    lastAt: p.lastAt,
  }));
  // Most merges first. Between equals, whoever got there first is listed first.
  players.sort((a, b) =>
    b.merged - a.merged ||
    (a.lastAt ?? "￿").localeCompare(b.lastAt ?? "￿") ||
    a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()));
  players.forEach((p, i) => {
    p.rank = i > 0 && players[i - 1].merged === p.merged ? players[i - 1].rank : i + 1;
  });
  return players;
}

/** The credit file, checked against the parcels: credit is for reviewing somebody else's merged work. */
function readReviewCredit(root, parcels) {
  const file = join(root, CREDIT_FILE);
  let rows;
  try {
    rows = readCredit(existsSync(file) ? readFileSync(file, "utf8") : null);
  } catch (err) {
    throw new MapError(err.message);
  }
  const byId = new Map(parcels.map((p) => [p.id, p]));
  for (const { id, by } of rows) {
    const p = byId.get(id);
    if (p?.state !== "merged") throw new MapError(`${CREDIT_FILE} gives credit for ${id}, which is not a merged parcel`);
    if (by.some((u) => u.toLowerCase() === String(p.builder).toLowerCase())) throw new MapError(`${CREDIT_FILE} gives @${p.builder} credit for reviewing their own ${id}`);
  }
  return rows;
}

export function readMaintainers(root) {
  const file = join(root, "MAINTAINERS");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

// ---------------------------------------------------------------- sponsors

/**
 * What the map says about sponsored blocks (ADR 0024): the planned prices, how many blocks there
 * are, where to pay and under which terms once that exists, and each sponsorship with the
 * progress of its blocks. A block is `lit` once every brick
 * planned for it is merged; until then its sponsor's name is shown dim.
 *
 * An epic fills its blocks in ledger order, so the n-th block of an epic holds the n-th hundred
 * of its planned bricks. The last block of an epic may plan fewer than a hundred.
 *
 * @param {{epics: object[], bricks: object[], ledger: object, prices?: object | null, sponsors?: object[]}} input
 *   `prices` and `sponsors` come from readSponsorLedger and are already validated.
 */
export function buildSponsors({ epics, bricks, ledger, prices = null, sponsors = [] }) {
  const epicById = new Map(epics.map((e) => [e.id, e]));
  const owner = new Map(); // block -> { epic id, position among that epic's blocks }
  for (const [id, blocks] of Object.entries(ledger.epics)) blocks.forEach((b, i) => owner.set(b, { id, position: i }));
  const laid = new Map(); // block -> { specified, merged }
  for (const b of bricks) {
    const key = blockIndexOfCell(b.x, b.y);
    const n = laid.get(key) ?? { specified: 0, merged: 0 };
    n.specified++;
    if (b.state === "merged") n.merged++;
    laid.set(key, n);
  }

  const list = [...sponsors].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => ({
    id: s.id, name: s.name, url: s.url, since: s.since,
    blocks: s.blocks.map((block) => {
      const own = owner.get(block);
      const epic = own ? epicById.get(own.id) : null;
      const planned = epic ? Math.max(0, Math.min(CELLS_PER_BLOCK, epic.planned - own.position * CELLS_PER_BLOCK)) : 0;
      const n = laid.get(block) ?? { specified: 0, merged: 0 };
      const total = Math.max(planned, n.specified);
      return {
        block, epic: epic?.id ?? null, ring: ringOfBlock(block),
        bricks: total, specified: n.specified, merged: n.merged, lit: total > 0 && n.merged >= total,
      };
    }),
  }));

  const sponsored = list.flatMap((s) => s.blocks);
  const rings = RINGS.map((r) => ({
    ring: r.ring, name: r.name,
    perBrick: prices ? prices.perBrick[r.ring] : null,
    orMore: prices ? prices.orMore.includes(r.ring) : false,
    pay: prices?.pay?.[r.ring] ?? null,
    blocks: ringCellCount(r.ring) / CELLS_PER_BLOCK,
    reserved: [...owner.keys()].filter((b) => ringOfBlock(b) === r.ring).length,
    sponsored: sponsored.filter((b) => b.ring === r.ring).length,
  }));
  return {
    open: prices?.open === true,
    currency: prices?.currency ?? null,
    terms: prices?.terms ?? null,
    bricksPerBlock: CELLS_PER_BLOCK,
    rings,
    blocks: { total: BLOCKS * BLOCKS, reserved: owner.size, sponsored: sponsored.length, lit: sponsored.filter((b) => b.lit).length },
    list,
  };
}

// ---------------------------------------------------------------- map.json

export function buildMapData({ epics, parcels, ledger, prs = [], boot = [], maintainers = [], credit = [], sponsors = null, repo = REPO_URL, root = REPO_ROOT, git = gitMerge }) {
  const prState = stateFromPrs(prs);
  const mergedBy = mergedCounts(parcels);
  const epicById = new Map(epics.map((e) => [e.id, e]));
  const reviewers = new Map(credit.map((r) => [r.id, r.by]));
  const bricks = parcels.map((p) => {
    const e = epicById.get(p.epic);
    const [x, y] = ledger.parcels[p.id];
    const b = {
      id: p.id, title: p.title, x, y, ring: p.ring, epic: p.epic, subsystem: e.subsystem,
      class: p.cls, act: p.act, level: p.level, size: p.size, state: "open",
      builder: null, claimant: null, pr: null, prUrl: null, mergedAt: null, review: null,
    };
    if (p.state === "merged") {
      const g = git(root, p.file);
      b.state = "merged";
      b.builder = p.builder;
      b.mergedAt = g.mergedAt ?? p.mergedAtField;
      b.pr = g.pr;
      b.prUrl = g.pr ? `${repo}/pull/${g.pr}` : null;
      // A brick laid with a work log (ADR 0007) links to it, so anyone can read how it was made.
      if (existsSync(join(root, "worklog", `${p.id}.md`))) b.log = true;
      if (reviewers.get(p.id)?.length) b.reviewers = reviewers.get(p.id);
    } else {
      const hit = prState.get(p.id);
      if (hit) {
        b.state = hit.rank === 2 ? "review" : "claimed";
        b.claimant = hit.pr.user ?? null;
        b.pr = hit.pr.number ?? null;
        b.prUrl = hit.pr.url ?? (hit.pr.number ? `${repo}/pull/${hit.pr.number}` : null);
        if (b.state === "review") b.review = reviewSummary(p.ring, hit.pr, mergedBy, maintainers);
      }
    }
    return b;
  });

  const counts = { merged: 0, review: 0, claimed: 0, open: 0, planned: 0 };
  for (const b of bricks) counts[b.state]++;
  for (const e of epics) counts.planned += e.planned;

  const rings = RINGS.map((r) => ({
    ring: r.ring, name: r.name, half: r.half, cells: ringCellCount(r.ring),
    planned: epics.filter((e) => e.ring === r.ring).reduce((n, e) => n + e.planned, 0),
    merged: bricks.filter((b) => b.ring === r.ring && b.state === "merged").length,
  }));

  const epicOut = epics.map((e) => ({
    id: e.id, title: e.title, ring: e.ring, subsystem: e.subsystem, summary: e.summary, planned: e.planned,
    specified: bricks.filter((b) => b.epic === e.id).length,
    merged: bricks.filter((b) => b.epic === e.id && b.state === "merged").length,
    blocks: ledger.epics[e.id] ?? [],
  }));

  const recent = bricks
    .filter((b) => b.state === "merged")
    .sort((a, b) => (b.mergedAt ?? "").localeCompare(a.mergedAt ?? "") || (a.id < b.id ? 1 : -1))
    .slice(0, 20);

  return {
    generated: new Date().toISOString(), repo, goal: GOAL, size: GRID, rings, counts,
    epics: epicOut, bricks, boot, recent,
    ladder: LADDER, players: buildPlayers(bricks, maintainers), maintainers: [...maintainers],
    sponsors: buildSponsors({ epics, bricks, ledger, prices: sponsors?.prices ?? null, sponsors: sponsors?.sponsors ?? [] }),
  };
}

function readJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new MapError(`${file}: cannot read ${what} (${err.message})`);
  }
}

function normaliseBoot(list, file) {
  if (!Array.isArray(list)) throw new MapError(`${file}: boot checklist must be an array`);
  return list.map((c) => {
    if (!c || typeof c.id !== "string" || typeof c.label !== "string" || !["pass", "fail", "pending"].includes(c.status)) {
      throw new MapError(`${file}: each boot check needs id, label and status (pass, fail or pending)`);
    }
    return { id: c.id, label: c.label, status: c.status };
  });
}

/** Full pipeline. Returns what should be written; does not touch the disk. */
export function run({ root = REPO_ROOT, allocate: doAllocate = false, prs = null, boot = null, git } = {}) {
  const { epics, parcels } = normalise(root, loadEpics(root), loadParcels(root).filter((p) => !isTeamBrick(p.data?.id)));
  const { ledger: existing, text: oldText } = readLedger(root);
  const { ledger, missing } = allocate({ epics, parcels }, existing, { allocate: doAllocate });
  if (missing.length) {
    throw new MapError(`map/allocations.json is missing ${missing.length} allocation(s); run \`node tools/build-map.mjs --allocate\`:\n  ` + missing.slice(0, 10).join("\n  "));
  }
  const text = serializeLedger(ledger);
  const prList = prs ? readJson(prs, "pull requests") : [];
  const bootFile = boot ?? (existsSync(join(root, "site", "data", "boot.json")) ? join(root, "site", "data", "boot.json") : null);
  const bootList = bootFile ? normaliseBoot(readJson(bootFile, "boot checklist"), bootFile) : [];
  // The sponsor ledger is checked here as well as in validate-sponsors.mjs: a name or a link
  // that breaks the rules must never be written into the public map.
  const sponsors = readSponsorLedger(root, ledger);
  if (sponsors.errors.length) {
    throw new MapError(`the sponsor ledger has ${sponsors.errors.length} problem(s); run \`node tools/validate-sponsors.mjs\`:\n  ` + sponsors.errors.slice(0, 10).join("\n  "));
  }
  const credit = readReviewCredit(root, parcels);
  const map = buildMapData({ epics, parcels, ledger, credit, prs: prList, boot: bootList, maintainers: readMaintainers(root), sponsors, root, ...(git ? { git } : {}) });
  return { map, ledgerText: text, changed: text !== oldText };
}

// ---------------------------------------------------------------- CLI

function parseArgs(argv) {
  const o = { root: REPO_ROOT, allocate: false, check: false, prs: null, boot: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new MapError(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--root") o.root = resolve(val());
    else if (a === "--allocate") o.allocate = true;
    else if (a === "--check") o.check = true;
    else if (a === "--prs") o.prs = resolve(val());
    else if (a === "--boot") o.boot = resolve(val());
    else if (a === "--out") o.out = resolve(val());
    else throw new MapError(`unknown option ${a}`);
  }
  return o;
}

export function main(argv = process.argv.slice(2)) {
  try {
    const o = parseArgs(argv);
    if (o.check) {
      const r = run({ root: o.root, allocate: true, prs: o.prs, boot: o.boot });
      if (r.changed) {
        console.error("build-map: map/allocations.json is stale; run `node tools/build-map.mjs --allocate` and commit the result");
        return 1;
      }
      console.log("build-map: map/allocations.json is up to date");
      return 0;
    }
    const r = run({ root: o.root, allocate: o.allocate, prs: o.prs, boot: o.boot });
    if (o.allocate && r.changed) {
      mkdirSync(join(o.root, "map"), { recursive: true });
      writeFileSync(join(o.root, "map", "allocations.json"), r.ledgerText);
    }
    const out = o.out ?? join(o.root, "site", "data", "map.json");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(r.map) + "\n");
    const c = r.map.counts;
    console.log(`build-map: wrote ${rel(process.cwd(), out)} (${r.map.bricks.length} bricks: ${c.merged} merged, ${c.review} in review, ${c.claimed} claimed, ${c.open} open; ${c.planned} planned)`);
    return 0;
  } catch (err) {
    if (!(err instanceof MapError)) throw err;
    console.error(`build-map: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
