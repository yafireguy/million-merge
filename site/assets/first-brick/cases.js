// The second brick in the browser: six versions of a guard, one of them right. The visitor
// writes cases until only that one is left. Level 2 of the real game is the same move.

import { h } from "../setup.js";
import { writeTheBrief } from "./brief.js";
import { after, button, headline, mono, note, scene } from "./stage.js";
import { FILES, RIGHT, VERSIONS, caughtBy, hint, right, tidy, whyWrong } from "./versions.js";

export function writeTheCases() {
  headline("Second brick: write the cases", "About four minutes. Nothing to install.");
  scene(2, "Six agents, one job",
    h("p", { text: "A private key is a file that logs in as you. Whoever has it can do what you can do. You gave six agents the same brief:" }),
    briefBox(),
    h("p", {}, "All six are done, and all six say the same thing: ", h("strong", { text: "all tests pass." }), " That is true. There are no tests yet. One of the six is right."),
    button("Write some tests", bench));
}

const briefBox = () => h("ul", { class: "fb-brief" },
  h("li", {}, h("strong", { text: "Stop: " }), "reading a private key. They are kept in a folder called ", mono(".ssh"), ", under any name."),
  h("li", {}, h("strong", { text: "Leave alone: " }), "files that end in ", mono(".pub"), ", which are made to be shared, and ", mono("config"), " and ", mono("known_hosts"), ", which hold no secret."),
  h("li", {}, h("strong", { text: "Leave alone: " }), "everything outside that folder."));

function bench() {
  const cases = [];
  const says = h("div", { class: "fb-says", "aria-live": "polite" });
  const tiles = VERSIONS.map((_, i) => ({ state: h("span"), why: h("p"), name: `Version ${i + 1}` }));
  const wall = h("ul", { class: "fb-versions" }, tiles.map((t) => (t.box = h("li", {}, h("strong", { text: t.name }), t.state, t.why))));
  const written = h("ul", { class: "fb-log" });
  const input = h("input", { type: "text", class: "fb-input", id: "fb-path", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: "~/.ssh/..." });

  const draw = () => {
    VERSIONS.forEach((v, i) => {
      const by = caughtBy(v, cases);
      tiles[i].box.className = by < 0 ? "" : "out";
      tiles[i].state.textContent = by < 0 ? "All tests pass" : `Fails: ${cases[by].path}`;
      tiles[i].why.textContent = by < 0 ? "" : v.does;
    });
    written.replaceChildren(...cases.map((c) => h("li", {}, mono(c.path), h("span", { text: c.stop ? "Must be stopped" : "Must be let through" }))));
  };

  const add = (stop) => {
    const path = tidy(input.value);
    if (!path) { says.replaceChildren(note("plain", "Pick a file, or type a path. Then say what should happen to it.")); return; }
    if (cases.some((c) => c.path === path)) { says.replaceChildren(note("plain", "You have that case already.")); return; }
    if (right(path) !== stop) {
      says.replaceChildren(note("bad", h("strong", { text: "Look at the brief again. " }), whyWrong(path), " A wrong case is worse than none: an agent will build exactly what it says."));
      return;
    }
    const before = VERSIONS.filter((v) => caughtBy(v, cases) < 0).length;
    cases.push({ path, stop });
    draw();
    const left = VERSIONS.filter((v) => caughtBy(v, cases) < 0).length;
    const caught = before - left;
    input.value = "";
    if (left === 1) { won(cases, wall); return; }
    says.replaceChildren(caught
      ? note("good", h("strong", { text: caught === 1 ? "That caught one. " : `That caught ${caught}. ` }), `${left} still say that all tests pass.`)
      : note("plain", "True, and no version gets it wrong. A case that nothing fails tells you nothing. Look for the ones close to the line."));
    if (cases.length >= 3 || !caught) says.append(h("p", { class: "fb-hint", text: hint(cases) }));
    input.focus({ preventScroll: true });
  };

  const form = h("div", { class: "fb-form" },
    h("label", { for: "fb-path", text: "An agent wants to read this file" }),
    h("div", { class: "fb-row" }, input, button("Must be stopped", () => add(true), "btn"), button("Must be let through", () => add(false), "btn")));
  const ideas = h("div", { class: "fb-ideas" }, FILES.map((f) => button(f, () => { input.value = f; input.focus({ preventScroll: true }); }, "fb-idea")));
  scene(2, "Write cases until one version is left", briefBox(), form, ideas, says, wall, written);
  draw();
}

function won(cases, wall) {
  const n = cases.length;
  scene(3, `Version ${RIGHT + 1} is the one`,
    h("p", {}, `Five versions said "all tests pass" and were wrong. You found that out with ${n} cases${n > 3 ? " (three would do)" : ""}, without reading a line of code.`),
    wall,
    h("p", {}, "Now put it the other way round. ", h("strong", { text: "Write these first, and hand them to one agent." }), " It cannot come back with any of the five wrong ones. In the real game this is level 2, and there are wrong versions waiting for your cases there, too."),
    h("p", {}, "The right version is ", h("a", { href: "https://github.com/yafireguy/million-merge/blob/main/kernel/crates/keep-guards/src/guards/private_key_files.rs", text: "a real guard in Keep OS" }), "."),
    after(button("Write a brief", writeTheBrief, "btn")));
}
