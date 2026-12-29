// The Review page: every brick whose pull request is ready for review, and how many of the
// reviews it needs it has (ADR 0006). Read from data/map.json, which CI builds. No backend:
// reviewing itself happens on GitHub.

import {
  CLASS_LABELS, formatNumber, relativeTime, avatarUrl, playerUrl, brickUrl, parcelUrl, ringName, isHandle,
  reviewText, reviewQueue, reviewerStanding, reviewerFit, reviewerSummary,
} from "./map/lib.js";

import { copyable } from "./setup.js";

const DATA_URL = "../data/map.json";
const REPO = "https://github.com/yafireguy/million-merge";
const STORE_KEY = "million-merge.reviewer";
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
  external: '<path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.4 3.6-5.5 7-5.5s6.2 2.1 7 5.5"/>',
  shield: '<path d="M12 3l7 3v5.5c0 4.2-2.9 7.9-7 9.5-4.1-1.6-7-5.3-7-9.5V6l7-3z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M5 4.5h10.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5z"/><path d="M5 17a3 3 0 0 1 3-3h10.5"/>',
};
function icon(name, size = 16) {
  const span = document.createElement("span");
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstChild;
}

function avatar(handle, size) {
  const tile = h("span", { class: "avatar", "aria-hidden": "true" }, h("span", { text: (handle[0] ?? "?").toUpperCase() }));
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

const playerLink = (handle) => (isHandle(handle)
  ? h("a", { href: playerUrl(handle, "../"), text: `@${handle}` })
  : h("span", { text: `@${handle}` }));

/** The name is a convenience kept in this browser. The page works the same when storage is off. */
const store = {
  get() { try { const v = localStorage.getItem(STORE_KEY); return isHandle(v) ? v : null; } catch { return null; } },
  set(v) { try { if (v) localStorage.setItem(STORE_KEY, v); else localStorage.removeItem(STORE_KEY); } catch { /* private window */ } },
};

let data = null;
let me = null;

/* ------------------------------------------------------------------ one row */

/** Filled and empty pips for "1 of 2"; the text beside them says the same thing. */
function pips(review) {
  if (!review || review.maintainerRequired || review.maintainer) return null;
  return h("span", { class: "pips", "aria-hidden": "true" }, Array.from({ length: review.need }, (_, i) => h("span", { class: i < review.have ? "on" : "" })));
}

function row(map, b, standing) {
  const r = b.review;
  const fit = reviewerFit(map, b, standing);
  const status = r ? reviewText(r) : "Reviews not loaded yet";
  const cls = r?.blocked ? "is-blocked" : r?.ready ? "is-ready" : "";
  return h("li", { class: `rv-row ${cls}` },
    h("div", { class: "rv-main" },
      h("p", { class: "rv-top" },
        h("a", { class: "recent-id", href: brickUrl(b.id, "../"), title: "Show this brick on the map", text: b.id }),
        h("span", { class: `chip chip-static ring-chip ring-${b.ring}`, text: ringName(map, b.ring) }),
        fit ? h("span", { class: `badge rv-fit${fit.counts ? " counts" : ""}` }, fit.counts ? icon("check", 12) : null, fit.text) : null),
      h("h3", { class: "rv-title" }, h("a", { href: parcelUrl(map.repo, b.id), target: "_blank", rel: "noopener", text: b.title })),
      h("p", { class: "rv-meta" },
        b.claimant ? [avatar(b.claimant, 20), playerLink(b.claimant)] : null,
        h("span", { text: [CLASS_LABELS[b.class] ?? b.class, b.size ? `size ${b.size}` : null].filter(Boolean).join(" · ") }))),
    h("div", { class: "rv-side" },
      h("p", { class: "rv-count" }, pips(r), r?.maintainerRequired && !r.blocked ? icon("shield", 14) : null, h("span", { text: status })),
      r?.by.length ? h("p", { class: "rv-by" }, "Approved by ", r.by.flatMap((u, i) => [i ? ", " : null, playerLink(u)])) : null,
      b.prUrl ? h("a", { class: "btn rv-open", href: b.prUrl, target: "_blank", rel: "noopener" }, b.pr ? `Pull request #${b.pr}` : "Pull request", icon("external", 14)) : null));
}

function section(map, id, title, note, bricks, standing, emptyText) {
  if (!bricks.length && !emptyText) return null;
  return h("section", { class: "card list-card rv-card", "aria-labelledby": `${id}-title` },
    h("div", { class: "rv-head" },
      h("h2", { id: `${id}-title`, text: title }),
      h("span", { class: "rv-total", text: formatNumber(bricks.length) })),
    h("p", { class: "card-note", text: note }),
    bricks.length ? h("ul", { class: "rv-list" }, bricks.map((b) => row(map, b, standing))) : h("p", { class: "empty", text: emptyText }));
}

/* ------------------------------------------------------------------ "does my review count?" */

function whoCard(map, standing) {
  const input = h("input", { type: "text", id: "who", class: "find-input", placeholder: "Your GitHub name", autocomplete: "off", autocapitalize: "none", spellcheck: "false", maxlength: "40", value: standing?.handle ?? "" });
  const error = h("p", { class: "rv-who-error", role: "alert", hidden: true, text: "That does not look like a GitHub name. Use letters, numbers and hyphens." });
  const form = h("form", { class: "rv-who-form", novalidate: true },
    h("label", { class: "find", for: "who" }, icon("user"), h("span", { class: "sr-only", text: "Your GitHub name" }), input),
    h("button", { class: "btn btn-primary", type: "submit", text: "Check" }),
    standing ? h("button", { class: "btn", type: "button", id: "forget", text: "Clear" }) : null);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = input.value.trim().replace(/^@/, "");
    if (!isHandle(name)) { error.hidden = false; input.setAttribute("aria-invalid", "true"); input.focus(); return; }
    me = name; store.set(name); render("who");
  });
  form.querySelector("#forget")?.addEventListener("click", () => { me = null; store.set(null); render("who"); });
  return h("section", { class: "card rv-who", "aria-labelledby": "who-title" },
    h("div", { class: "rv-who-text" },
      h("h2", { id: "who-title", text: "Does your review count?" }),
      h("p", { class: "card-note", "aria-live": "polite", text: standing
        ? reviewerSummary(map, standing)
        : "Anyone may read and comment. An approval counts once you have merged enough bricks for the ring: 1 for the Yard, 3 for the Outer Ward." })),
    form, error);
}

