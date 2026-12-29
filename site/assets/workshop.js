// The Workshop page: the drills, level by level. The words about the Workshop are in the HTML.
// The drills come from data/workshop.json, which CI builds from workshop/drills/ in the
// repository, so the page shows exactly what the command line runs. Nothing is tracked here:
// which drills you have passed is kept on your own machine by the command line.

import { timeLabel, startCommand, drillAnchor, drillFromHash, isCourse, safeHref } from "./workshop/lib.js";
import { copyButtons, copyable, h } from "./setup.js";

const DATA_URL = "../data/workshop.json";
const $ = (id) => document.getElementById(id);
/** "Claude Code and Codex", from the course data. */
let toolNames = "your tool";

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
    return h("p", { class: "ws-nonotes" }, `Step-by-step notes for ${toolNames} are not written for this drill yet. Writing them is an open brick on `, h("a", { href: "../map/" }, "the map"), ".");
  }
  return h("div", { class: "ws-notes" }, notes.map((note) => h("details", { class: "ws-note-tool" },
    h("summary", {}, `Step by step with ${note.name}`),
    h("div", { class: "ws-briefing" }, blocks(note.blocks)))));
}

function renderDrill(drill) {
  const summary = h("summary", {},
    h("span", { class: "ws-head" },
      h("h4", {}, drill.skill ?? drill.title, drill.skill ? h("span", { class: "ws-new", text: "New skill" }) : null),
      h("span", { class: "ws-habit", text: drill.skill ? `${drill.title}: ${drill.habit[0].toLowerCase()}${drill.habit.slice(1)}` : drill.habit })),
    h("span", { class: "ws-time", text: `Drill ${drill.id}, ${timeLabel(drill.minutes)}` }));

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
    h("p", { class: "eyebrow", text: `Level ${part.number}` }),
    h("h3", { id: `part-${part.number}`, text: part.title }),
    h("p", { class: "ws-about", text: part.about }),
    h("div", { class: "ws-drills" }, part.drills.map(renderDrill)))));

  $("n-drills").textContent = String(course.drills);
  $("n-time").textContent = timeLabel(course.minutes).replace(/^about /, "");
  $("n-skills").textContent = String(course.parts.flatMap((part) => part.drills).filter((d) => d.skill).length);
}

/** Open the drill the address points at, and bring it into view: at once when the page opens, gliding after a click. */
function openFromHash({ behavior = "auto" } = {}) {
  const id = drillFromHash(location.hash);
  const el = id && $(drillAnchor(id));
  if (!el) return;
  el.open = true;
  el.scrollIntoView({ block: "start", behavior });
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
    openFromHash({ behavior: "instant" });
  } catch (err) {
    $("load-error-detail").textContent = `${err.message} The drills are also listed in the repository, in workshop/README.md.`;
    $("load-error").hidden = false;
    $("course").replaceChildren(h("p", { class: "empty", text: "The drills could not be loaded." }));
  }
}

copyButtons();
$("retry").addEventListener("click", load);
window.addEventListener("hashchange", () => openFromHash());
load();
