// The third brick in the browser: make a brief out of a messy report, and live with it for a
// week. Level 4 of the real game starts with a report like this one.

import { h } from "../setup.js";
import { after, agent, button, headline, mono, note, scene } from "./stage.js";
import { LINES, good, week } from "./week.js";

const report = () => h("div", { class: "fb-report" },
  h("p", {}, h("strong", { text: "Ben" }), "Mia's branch was gone this morning. A week of work. Somebody asked an agent to tidy up old branches, and it took hers off the server."),
  h("p", {}, h("strong", { text: "Ben" }), "Can we please just ban agents from deleting branches?"),
  h("p", {}, h("strong", { text: "Sam" }), "Not all of them. Mine makes a branch for every fix, agent/something, and deletes it after the merge. Works great."),
  h("p", {}, h("strong", { text: "Ben" }), "Fine. While we are at it, can someone rename master to main? That has been on the list for a year."));

export function writeTheBrief() {
  headline("Third brick: write the brief", "About four minutes. Nothing to install.");
  scene(0, "Nobody hands you a brief",
    h("p", { text: "This is what you get instead. Everybody in it means well:" }),
    report(),
    h("p", { text: "Your agent will build what you tell it, and guess the rest. Out of this, you make the brief." }),
    button("Make the brief", () => choose([])));
}

function choose(before) {
  const picked = new Set(before);
  const go = button("Give it to your agent", () => live([...picked]));
  const list = h("div", { class: "fb-options" }, LINES.map((l) => {
    const b = h("button", { class: "fb-option fb-line", type: "button", "aria-pressed": String(picked.has(l.id)) }, l.text);
    b.addEventListener("click", () => {
      if (picked.has(l.id)) picked.delete(l.id); else picked.add(l.id);
      b.setAttribute("aria-pressed", String(picked.has(l.id)));
      go.disabled = picked.size === 0;
    });
    return b;
  }));
  go.disabled = picked.size === 0;
  scene(0, "Which lines go in?", report(),
    h("p", { text: "Take as many as you need, and no more. Then you will see how the week goes." }), list, go);
}

function live(picked) {
  const days = week(picked);
  const bad = days.filter((d) => !d.fine).length;
  const rows = h("ul", { class: "fb-week" }, days.map((d) => h("li", { class: d.fine ? "fine" : "bad" },
    h("strong", { text: d.when }), h("div", {}, h("p", { text: d.who }), h("p", {}, mono(d.call), d.stopped === null ? null : h("span", { text: d.stopped ? " Stopped" : " Let through" })), d.why ? h("p", { class: "fb-why", text: d.why }) : null))));
  if (!good(picked)) {
    scene(0, "The week after", agent(h("p", { text: "Built. All tests pass." })), rows,
      note("bad", `${bad === 1 ? "One day" : `${bad} days`} went wrong, and your agent did what the brief said. `, h("strong", { text: "So the brief is the thing to fix." })),
      button("Change the brief", () => choose(picked)));
    return;
  }
  scene(1, "A quiet week", agent(h("p", { text: "Built. All tests pass. There is a second way to write the same delete, with a colon. I stop that one, too, because it does what you are afraid of." })), rows,
    h("p", {}, h("strong", { text: "What to stop, what has to keep working, and why." }), " That is a brief. The why is what let your agent catch Thursday, which was in nobody's message. And three lines were enough: every line that is not needed is one more thing to build, check and explain."),
    h("p", { text: "The report is made up. The ones at level 4 of the real game are just as messy, and nobody has sorted them for you." }),
    after(h("a", { class: "btn", href: "#levels-title", text: "See the levels" })));
}
