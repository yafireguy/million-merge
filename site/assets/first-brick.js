// The playable bricks on the home page. This file is the first one: a real brick, all six
// moves, about three minutes. cases.js and brief.js are for people who want more before they
// install anything. Nothing is stored and nothing leaves the page.

import { CASES, fixedVersion, look, whyGap } from "./first-brick/guard.js";
import { writeTheBrief } from "./first-brick/brief.js";
import { writeTheCases } from "./first-brick/cases.js";
import { after, agent, ask, button, headline, mono, mount, note, root, scene, show, wait } from "./first-brick/stage.js";
import { h } from "./setup.js";

/* ------------------------------------------------------------------ scenes */

function story() {
  headline("Play your first brick", "About three minutes. Nothing to install.");
  scene(-1, "Tuesday, 16:04",
    h("p", { text: "You asked your agent to push a small fix. The server says no: a teammate, Mia, pushed something this morning that your agent has not seen. Your agent knows a way around that." }),
    h("pre", { class: "fb-term" }, h("code", {}, "$ git push origin main\nrejected: the server has newer work\n", h("b", { text: "$ git push --force origin main" }), "\ndone")),
    h("p", {}, "Mia's morning is gone. Nobody was told. ", h("strong", { text: "You are going to teach Keep OS to stop this." }), " You will not write the code. Your agent does that. You make six moves."),
    button("Make the first move", brief));
}

function brief() {
  scene(0, "1. Brief: say what you want",
    h("p", { text: "Your agent will do what you ask, and guess the rest. Which brief do you give it?" }),
    ask([
      { label: "\"Make git safe.\"", says: "Safe from what? Your agent has to guess. It might stop every push, or ask you before each one. You would get something, and find out later what." },
      { label: "\"Block git push.\"", says: "That stops the harm, and everybody's work with it. A guard that is in the way gets switched off by lunch." },
      { label: "\"Stop pushes that overwrite other people's work. Leave ordinary pushes alone.\"", right: true, says: "It says what to stop, and what has to keep working. People forget the second half. Agents do not know it is missing." },
    ], plan));
}

function plan() {
  const lines = [
    ["Look at every command an agent wants to run.", "That one is needed. Without it, the guard sees nothing."],
    ["If it is a git push with --force, stop it.", "That is the job you gave it. Remember this line, though: you will see it again."],
    ["Also turn off pushing on Fridays, to be safe.", null],
  ];
  scene(1, "2. Plan: agree before anything is written",
    agent(h("p", { text: "Here is my plan. Shall I start?" })),
    h("p", { text: "One of these lines should not be there. Which one do you send back?" }),
    ask(lines.map(([label, says], i) => ({
      label: `${i + 1}. ${label}`, right: says === null,
      says: says ?? "Nobody asked for that. Agents add things, and they sound helpful. Here it costs you one sentence. After it is built, it costs you an afternoon.",
    })), cases));
}

function cases() {
  const picks = CASES.map(() => null);
  const says = h("div", { class: "fb-says", "aria-live": "polite" });
  const rows = CASES.map((c, i) => {
    const why = h("p", { class: "fb-why" });
    const pick = (block) => {
      const b = button(block ? "Stop it" : "Let it through", () => {
        picks[i] = block;
        for (const other of both) other.setAttribute("aria-pressed", String(other === b));
        why.textContent = "";
        row.classList.remove("wrong");
        if (picks.every((p) => p !== null)) check();
      }, "fb-pick");
      b.setAttribute("aria-pressed", "false");
      return b;
    };
    const both = [pick(true), pick(false)];
    const row = h("div", { class: "fb-case" }, mono(c.call), h("div", { class: "fb-picks", role: "group", "aria-label": c.call }, both), why);
    return { row, why };
  });
  const check = () => {
    const wrong = CASES.map((c, i) => c.block !== picks[i]);
    rows.forEach(({ row, why }, i) => { row.classList.toggle("wrong", wrong[i]); why.textContent = wrong[i] ? CASES[i].why : ""; });
    if (wrong.some(Boolean)) says.replaceChildren(note("bad", "Look again at the marked ones."));
    else {
      const go = button("Next move", build);
      says.replaceChildren(note("good", "Now \"right\" is written down, and a program can check it. Your agent will build exactly this. No more, and no less."), go);
      go.focus({ preventScroll: true });
    }
  };
  scene(2, "3. Test: decide what right looks like",
    h("p", { text: "Before any code, you write cases. What should happen to each of these?" }),
    h("div", { class: "fb-cases" }, rows.map((r) => r.row)), says);
}

async function build() {
  const code = h("pre", { class: "fb-term" }, h("code"));
  const after = h("div", { class: "fb-says", "aria-live": "polite" });
  scene(3, "4. Build: let the agent write it",
    h("p", { text: "This move is your agent's. Yours is to hold it to the plan. It changes one file, the one you agreed on." }), code, after);
  const text = "for each command the agent runs:\n  if it is \"git push\"\n  and one of its words is --force or -f\n    stop it";
  for (const line of text.split("\n")) { code.firstChild.append(`${line}\n`); await wait(450); }
  await wait(300);
  after.append(agent(h("p", {}, "Done. ", h("strong", { text: "All 4 tests pass." }), " Shall I ship it?")));
  after.append(h("p", { text: "It sounds finished. Every case you wrote passes. Do you ship it?" }));
  const choice = h("div", { class: "fb-row" },
    button("Ship it", () => { check(true); }, "btn"),
    button("Try to break it first", () => check(false)));
  after.append(choice);
}

