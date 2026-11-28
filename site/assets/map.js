import {
  GRID, STATE_LABELS, SUBSYSTEMS, formatNumber, subsystemLabel, relativeTime, formatDate, parseColor,
  buildIndex, buildBitmap, allocatedBounds, describeCell, groupEpicsByRing, bootSummary, parcelUrl, worklogUrl, fitView,
  playerUrl, avatarUrl, ringName, brickIdFromHash, isHandle, reviewText,
  blockOrigin, formatDay, isSponsorUrl, sponsorName, plateLabel, sponsorPlates, placeLabels, blockProgressText, blockLitText,
} from "./map/lib.js";

const DATA_URL = "data/map.json";
const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Small DOM builder. Text always goes in as text, never as HTML. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

const ICONS = {
  pass: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  pending: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  fail: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  external: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/></svg>',
};
const icon = (name) => { const s = h("span", { class: "icon" }); s.innerHTML = ICONS[name]; return s.firstChild; };
const BOOT_LABELS = { pass: "Pass", pending: "Pending", fail: "Fail" };

/* ------------------------------------------------------------------ theme */

function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  const subs = {};
  for (const s of SUBSYSTEMS) subs[s] = parseColor(v(`--sub-${s}`), [128, 128, 128]);
  return {
    colors: {
      ground: parseColor(v("--bg-sunken")),
      planned: parseColor(v("--state-planned")),
      open: parseColor(v("--state-open")),
      claimed: parseColor(v("--state-claimed")),
      review: parseColor(v("--state-review")),
      subs,
    },
    css: {
      bg: v("--bg"), wall: v("--text-faint"), keep: v("--ember"), text: v("--text"), muted: v("--text-muted"),
      line: v("--line"), open: v("--state-open"), claimed: v("--state-claimed"), review: v("--state-review"), ember: v("--ember"),
      subs: Object.fromEntries(SUBSYSTEMS.map((s) => [s, v(`--sub-${s}`)])),
    },
    fontMono: v("--font-mono") || "monospace",
    fontBody: v("--font-body") || "sans-serif",
  };
}

/* ------------------------------------------------------------------ map view */

class MapView {
  constructor(canvas, stage, map, theme, on) {
    this.canvas = canvas;
    this.stage = stage;
    this.map = map;
    this.theme = theme;
    this.on = on;
    this.ctx = canvas.getContext("2d");
    this.index = buildIndex(map);
    this.off = document.createElement("canvas");
    this.off.width = this.off.height = GRID;
    this.highlight = null;
    this.rebuildBitmap();
    this.view = { scale: 1, tx: 0, ty: 0 };
    this.w = 0; this.h = 0; this.dpr = 1;
    this.hover = null; this.selected = null;
    this.selectedBlock = null; // block number of a selected sponsored block
    this.plates = sponsorPlates(map); // sponsors' name plates (ADR 0024); empty when nothing is sponsored
    this.pointers = new Map();
    this.dirty = true; this.looping = false; this.interacted = false;
    this.claimed = map.bricks.filter((b) => b.state === "claimed");
    this.glow = map.bricks.filter((b) => b.state === "merged").length <= 3000;
    this.bind();
    this.measure();
    this.reset(false);
  }

