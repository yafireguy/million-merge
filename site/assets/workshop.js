// The Workshop page: the course, drill by drill. The words about the Workshop are in the HTML.
// The drills come from data/workshop.json, which CI builds from workshop/drills/ in the
// repository, so the page shows exactly what the command line runs. Nothing is tracked here:
// which drills you have passed is kept on your own machine by the command line.

import { timeLabel, startCommand, drillAnchor, drillFromHash, isCourse, safeHref, systemOf, copyTextOf } from "./workshop/lib.js";

const DATA_URL = "../data/workshop.json";
const $ = (id) => document.getElementById(id);
/** "Claude Code and Codex", from the course data. */
let toolNames = "your tool";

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

/* ------------------------------------------------------------------ copy buttons */

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  copy: ["M9 9h10v11H9z", "M5 15V4h10"],
  done: ["M5 12.5l4.5 4.5L19 7.5"],
};

function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const d of ICONS[name]) { const path = document.createElementNS(SVG, "path"); path.setAttribute("d", d); svg.append(path); }
  return svg;
}

/** Put text on the clipboard. The older way is kept for browsers and pages that refuse the newer one. */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h("textarea", { readonly: true, "aria-hidden": "true", style: "position:fixed;top:0;left:0;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

/** A code box with a Copy button in its top right corner. Returns the wrapper to put in the page. */
function copyable(pre) {
  const label = h("span", { text: "Copy" });
  const button = h("button", { class: "ws-copy", type: "button", "aria-label": "Copy to the clipboard" }, icon("copy"), label);
  let timer = 0;
  button.addEventListener("click", async () => {
    const ok = await copy(copyTextOf(pre.textContent));
    button.dataset.state = ok ? "done" : "failed";
    label.textContent = ok ? "Copied" : "Select and copy";
    button.replaceChild(icon(ok ? "done" : "copy"), button.firstChild);
    button.setAttribute("aria-label", ok ? "Copied to the clipboard" : "Could not copy. Select the text and copy it yourself.");
    clearTimeout(timer);
    timer = setTimeout(() => {
      delete button.dataset.state;
      label.textContent = "Copy";
      button.replaceChild(icon("copy"), button.firstChild);
      button.setAttribute("aria-label", "Copy to the clipboard");
    }, 2000);
  });
  return h("div", { class: "ws-copyable" }, pre, button);
}

/** Give every code box written in the page itself a Copy button. */
function copyButtons(root = document) {
  for (const pre of root.querySelectorAll("pre")) {
    if (pre.parentElement.classList.contains("ws-copyable")) continue;
    const place = document.createComment("");
    pre.replaceWith(place);
    place.replaceWith(copyable(pre));
  }
}

/* ------------------------------------------------------------------ system tabs */

/** Turn each group of panels into tabs, and open the one for the visitor's own system. */
function systemTabs() {
  const mine = systemOf(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);
  document.querySelectorAll("[data-tabs]").forEach((group, g) => {
    const panels = [...group.querySelectorAll(":scope > [data-tab]")];
    const tabs = panels.map((panel, i) => {
      panel.id ||= `tabs-${g}-panel-${i}`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", `tabs-${g}-tab-${i}`);
      panel.querySelector(".ws-tab-title")?.setAttribute("hidden", "");
      return h("button", { type: "button", role: "tab", id: `tabs-${g}-tab-${i}`, "aria-controls": panel.id, text: panel.dataset.tab });
    });
    const select = (at, focus = false) => {
      tabs.forEach((tab, i) => {
        tab.setAttribute("aria-selected", String(i === at));
        tab.tabIndex = i === at ? 0 : -1;
        panels[i].hidden = i !== at;
      });
      if (focus) tabs[at].focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => select(i));
      tab.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        select((i + step + tabs.length) % tabs.length, true);
      });
    });
    group.prepend(h("div", { class: "ws-tablist", role: "tablist", "aria-label": group.dataset.tabs }, tabs));
    select(Math.max(0, panels.findIndex((panel) => panel.dataset.tab === mine)));
  });
}

/* ------------------------------------------------------------------ briefings */

/** The pieces of a line: text, code, bold, italic and links. */
function inline(pieces) {
  return (pieces ?? []).map((p) => {
    if (p.t === "code") return h("code", { text: p.v });
    if (p.t === "b") return h("strong", {}, inline(p.text));
    if (p.t === "i") return h("em", {}, inline(p.text));
    if (p.t === "a") return safeHref(p.href) ? h("a", { href: p.href }, inline(p.text)) : h("span", {}, inline(p.text));
    return document.createTextNode(p.v ?? "");
  });
}

