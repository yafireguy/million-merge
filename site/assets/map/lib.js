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
  // Sponsored blocks (ADR 0024): block number -> { sponsor, block }.
  const blockSponsor = new Map();
  for (const s of map.sponsors?.list ?? []) for (const b of s.blocks ?? []) blockSponsor.set(b.block, { sponsor: s, block: b });
  return { bricks, blockOwner, epicById, blockSponsor };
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

/**
 * What is under a cell: a brick, a planned cell, unplanned ground, or nothing (outside the grid).
 * A brick or a planned cell in a sponsored block also carries `sponsored`: { sponsor, block }.
 */
export function describeCell(map, index, cx, cy, radius = 0) {
  if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) return null;
  const sponsoredAt = (x, y) => index.blockSponsor?.get(blockIndexOfCell(x, y)) ?? null;
  const brick = findBrick(index, cx, cy, radius);
  if (brick) return { kind: "brick", brick, epic: index.epicById.get(brick.epic) ?? null, ring: map.rings[brick.ring], sponsored: sponsoredAt(brick.x, brick.y) };
  const ring = map.rings[ringOfCell(cx, cy, map.rings)];
  const epic = index.blockOwner.get(blockIndexOfCell(cx, cy));
  if (epic) return { kind: "planned", epic, ring, sponsored: sponsoredAt(cx, cy) };
  return { kind: "ground", ring };
}

export const groupEpicsByRing = (map) =>
  map.rings.map((ring) => ({ ring, epics: map.epics.filter((e) => e.ring === ring.ring).sort((a, b) => (a.id < b.id ? -1 : 1)) }));

export function bootSummary(boot) {
  const passing = boot.filter((c) => c.status === "pass").length;
  return `${formatNumber(passing)} of ${formatNumber(boot.length)} checks passing`;
}

export const parcelUrl = (repo, id) => `${repo}/blob/main/parcels/${id}.yaml`;
/** The record of how a brick was made: the plan, the context, the decisions, what was caught. */
export const worklogUrl = (repo, id) => `${repo}/blob/main/worklog/${id}.md`;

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
export const brickUrl = (id, base = "") => `${base}map/#${id}`;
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
  const reviewed = map.bricks.filter((b) => (b.reviewers ?? []).some((u) => sameHandle(u, handle))).sort(byNewest);
  return { handle: player?.handle ?? handle, player, merged, active, reviewed, total: (map.players ?? []).length };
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

// ---------------------------------------------------------------- reviews

/** One line for a brick's review count (ADR 0006), or "" when its reviews were not loaded. */
export function reviewText(review) {
  if (!review) return "";
  if (review.blocked) return "Changes requested";
  if (review.maintainer) return "Approved by a maintainer";
  if (review.maintainerRequired) {
    const n = review.by.length;
    return n ? `${n} player review${n === 1 ? "" : "s"}, waiting for a maintainer` : "Waiting for a maintainer";
  }
  return `${review.have} of ${review.need} reviews`;
}

/** Which list of the review queue a brick belongs in: "needs", "changes" or "ready". */
export function reviewGroup(brick) {
  const r = brick.review;
  if (r?.blocked) return "changes";
  return r?.ready ? "ready" : "needs";
}

/** Bricks in review, split into the queue's three lists, oldest pull request first. */
export function reviewQueue(map) {
  const out = { needs: [], changes: [], ready: [] };
  const inReview = map.bricks.filter((b) => b.state === "review").sort((a, b) => (a.pr ?? Infinity) - (b.pr ?? Infinity) || (a.id < b.id ? -1 : 1));
  for (const b of inReview) out[reviewGroup(b)].push(b);
  return out;
}

/** Merged parcels a reviewer needs in a ring, or null where only maintainers review. */
export function reviewerNeedFor(map, ring) {
  const step = (map.ladder ?? []).find((s) => s.ring === ring);
  return step ? Math.max(1, step.need) : null;
}

/** What the site knows about a would-be reviewer: merged parcels and whether they maintain the project. */
export function reviewerStanding(map, handle) {
  if (!isHandle(handle)) return null;
  const player = (map.players ?? []).find((p) => sameHandle(p.handle, handle));
  const maintainer = (map.maintainers ?? []).some((m) => sameHandle(m, handle));
  return { handle: player?.handle ?? handle, merged: player?.merged ?? 0, maintainer };
}

