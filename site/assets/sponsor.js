// The Sponsor page: what a sponsored block is, the planned prices and how many blocks there are
// (ADR 0024). The words are in the HTML. Every number comes from data/map.json, which CI builds
// from sponsors/prices.yaml, the sponsor ledger and the position ledger. Nothing is sold here.

import {
  formatNumber, formatDay, sponsorPriceRows, sponsorTotals, sponsorRows, sponsorInterestUrl, sponsorTermsUrl,
} from "./map/lib.js";

const DATA_URL = "../data/map.json";
const REPO = "https://github.com/yafireguy/million-merge";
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

const th = (text, cls) => h("th", { scope: "col", class: cls, text });

/* ------------------------------------------------------------------ sections */

/** The status card. It says "not open" unless the price list says, exactly, `open: true`. */
function renderStatus(map, totals) {
  $("interest").setAttribute("href", sponsorInterestUrl(map.repo));
  if (!totals.open) return; // the HTML already says "not open yet"
  $("status").classList.add("is-open");
  $("status-badge").textContent = "Open";
  $("status-title").textContent = "Sponsorship is open";
  const canPay = sponsorPriceRows(map).some((r) => r.pay);
  $("status-text").textContent = canPay
    ? "Choose a ring in the price table below. The seller is YAFG LLC. Payment is taken by Stripe on its own page, so this site never sees your card. At checkout you give the name and the link to show. A maintainer then agrees the blocks with you and records them in the public ledger. To ask a question first, use the form: it is a public GitHub issue."
    : "Start with the form: say which ring or epic you have in mind and how many blocks. It is a public GitHub issue, and a maintainer replies there with the next step. Nothing is paid through this site.";
  $("interest").firstChild.textContent = canPay ? "Ask a question first " : "Ask to sponsor a block ";
  if (canPay) $("interest").classList.remove("btn-primary");
  $("prices-title").textContent = "Prices";
  $("prices-note").textContent = "A brick nearer the kernel takes more skill and more review, so it costs more.";
  const terms = sponsorTermsUrl(map);
  if (terms) {
    $("terms-link").setAttribute("href", terms);
    $("terms-line").hidden = false;
  }
}

/** The last cell of a price row when sponsorship is open: pay for a block, or ask about one. */
function payCell(row, map) {
  if (row.pay) {
    return h("a", { class: "btn btn-primary sp-pay", href: row.pay, target: "_blank", rel: "noopener", "aria-label": `Sponsor a block in ${row.name}, ${row.perBlock}. Opens Stripe` }, "Sponsor a block");
  }
  if (row.free === 0) return h("span", { class: "sp-none", text: "None free" });
  return h("a", { class: "btn sp-pay", href: sponsorInterestUrl(map.repo), "aria-label": `Ask about a block in ${row.name}` }, "Ask");
}

function renderPrices(map, totals) {
  const rows = sponsorPriceRows(map);
  const card = $("prices");
  if (!rows.length) {
    card.replaceChildren(h("p", { class: "empty", text: "No price list has been published yet." }));
    return;
  }
  const perBlock = formatNumber(totals.bricksPerBlock);
  card.replaceChildren(h("table", { class: "board sp-table" },
    h("thead", {}, h("tr", {},
      th("Ring"),
      th("One brick", "sp-num"),
      th(`One block of ${perBlock} bricks`, "sp-num"),
      th("Blocks reserved", "sp-num"),
      th("Sponsored", "sp-num"),
      totals.open ? h("th", { scope: "col", class: "sp-num" }, h("span", { class: "sr-only", text: "Sponsor" })) : null)),
    h("tbody", {}, rows.map((r) => h("tr", {},
      h("td", { class: "sp-ring" }, r.name, h("span", { text: `Ring ${r.ring}` })),
      h("td", { class: "sp-num sp-price", text: r.perBrick }),
      h("td", { class: "sp-num sp-price", text: r.perBlock }),
      h("td", { class: "sp-num", text: formatNumber(r.reserved) }),
      h("td", { class: "sp-num", text: formatNumber(r.sponsored) }),
      totals.open ? h("td", { class: "sp-num" }, payCell(r, map)) : null)))));
}

function renderNumbers(totals) {
  $("n-total").textContent = formatNumber(totals.total);
  $("n-reserved").textContent = formatNumber(totals.reserved);
  $("n-sponsored").textContent = formatNumber(totals.sponsored);
  $("n-lit").textContent = formatNumber(totals.lit);
}

/** A sponsor's name, as a link when the ledger holds a plain https link for it. */
const sponsorLink = (row) => (row.url
  ? h("a", { href: row.url, target: "_blank", rel: "sponsored noopener", text: row.name })
  : h("span", { text: row.name }));

function renderSponsors(map) {
  const rows = sponsorRows(map);
  const card = $("sponsor-list");
  if (!rows.length) {
    card.replaceChildren(h("p", { class: "empty", text: "No block is sponsored yet." }));
    return;
  }
  card.replaceChildren(h("table", { class: "board sp-table" },
    h("thead", {}, h("tr", {},
      th("Sponsor"),
      th("Since"),
      th("Blocks", "sp-num"),
      th("Lit", "sp-num"),
      th("Bricks merged", "sp-num"))),
    h("tbody", {}, rows.map((r) => h("tr", {},
      h("td", { class: "sp-name" }, sponsorLink(r)),
      h("td", { text: formatDay(r.since) }),
      h("td", { class: "sp-num", text: formatNumber(r.blocks) }),
      h("td", { class: "sp-num", text: formatNumber(r.lit) }),
      h("td", { class: "sp-num", text: `${formatNumber(r.merged)} of ${formatNumber(r.bricks)}` }))))));
}

/* ------------------------------------------------------------------ page */

function render(map) {
  const totals = sponsorTotals(map);
  renderStatus(map, totals);
  renderPrices(map, totals);
  renderNumbers(totals);
  renderSponsors(map);
}

async function load() {
  $("load-error").hidden = true;
  const res = await fetch(DATA_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error(`The server answered ${res.status} for the map data.`);
  const map = await res.json();
  if (!map || !Array.isArray(map.rings)) throw new Error("The map file is missing expected fields.");
  if (!map.sponsors || !Array.isArray(map.sponsors.list)) throw new Error("The map file holds no sponsor data. It may be an older copy.");
  map.repo ??= REPO;
  return map;
}

async function boot() {
  try {
    render(await load());
  } catch (err) {
    console.error(err);
    $("load-error-detail").textContent = err?.message || "Check your connection and try again.";
    $("load-error").hidden = false;
    $("prices").replaceChildren(h("p", { class: "empty", text: "The planned prices are unavailable." }));
    $("sponsor-list").replaceChildren(h("p", { class: "empty", text: "The sponsor ledger is unavailable." }));
  }
}

$("retry").addEventListener("click", () => {
  $("prices").replaceChildren(h("p", { class: "empty", text: "Loading the planned prices" }));
  $("sponsor-list").replaceChildren(h("p", { class: "empty", text: "Loading the sponsor ledger" }));
  boot();
});
boot();
