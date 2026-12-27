// The Yard: overview and level pages, with hash routing.
//   #/            the ten levels as a path
//   #/level/4     one level: brief, editor, results

import { levels, getLevel, levelAfter, levelBefore } from "./engine/levels/index.js";
import { store } from "./store.js";
import { h, icon, inline, rich, clear } from "./dom.js";
import { PANELS, errorCard } from "./panels.js";
import { createEditor, preloadEditor } from "./editor.js";
import { createRunner, TIMEOUT_MESSAGE } from "./runner.js";

const app = document.getElementById("app");
const announcer = document.getElementById("announcer");
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const TOTAL = levels.length;

let runner = null;
let teardown = null; // cleans up the current view before the next one renders
let flushSave = null; // writes unsaved editor contents, if a level is open

const announce = (text) => {
  if (announcer) announcer.textContent = text;
};

// A level is open once the one before it in the list is done. The store only
// knows ids, and ids may have gaps, so "the one before" is looked up here.
const isOpen = (level) => store.isOpen(level.id) || Boolean(levelBefore(level.id) && store.isDone(levelBefore(level.id).id));
// "Level 3 of 10" only makes sense while the numbers run 1..N without gaps.
const numbered = (level) => (levels[TOTAL - 1].id === TOTAL ? `Level ${level.id} of ${TOTAL}` : `Level ${level.id}`);
const finaleLevel = () => levels.find((l) => l.finale) ?? null;
const stateOf = (level) => (store.isDone(level.id) ? "done" : isOpen(level) ? "ready" : "locked");
const STATE_LABEL = { done: "Done", ready: "Ready", locked: "Locked" };
const nextTodo = () => levels.find((l) => !store.isDone(l.id)) ?? null;

// ---------------------------------------------------------------- overview

function progressBar() {
  const done = store.doneCount();
  return h(
    "div",
    { class: "progress", role: "img", "aria-label": `${done} of ${TOTAL} levels complete` },
    levels.map((l) => h("span", { class: `progress-seg ${store.isDone(l.id) ? "is-done" : ""}` })),
  );
}

function levelNode(level) {
  const state = stateOf(level);
  const href = `#/level/${level.id}`;
  const marker = h("span", { class: "node-marker", "aria-hidden": "true" }, state === "done" ? icon("check", { size: 18 }) : state === "locked" ? icon("lock", { size: 16 }) : String(level.id));
  const body = h(
    "div",
    { class: "node-body" },
    h("div", { class: "node-top" }, h("span", { class: "eyebrow" }, `Level ${level.id}`), h("span", { class: `chip chip-state-${state}` }, STATE_LABEL[state])),
    h("h3", null, state === "locked" ? level.title : h("a", { href }, level.title)),
    h("p", null, level.summary),
    state === "locked"
      ? h("a", { class: "link-button", href, "aria-label": `Skip ahead to level ${level.id}: ${level.title}` }, "Skip ahead")
      : state === "done"
        ? h("a", { class: "link-button", href }, "Open again")
        : h("a", { class: "btn btn-primary btn-sm", href }, level.id === 1 && store.doneCount() === 0 ? "Start" : "Open", icon("arrowRight")),
  );
  return h("li", { class: `node node-${state}` }, marker, body);
}