  rebuildBitmap() {
    const px = buildBitmap(this.map, this.theme.colors, this.index, this.highlight);
    this.off.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(px.buffer), GRID, GRID), 0, 0);
    this.requestDraw();
  }

  setHighlight(sub) { this.highlight = sub; this.rebuildBitmap(); }

  get minScale() { return Math.min(this.w, this.h) / GRID * 0.9; }
  get maxScale() { return 48; }

  measure() {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, Math.round(r.width)); this.h = Math.max(1, Math.round(r.height));
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.requestDraw();
  }

  onResize() {
    this.measure();
    if (!this.interacted) this.reset(false); else this.clamp();
  }

  clamp() {
    const v = this.view, keep = 80;
    v.scale = Math.min(this.maxScale, Math.max(this.minScale, v.scale));
    const side = GRID * v.scale;
    v.tx = side <= this.w ? (this.w - side) / 2 : Math.min(this.w - keep, Math.max(keep - side, v.tx));
    v.ty = side <= this.h ? (this.h - side) / 2 : Math.min(this.h - keep, Math.max(keep - side, v.ty));
  }

  fitAll() { return fitView({ x0: 0, y0: 0, x1: GRID, y1: GRID }, this.w, this.h, 12); }
  fitSite() {
    const b = allocatedBounds(this.map);
    if (!b) return this.fitAll();
    const pad = 4; // cells of breathing room
    return fitView({ x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad }, this.w, this.h, 32, 30);
  }

  reset(animate = true) { this.goTo(this.fitAll(), animate); }
  site() { this.interacted = true; this.goTo(this.fitSite(), true); }
  /** Centre one cell, close enough to see it as a brick. Used by links such as #P-000042. */
  focusCell(x, y, scale = 18) {
    this.interacted = true;
    const s = Math.min(this.maxScale, Math.max(this.minScale, scale));
    this.goTo({ scale: s, tx: this.w / 2 - (x + 0.5) * s, ty: this.h / 2 - (y + 0.5) * s }, false);
  }

  goTo(target, animate) {
    this.cancelAnim();
    if (!animate || reduceMotion.matches) { Object.assign(this.view, target); this.clamp(); this.requestDraw(); return; }
    const from = { ...this.view }, t0 = performance.now(), dur = 260;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
      // Interpolate scale geometrically so zooming feels even.
      const scale = from.scale * (target.scale / from.scale) ** e;
      const f = (a, b) => a + (b - a) * e;
      this.view = { scale, tx: f(from.tx, target.tx), ty: f(from.ty, target.ty) };
      this.requestDraw();
      this.anim = k < 1 ? requestAnimationFrame(step) : null;
    };
    this.anim = requestAnimationFrame(step);
  }
  cancelAnim() { if (this.anim) cancelAnimationFrame(this.anim); this.anim = null; }

  zoomAt(factor, px, py, animate = false) {
    this.interacted = true;
    const v = this.view;
    const scale = Math.min(this.maxScale, Math.max(this.minScale, v.scale * factor));
    const k = scale / v.scale;
    const target = { scale, tx: px - (px - v.tx) * k, ty: py - (py - v.ty) * k };
    this.goTo(target, animate);
  }
  zoomCentre(factor) { this.zoomAt(factor, this.w / 2, this.h / 2, true); }

  panBy(dx, dy) { this.interacted = true; this.view.tx += dx; this.view.ty += dy; this.clamp(); this.requestDraw(); }

  cellAt(px, py) { return { x: Math.floor((px - this.view.tx) / this.view.scale), y: Math.floor((py - this.view.ty) / this.view.scale) }; }
  hitRadius() { return this.view.scale >= 3 ? 0 : Math.min(4, Math.ceil(2 / this.view.scale)); }
  describe(px, py) { const c = this.cellAt(px, py); return { cell: c, info: describeCell(this.map, this.index, c.x, c.y, this.hitRadius()) }; }

  /* ---- input */
  bind() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => this.down(e));
    c.addEventListener("pointermove", (e) => this.move(e));
    c.addEventListener("pointerup", (e) => this.up(e));
    c.addEventListener("pointercancel", (e) => this.up(e, true));
    c.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { this.hover = null; this.on.hover(null); this.requestDraw(); } });
    c.addEventListener("wheel", (e) => {
      // Plain scrolling belongs to the page. A trackpad pinch arrives with ctrlKey set.
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      this.cancelAnim();
      this.zoomAt(Math.exp(-e.deltaY * unit * 0.01), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    c.addEventListener("keydown", (e) => {
      const step = 64;
      const keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (keys[e.key]) { e.preventDefault(); this.panBy(...keys[e.key]); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); this.zoomCentre(1.5); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); this.zoomCentre(1 / 1.5); }
      else if (e.key === "0") { e.preventDefault(); this.reset(true); }
      else if (e.key === "Escape") this.on.dismiss();
    });
  }

  local(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  down(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.cancelAnim();
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, { ...p, sx: p.x, sy: p.y, t: performance.now(), moved: 0 });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: this.view.scale, world: { x: (mid.x - this.view.tx) / this.view.scale, y: (mid.y - this.view.ty) / this.view.scale } };
    }
    this.canvas.classList.add("dragging");
  }

  move(e) {
    const rec = this.pointers.get(e.pointerId);
    const p = this.local(e);
    if (!rec) {
      if (e.pointerType === "mouse") this.updateHover(p, e);
      return;
    }
    const dx = p.x - rec.x, dy = p.y - rec.y;
    rec.moved = Math.max(rec.moved, Math.hypot(p.x - rec.sx, p.y - rec.sy));
    rec.x = p.x; rec.y = p.y;
    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.view.scale = this.pinch.scale * dist / this.pinch.dist;
      this.view.tx = mid.x - this.pinch.world.x * this.view.scale;
      this.view.ty = mid.y - this.pinch.world.y * this.view.scale;
      this.interacted = true; this.clamp(); this.on.hover(null); this.requestDraw();
    } else if (rec.moved > 4) {
      this.panBy(dx, dy);
      this.on.hover(null);
    }
  }

  up(e, cancelled = false) {
    const rec = this.pointers.get(e.pointerId);
    if (!rec) return;
    this.pointers.delete(e.pointerId);
    this.pinch = null;
    if (!this.pointers.size) this.canvas.classList.remove("dragging");
    if (cancelled || rec.moved > 6 || performance.now() - rec.t > 600) return;
    // A tap or click.
    const p = this.local(e);
    const { cell, info } = this.describe(p.x, p.y);
    if (info?.kind === "brick") {
      this.selected = info.brick;
      this.selectedBlock = null;
      this.on.select(info);
    } else if (info?.sponsored) {
      // A cell with no brick yet, inside a sponsored block: show who sponsors the block.
      this.selected = null;
      this.selectedBlock = info.sponsored.block.block;
      this.on.selectBlock(info);
    } else {
      this.selected = null;
      this.selectedBlock = null;
      this.on.dismiss();
    }
    if (e.pointerType !== "mouse") this.on.hover(info ? { info, x: p.x, y: p.y } : null);
    this.hover = info ? cell : null;
    this.requestDraw();
  }

  updateHover(p) {
    const { cell, info } = this.describe(p.x, p.y);
    const same = this.hover && this.hover.x === cell.x && this.hover.y === cell.y;
    this.hover = info ? cell : null;
    this.on.hover(info ? { info, x: p.x, y: p.y } : null);
    if (!same) this.requestDraw();
  }

  select(brick) { this.selected = brick; this.selectedBlock = null; this.requestDraw(); }
  selectBlock(block) { this.selected = null; this.selectedBlock = block; this.requestDraw(); }

  /* ---- drawing */
  requestDraw() {
    this.dirty = true;
    if (!this.looping) { this.looping = true; requestAnimationFrame((t) => this.frame(t)); }
  }

  get animating() { return this.claimed.length > 0 && !reduceMotion.matches && !document.hidden; }

  frame(t) {
    this.looping = false;
    if (this.dirty || this.animating) this.draw(t);
    this.dirty = false;
    if (this.animating) { this.looping = true; requestAnimationFrame((n) => this.frame(n)); }
  }

  draw(t = 0) {
    const { ctx, w, h, dpr } = this;
    const { scale, tx, ty } = this.view;
    const th = this.theme.css;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.off, tx, ty, GRID * scale, GRID * scale);

    const x0 = Math.max(0, Math.floor(-tx / scale)), y0 = Math.max(0, Math.floor(-ty / scale));
    const x1 = Math.min(GRID, Math.ceil((w - tx) / scale)), y1 = Math.min(GRID, Math.ceil((h - ty) / scale));
    const sx = (x) => tx + x * scale, sy = (y) => ty + y * scale;

    // District outlines (one per allocated block) once cells are big enough to matter.
    if (scale >= 1.6) {
      ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
      for (const e of this.map.epics) {
        ctx.strokeStyle = th.subs[e.subsystem] ?? th.wall;
        for (const b of e.blocks) {
          const bx = (b % 100) * 10, by = Math.floor(b / 100) * 10;
          if (bx + 10 < x0 || bx > x1 || by + 10 < y0 || by > y1) continue;
          ctx.strokeRect(Math.round(sx(bx)) + 0.5, Math.round(sy(by)) + 0.5, Math.round(10 * scale), Math.round(10 * scale));
        }
      }
      ctx.globalAlpha = 1;
    }

    // Cell grid at high zoom.
    if (scale >= 8) {
      ctx.strokeStyle = th.line; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = x0; x <= x1; x++) { const px = Math.round(sx(x)) + 0.5; ctx.moveTo(px, Math.max(0, sy(y0))); ctx.lineTo(px, Math.min(h, sy(y1))); }
      for (let y = y0; y <= y1; y++) { const py = Math.round(sy(y)) + 0.5; ctx.moveTo(Math.max(0, sx(x0)), py); ctx.lineTo(Math.min(w, sx(x1)), py); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }

    this.drawBricks(t, x0, y0, x1, y1);
    this.drawSponsors(x0, y0, x1, y1);
    this.drawWalls();

    // Hover and selection outlines.
    const box = (cx, cy, color, width) => {
      const size = Math.max(scale, 7);
      const px = sx(cx) + scale / 2 - size / 2, py = sy(cy) + scale / 2 - size / 2;
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeRect(px, py, size, size);
    };
    if (this.hover) box(this.hover.x, this.hover.y, th.text, 1.5);
    if (this.selected) box(this.selected.x, this.selected.y, th.ember, 2);
    if (this.selectedBlock != null) {
      const o = blockOrigin(this.selectedBlock);
      ctx.strokeStyle = th.ember; ctx.lineWidth = 2;
      ctx.strokeRect(sx(o.x) - 1, sy(o.y) - 1, 10 * scale + 2, 10 * scale + 2);
    }
  }

  /**
   * Sponsors' names on the wall. A plate is outlined once blocks are large enough to see, and
   * named once there is room. Dim (dashed, grey) while its blocks have unmerged bricks; lit
   * (solid, ember) once every brick is merged. Nothing is drawn for an unsponsored block.
   */
  drawSponsors(x0, y0, x1, y1) {
    const { scale, tx, ty } = this.view;
    if (!this.plates.length || scale < 1.6) return;
    const { ctx } = this;
    const th = this.theme.css;
    ctx.save();
    ctx.font = `500 11px ${this.theme.fontMono}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    const labels = [];
    for (const p of this.plates) {
      if (p.x1 < x0 || p.x0 > x1 || p.y1 < y0 || p.y0 > y1) continue;
      const x = Math.round(tx + p.x0 * scale) + 0.5, y = Math.round(ty + p.y0 * scale) + 0.5;
      const w = Math.round((p.x1 - p.x0) * scale), ht = Math.round((p.y1 - p.y0) * scale);
      ctx.strokeStyle = p.lit ? th.ember : th.muted;
      ctx.globalAlpha = p.lit ? 0.95 : 0.7;
      ctx.lineWidth = p.lit ? 2 : 1;
      ctx.setLineDash(p.lit ? [] : [4, 3]);
      ctx.strokeRect(x, y, w, ht);
      if (scale < 3 || !p.name) continue;
      const text = plateLabel(p.name);
      const pw = ctx.measureText(text).width + 16, ph = 20;
      // The name sits on the plate's top edge, and is kept in view while the plate is.
      const cx = Math.min(this.w - pw / 2 - 6, Math.max(pw / 2 + 6, x + w / 2));
      const cy = Math.min(y + ht, Math.max(y, ph / 2 + 6));
      labels.push({ x: cx, y: cy, w: pw, h: ph, text, lit: p.lit, area: w * ht });
    }
    ctx.setLineDash([]);
    for (const l of placeLabels(labels)) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = th.bg;
      ctx.strokeStyle = l.lit ? th.ember : th.line;
      ctx.lineWidth = 1;
      if (l.lit) { ctx.shadowColor = th.ember; ctx.shadowBlur = 10; }
      ctx.beginPath();
      ctx.roundRect(Math.round(l.x - l.w / 2) + 0.5, Math.round(l.y - l.h / 2) + 0.5, Math.round(l.w), l.h, 5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.fillStyle = l.lit ? th.ember : th.muted;
      ctx.fillText(l.text, Math.round(l.x), Math.round(l.y) + 1);
    }
    ctx.restore();
  }

  drawBricks(t, x0, y0, x1, y1) {
    const { ctx } = this;
    const { scale, tx, ty } = this.view;
    const th = this.theme.css;
    const size = Math.max(scale, 3.5);
    const pulse = reduceMotion.matches ? 1 : 0.5 + 0.5 * Math.sin(t / 650);
    for (const b of this.map.bricks) {
      if (b.x < x0 - 2 || b.x > x1 + 2 || b.y < y0 - 2 || b.y > y1 + 2) continue;
      const px = tx + b.x * scale + scale / 2 - size / 2, py = ty + b.y * scale + scale / 2 - size / 2;
      if (this.highlight && b.subsystem !== this.highlight) ctx.globalAlpha = 0.28;
      if (b.state === "merged") {
        ctx.fillStyle = th.subs[b.subsystem] ?? th.ember;
        if (this.glow) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8; }
        ctx.fillRect(px, py, size, size);
        ctx.shadowBlur = 0;
      } else if (b.state === "review") {
        ctx.fillStyle = th.review;
        ctx.fillRect(px, py, size, size);
      } else if (b.state === "open") {
        ctx.fillStyle = th.open;
        ctx.fillRect(px, py, size, size);
      } else {
        ctx.fillStyle = th.claimed;
        const a = ctx.globalAlpha;
        ctx.globalAlpha = a * (0.45 + 0.55 * pulse);
        ctx.fillRect(px, py, size, size);
        ctx.globalAlpha = a * (0.5 * pulse);
        ctx.fillRect(px - 2, py - 2, size + 4, size + 4);
      }
      ctx.globalAlpha = 1;
    }
  }

  drawWalls() {
    const { ctx, w } = this;
    const { scale, tx, ty } = this.view;
    const th = this.theme.css;
    ctx.save();
    ctx.font = `500 11px ${this.theme.fontMono}`;
    ctx.textBaseline = "middle";
    const rings = this.map.rings;
    for (const r of rings) {
      const a = GRID / 2 - r.half, size = r.half * 2;
      const x = tx + a * scale, y = ty + a * scale, s = size * scale;
      ctx.strokeStyle = r.ring === 0 ? th.keep : th.wall;
      ctx.lineWidth = r.ring === 0 ? 2 : 1.5;
      ctx.globalAlpha = r.ring === 0 ? 0.9 : 0.85;
      ctx.strokeRect(x, y, s, s);
      // Corner towers.
      const t = Math.max(6, Math.min(size * scale * 0.04, 22));
      ctx.fillStyle = th.bg;
      for (const [cx, cy] of [[x, y], [x + s, y], [x, y + s], [x + s, y + s]]) {
        ctx.fillRect(cx - t / 2, cy - t / 2, t, t);
        ctx.strokeRect(cx - t / 2, cy - t / 2, t, t);
      }
      ctx.globalAlpha = 1;
      // Name pill on the top wall, kept in view where it can be.
      const label = r.name;
      const tw = ctx.measureText(label).width, pw = tw + 16, ph = 20;
      if (s < pw + 40 || y < -ph || y > this.h) continue;
      const lo = Math.max(x + pw / 2 + 12, pw / 2 + 8), hi = Math.min(x + s - pw / 2 - 12, w - pw / 2 - 8);
      if (hi < lo) continue;
      const cx = Math.min(hi, Math.max(lo, tx + (GRID / 2) * scale));
      ctx.fillStyle = th.bg;
      ctx.strokeStyle = r.ring === 0 ? th.keep : th.wall;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx - pw / 2, y - ph / 2, pw, ph, 5);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = r.ring === 0 ? th.keep : th.muted;
      ctx.textAlign = "center";
      ctx.fillText(label, cx, y + 0.5);
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ page sections */

function renderHero(map) {
  $("count-merged").textContent = formatNumber(map.counts.merged);
  $("count-goal").textContent = formatNumber(map.goal);
  for (const k of ["open", "claimed", "review", "merged", "planned"]) $(`stat-${k}`).textContent = formatNumber(map.counts[k]);
}

function renderSummary(map) {
  const c = map.counts;
  $("map-summary").textContent =
    `${formatNumber(map.goal)} cells in ${map.rings.length} rings. ${formatNumber(c.planned)} bricks are planned. ` +
    `${formatNumber(c.open)} open, ${formatNumber(c.claimed)} claimed, ${formatNumber(c.review)} in review, ${formatNumber(c.merged)} merged.` +
    sponsoredSummary(map);
}

/** A sentence for screen readers about sponsored blocks, or "" when there are none. */
function sponsoredSummary(map) {
  const b = map.sponsors?.blocks;
  if (!b?.sponsored) return "";
  return ` ${formatNumber(b.sponsored)} block${b.sponsored === 1 ? " is" : "s are"} sponsored, and the sponsor's name is lit on ${formatNumber(b.lit)}. The sponsor page lists them.`;
}

