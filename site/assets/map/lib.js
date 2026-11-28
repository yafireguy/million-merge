// Pure helpers for the map page. No DOM access here, so they can be unit-tested in Node.

export const GRID = 1000;
export const BLOCK = 10;
export const BLOCKS = GRID / BLOCK;

export const STATE_LABELS = {
  open: "Open",
  claimed: "Claimed",
  review: "In review",
  merged: "Merged",
};

export const SUBSYSTEM_LABELS = {
  kernel: "Kernel", security: "Security", hooks: "Hooks", memory: "Memory", scheduler: "Scheduler",
  drivers: "Drivers", sandbox: "Sandbox", evals: "Evals", userland: "Userland", docs: "Docs",
};

export const SUBSYSTEMS = Object.keys(SUBSYSTEM_LABELS);

const nf = new Intl.NumberFormat("en-US");
export const formatNumber = (n) => nf.format(Number.isFinite(n) ? n : 0);

export const subsystemLabel = (s) => SUBSYSTEM_LABELS[s] ?? (s ? s[0].toUpperCase() + s.slice(1) : "Unknown");

/** "3 hours ago" style text. */
export function relativeTime(iso, now = Date.now()) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "Just now";
  const units = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2592000], ["year", 31536000]];
  let best = ["minute", 60];
  for (const u of units) if (s >= u[1]) best = u;
  const n = Math.max(1, Math.floor(s / best[1]));
  return `${n} ${best[0]}${n === 1 ? "" : "s"} ago`;
}

export function formatDate(iso) {
  const t = Date.parse(iso ?? "");
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" });
}

/** Parse "#rrggbb", "#rgb", "rgb()" or "rgba()" into [r, g, b]. */
export function parseColor(css, fallback = [0, 0, 0]) {
  const s = String(css ?? "").trim();
  let m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = /^rgba?\(([^)]+)\)/i.exec(s);
  if (m) return m[1].split(",").slice(0, 3).map((v) => Math.round(parseFloat(v)));
  return fallback;
}

export const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
export const pack = (c) => ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; // ImageData is little-endian RGBA

export const blockOrigin = (index) => ({ x: (index % BLOCKS) * BLOCK, y: Math.floor(index / BLOCKS) * BLOCK });
export const blockIndexOfCell = (x, y) => Math.floor(y / BLOCK) * BLOCKS + Math.floor(x / BLOCK);

export function ringOfCell(x, y, rings) {
  const m = Math.max(Math.abs(2 * x - (GRID - 1)), Math.abs(2 * y - (GRID - 1)));
  for (const r of rings) if (m < 2 * r.half) return r.ring;
  return rings[rings.length - 1].ring;
}

/** Lookup tables used by drawing, hit testing and tooltips. */
export function buildIndex(map) {
  const bricks = new Map();
  for (const b of map.bricks) bricks.set(b.y * GRID + b.x, b);
  const blockOwner = new Map();
  const epicById = new Map();
  for (const e of map.epics) {
    epicById.set(e.id, e);
    for (const b of e.blocks) blockOwner.set(b, e);
  }
  return { bricks, blockOwner, epicById };
}

/** Bounding box (in cells) of every allocated block, or null when nothing is allocated. */
export function allocatedBounds(map) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of map.epics) {
    for (const b of e.blocks) {
      const o = blockOrigin(b);
      x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y);
      x1 = Math.max(x1, o.x + BLOCK); y1 = Math.max(y1, o.y + BLOCK);
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/**
 * Paint the whole castle into a Uint32Array of GRID*GRID pixels.
 * colors: { ground, planned, open, claimed, review, subs: {name: [r,g,b]} }
 * highlight: subsystem name or null. Everything else is dimmed when set.
 */
export function buildBitmap(map, colors, index = buildIndex(map), highlight = null) {
  const px = new Uint32Array(GRID * GRID);
  px.fill(pack(colors.ground));
  const dim = (c, sub) => (highlight && sub !== highlight ? mix(c, colors.ground, 0.72) : c);
  const subColor = (s) => colors.subs[s] ?? colors.open;

  for (const e of map.epics) {
    const sc = subColor(e.subsystem);
    const lit = highlight && e.subsystem === highlight;
    const tint = pack(dim(mix(colors.planned, sc, lit ? 0.5 : 0.22), e.subsystem));
    for (const b of e.blocks) {
      const o = blockOrigin(b);
      for (let y = o.y; y < o.y + BLOCK; y++) px.fill(tint, y * GRID + o.x, y * GRID + o.x + BLOCK);
    }
  }
  for (const b of map.bricks) {
    const sc = subColor(b.subsystem);
    let c;
    if (b.state === "merged") c = sc;
    else if (b.state === "review") c = colors.review;
    else if (b.state === "claimed") c = colors.claimed;
    else c = mix(colors.open, sc, 0.25);
    px[b.y * GRID + b.x] = pack(dim(c, b.subsystem));
  }
  return px;
}

/** Nearest brick to a cell, searching a small radius so tiny bricks are tappable when zoomed out. */
export function findBrick(index, cx, cy, radius = 0) {
  const direct = index.bricks.get(cy * GRID + cx);
  if (direct || radius <= 0) return direct ?? null;
  let best = null, bestD = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const b = index.bricks.get((cy + dy) * GRID + (cx + dx));
      if (!b) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  return best;
}

/** What is under a cell: a brick, a planned cell, unplanned ground, or nothing (outside the grid). */
export function describeCell(map, index, cx, cy, radius = 0) {
  if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) return null;
  const brick = findBrick(index, cx, cy, radius);
  if (brick) return { kind: "brick", brick, epic: index.epicById.get(brick.epic) ?? null, ring: map.rings[brick.ring] };
  const ring = map.rings[ringOfCell(cx, cy, map.rings)];
  const epic = index.blockOwner.get(blockIndexOfCell(cx, cy));
  if (epic) return { kind: "planned", epic, ring };
  return { kind: "ground", ring };
}

