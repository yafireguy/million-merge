// The work log of a brick, as the game writes it. The moves that come done at a level are
// filled in here. The rest is left for the player, with a comment that says what goes there.

import { LEVELS } from "../lib/repo.mjs";
import { needsHandoff, testsFirst, worklogTemplate, writesBrief } from "../lib/worklog.mjs";
import { written } from "../workshop/lib.mjs";

/** The name of the guard a brick adds, or null when the brick is something else. */
export function guardOf(parcel) {
  for (const cmd of parcel.accept ?? []) {
    const found = /-p keep-guards -- check ([a-z0-9-]+)$/.exec(cmd);
    if (found) return found[1];
  }
  return null;
}

/** The moves the player makes on this brick. The others come done: levels 5 and 6 have a full spec, so no brief to write. */
export function yourMoves(parcel) {
  const level = LEVELS.find((l) => l.level === parcel.level);
  const moves = level ? level.yours : ["Plan", "Test", "Build", "Check", "Ship"];
  return moves.filter((m) => (m !== "Test" || testsFirst(parcel)) && (m !== "Brief" || writesBrief(parcel)));
}

/** One `## ` part of a brick's spec, without its heading. */
export function specPart(parcel, name) {
  const at = parcel.spec.split(/^## /m).slice(1).find((p) => p.startsWith(`${name}\n`));
  return at ? at.slice(name.length).trim() : null;
}

const code = (paths) => paths.map((p) => `- \`${p}\``).join("\n");

export function newLog(parcel) {
  const guard = guardOf(parcel);
  if (!guard) return worklogTemplate(parcel);
  const yours = yourMoves(parcel);
  const brief = yours.includes("Brief")
    ? `<!-- Yours. Read what happened in parcels/${parcel.id}.yaml, then write two lists in your own
     words: what this guard stops, and what it leaves alone. Leave out anything the
     report does not support. -->

Stops:

Leaves alone:
`
    : `Came with the brick. It is in \`parcels/${parcel.id}.yaml\`.\n`;
  const plan = yours.includes("Plan")
    ? `<!-- Yours. Ask your agent for a plan, argue with it, then write here what you agreed: the
     steps, and one thing you ruled out and why. -->
`
    : `Came with the brick.\n\n${specPart(parcel, "Plan")}\n`;
  return `# ${parcel.id}: ${parcel.title}

<!-- How this brick was made. "node play" fills in what comes done at level ${parcel.level}. The rest is
     yours. Text inside comments like this one does not count. -->

## Brief

${brief}
## Plan

${plan}
## Files

${code(parcel.touches)}

## Checks

${code(parcel.accept)}
- The held-back cases, which are shown in the Check move

## Context

### Read

${code(parcel.context)}

### Kept out

The held-back cases in \`kernel/crates/keep-guards/tests/held/\`.

### Sessions

<!-- node play note agent "Claude Code, one session" -->

## Tried

<!-- Calls you made up to test the guard. "node play try" adds them. -->

## Decisions

${parcel.level < 4 ? "None" : "<!-- node play note decision \"The question?\" \"one option; another\" \"the one you picked\" \"why\"\n     Or: node play note decision none -->"}

## What I caught

<!-- node play note caught "What was wrong, and how you noticed" -->
`;
}

const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace the text under a heading, or add to it. The heading has to exist. */
export function writeUnder(log, heading, text, { add = false } = {}) {
  const level = /^#+/.exec(heading)[0].length;
  const at = new RegExp(`^${escape(heading)}[ \\t]*$`, "mi").exec(log);
  if (!at) return `${log.trimEnd()}\n\n${heading}\n\n${text}\n`;
  const start = at.index + at[0].length;
  const next = new RegExp(`^#{1,${level}} `, "m").exec(log.slice(start));
  const end = next ? start + next.index : log.length;
  const now = written(log.slice(start, end));
  const keep = add && now && !/^none\.?$/i.test(now) ? `${now}\n` : "";
  return `${log.slice(0, start)}\n\n${keep}${text}\n${next ? "\n" : ""}${log.slice(end)}`;
}