function renderLegend(map, view) {
  const states = [
    ["ground", "Unplanned"], ["planned", "Planned"], ["open", "Open"], ["claimed", "Claimed"], ["review", "In review"], ["merged", "Merged"],
  ];
  const items = states.map(([k, label]) => h("li", {}, h("span", { class: `dot dot-${k}` }), label));
  // Sponsored blocks get a legend entry only when the map has one to show.
  if (map.sponsors?.list?.length) {
    items.push(
      h("li", {}, h("span", { class: "plate-key" }), "Sponsored, still being built"),
      h("li", {}, h("span", { class: "plate-key lit" }), "Sponsored, every brick merged"));
  }
  $("legend-states").replaceChildren(...items);
  const subs = $("legend-subs");
  const present = new Set(map.epics.map((e) => e.subsystem));
  const chips = SUBSYSTEMS.filter((s) => present.has(s)).map((s) => {
    const dot = h("span", { class: "dot" });
    dot.style.background = `var(--sub-${s})`;
    return h("li", {}, h("button", { class: "chip", type: "button", "aria-pressed": "false", "data-sub": s }, dot, subsystemLabel(s)));
  });
  subs.replaceChildren(...chips);
  subs.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-sub]");
    if (!btn) return;
    const on = btn.getAttribute("aria-pressed") !== "true";
    for (const b of subs.querySelectorAll("button")) b.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-pressed", String(on));
    view?.setHighlight(on ? btn.dataset.sub : null);
  });
}

