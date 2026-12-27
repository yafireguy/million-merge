// Copy buttons on code boxes, and tabs that open on the visitor's own system. Used by every
// page that shows commands.

import { copyTextOf, systemOf } from "./workshop/lib.js";

/** Small DOM builder. Text always goes in as text, never as HTML. */
export function h(tag, attrs = {}, ...kids) {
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

export function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const d of ICONS[name]) { const path = document.createElementNS(SVG, "path"); path.setAttribute("d", d); svg.append(path); }
  return svg;
}

/** Put text on the clipboard. The older way is kept for browsers and pages that refuse the newer one. */
export async function copy(text) {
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
export function copyable(pre) {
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
export function copyButtons(root = document) {
  for (const pre of root.querySelectorAll("pre")) {
    if (pre.parentElement.classList.contains("ws-copyable")) continue;
    const place = document.createComment("");
    pre.replaceWith(place);
    place.replaceWith(copyable(pre));
  }
}

/* ------------------------------------------------------------------ system tabs */

/** Turn each group of panels into tabs, and open the one for the visitor's own system. */
export function systemTabs() {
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