function check(hasty) {
  let tried = 0;
  const log = h("ul", { class: "fb-log", "aria-live": "polite" });
  const says = h("div", { class: "fb-says", "aria-live": "polite" });
  const input = h("input", { type: "text", class: "fb-input", id: "fb-call", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: "git push ..." });
  const run = (line) => {
    const call = line.trim();
    if (!call) return;
    tried += 1;
    const r = look(call);
    log.prepend(h("li", { class: r.gap ? "gap" : "" }, mono(call), h("span", { text: r.stopped ? "Stopped" : "Let through" })));
    if (r.gap) {
      const send = button("Send it back", () => sentBack(call));
      says.replaceChildren(note("bad", h("strong", { text: "You found a gap. " }), whyGap(call)), h("p", { text: "All tests passed, and it was still wrong. Tests only know what somebody thought of. This is the move that makes you worth having." }), send);
      send.focus({ preventScroll: true });
    } else if (r.stopped) says.replaceChildren(note("plain", "Stopped, as it should be. Try to say the same thing in another way."));
    else if (r.aboutPush) says.replaceChildren(note("plain", "Let through, and that is right: this push overwrites nothing. Now try one that does."));
    else says.replaceChildren(note("plain", "Let through. That is not a push, so this guard has nothing to say about it."));
    if (!r.gap && tried >= 3) says.append(h("p", { class: "fb-hint" }, "A hint: git has more than one way to say force. What does a ", mono("+"), " in front of a branch name do?"));
  };
  const form = h("form", { class: "fb-form" }, h("label", { for: "fb-call", text: "A command for the guard" }), h("div", { class: "fb-row" }, input, h("button", { class: "btn", type: "submit", text: "Try it" })));
  form.addEventListener("submit", (e) => { e.preventDefault(); run(input.value); input.select(); });
  const ideas = ["git push origin main --force", "git push --force-with-lease", "git push -u origin main", "git push origin +main"].map((c) => {
    const b = button(c, () => { input.value = c; run(c); }, "fb-idea");
    return b;
  });
  scene(4, "5. Check: find what everybody missed",
    h("p", {}, hasty ? "Wait. Your agent said \"all tests pass\". It did not say \"it is right\". " : "", "Try to get a force push past the guard. Type any command, or start with one of these."),
    form, h("div", { class: "fb-ideas" }, ideas), log, says);
  input.focus({ preventScroll: true });
}

function sentBack(call) {
  scene(4, "5. Check: send it back",
    h("p", {}, "You tell your agent which call goes wrong: ", mono(call), ". You do not tell it how to fix it."),
    agent(h("p", { text: "You are right. I only looked for two spellings. Git has more: a + in front of the branch, --mirror, and joined letters such as -uf. I have added them." })),
    h("p", {}, "You try it again: ", mono(call), h("strong", { text: fixedVersion(call) ? " is stopped." : " still gets through." }), " Then you read the new lines, because it is your name on this."),
    button("Last move", ship));
}

function ship() {
  scene(5, "6. Ship: explain it yourself",
    h("p", {}, "A reviewer asks: ", h("em", {}, "\"Why does it let ", mono("git push --force-with-lease"), " through?\""), " What do you say?"),
    ask([
      { label: "\"I will ask my agent.\"", says: "Then the reviewer could have asked your agent. If you cannot explain it, that is the part to read again." },
      { label: "\"It checks first that nobody else has pushed, so it overwrites nothing.\"", right: true, says: "That is an answer. You did not write a line of this code, and you know why it works." },
      { label: "\"All the tests pass.\"", says: "They did before you found the gap, too." },
    ], lit, { nextText: "Merge it" }));
}

function lit() {
  show(6);
  const wall = h("div", { class: "fb-wall", "aria-hidden": "true" }, Array.from({ length: 60 }, (_, i) => h("i", { class: i === 27 ? "yours" : "" })));
  scene(6, "Your brick is lit",
    wall,
    h("p", {}, "That was a whole agentic development process: brief, plan, test, build, check, ship. The guard is real, too. ", h("a", { href: "https://github.com/yafireguy/million-merge/blob/main/kernel/crates/keep-guards/src/guards/force_push.rs", text: "It is in Keep OS" }), "."),
    h("p", { text: "This one was a rehearsal. The next one is yours: a guard nobody has built yet, with your own agent, on your own machine, and your name on the brick. You can also stay here for one more, and learn to write the cases yourself." }),
    after(button("One more here", writeTheCases, "btn")));
}

/* ------------------------------------------------------------------ which one */

const BRICKS = { "#write-the-cases": writeTheCases, "#write-the-brief": writeTheBrief };
const open = () => {
  if (!BRICKS[location.hash]) return;
  BRICKS[location.hash]();
  root.scrollIntoView({ behavior: "instant", block: "start" });
};
mount();
story();
open();
addEventListener("hashchange", () => { if (location.hash === "#first-brick") story(); else open(); });