function renderBoot(map) {
  const boot = map.boot ?? [];
  $("boot-summary").textContent = boot.length ? bootSummary(boot) : "";
  const list = $("boot-list");
  if (!boot.length) { list.replaceChildren(h("li", {}, h("p", { class: "empty", text: "No boot checks have been published yet." }))); return; }
  list.replaceChildren(...boot.map((c) => {
    const status = h("span", { class: `boot-status ${c.status}` }, icon(c.status in ICONS ? c.status : "pending"), BOOT_LABELS[c.status] ?? "Pending");
    return h("li", {}, h("span", { text: c.label }), status);
  }));
}

function renderEpics(map) {
  const groups = groupEpicsByRing(map).filter((g) => g.epics.length);
  $("epic-groups").replaceChildren(...groups.map(({ ring, epics }) => {
    const cards = epics.map((e) => {
      const pct = e.planned > 0 ? Math.min(100, (e.merged / e.planned) * 100) : 0;
      const dot = h("span", { class: "dot" });
      dot.style.background = `var(--sub-${e.subsystem})`;
      const bar = h("span", {});
      bar.style.width = `${pct}%`;
      return h("article", { class: "card epic-card" },
        h("div", { class: "epic-top" },
          h("span", { class: "chip chip-static" }, dot, subsystemLabel(e.subsystem)),
          h("span", { class: "epic-id", text: e.id })),
        h("h4", { text: e.title }),
        h("p", { text: e.summary }),
        h("div", { class: "progress", role: "progressbar", "aria-label": `${e.title}: merged of planned`, "aria-valuemin": "0", "aria-valuemax": String(e.planned), "aria-valuenow": String(e.merged) }, bar),
        h("div", { class: "epic-stats" },
          h("span", {}, h("strong", { text: formatNumber(e.merged) }), ` / ${formatNumber(e.planned)} merged`),
          h("span", {}, h("strong", { text: formatNumber(e.specified) }), " specified")));
    });
    return h("div", { class: "ring-group" },
      h("div", { class: "ring-heading" }, h("h3", { text: ring.name }), h("span", { text: `${formatNumber(ring.planned)} planned of ${formatNumber(ring.cells)} cells` })),
      h("div", { class: "epic-grid" }, cards));
  }));
}