/** The game hands out a review and takes the player through it. */
const withTheGame = () => h("section", { class: "card rv-play", "aria-labelledby": "play-title" },
  h("div", {},
    h("h2", { id: "play-title", text: "Let the game take you through it" }),
    h("p", { class: "card-note", text: "In your million-merge folder. It hands you a brick, you try to get past it, ask one question and decide. Nothing is sent for you." })),
  copyable(h("pre", { class: "ws-code", tabindex: "0" }, h("code", { text: "node play review" }))));

/* ------------------------------------------------------------------ page */

function renderPage(map) {
  const q = reviewQueue(map);
  const total = q.needs.length + q.changes.length + q.ready.length;
  const standing = me ? reviewerStanding(map, me) : null;
  const updated = relativeTime(map.generated);

  const head = h("div", { class: "section-head" },
    h("p", { class: "eyebrow", text: "Review" }),
    h("h1", { text: "Bricks waiting for a reviewer" }),
    h("p", { class: "lede", text: "Most of this code was typed by an agent. Review is where a person decides whether it is right. Two counting reviews make a brick in the Yard or the Outer Ward ready to merge; the inner rings also need a maintainer. When it is merged, everybody whose review counted gets the credit." }),
    h("p", { class: "rv-actions" },
      h("a", { class: "btn", href: `${REPO}/blob/main/docs/reviewing.md`, target: "_blank", rel: "noopener" }, icon("book"), "How to review"),
      h("a", { class: "btn", href: `${REPO}/blob/main/docs/adr/0006-player-reviews.md`, target: "_blank", rel: "noopener" }, "Whose reviews count", icon("external", 14)),
      updated ? h("span", { class: "rv-updated", text: `Updated ${updated.toLowerCase()}` }) : null));

  if (!total) {
    return [head, withTheGame(), whoCard(map, standing), h("div", { class: "card empty-state" },
      h("p", { text: "Nothing is waiting for review. A pull request appears here within half an hour of being marked ready." }),
      h("div", { class: "empty-actions" },
        h("a", { class: "btn btn-primary", href: "../play/", text: "Build a brick" }),
        h("a", { class: "btn", href: `${REPO}/blob/main/docs/reviewing.md`, text: "How to review" })))];
  }

  return [head, withTheGame(), whoCard(map, standing),
    section(map, "needs", "Needs review", "Oldest first. Read the brick before the diff.", q.needs, standing, "Every brick in review has the reviews it needs."),
    section(map, "changes", "Changes requested", "A reviewer asked for changes. The author pushes, and the same reviewer looks again.", q.changes, standing),
    section(map, "ready", "Reviewed, waiting to merge", "These have the reviews they need. A maintainer checks the Gate and merges.", q.ready, standing)];
}

function render(focus = null) {
  if (!data) return;
  $("view").replaceChildren(...renderPage(data).filter(Boolean));
  if (focus === "who") $("who")?.focus({ preventScroll: true });
}

async function load() {
  $("load-error").hidden = true;
  const res = await fetch(DATA_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error(`The server answered ${res.status} for the map data.`);
  const map = await res.json();
  if (!map || !Array.isArray(map.bricks) || !Array.isArray(map.rings)) throw new Error("The map file is missing expected fields.");
  map.players ??= [];
  map.ladder ??= [];
  map.maintainers ??= [];
  map.repo ??= REPO;
  return map;
}

async function boot() {
  try {
    data = await load();
    me = store.get();
    render();
  } catch (err) {
    console.error(err);
    $("load-error-detail").textContent = err?.message || "Check your connection and try again.";
    $("load-error").hidden = false;
    $("view").replaceChildren(h("p", { class: "page-loading", text: "The review queue is unavailable." }));
  }
}

$("retry").addEventListener("click", () => { $("view").replaceChildren(h("p", { class: "page-loading", text: "Loading the review queue" })); boot(); });
boot();