function renderOverview() {
  document.title = "Inside an agent · The Million Merge";
  const done = store.doneCount();
  const todo = nextTodo();
  const frag = h("div", { class: "wrap overview" });

  let cta;
  if (done === 0) cta = h("a", { class: "btn btn-primary", href: "#/level/1" }, "Start level 1", icon("arrowRight"));
  else if (todo) cta = h("a", { class: "btn btn-primary", href: `#/level/${todo.id}` }, `Continue with level ${todo.id}`, icon("arrowRight"));
  else if (finaleLevel()) cta = h("a", { class: "btn btn-primary", href: finaleLevel().finale.primary.href }, finaleLevel().finale.primary.label, icon("external"));
  else cta = null;

  frag.append(
    h(
      "section",
      { class: "intro" },
      h("p", { class: "eyebrow" }, "Inside an agent"),
      h("h1", null, "Build an agent in ten short levels"),
      h(
        "p",
        { class: "lede" },
        "What does an agent do between your message and its answer? You find out by building one. You do not need this to play the game, and it makes everything your agent does easier to follow. Each level asks for a few lines of JavaScript and shows you exactly what they do: every message sent, every tool run, every token counted. By the end you will have built the working parts of an agent harness yourself.",
      ),
      h(
        "ul",
        { class: "facts" },
        h("li", null, icon("check"), "Runs in your browser"),
        h("li", null, icon("check"), "No account, no API key, no cost"),
        h("li", null, icon("check"), "A scripted model, so every run is repeatable"),
      ),
    ),
    h(
      "section",
      { class: "card progress-card", "aria-label": "Your progress" },
      h("div", { class: "progress-head" }, h("div", null, h("p", { class: "eyebrow" }, "Progress"), h("p", { class: "progress-count" }, h("strong", null, String(done)), ` of ${TOTAL} levels complete`)), cta),
      progressBar(),
      done === TOTAL ? h("p", { class: "muted" }, "You have finished all ten levels.") : null,
      !store.persistent ? h("p", { class: "muted" }, "This browser is blocking storage, so progress will last only until you close the page.") : null,
      done > 0 || levels.some((l) => store.getCode(l.id) !== null) ? resetProgressButton() : null,
    ),
  );

  const track = h("section", { class: "track", "aria-label": "Levels" });
  let act = null;
  let list = null;
  for (const level of levels) {
    if (level.act !== act) {
      act = level.act;
      list = h("ol", { class: "nodes" });
      track.append(h("div", { class: "act" }, h("h2", { class: "eyebrow act-title" }, act), list));
    }
    list.append(levelNode(level));
  }
  frag.append(track);

  clear(app).append(frag);
  return () => {};
}

function resetProgressButton() {
  const button = h("button", { type: "button", class: "link-button reset-progress" }, "Reset all progress");
  let armed = null;
  button.addEventListener("click", () => {
    if (!armed) {
      button.textContent = "Select again to erase progress and saved code";
      armed = setTimeout(() => {
        armed = null;
        button.textContent = "Reset all progress";
      }, 4000);
      return;
    }
    clearTimeout(armed);
    store.reset();
    route();
    announce("Progress was reset.");
  });
  return button;
}

// ------------------------------------------------------------------- level

function synthetic(level, error) {
  return {
    levelId: level.id,
    passed: false,
    error,
    checks: level.checks.map((c) => ({ name: c.name, pass: false, detail: "Not run." })),
    spotlight: null,
    logs: [],
    artifacts: [],
    runs: [],
  };
}

function debriefCard(level) {
  const next = levelAfter(level.id);
  const card = h("section", { class: "card debrief", tabindex: "-1", "aria-label": "Level complete" });
  card.append(
    h("div", { class: "debrief-head" }, h("span", { class: "debrief-badge" }, icon("check", { size: 18 })), h("div", null, h("p", { class: "eyebrow" }, `Level ${level.id} complete`), h("h2", null, level.title))),
    h("div", { class: "debrief-cols" }, h("div", null, h("h3", null, "What you just built"), rich(level.debrief.built)), h("div", null, h("h3", null, "The real thing in Keep OS"), rich(level.debrief.real), h("p", null, h("a", { href: level.debrief.link.href, target: "_blank", rel: "noopener" }, level.debrief.link.label, " ", icon("external", { size: 14 }))))),
  );
  if (level.scenarios) {
    card.append(
      h("h3", null, "Part A, explained"),
      h(
        "ul",
        { class: "verdicts" },
        level.scenarios.map((s) => h("li", null, h("span", { class: `chip ${s.adr ? "chip-ok" : "chip-muted"}` }, s.adr ? "Write an ADR" : "No ADR"), h("div", null, h("div", null, s.text), h("div", { class: "muted" }, s.because)))),
      ),
    );
  }
  if (level.finale) {
    card.append(
      h(
        "div",
        { class: "finale" },
        h("h2", null, level.finale.title),
        h("p", null, level.finale.text),
        h(
          "div",
          { class: "actions" },
          h("a", { class: "btn btn-primary", href: level.finale.primary.href }, level.finale.primary.label, icon("arrowRight")),
          h("a", { class: "btn", href: level.finale.secondary.href }, level.finale.secondary.label),
        ),
      ),
    );
  }
  if (next) {
    // After the finale the Gate is the main action, so the next level is offered quietly.
    const kind = level.finale ? "btn" : "btn btn-primary";
    card.append(h("div", { class: "actions" }, h("a", { class: kind, href: `#/level/${next.id}` }, `Next level: ${next.title}`, icon("arrowRight")), h("a", { class: "btn", href: "#/" }, "All levels")));
  }
  return card;
}