/** Whether this person's approval of this brick would count, with a short reason. */
export function reviewerFit(map, brick, standing) {
  if (!standing) return null;
  if (sameHandle(brick.claimant, standing.handle)) return { counts: false, text: "Your pull request" };
  if ((brick.review?.by ?? []).some((u) => sameHandle(u, standing.handle))) return { counts: false, text: "You reviewed this" };
  if (standing.maintainer) return { counts: true, text: "Your review counts" };
  const need = brick.review ? brick.review.reviewerNeeds : reviewerNeedFor(map, brick.ring);
  if (need == null) return { counts: false, text: "Maintainers only" };
  if (standing.merged >= need) return { counts: true, text: "Your review counts" };
  return { counts: false, text: `Needs ${need} merged parcel${need === 1 ? "" : "s"}` };
}

/** One sentence that tells a player where their reviews count. */
export function reviewerSummary(map, standing) {
  if (!standing) return "";
  const who = `@${standing.handle}`;
  if (standing.maintainer) return `${who} is a maintainer. Your review counts in every ring.`;
  const has = `${who} has ${formatNumber(standing.merged)} merged parcel${standing.merged === 1 ? "" : "s"}.`;
  const rings = [...(map.ladder ?? [])].filter((s) => standing.merged >= Math.max(1, s.need)).map((s) => `the ${s.name.replace(/^The /, "")}`);
  if (!rings.length) return `${has} Your review counts after your first merge. You can still read and comment now.`;
  const last = rings.pop();
  return `${has} Your review counts in ${rings.length ? `${rings.join(", ")} and ${last}` : last}.`;
}

// ---------------------------------------------------------------- sponsors (ADR 0024)

export const SPONSOR_NAME_MAX = 60;
export const SPONSOR_URL_MAX = 200;

/**
 * A sponsor's link is used only when it is a plain https link. The ledger's validator already
 * refuses anything else; this is the same check made again in the browser, next to the link.
 */
export function isSponsorUrl(url) {
  if (typeof url !== "string" || url.length > SPONSOR_URL_MAX) return false;
  if (!/^https:\/\/[\x21-\x7e]+$/.test(url) || /[<>"'`\\]/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** A sponsor's name as plain text: nothing invisible, and never longer than the ledger allows. */
export function sponsorName(name) {
  if (typeof name !== "string") return "";
  const clean = name.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, "").trim();
  return [...clean].slice(0, SPONSOR_NAME_MAX).join("");
}

/** The name as it is written on the wall, shortened so one long name cannot cover the map. */
export function plateLabel(name, max = 24) {
  const chars = [...sponsorName(name)];
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}\u2026`;
}

/**
 * The name plates to draw on the wall. Each sponsor's blocks are joined into rectangles, in
 * cells: { id, name, lit, x0, y0, x1, y1, blocks }. A block joins only neighbours with the same
 * sponsor and the same state, so a lit plate never covers a block that is still being built.
 */
export function sponsorPlates(map) {
  const plates = [];
  for (const s of map.sponsors?.list ?? []) {
    for (const lit of [true, false]) {
      const blocks = (s.blocks ?? []).filter((b) => Boolean(b.lit) === lit).map((b) => b.block).sort((a, b) => a - b);
      // Runs of neighbours along a row, then runs of equal width stacked on the rows below.
      const runs = [];
      for (const b of blocks) {
        const col = b % BLOCKS, row = Math.floor(b / BLOCKS);
        const last = runs[runs.length - 1];
        if (last && last.row === row && last.c1 === col) last.c1 = col + 1;
        else runs.push({ row, c0: col, c1: col + 1 });
      }
      const growing = new Map(); // "c0:c1" -> the rectangle that last used those columns
      for (const r of runs) {
        const key = `${r.c0}:${r.c1}`;
        const above = growing.get(key);
        if (above && above.r1 === r.row) above.r1 = r.row + 1;
        else {
          const rect = { c0: r.c0, c1: r.c1, r0: r.row, r1: r.row + 1 };
          growing.set(key, rect);
          plates.push({ id: s.id, name: sponsorName(s.name), lit, rect });
        }
      }
    }
  }
  return plates.map(({ rect, ...p }) => ({
    ...p,
    x0: rect.c0 * BLOCK, y0: rect.r0 * BLOCK, x1: rect.c1 * BLOCK, y1: rect.r1 * BLOCK,
    blocks: (rect.c1 - rect.c0) * (rect.r1 - rect.r0),
  }));
}

/**
 * Choose which name labels to draw so that none overlaps another. A label is { x, y, w, h }
 * with x and y at its centre. Lit names come first, then larger plates; a label that would
 * touch one already kept is left out until the reader zooms in.
 */
export function placeLabels(labels, gap = 4) {
  const order = [...labels].sort((a, b) => Number(Boolean(b.lit)) - Number(Boolean(a.lit)) || (b.area ?? 0) - (a.area ?? 0));
  const kept = [];
  for (const l of order) {
    const clash = kept.some((k) => Math.abs(k.x - l.x) < (k.w + l.w) / 2 + gap && Math.abs(k.y - l.y) < (k.h + l.h) / 2 + gap);
    if (!clash) kept.push(l);
  }
  return kept;
}

/** "12 of 100 bricks merged", for one sponsored block. */
export function blockProgressText(block) {
  const total = block?.bricks ?? 0, merged = block?.merged ?? 0;
  if (!total) return "No bricks planned yet";
  return `${formatNumber(merged)} of ${formatNumber(total)} brick${total === 1 ? "" : "s"} merged`;
}

/** Whether the sponsor's name is lit on this block, in words. */
export const blockLitText = (block) => (block?.lit ? "Lit: every brick is merged" : "Dim until every brick is merged");

/**
 * A calendar date written YYYY-MM-DD, as "1 Dec 2026". Unlike formatDate, it never shifts by a
 * day in the reader's time zone: a sponsor's `since` is a date, not a moment.
 */
export function formatDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "$2,500", or "" when the amount or the currency code is not usable. */
export function formatMoney(amount, currency) {
  if (!Number.isFinite(amount) || amount < 0 || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return "";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${formatNumber(amount)} ${currency}`;
  }
}