export const groupEpicsByRing = (map) =>
  map.rings.map((ring) => ({ ring, epics: map.epics.filter((e) => e.ring === ring.ring).sort((a, b) => (a.id < b.id ? -1 : 1)) }));

export function bootSummary(boot) {
  const passing = boot.filter((c) => c.status === "pass").length;
  return `${formatNumber(passing)} of ${formatNumber(boot.length)} checks passing`;
}

export const parcelUrl = (repo, id) => `${repo}/blob/main/parcels/${id}.yaml`;

/** Fit a rectangle of cells into a viewport, returning { scale, tx, ty }. */
export function fitView(box, width, height, pad = 24, maxScale = 40) {
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  const scale = Math.min(maxScale, Math.max(0.05, Math.min((width - pad * 2) / w, (height - pad * 2) / h)));
  return {
    scale,
    tx: (width - w * scale) / 2 - box.x0 * scale,
    ty: (height - h * scale) / 2 - box.y0 * scale,
  };
}

// ---------------------------------------------------------------- players

export const CLASS_LABELS = { builder: "Builder", warden: "Warden", judge: "Judge", scribe: "Scribe", architect: "Architect" };
export const CLASS_BLURBS = {
  builder: "Features and examples",
  warden: "Attack tests",
  judge: "Evals and review",
  scribe: "Docs and translations",
  architect: "Decision records",
};
export const ACT_LABELS = {
  1: "What an agent is", 2: "Tools", 3: "Harnesses", 4: "Context management", 5: "Hooks and observability",
  6: "Reflection and evals", 7: "Decision records and specs", 8: "Planning and multi-agent", 9: "Security", 10: "Shipping at scale",
};

/** A GitHub handle: the only text we ever put into a URL or an image address. */
export const isHandle = (s) => typeof s === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(s);
const sameHandle = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/** Link to a player's page. `base` is the path from the current page to the site root. */
export const playerUrl = (handle, base = "") => `${base}builders/#${encodeURIComponent(handle)}`;
/** Link to one brick on the map. */
export const brickUrl = (id, base = "") => `${base}#${id}`;
export const brickIdFromHash = (hash) => /^#(P-\d{6})$/.exec(hash ?? "")?.[1] ?? null;
export const handleFromHash = (hash) => {
  let raw = String(hash ?? "").replace(/^#\/?/, "");
  try { raw = decodeURIComponent(raw); } catch { return null; }
  raw = raw.replace(/^@/, "");
  return isHandle(raw) ? raw : null;
};
export const avatarUrl = (handle, size = 96) => (isHandle(handle) ? `https://github.com/${handle}.png?size=${size}` : null);
export const ringName = (map, ring) => map.rings.find((r) => r.ring === ring)?.name ?? `Ring ${ring}`;

/** Everything the player page shows for one handle. `player` is null for someone with no merges yet. */
export function playerView(map, handle) {
  const player = (map.players ?? []).find((p) => sameHandle(p.handle, handle)) ?? null;
  const byNewest = (a, b) => (b.mergedAt ?? "").localeCompare(a.mergedAt ?? "") || (a.id < b.id ? 1 : -1);
  const merged = map.bricks.filter((b) => b.state === "merged" && sameHandle(b.builder, handle)).sort(byNewest);
  const active = map.bricks.filter((b) => (b.state === "claimed" || b.state === "review") && sameHandle(b.claimant, handle));
  return { handle: player?.handle ?? handle, player, merged, active, total: (map.players ?? []).length };
}

/** Case-insensitive filter for the leaderboard's search box. */
export function filterPlayers(players, query) {
  const q = String(query ?? "").trim().replace(/^@/, "").toLowerCase();
  return q ? players.filter((p) => p.handle.toLowerCase().includes(q)) : players;
}

/** "4 more merges to the Inner Ward", or what to say at the top of the ladder. */
export function nextRingText(player) {
  if (!player?.next) return "Every ring a player can earn is unlocked.";
  const n = player.next.remaining;
  return `${n} more merge${n === 1 ? "" : "s"} to unlock the ${player.next.name.replace(/^The /, "")}`;
}
