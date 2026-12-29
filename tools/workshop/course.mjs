// The Workshop: which drill belongs to which level of the game, and which drills teach
// something that no level does. The command line, the game and the site's page all read it here.

/**
 * One part for each level, with the level's own name. In each, the drill with a new skill comes
 * first. A drill's number is only its name: it says nothing about the order.
 */
export const PARTS = [
  { title: "Check what the agent built", about: "You have seen that passing work can still be wrong. Put a limit between your agent and the files it must not touch. Or read a whole change that is green, reported as done, and wrong in six places.", drills: ["06", "05"] },
  { title: "Write the cases", about: "You decide what right means, before the code. Do that for a bug somebody reported. Or for a function whose tests all pass and catch nothing.", drills: ["10", "04"] },
  { title: "Make the plan", about: "The cheapest moment to fix a mistake is before it is written. Change old code that nobody ever described. Or find the four things that are wrong with a plan that reads well.", drills: ["11", "03"] },
  { title: "Write the brief", about: "An agent does the work it was asked for. Write down once what every session has to know. Or see what one line asks for, and what a brief does.", drills: ["02", "01"] },
  { title: "Keep a long job on track", about: "Some work is too big for one session. Cut it into pieces that cannot collide. Or choose what your agent reads, and hand over in writing before a session goes stale.", drills: ["12", "08", "07"] },
  { title: "Decide in writing", about: "When two people want opposite things, the choice is yours, not your agent's. Make it before the code exists.", drills: ["09"] },
];

/** The skills that working through the six levels does not teach, by drill. The game offers each one after its level. */
export const SKILLS = {
  "06": "Set a limit your agent cannot argue with",
  "10": "Fix a bug somebody reported",
  "11": "Change old code without breaking it",
  "02": "Give every session the same standing instructions",
  "12": "Split a job that is too big for one session",
};

/**
 * The two coding agents the drills are written for. A drill works with any agent that edits files
 * in a folder; these are the two it is shown with, step by step. A drill's notes for a tool live
 * beside its briefing, in the file named here, and are never copied into a work folder.
 */
export const TOOLS = [
  { id: "claude-code", name: "Claude Code", file: "claude-code.md" },
  { id: "codex", name: "Codex", file: "codex.md" },
];

/** The headings every set of tool notes has, in this order, each at level 2. */
export const NOTE_SECTIONS = ["Before you start", "Step by step", "Where it went wrong"];

/** The level a drill belongs to, from 1, or null. */
export const levelOfDrill = (id) => {
  const at = PARTS.findIndex((p) => p.drills.includes(id));
  return at === -1 ? null : at + 1;
};

/** The first new skill for somebody who has finished a brick at `level`, leaving out the drills in `passed`. Or null. */
export function nextSkill(level, passed = {}) {
  const id = PARTS.slice(0, level).flatMap((p) => p.drills).find((d) => SKILLS[d] && !passed[d]);
  return id ? { id, skill: SKILLS[id] } : null;
}