/** A live Stripe payment link and nothing else. The page sends a sponsor to pay nowhere else. */
export const isPayLink = (url) => typeof url === "string" && /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]{8,64}$/.test(url);

/** Where the sponsor terms can be read, or null when the map names none. */
export function sponsorTermsUrl(map) {
  const path = map.sponsors?.terms;
  if (typeof path !== "string" || !/^docs\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(path)) return null;
  return typeof map.repo === "string" && map.repo.startsWith("https://github.com/") ? `${map.repo}/blob/main/${path}` : null;
}

/**
 * The price table of the sponsor page, outermost ring first. Every figure comes from
 * sponsors/prices.yaml by way of map.json. Empty when no price list was published.
 *
 * `pay` is where to pay for a block in that ring, or null. It is set only when sponsorship is
 * open, the terms are published, the ring has a live payment link and a reserved block is free.
 */
export function sponsorPriceRows(map) {
  const s = map.sponsors;
  if (!s || !s.currency || !Array.isArray(s.rings)) return [];
  const perBlock = Number.isInteger(s.bricksPerBlock) ? s.bricksPerBlock : BLOCK * BLOCK;
  const price = (amount, orMore) => {
    const text = formatMoney(amount, s.currency);
    return text && orMore ? `From ${text}` : text;
  };
  const selling = s.open === true && sponsorTermsUrl(map) !== null;
  return s.rings
    .filter((r) => Number.isFinite(r.perBrick) && r.perBrick > 0)
    .sort((a, b) => b.ring - a.ring)
    .map((r) => {
      const free = Math.max(0, (r.reserved ?? 0) - (r.sponsored ?? 0));
      return {
        ring: r.ring, name: r.name, orMore: Boolean(r.orMore),
        perBrick: price(r.perBrick, r.orMore), perBlock: price(r.perBrick * perBlock, r.orMore),
        blocks: r.blocks ?? 0, reserved: r.reserved ?? 0, sponsored: r.sponsored ?? 0, free,
        pay: selling && free > 0 && isPayLink(r.pay) ? r.pay : null,
      };
    });
}

/** The counts the sponsor page shows. All zero when the map carries no sponsor data. */
export function sponsorTotals(map) {
  const s = map.sponsors ?? {};
  const b = s.blocks ?? {};
  return {
    open: s.open === true,
    bricksPerBlock: Number.isInteger(s.bricksPerBlock) ? s.bricksPerBlock : BLOCK * BLOCK,
    total: b.total ?? BLOCKS * BLOCKS, reserved: b.reserved ?? 0, sponsored: b.sponsored ?? 0, lit: b.lit ?? 0,
    sponsors: (s.list ?? []).length,
  };
}

/** One row per sponsorship for the sponsor page, oldest first. `url` is null when it is not a plain https link. */
export function sponsorRows(map) {
  return [...(map.sponsors?.list ?? [])]
    .sort((a, b) => String(a.since ?? "").localeCompare(String(b.since ?? "")) || (a.id < b.id ? -1 : 1))
    .map((s) => {
      const blocks = s.blocks ?? [];
      return {
        id: s.id, name: sponsorName(s.name), url: isSponsorUrl(s.url) ? s.url : null, since: s.since ?? null,
        blocks: blocks.length, lit: blocks.filter((b) => b.lit).length,
        bricks: blocks.reduce((n, b) => n + (b.bricks ?? 0), 0), merged: blocks.reduce((n, b) => n + (b.merged ?? 0), 0),
      };
    });
}

/** The form a would-be sponsor fills in: a GitHub issue. Nothing is paid or promised there. */
export const sponsorInterestUrl = (repo) => `${repo}/issues/new?template=sponsor.yml`;