/** A briefing's blocks. Its "##" headings sit under the drill's own heading, so they go down two levels. */
function blocks(list) {
  return (list ?? []).map((b) => {
    if (b.t === "h") return h(`h${Math.min(6, b.level + 3)}`, {}, inline(b.text));
    if (b.t === "p") return h("p", {}, inline(b.text));
    if (b.t === "code") return copyable(h("pre", { tabindex: "0" }, h("code", { text: b.text })));
    if (b.t === "quote") return h("blockquote", {}, blocks(b.blocks));
    if (b.t === "ol" || b.t === "ul") return h(b.t, {}, b.items.map((item) => h("li", {}, blocks(item))));
    return null;
  });
}

/* ------------------------------------------------------------------ the course */

/** A drill's step-by-step notes, one fold-out per tool. With none written yet, the page says so. */
function renderNotes(drill) {
  const notes = drill.notes ?? [];
  if (notes.length === 0) {
    return h("p", { class: "ws-nonotes" }, `Step-by-step notes for ${toolNames} are not written for this drill yet. Writing them is an open parcel on `, h("a", { href: "../#map" }, "the map"), ".");
  }
  return h("div", { class: "ws-notes" }, notes.map((note) => h("details", { class: "ws-note-tool" },
    h("summary", {}, `Step by step with ${note.name}`),
    h("div", { class: "ws-briefing" }, blocks(note.blocks)))));
}

function renderDrill(drill) {
  const summary = h("summary", {},
    h("span", { class: "ws-num", text: drill.id }),
    h("span", { class: "ws-head" },
      h("h4", { text: drill.title }),
      h("span", { class: "ws-habit", text: drill.habit })),
    h("span", { class: "ws-time", text: timeLabel(drill.minutes) }));

  const body = h("div", { class: "ws-body" },
    h("dl", { class: "ws-facts" },
      h("div", {}, h("dt", { text: "You hand in" }), h("dd", {}, inline(drill.handIn))),
      h("div", {}, h("dt", { text: "Start it, in the million-merge folder" }), h("dd", {}, copyable(h("pre", { class: "ws-code", tabindex: "0" }, h("code", { text: startCommand(drill.id) })))))),
    h("div", { class: "ws-briefing" }, blocks(drill.briefing)),
    renderNotes(drill),
    drill.source ? h("p", { class: "ws-source" }, h("a", { href: drill.source }, "This drill's files on GitHub")) : null);

  return h("details", { class: "ws-drill", id: drillAnchor(drill.id) }, summary, body);
}

function renderCourse(course) {
  toolNames = (course.tools ?? []).join(" and ") || "your tool";
  const root = $("course");
  root.replaceChildren(...course.parts.map((part) => h("section", { class: "ws-part", "aria-labelledby": `part-${part.number}` },
    h("p", { class: "eyebrow", text: `Part ${part.number}` }),
    h("h3", { id: `part-${part.number}`, text: part.title }),
    h("p", { class: "ws-about", text: part.about }),
    h("div", { class: "ws-drills" }, part.drills.map(renderDrill)))));

  $("n-drills").textContent = String(course.drills);
  $("n-time").textContent = timeLabel(course.minutes).replace(/^about /, "");
  $("n-parts").textContent = String(course.parts.length);
}

/** Open the drill the address points at, and bring it into view. */
function openFromHash() {
  const id = drillFromHash(location.hash);
  const el = id && $(drillAnchor(id));
  if (!el) return;
  el.open = true;
  el.scrollIntoView({ block: "start" });
}

/* ------------------------------------------------------------------ loading */

async function load() {
  $("load-error").hidden = true;
  try {
    const res = await fetch(DATA_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error(`The server answered ${res.status}.`);
    const course = await res.json();
    if (!isCourse(course)) throw new Error("The course data is not in the shape this page expects.");
    renderCourse(course);
    openFromHash();
  } catch (err) {
    $("load-error-detail").textContent = `${err.message} The drills are also listed in the repository, in workshop/README.md.`;
    $("load-error").hidden = false;
    $("course").replaceChildren(h("p", { class: "empty", text: "The drills could not be loaded." }));
  }
}

systemTabs();
copyButtons();
$("retry").addEventListener("click", load);
window.addEventListener("hashchange", openFromHash);
load();
