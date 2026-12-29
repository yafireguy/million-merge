// The Builders page: a leaderboard at builders/ and one player at builders/#handle.
// Everything is read from data/map.json, which CI builds from merged bricks. No backend.

import {
  CLASS_LABELS, CLASS_BLURBS, ACT_LABELS, formatNumber, formatDate, relativeTime, parcelUrl, avatarUrl,
  playerUrl, brickUrl, handleFromHash, ringName, playerView, filterPlayers, nextRingText, STATE_LABELS,
} from "./map/lib.js";

const DATA_URL = "../data/map.json";
const GUIDE_URL = "https://github.com/yafireguy/million-merge/blob/main/docs/playing.md";
const $ = (id) => document.getElementById(id);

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
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  shield: '<path d="M12 3l7 3v5.5c0 4.2-2.9 7.9-7 9.5-4.1-1.6-7-5.3-7-9.5V6l7-3z"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.25"/>',
};
function icon(name, size = 16) {
  const span = document.createElement("span");
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstChild;
}

/** A GitHub avatar with a lettered tile behind it, so a failed image still looks finished. */
function avatar(handle, size) {
  const tile = h("span", { class: "avatar", "aria-hidden": "true" }, h("span", { text: handle[0].toUpperCase() }));
  tile.style.width = tile.style.height = `${size}px`;
  tile.style.fontSize = `${Math.round(size * 0.42)}px`;
  const src = avatarUrl(handle, size * 2);
  if (src) {
    const img = h("img", { src, alt: "", width: String(size), height: String(size), loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    tile.append(img);
  }
  return tile;
}

const maintainerBadge = () => h("span", { class: "badge badge-staff" }, icon("shield", 12), "Maintainer");
const ringChip = (map, ring) => h("span", { class: `chip chip-static ring-chip ring-${ring}`, text: ringName(map, ring) });
const topClass = (p) => Object.entries(p.classes).sort((a, b) => b[1] - a[1])[0];

/* ------------------------------------------------------------------ leaderboard */

function leaderboardRows(map, players, now) {
  return players.map((p) => {
    const [cls, n] = topClass(p);
    return h("tr", {},
      h("td", { class: "col-rank", text: String(p.rank) }),
      h("td", { class: "col-who" },
        h("a", { class: "who", href: playerUrl(p.handle, "../") }, avatar(p.handle, 32), h("span", { class: "who-name", text: `@${p.handle}` })),
        p.maintainer ? maintainerBadge() : null),
      h("td", { class: "col-ring" }, ringChip(map, p.unlocked)),
      h("td", { class: "col-class", text: n > 0 ? `${CLASS_LABELS[cls] ?? cls} · ${n}` : "" }),
      h("td", { class: "col-last", text: relativeTime(p.lastAt, now) }),
      h("td", { class: "col-reviewed", text: p.reviewed ? formatNumber(p.reviewed) : "" }),
      h("td", { class: "col-merged", text: formatNumber(p.merged) }));
  });
}

function renderLeaderboard(map) {
  const players = map.players ?? [];
  document.title = "Builders · The Million Merge";
  const head = h("div", { class: "section-head" },
    h("p", { class: "eyebrow", text: "Builders" }),
    h("h1", { text: "Everyone who has laid a brick" }),
    h("p", { class: "lede", text: "Every merged brick counts. Merge 3 to unlock the Outer Ward and 10 to unlock the Inner Ward. Reviews are the bricks of other people that somebody helped to get right. Select a name to see the work behind it." }));

  if (!players.length) {
    return [head, h("div", { class: "card empty-state" },
      h("p", { text: "No one is on the board yet. The first merged brick takes rank 1." }),
      h("a", { class: "btn btn-primary", href: "../play/", text: "Build the first one" }))];
  }

  const body = h("tbody", {});
  const none = h("p", { class: "empty", hidden: true, text: "No builder matches that name." });
  const count = h("p", { class: "board-count", "aria-live": "polite" });
  const input = h("input", { type: "search", id: "find", class: "find-input", placeholder: "Find a builder", autocomplete: "off", spellcheck: "false", "aria-label": "Find a builder by GitHub name" });
  const draw = () => {
    const shown = filterPlayers(players, input.value);
    body.replaceChildren(...leaderboardRows(map, shown, Date.now()));
    none.hidden = shown.length > 0;
    count.textContent = shown.length === players.length
      ? `${formatNumber(players.length)} builder${players.length === 1 ? "" : "s"} · ${formatNumber(map.counts.merged)} bricks merged`
      : `${formatNumber(shown.length)} of ${formatNumber(players.length)} builders`;
  };
  input.addEventListener("input", draw);
  draw();

  const table = h("table", { class: "board" },
    h("thead", {}, h("tr", {},
      h("th", { class: "col-rank", scope: "col", text: "Rank" }),
      h("th", { scope: "col", text: "Builder" }),
      h("th", { class: "col-ring", scope: "col", text: "Ring unlocked" }),
      h("th", { class: "col-class", scope: "col", text: "Most played class" }),
      h("th", { class: "col-last", scope: "col", text: "Last merge" }),
      h("th", { class: "col-reviewed", scope: "col", text: "Reviews" }),
      h("th", { class: "col-merged", scope: "col", text: "Merged" }))),
    body);

  return [head,
    h("div", { class: "board-tools" }, h("label", { class: "find" }, icon("search"), input), count),
    h("div", { class: "card board-card" }, table, none)];
}

/* ------------------------------------------------------------------ one player */

function statTile(label, value, note) {
  return h("div", { class: "stat" }, h("dt", { text: label }), h("dd", { text: value }), note ? h("p", { class: "stat-note", text: note }) : null);
}

function ladder(map, player) {
  const merged = player?.merged ?? 0;
  const steps = map.ladder ?? [];
  const top = steps[steps.length - 1]?.need || 1;
  const fill = h("span", {});
  fill.style.width = `${Math.min(100, (merged / top) * 100)}%`;
  const marks = steps.map((s) => {
    const li = h("li", { class: merged >= s.need ? "reached" : "" },
      h("span", { class: "ladder-need", text: s.need === 0 ? "Start" : `${s.need} merged` }),
      h("span", { class: "ladder-name", text: s.name }));
    li.style.left = `${(s.need / top) * 100}%`;
    return li;
  });
  return h("section", { class: "card ladder-card", "aria-labelledby": "ladder-title" },
    h("h2", { id: "ladder-title", text: "Rings" }),
    h("p", { class: "card-note", text: player ? nextRingText(player) : "A first merge puts you in the Yard." }),
    h("div", { class: "ladder" },
      h("div", { class: "progress", role: "progressbar", "aria-label": "Merged bricks towards the Inner Ward", "aria-valuemin": "0", "aria-valuemax": String(top), "aria-valuenow": String(Math.min(merged, top)) }, fill),
      h("ol", { class: "ladder-marks" }, marks)),
    h("p", { class: "card-foot", text: "The Keep, at the centre, is worked on by maintainers only." }));
}

function classes(player) {
  const max = Math.max(1, ...Object.values(player.classes));
  return h("section", { class: "card", "aria-labelledby": "classes-title" },
    h("h2", { id: "classes-title", text: "Classes" }),
    h("p", { class: "card-note", text: "The kind of work each merged brick was." }),
    h("ul", { class: "bars" }, Object.entries(player.classes).map(([cls, n]) => {
      const bar = h("span", {});
      bar.style.width = `${(n / max) * 100}%`;
      return h("li", { class: n ? "" : "zero" },
        h("span", { class: "bar-label" }, h("strong", { text: CLASS_LABELS[cls] ?? cls }), h("span", { text: CLASS_BLURBS[cls] ?? "" })),
        h("span", { class: "bar-track", "aria-hidden": "true" }, bar),
        h("span", { class: "bar-value", text: formatNumber(n) }));
    })));
}

function curriculum(player) {
  const done = new Set(player.acts);
  const acts = Object.entries(ACT_LABELS).map(([n, label]) =>
    h("li", { class: done.has(Number(n)) ? "done" : "" },
      h("span", { class: "act-num", text: String(n).padStart(2, "0") }),
      h("span", { class: "act-name", text: label }),
      h("span", { class: "sr-only", text: done.has(Number(n)) ? " (practised)" : " (not yet)" })));
  return h("section", { class: "card", "aria-labelledby": "acts-title" },
    h("h2", { id: "acts-title", text: "Curriculum" }),
    h("p", { class: "card-note", text: `${done.size} of ${acts.length} acts practised in merged work.` }),
    h("ol", { class: "acts" }, acts));
}

function brickList(map, bricks, kind) {
  const now = Date.now();
  return h("ul", { class: "recent-list brick-list" }, bricks.map((b) => {
    const epic = map.epics.find((e) => e.id === b.epic);
    const meta = kind === "reviewed"
      ? [b.builder ? `Built by @${b.builder}` : null, b.mergedAt ? formatDate(b.mergedAt) : null]
      : kind === "merged"
      ? [epic?.title, b.mergedAt ? formatDate(b.mergedAt) : null]
      : [STATE_LABELS[b.state], epic?.title];
    return h("li", {},
      h("a", { class: "recent-id", href: brickUrl(b.id, "../"), title: "Show this brick on the map", text: b.id }),
      h("span", { class: "recent-title" },
        h("a", { href: b.prUrl ?? parcelUrl(map.repo, b.id), text: b.title })),
      h("span", { class: "recent-meta", text: meta.filter(Boolean).join(" · "), title: kind !== "active" ? relativeTime(b.mergedAt, now) : null }));
  }));
}

const reviewedCard = (map, view) => (view.reviewed.length
  ? h("section", { class: "card list-card", "aria-labelledby": "reviewed-title" },
    h("h2", { id: "reviewed-title", text: "Reviewed bricks" }),
    h("p", { class: "card-note", text: "Built by somebody else, read and approved here before the merge." }),
    brickList(map, view.reviewed, "reviewed"))
  : null);

function renderPlayer(map, handle) {
  const view = playerView(map, handle);
  const p = view.player;
  document.title = `@${view.handle} · The Million Merge`;

  const back = h("a", { class: "back", href: "./" }, icon("back"), "All builders");
  const header = h("header", { class: "player-head" },
    avatar(view.handle, 72),
    h("div", { class: "player-id" },
      h("p", { class: "eyebrow", text: "Builder" }),
      h("h1", {}, `@${view.handle}`, p?.maintainer ? maintainerBadge() : null),
      h("p", { class: "player-sub" },
        p ? `Rank ${p.rank} of ${formatNumber(view.total)}` : "Not on the board yet",
        p?.firstAt ? ` · building since ${formatDate(p.firstAt)}` : "")),
    h("a", { class: "btn", href: `https://github.com/${encodeURIComponent(view.handle)}`, target: "_blank", rel: "noopener" }, "GitHub profile", icon("external")));

  if (!p) {
    const parts = [back, header,
      h("div", { class: "card empty-state" },
        h("p", { text: `@${view.handle} has no merged bricks yet. A first merge puts a name on the map for good.` }),
        h("div", { class: "empty-actions" },
          h("a", { class: "btn btn-primary", href: "../play/", text: "Build your first brick" }),
          h("a", { class: "btn", href: GUIDE_URL, text: "How to claim a brick" })))];
    if (view.active.length) parts.push(h("section", { class: "card list-card", "aria-labelledby": "active-title" }, h("h2", { id: "active-title", text: "In progress" }), brickList(map, view.active, "active")));
    parts.push(reviewedCard(map, view));
    return parts.filter(Boolean);
  }

  const stats = h("dl", { class: "stat-row player-stats" },
    statTile("Bricks merged", formatNumber(p.merged)),
    statTile("Rank", `#${p.rank}`, `of ${formatNumber(view.total)}`),
    statTile("Ring unlocked", ringName(map, p.unlocked).replace(/^The /, "")),
    statTile("Bricks reviewed", formatNumber(p.reviewed ?? 0)));

  const parts = [back, header, stats,
    h("div", { class: "player-grid" }, ladder(map, p), classes(p), curriculum(p))];
  if (view.active.length) {
    parts.push(h("section", { class: "card list-card", "aria-labelledby": "active-title" },
      h("h2", { id: "active-title", text: "In progress" }), brickList(map, view.active, "active")));
  }
  parts.push(h("section", { class: "card list-card", "aria-labelledby": "merged-title" },
    h("h2", { id: "merged-title", text: "Merged bricks" }),
    h("p", { class: "card-note" }, icon("pin", 14), " Select a brick id to find the brick on the map."),
    brickList(map, view.merged, "merged")));
  parts.push(reviewedCard(map, view));
  return parts.filter(Boolean);
}

/* ------------------------------------------------------------------ boot */

let data = null;

function render(moveFocus = false) {
  if (!data) return;
  const handle = handleFromHash(location.hash);
  const view = $("view");
  view.replaceChildren(...(handle ? renderPlayer(data, handle) : renderLeaderboard(data)));
  if (moveFocus) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); }
}

async function load() {
  $("load-error").hidden = true;
  const res = await fetch(DATA_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error(`The server answered ${res.status} for the map data.`);
  const map = await res.json();
  if (!map || !Array.isArray(map.bricks) || !Array.isArray(map.epics) || !Array.isArray(map.rings) || !map.counts) {
    throw new Error("The map file is missing expected fields.");
  }
  map.players ??= [];
  map.ladder ??= [];
  map.repo ??= "https://github.com/yafireguy/million-merge";
  return map;
}

async function boot() {
  try {
    data = await load();
    render();
  } catch (err) {
    console.error(err);
    $("load-error-detail").textContent = err?.message || "Check your connection and try again.";
    $("load-error").hidden = false;
    $("view").replaceChildren(h("p", { class: "page-loading", text: "The builders list is unavailable." }));
  }
}

window.addEventListener("hashchange", () => render(true));
$("retry").addEventListener("click", () => { $("view").replaceChildren(h("p", { class: "page-loading", text: "Loading the builders" })); boot(); });
boot();
