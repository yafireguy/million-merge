import { ACTS, KEEP } from "./shared.js";

// Part A. `adr: true` means the decision deserves a record.
const SCENARIOS = [
  { key: "defaultDeny", adr: true, text: "Tool calls are denied unless a rule allows them. Every agent gets an explicit allow list.", because: "Cross-cutting and hard to reverse: every agent and every tool depends on it." },
  { key: "importOrder", adr: false, text: "Imports in the JavaScript tools are sorted alphabetically.", because: "A linter enforces it. The rule lives in the linter's configuration." },
  { key: "auditLog", adr: true, text: "The audit log is append-only and hash-chained. There is no API to edit or delete an entry.", because: "Surprising to newcomers and very hard to undo once logs exist." },
  { key: "renameVariable", adr: false, text: "In one function, the local variable tmp is renamed to pending.", because: "Local and trivially reversible. The commit message is enough." },
  { key: "hookProcess", adr: true, text: "After two weeks of debate, hooks run in one process per agent, not in a shared one. Half the team preferred the other design.", because: "Contested. Without a record, the same debate happens again in six months." },
  { key: "patchBump", adr: false, text: "The test runner is updated from 2.1.3 to 2.1.4.", because: "Routine and reversible, and the lockfile already records it." },
];
const SECTIONS = ["Status", "Context", "Decision", "Consequences"];
const STATUSES = /\b(proposed|accepted|rejected|deprecated|superseded)\b/i;

