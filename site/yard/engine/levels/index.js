// The level list. To add a level, write a module shaped like the others, then
// import it here and add it to the array; the overview, the router, the Worker
// and the tests pick it up.
//
// A level's `id` is its number and never changes: progress in the player's
// browser is stored under it. Levels are shown in id order, and numbers may
// have gaps (level 14 can arrive before level 11), so nothing may assume that
// the level after `id` is `id + 1`. Use `levelAfter` and `levelBefore`.

import l01 from "./01-hello.js";
import l02 from "./02-loop.js";
import l03 from "./03-tool.js";
import l04 from "./04-permissions.js";
import l05 from "./05-rules.js";
import l06 from "./06-memory.js";
import l07 from "./07-hooks.js";
import l08 from "./08-observe.js";
import l09 from "./09-reflection.js";
import l10 from "./10-adr.js";

export const levels = [l01, l02, l03, l04, l05, l06, l07, l08, l09, l10].sort((a, b) => a.id - b.id);

export function getLevel(id) {
  return levels.find((l) => l.id === Number(id)) ?? null;
}

const position = (id) => levels.findIndex((l) => l.id === Number(id));

/** The next level in order, or null after the last one. */
export function levelAfter(id) {
  const i = position(id);
  return i === -1 ? null : levels[i + 1] ?? null;
}

/** The previous level in order, or null before the first one. */
export function levelBefore(id) {
  const i = position(id);
  return i <= 0 ? null : levels[i - 1];
}
