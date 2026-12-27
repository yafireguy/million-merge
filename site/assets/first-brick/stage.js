// The box the bricks on the home page are played in: the six moves on top, one scene below.
// Used by first-brick.js, cases.js and brief.js.

import { h } from "../setup.js";

export const root = document.getElementById("first-brick");
const MOVES = ["Brief", "Plan", "Test", "Build", "Check", "Ship"];
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const wait = (ms) => new Promise((done) => setTimeout(done, calm ? 0 : ms));

const rail = h("ol", { class: "fb-rail", "aria-label": "The six moves" }, MOVES.map((m) => h("li", {}, h("span", { text: m }))));
const stage = h("div", { class: "fb-stage" });

export const show = (at) => [...rail.children].forEach((li, i) => {
  li.className = i < at ? "done" : i === at ? "here" : "";
  if (i === at) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
});

export const mono = (text) => h("code", { text });
export const agent = (...kids) => h("div", { class: "fb-agent" }, h("span", { class: "fb-who", text: "Your agent" }), h("div", {}, kids));
export const note = (kind, ...kids) => h("p", { class: `fb-note fb-${kind}`, role: "status" }, kids);
export const button = (text, onclick, cls = "btn btn-primary") => {
  const b = h("button", { class: cls, type: "button", text });
  b.addEventListener("click", onclick);
  return b;
};

export function scene(at, title, ...kids) {
  show(at);
  const heading = h("h3", { class: "fb-title", tabindex: "-1", text: title });
  stage.replaceChildren(heading, ...kids.flat().filter(Boolean));
  if (scene.started) heading.focus({ preventScroll: true });
  scene.started = true;
  const top = root.getBoundingClientRect().top;
  if (top < 0) root.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}

/** A question with a few answers. A wrong one says why and can be followed by another try. */
export function ask(options, next, { nextText = "Next move" } = {}) {
  const says = h("div", { class: "fb-says", "aria-live": "polite" });
  const list = h("div", { class: "fb-options" }, options.map((o) => {
    const b = h("button", { class: "fb-option", type: "button" }, o.label);
    b.addEventListener("click", () => {
      for (const other of list.children) other.classList.remove("right", "wrong");
      b.classList.add(o.right ? "right" : "wrong");
      says.replaceChildren(note(o.right ? "good" : "bad", o.says));
      if (o.right) {
        for (const other of list.children) other.disabled = true;
        const go = button(nextText, next);
        says.append(go);
        go.focus({ preventScroll: true });
      }
    });
    return b;
  }));
  return [list, says];
}

/** Which brick this is, in the line above the box. */
export function headline(title, about) {
  const [name, line] = document.querySelector(".fb-intro").children;
  name.textContent = title;
  line.textContent = about;
}

/** The two buttons at the end of a brick: a real one, or something else to do here. */
export const after = (...more) => h("div", { class: "fb-row" }, h("a", { class: "btn btn-primary", href: "play/", text: "Build a real one" }), more);

export const mount = () => root.replaceChildren(rail, stage);