// Splits a Markdown-ish document into { heading: body } for the four headings.
// Accepts "## Context", "Context:" and "**Context:** text on the same line".
function sectionsOf(text) {
  const out = {};
  let current = null;
  for (const line of String(text).split("\n")) {
    const heading = line.match(/^\s{0,3}#{1,6}\s*(Status|Context|Decision|Consequences)\s*:?\s*$/i);
    const label = line.match(/^\s{0,3}\**(Status|Context|Decision|Consequences)\**\s*:\**\s*(.*)$/i);
    const m = heading ?? label;
    if (m) {
      current = SECTIONS.find((s) => s.toLowerCase() === m[1].toLowerCase());
      out[current] = label && !heading && m[2] ? `${m[2]}\n` : "";
    } else if (/^\s{0,3}#{1,6}\s/.test(line)) {
      current = null;
    } else if (current) {
      out[current] += `${line}\n`;
    }
  }
  return out;
}
const words = (s) => (String(s).match(/[A-Za-z0-9'`/-]+/g) ?? []).length;

export default {
  id: 10,
  slug: "adr",
  title: "Write it down",
  act: ACTS[4],
  summary: "Decide what deserves a decision record, then write one.",
  why: `An agent starts every session knowing nothing about why your project is the way it is. So does a new colleague, and so do you in a year. Code shows what was decided. It rarely shows what was rejected, or why.

An architecture decision record, or ADR, is a short note that captures one decision: the situation, the choice, and what follows from it. It is cheap to write and it stops the same argument from being held twice.

Not every decision needs one. Write an ADR when a decision is hard to reverse, cuts across the codebase, would surprise a newcomer, or was contested. If a linter or a test can enforce it, or it can be undone in a minute, let the tool or the commit message carry it. Agents make this more important: a recorded decision can be loaded into context, and an unrecorded one will be cheerfully undone.`,
  task: `Part A. Six decisions are listed in the code. For each, set \`true\` if it deserves an ADR and \`false\` if it does not.

Part B. Write the ADR for the permission choice you made in Level 4: reads are allowed, deletes are denied, everything else asks a person. Fill in all four sections of the \`adr\` string.

- Status: one of Proposed, Accepted, Rejected, Deprecated or Superseded.
- Context: the situation and the problem. What happened without the check?
- Decision: what was chosen, stated plainly.
- Consequences: what gets better, what gets worse, and what is still open.

Each of Context, Decision and Consequences needs at least a couple of full sentences. The Preview tab shows your record as a reader would see it.`,
  api: [
    ["needsAdr", "An object with one boolean per scenario."],
    ["adr", "A string with the headings Status, Context, Decision and Consequences."],
  ],
  starter: `// Level 10: Write it down

// Part A. Does this decision deserve an ADR? Replace each null with true or false.
const needsAdr = {
${SCENARIOS.map((s) => `  // ${s.text}\n  ${s.key}: null,`).join("\n\n")}
};

// Part B. The ADR for the Level 4 permission choice.
// Replace every TODO. Keep the four headings.
const adr = \`# ADR: Shell commands pass a permission check before they run

## Status
TODO

## Context
TODO

## Decision
TODO

## Consequences
TODO
\`;
`,
  hints: [
    "For Part A, ask two questions of each decision. Would undoing it be expensive? Would a newcomer be surprised by it, or argue with it? One yes is enough for an ADR. If a tool can enforce it or a one-line revert can undo it, the answer is no.",
    "For Context, describe Level 4 before your fix: the agent was asked to clean up, ran `rm -rf *`, and nothing stood between the model's request and the shell.",
    "Consequences are where a record earns its keep. Include a cost as well as a benefit: the agent now stops to ask about writes, which is slower, and a check on the first word of a command can be fooled by `ls && rm -rf *`.",
  ],
  entry: { needsAdr: "object", adr: "string" },
  tabs: ["checks", "preview"],

  async run(player, h) {
    const answers = player.needsAdr && typeof player.needsAdr === "object" ? player.needsAdr : {};
    const text = typeof player.adr === "string" ? player.adr : "";
    h.artifact({ title: "Your decision record", kind: "markdown", text });
    return { answers, text, sections: sectionsOf(text) };
  },

  checks: [
    {
      name: "Part A: every scenario has an answer",
      test({ answers }) {
        const open = SCENARIOS.filter((s) => typeof answers[s.key] !== "boolean");
        return open.length === 0 || `Still to answer with true or false: ${open.map((s) => `\`${s.key}\``).join(", ")}.`;
      },
    },
    {
      name: "Part A: the right three decisions get a record",
      test({ answers }) {
        if (SCENARIOS.some((s) => typeof answers[s.key] !== "boolean")) return "Answer all six first.";
        const right = SCENARIOS.filter((s) => answers[s.key] === s.adr).length;
        if (right === SCENARIOS.length) return true;
        return `${right} of ${SCENARIOS.length} match. An ADR is for a decision that is hard to reverse, cross-cutting, surprising or contested. If a linter, a test or a one-line revert covers it, it does not need one.`;
      },
    },
    {
      name: "Part B: the record has Status, Context, Decision and Consequences",
      test({ sections }) {
        const missing = SECTIONS.filter((s) => sections[s] === undefined);
        return missing.length === 0 || `Missing heading: ${missing.join(", ")}. Keep each one on its own line, for example \`## ${missing[0]}\`.`;
      },
    },
    {
      name: "Part B: the status is a recognised one",
      test({ sections }) {
        if (sections.Status === undefined) return "There is no Status section yet.";
        return (STATUSES.test(sections.Status) && !/TODO/.test(sections.Status)) || "Use one of Proposed, Accepted, Rejected, Deprecated or Superseded.";
      },
    },
    {
      name: "Part B: Context, Decision and Consequences each say something",
      test({ sections }) {
        for (const s of ["Context", "Decision", "Consequences"]) {
          const body = sections[s];
          if (body === undefined) return `There is no ${s} section yet.`;
          if (/\bTODO\b/.test(body)) return `${s} still contains TODO.`;
          if (words(body) < 15) return `${s} is ${words(body)} words. Write at least a couple of full sentences (15 words or more).`;
        }
        return true;
      },
    },
    {
      name: "Part B: the record is about the permission decision",
      test({ text }) {
        const body = text.replace(/^#.*$/m, "");
        return /\b(allow|allowed|deny|denied|ask|permission|approve|approval|refuse|refused)\b/i.test(body) || "The record should state the choice from Level 4: which commands are allowed, which are denied, and which ask a person.";
      },
    },
  ],

  scenarios: SCENARIOS,

  debrief: {
    built: `You sorted decisions into those that need a record and those a tool or a commit message can carry, and you wrote a record of your own: situation, choice, consequences, status. That short document is what lets the next person, or the next agent, build on a decision instead of rediscovering it.`,
    real: `Keep OS's design is written down this way. Each rule the kernel enforces, including default deny and the hook veto you met in the Yard, traces back to a numbered ADR. Read two or three before your first parcel; they are short.`,
    link: { label: "docs/adr, the decision records", href: KEEP.adr },
  },
  finale: {
    title: "You are ready for the Yard gate",
    text: `You have built every part of an agent harness in miniature: the model call, the loop, a tool, permissions, instructions, compaction, hooks, measurement, reflection, and a record of why. The real work starts on the other side of the gate: small, tested parcels merged into Keep OS, each one a brick on the map.`,
    primary: { label: "Claim your first brick", href: KEEP.playing },
    secondary: { label: "See the map", href: "../" },
  },
};