/** "@handle" as a link to that player's page, or plain text if the name is not a GitHub handle. */
const playerLink = (handle, cls) => isHandle(handle)
  ? h("a", { class: cls, href: playerUrl(handle), text: `@${handle}` })
  : h("span", { class: cls, text: `@${handle}` });

function renderBuilders(map) {
  const card = $("builders-card");
  const players = map.players ?? [];
  if (!players.length) {
    card.replaceChildren(h("div", { class: "empty-state" },
      h("p", { text: "No one is on the board yet. The first merged brick takes rank 1." }),
      h("a", { class: "btn", href: "yard/", text: "Start in the Yard" })));
    return;
  }
  const rows = players.slice(0, 8).map((p) => {
    const tile = h("span", { class: "avatar", "aria-hidden": "true" }, h("span", { text: p.handle[0].toUpperCase() }));
    const src = avatarUrl(p.handle, 64);
    if (src) {
      const img = h("img", { src, alt: "", width: "32", height: "32", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
      img.addEventListener("error", () => img.remove());
      tile.append(img);
    }
    return h("tr", {},
      h("td", { class: "col-rank", text: String(p.rank) }),
      h("td", { class: "col-who" }, h("a", { class: "who", href: playerUrl(p.handle) }, tile, h("span", { class: "who-name", text: `@${p.handle}` }))),
      h("td", { class: "col-ring" }, h("span", { class: `chip chip-static ring-chip ring-${p.unlocked}`, text: ringName(map, p.unlocked) })),
      h("td", { class: "col-last", text: relativeTime(p.lastAt) }),
      h("td", { class: "col-merged", text: formatNumber(p.merged) }));
  });
  card.replaceChildren(h("table", { class: "board" },
    h("thead", {}, h("tr", {},
      h("th", { class: "col-rank", scope: "col", text: "Rank" }),
      h("th", { scope: "col", text: "Builder" }),
      h("th", { class: "col-ring", scope: "col", text: "Ring unlocked" }),
      h("th", { class: "col-last", scope: "col", text: "Last merge" }),
      h("th", { class: "col-merged", scope: "col", text: "Merged" }))),
    h("tbody", {}, rows)));
  const more = $("builders-more");
  more.textContent = players.length > rows.length ? `See all ${formatNumber(players.length)} builders` : "See every builder's page";
}

function renderRecent(map) {
  const card = $("recent-card");
  if (!map.recent?.length) {
    card.replaceChildren(h("div", { class: "empty-state" },
      h("p", { text: "No merges yet. The first brick is waiting." }),
      h("a", { class: "btn", href: "https://github.com/yafireguy/million-merge/blob/main/docs/playing.md", text: "How to play" })));
    return;
  }
  const now = Date.now();
  card.replaceChildren(h("ul", { class: "recent-list" }, map.recent.map((b) =>
    h("li", {},
      h("a", { class: "recent-id", href: parcelUrl(map.repo, b.id), text: b.id }),
      h("span", { class: "recent-title", text: b.title }),
      h("span", { class: "recent-meta" }, b.builder ? playerLink(b.builder) : null, b.builder && b.mergedAt ? " · " : null, relativeTime(b.mergedAt, now))))));
}

/* ------------------------------------------------------------------ tooltip and panel */

function setupOverlays(stage, map) {
  const tip = $("map-tip"), panel = $("map-panel"), body = $("panel-body"), canvas = $("map-canvas");
  let view = null;

  /** A sponsor's name, as a link when the ledger holds a plain https link for it. */
  const sponsorLink = (sponsor) => {
    const name = sponsorName(sponsor.name);
    return isSponsorUrl(sponsor.url)
      ? h("a", { href: sponsor.url, target: "_blank", rel: "sponsored noopener", text: name })
      : h("span", { text: name });
  };
  /** "Sponsored by <name>", shown for a brick or a cell in a sponsored block. */
  const sponsorLine = (sponsored) => h("p", { class: "panel-sponsor" },
    h("span", { class: `plate-key${sponsored.block.lit ? " lit" : ""}` }), h("span", {}, "Sponsored by ", sponsorLink(sponsored.sponsor)));
  const sponsorTip = (info) => (info.sponsored ? [h("br"), `Sponsored by ${sponsorName(info.sponsored.sponsor.name)}`] : []);

  const tipContent = (info) => {
    if (info.kind === "brick") {
      const b = info.brick;
      const who = b.state === "merged" && b.builder ? `Builder @${b.builder}` : b.claimant ? `Claimed by @${b.claimant}` : null;
      return [
        h("div", { class: "tip-id", text: b.id }),
        h("div", { class: "tip-title", text: b.title }),
        h("p", { class: "tip-meta" },
          h("span", { text: STATE_LABELS[b.state] ?? b.state }), ` · ${info.epic?.title ?? b.epic}`, h("br"),
          `${info.ring?.name ?? ""}${b.class ? ` · ${b.class[0].toUpperCase()}${b.class.slice(1)}` : ""}`,
          who ? h("br") : null, who, sponsorTip(info)),
      ];
    }
    if (info.kind === "planned") {
      return [h("div", { class: "tip-title", text: info.epic.title }), h("p", { class: "tip-meta" }, `Planned, not yet specified · ${info.ring.name}`, sponsorTip(info))];
    }
    return [h("div", { class: "tip-title", text: info.ring.name }), h("p", { class: "tip-meta", text: "Unplanned" })];
  };

  const showTip = (hit) => {
    if (!hit) { tip.hidden = true; return; }
    tip.replaceChildren(...tipContent(hit.info));
    tip.hidden = false;
    const sw = stage.clientWidth, sh = stage.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = hit.x + 16, y = hit.y + 16;
    if (x + tw > sw - 8) x = hit.x - tw - 16;
    if (y + th > sh - 8) y = hit.y - th - 16;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  };

  const closePanel = (refocus = false) => {
    panel.hidden = true;
    view?.select(null);
    view?.selectBlock(null);
    if (refocus) canvas.focus({ preventScroll: true });
  };

  const openPanel = (info) => {
    const b = info.brick;
    const facts = [
      ["Epic", info.epic ? `${info.epic.id} ${info.epic.title}` : b.epic],
      ["Ring", info.ring?.name],
      ["Subsystem", subsystemLabel(b.subsystem)],
      ["Class", b.class ? b.class[0].toUpperCase() + b.class.slice(1) : null],
      ["Act", b.act != null ? String(b.act) : null],
      ["Size", b.size],
      ["Cell", `${b.x}, ${b.y}`, true],
      [b.state === "merged" ? "Builder" : "Claimed by", (b.state === "merged" ? b.builder : b.claimant) && playerLink(b.state === "merged" ? b.builder : b.claimant)],
      ["Merged", b.state === "merged" ? formatDate(b.mergedAt) : null],
      ["Reviews", b.state === "review" ? reviewText(b.review) : null],
      ["Approved by", b.state === "review" && b.review?.by.length ? b.review.by.flatMap((u, i) => [i ? ", " : null, playerLink(u)]) : null],
    ].filter(([, v]) => v);
    const dot = h("span", { class: `dot dot-${b.state}` });
    const links = [h("a", { class: "btn btn-primary", href: parcelUrl(map.repo, b.id), target: "_blank", rel: "noopener" }, "Open the parcel", icon("external"))];
    if (b.prUrl) links.push(h("a", { class: "btn", href: b.prUrl, target: "_blank", rel: "noopener" }, b.pr ? `View pull request #${b.pr}` : "View pull request", icon("external")));
    if (b.log) links.push(h("a", { class: "btn", href: worklogUrl(map.repo, b.id), target: "_blank", rel: "noopener" }, "How it was made", icon("external")));
    if (b.state === "review") links.push(h("a", { class: "btn", href: "review/" }, "Review queue"));
    body.replaceChildren(
      h("p", { class: "panel-id", text: b.id }),
      h("h3", { class: "panel-title", text: b.title }),
      h("span", { class: "badge" }, dot, STATE_LABELS[b.state] ?? b.state),
      info.sponsored ? sponsorLine(info.sponsored) : null,
      h("dl", { class: "panel-facts" }, facts.flatMap(([k, v, mono]) => [h("dt", { text: k }), h("dd", { class: mono ? "mono" : "" }, v)])),
      h("div", { class: "panel-links" }, links));
    panel.setAttribute("aria-label", "Brick details");
    panel.hidden = false;
    $("panel-close").focus({ preventScroll: true });
  };

  /** The panel for a cell that has no brick yet but lies in a sponsored block. */
  const openBlockPanel = (info) => {
    const { sponsor, block } = info.sponsored;
    const facts = [
      ["Epic", `${info.epic.id} ${info.epic.title}`],
      ["Ring", info.ring?.name],
      ["Subsystem", subsystemLabel(info.epic.subsystem)],
      ["Progress", blockProgressText(block)],
      ["Name on the wall", blockLitText(block)],
      ["Sponsor since", formatDay(sponsor.since)],
    ].filter(([, v]) => v);
    body.replaceChildren(
      h("p", { class: "panel-id", text: `Block ${block.block}` }),
      h("h3", { class: "panel-title", text: info.epic.title }),
      h("span", { class: "badge", text: "Sponsored block" }),
      sponsorLine(info.sponsored),
      h("dl", { class: "panel-facts" }, facts.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", {}, v)])),
      h("div", { class: "panel-links" }, h("a", { class: "btn", href: "sponsor/" }, "About sponsored blocks")));
    panel.setAttribute("aria-label", "Sponsored block details");
    panel.hidden = false;
    $("panel-close").focus({ preventScroll: true });
  };

  $("panel-close").addEventListener("click", () => closePanel(true));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanel(true); });

  return {
    attach(v) { view = v; },
    handlers: {
      hover: showTip,
      select: (info) => { showTip(null); view?.select(info.brick); openPanel(info); },
      selectBlock: (info) => { showTip(null); view?.selectBlock(info.sponsored.block.block); openBlockPanel(info); },
      dismiss: () => { if (!panel.hidden) closePanel(false); },
    },
  };
}

/* ------------------------------------------------------------------ boot */

let current = null; // the live MapView, so a retry can replace it

function validate(map) {
  const ok = map && Array.isArray(map.bricks) && Array.isArray(map.epics) && Array.isArray(map.rings) && map.counts;
  if (!ok) throw new Error("The map file is missing expected fields.");
  map.boot ??= [];
  map.recent ??= [];
  map.repo ??= "https://github.com/yafireguy/million-merge";
  // Sponsor data is optional: an older map file, or a broken list, means no sponsors are shown.
  if (!map.sponsors || !Array.isArray(map.sponsors.list)) map.sponsors = { open: false, list: [] };
  return map;
}

async function load() {
  $("load-error").hidden = true;
  const res = await fetch(DATA_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error(`The server answered ${res.status} for ${DATA_URL}.`);
  return validate(await res.json());
}

function start(map) {
  const stage = $("map-stage"), canvas = $("map-canvas");
  renderHero(map); renderSummary(map); renderBoot(map); renderEpics(map); renderBuilders(map); renderRecent(map);

  const overlays = setupOverlays(stage, map);
  const view = new MapView(canvas, stage, map, readTheme(), overlays.handlers);
  overlays.attach(view);
  renderLegend(map, view);
  current = view;
  $("map-loading").hidden = true;

  $("btn-site").addEventListener("click", () => view.site());
  $("btn-reset").addEventListener("click", () => { view.interacted = false; view.reset(true); });
  $("btn-in").addEventListener("click", () => view.zoomCentre(1.6));
  $("btn-out").addEventListener("click", () => view.zoomCentre(1 / 1.6));
  new ResizeObserver(() => view.onResize()).observe(stage);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) view.requestDraw(); });
  if (document.fonts?.ready) document.fonts.ready.then(() => view.requestDraw());

  // A link such as #P-000042 opens the map on that brick.
  const openFromHash = () => {
    const id = brickIdFromHash(location.hash);
    const brick = id && map.bricks.find((b) => b.id === id);
    if (!brick) return;
    $("map").scrollIntoView({ block: "start" });
    view.focusCell(brick.x, brick.y);
    overlays.handlers.select(describeCell(map, view.index, brick.x, brick.y, 0));
  };
  window.addEventListener("hashchange", openFromHash);
  requestAnimationFrame(openFromHash);
}

function showError(err) {
  $("load-error-detail").textContent = err?.message || "Check your connection and try again.";
  $("load-error").hidden = false;
  $("map-loading").hidden = false;
  $("map-loading").textContent = "The map is unavailable.";
  $("map-summary").textContent = "The map could not be loaded.";
}

let started = false;
async function boot() {
  try {
    const map = await load();
    if (started) { location.reload(); return; }
    started = true;
    start(map);
  } catch (err) {
    console.error(err);
    showError(err);
  }
}

$("retry").addEventListener("click", () => { $("map-loading").textContent = "Loading the map"; boot(); });
boot();
