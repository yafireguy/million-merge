// The course: the drills in the order they are taught, grouped into parts.
// The command line lists them this way and the site's Workshop page is built from it.

export const PARTS = [
  { title: "Say what you want", about: "An agent does the work it was asked for. These two drills are about asking: once for the task in hand, and once for every task after it.", drills: ["01", "02"] },
  { title: "Agree, then prove", about: "A plan you can read in two minutes, and tests that would notice if the work were wrong.", drills: ["03", "04"] },
  { title: "Check and contain", about: "A green tick is a claim. A prompt is a request. Read the work yourself, and put the limits where the agent cannot argue with them.", drills: ["05", "06"] },
  { title: "Context and decisions", about: "What the agent reads, when to start a clean session, and which choices are yours to make in writing.", drills: ["07", "08", "09"] },
  { title: "Old code and big work", about: "Bugs in code you did not write, changes that must not change anything, and work too big for one session.", drills: ["10", "11", "12"] },
];

/**
 * The two coding agents the course is written for. A drill works with any agent that edits files
 * in a folder; these are the two it is shown with, step by step. A drill's notes for a tool live
 * beside its briefing, in the file named here, and are never copied into a work folder.
 */
export const TOOLS = [
  { id: "claude-code", name: "Claude Code", file: "claude-code.md" },
  { id: "codex", name: "Codex", file: "codex.md" },
];

/** The headings every set of tool notes has, in this order, each at level 2. */
export const NOTE_SECTIONS = ["Before you start", "Step by step", "Where it went wrong"];

/** The part a drill belongs to, counted from 1, or null. */
export const partOf = (id) => {
  const at = PARTS.findIndex((p) => p.drills.includes(id));
  return at === -1 ? null : at + 1;
};