function briefPane(level) {
  const pane = h("section", { class: "brief", "aria-label": "Brief" });
  pane.append(h("h2", null, "Why this matters"), rich(level.why), h("h2", null, "Your task"), rich(level.task));

  if (level.api && level.api.length) {
    pane.append(
      h("h2", null, "What you have"),
      h("dl", { class: "api" }, level.api.flatMap(([sig, text]) => [h("dt", null, h("code", null, sig)), h("dd", null, inline(text))])),
    );
  }

  const hintList = h("ol", { class: "hints" });
  const hintButton = h("button", { type: "button", class: "btn btn-sm" }, icon("hint"));
  const hintLabel = h("span");
  hintButton.append(hintLabel);
  let shown = Math.min(store.getHints(level.id), level.hints.length);
  const paintHints = () => {
    clear(hintList);
    level.hints.slice(0, shown).forEach((text) => hintList.append(h("li", null, inline(text))));
    hintList.hidden = shown === 0;
    if (shown >= level.hints.length) hintButton.hidden = true;
    else hintLabel.textContent = shown === 0 ? "Show a hint" : `Show another hint (${shown + 1} of ${level.hints.length})`;
  };
  hintButton.addEventListener("click", () => {
    shown += 1;
    store.setHints(level.id, shown);
    paintHints();
    announce(`Hint ${shown}: ${level.hints[shown - 1].replace(/`/g, "")}`);
  });
  paintHints();
  pane.append(h("h2", null, "Hints"), h("p", { class: "muted" }, `${level.hints.length} hints, from a nudge to nearly the answer. They appear one at a time.`), hintList, hintButton);
  return pane;
}

function renderLevel(id) {
  const level = getLevel(id);
  if (!level) return renderMissing();
  document.title = `Level ${level.id}: ${level.title} · Inside an agent`;

  const skipped = !isOpen(level);
  store.markOpened(level.id);
  if (!runner) runner = createRunner();

  let editor = null;
  let result = null;
  let running = false;
  let alive = true;
  let saveTimer = null;
  let activeTab = level.tabs[0];
  let nearLine = null;
  let animateFiles = false;

  const prev = levelBefore(level.id);
  const next = levelAfter(level.id);

  // Header
  const doneChip = h("span", { class: "chip chip-state-done", hidden: !store.isDone(level.id) }, "Done");
  const head = h(
    "header",
    { class: "level-head" },
    h("a", { class: "back", href: "#/" }, icon("arrowLeft"), "All levels"),
    h(
      "div",
      { class: "level-title" },
      h("p", { class: "eyebrow" }, `${level.act} · ${numbered(level)}`),
      h("h1", null, level.title, " ", doneChip),
    ),
    h(
      "nav",
      { class: "level-nav", "aria-label": "Levels" },
      prev ? h("a", { class: "btn btn-sm", href: `#/level/${prev.id}`, "aria-label": `Previous level: ${prev.title}` }, icon("arrowLeft"), "Previous") : null,
      next ? h("a", { class: "btn btn-sm", href: `#/level/${next.id}`, "aria-label": `${isOpen(next) ? "Next level" : "Skip ahead to"}: ${next.title}` }, isOpen(next) ? "Next" : "Skip ahead", icon("arrowRight")) : null,
    ),
  );

  // Editor
  const mount = h("div", { class: "editor-mount" }, h("p", { class: "editor-loading muted" }, "Loading the editor."));
  const saveNote = h("span", { class: "save-note muted", "aria-live": "off" });
  const runButton = h("button", { type: "button", class: "btn btn-primary run-button" });
  const resetButton = h("button", { type: "button", class: "btn btn-sm" }, icon("reset"), h("span", null, "Reset code"));
  const paintRun = () => {
    clear(runButton);
    runButton.disabled = running || !editor;
    if (running) runButton.append(h("span", { class: "spinner", "aria-hidden": "true" }), "Running");
    else runButton.append(icon("play"), "Run", h("kbd", null, isMac ? "Cmd" : "Ctrl", " Enter"));
  };
  paintRun();

  const editorCard = h(
    "section",
    { class: "editor-card", "aria-label": "Editor" },
    h("div", { class: "editor-bar" }, h("span", { class: "file-tab" }, icon("file", { size: 14 }), "your-code.js"), saveNote, h("div", { class: "editor-actions" }, resetButton, runButton)),
    mount,
    h("p", { class: "editor-foot muted" }, "Tab inserts two spaces. Press Esc, then Tab, to leave the editor with the keyboard."),
  );

  // Results
  const debriefSlot = h("div", { class: "debrief-slot" });
  const tablist = h("div", { class: "tabs", role: "tablist", "aria-label": "Results" });
  const panel = h("div", { class: "panel", role: "tabpanel", tabindex: "0" });
  const tabButtons = new Map();

  const paintTabs = () => {
    for (const [name, button] of tabButtons) {
      const selected = name === activeTab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (name === "checks") {
        const badge = button.querySelector(".tab-badge");
        if (result) {
          const passed = result.checks.filter((c) => c.pass).length;
          badge.textContent = `${passed}/${result.checks.length}`;
          badge.className = `tab-badge ${result.passed ? "is-pass" : "is-fail"}`;
          badge.hidden = false;
        } else badge.hidden = true;
      }
    }
    panel.setAttribute("aria-labelledby", `tab-${activeTab}`);
  };
  const paintPanel = () => {
    const options = { onGoToLine: (line) => editor && editor.goToLine(line), nearLine, animate: animateFiles };
    clear(panel).append(PANELS[activeTab].render(level, result, options));
    panel.scrollTop = 0;
    if (activeTab === "files") animateFiles = false; // play the reveal once
  };
  const selectTab = (name, { focus = false } = {}) => {
    activeTab = name;
    paintTabs();
    paintPanel();
    if (focus) tabButtons.get(name).focus();
  };
  level.tabs.forEach((name) => {
    const button = h("button", { type: "button", role: "tab", id: `tab-${name}`, class: "tab", onClick: () => selectTab(name) }, PANELS[name].label, name === "checks" ? h("span", { class: "tab-badge", hidden: true }) : null);
    button.addEventListener("keydown", (event) => {
      const i = level.tabs.indexOf(name);
      if (event.key === "ArrowRight") selectTab(level.tabs[(i + 1) % level.tabs.length], { focus: true });
      else if (event.key === "ArrowLeft") selectTab(level.tabs[(i - 1 + level.tabs.length) % level.tabs.length], { focus: true });
      else return;
      event.preventDefault();
    });
    tabButtons.set(name, button);
    tablist.append(button);
  });

  const results = h("section", { class: "results", "aria-label": "Results" }, tablist, panel);

  const work = h("div", { class: "work" }, editorCard, debriefSlot, results);
  const page = h(
    "div",
    { class: "wrap level" },
    head,
    skipped ? h("p", { class: "notice" }, icon("alert"), `You skipped ahead. This level builds on the ones before it; they are short if anything here is unfamiliar.`) : null,
    h("div", { class: "level-grid" }, briefPane(level), work),
  );
  clear(app).append(page);
  paintTabs();
  paintPanel();

  // Behaviour
  const scheduleSave = (code) => {
    clearTimeout(saveTimer);
    saveNote.textContent = "";
    saveTimer = setTimeout(() => {
      store.setCode(level.id, code);
      saveNote.textContent = store.persistent ? "Saved in this browser" : "Not saved: storage is blocked";
    }, 400);
  };

  async function run() {
    if (running || !editor) return;
    running = true;
    paintRun();
    announce("Running your code.");
    const code = editor.getValue();
    clearTimeout(saveTimer);
    store.setCode(level.id, code);

    const outcome = await runner.run(level.id, code);
    if (!alive) return;
    running = false;
    paintRun();
    if (outcome.status === "busy") return;

    if (outcome.status === "done") result = outcome.result;
    else if (outcome.status === "timeout") result = synthetic(level, { phase: "timeout", name: "Timeout", message: TIMEOUT_MESSAGE, line: null });
    else result = synthetic(level, { phase: "sandbox", name: "Sandbox", message: outcome.message || "The code sandbox stopped unexpectedly.", line: null });

    nearLine = result.error && result.error.phase === "syntax" && !result.error.line ? editor.syntaxErrorLine() : null;
    editor.markError(result.error ? (result.error.line ?? nearLine) : null);

    const passed = result.checks.filter((c) => c.pass).length;
    if (result.passed) {
      const first = !store.isDone(level.id);
      store.markDone(level.id);
      doneChip.hidden = false;
      clear(debriefSlot).append(debriefCard(level));
      selectTab("checks");
      announce(`All ${result.checks.length} checks pass. Level ${level.id} complete.`);
      if (first) {
        const card = debriefSlot.firstChild;
        card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        card.focus({ preventScroll: true });
      }
    } else {
      clear(debriefSlot);
      animateFiles = result.spotlight === "files";
      const target = result.error && result.spotlight === null ? "checks" : (result.spotlight ?? activeTab);
      selectTab(level.tabs.includes(target) ? target : "checks");
      announce(result.error ? `The run stopped: ${result.error.message}` : `${passed} of ${result.checks.length} checks pass.`);
    }
  }

  let resetArmed = null;
  resetButton.addEventListener("click", () => {
    if (!editor) return;
    const label = resetButton.querySelector("span");
    if (!resetArmed) {
      label.textContent = "Select again to discard your code";
      resetArmed = setTimeout(() => {
        resetArmed = null;
        label.textContent = "Reset code";
      }, 4000);
      return;
    }
    clearTimeout(resetArmed);
    resetArmed = null;
    label.textContent = "Reset code";
    editor.setValue(level.starter);
    store.clearCode(level.id);
    saveNote.textContent = "Back to the starting code";
    editor.focus();
  });
  runButton.addEventListener("click", run);

  createEditor(mount, {
    doc: store.getCode(level.id) ?? level.starter,
    label: `Code for level ${level.id}`,
    onChange: scheduleSave,
    onRun: run,
  }).then((created) => {
    if (!alive) {
      created.destroy();
      return;
    }
    const loading = mount.querySelector(".editor-loading");
    if (loading) loading.remove();
    editor = created;
    editorCard.classList.add(`editor-${created.kind}`);
    if (created.kind === "textarea") saveNote.textContent = "Plain editor: the code editor could not be loaded";
    paintRun();
  });

  flushSave = () => {
    if (!editor) return;
    clearTimeout(saveTimer);
    if (editor.getValue() === level.starter) store.clearCode(level.id);
    else store.setCode(level.id, editor.getValue());
  };

  return () => {
    flushSave();
    flushSave = null;
    alive = false;
    clearTimeout(resetArmed);
    if (editor) editor.destroy();
  };
}

function renderMissing() {
  document.title = "Not found · Inside an agent";
  clear(app).append(
    h("div", { class: "wrap missing" }, h("p", { class: "eyebrow" }, "Inside an agent"), h("h1", null, "There is no level here"), h("p", { class: "lede" }, `There are ${TOTAL} levels.`), h("a", { class: "btn btn-primary", href: "#/" }, "See all levels")),
  );
  return () => {};
}

// ------------------------------------------------------------------ router

function route() {
  if (teardown) teardown();
  const hash = window.location.hash.replace(/^#\/?/, "");
  const match = hash.match(/^level\/(\d+)\/?$/);
  if (match) teardown = renderLevel(Number(match[1]));
  else if (hash === "") teardown = renderOverview();
  else teardown = renderMissing();
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", () => {
  route();
  app.focus({ preventScroll: true });
});
window.addEventListener("pagehide", () => {
  if (flushSave) flushSave();
});

preloadEditor();
route();
