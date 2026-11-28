// The level list. To add Level 11, write a module shaped like the others and
// add it here; the overview, the router, the Worker and the tests pick it up.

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

export const levels = [l01, l02, l03, l04, l05, l06, l07, l08, l09, l10];

export function getLevel(id) {
  return levels.find((l) => l.id === Number(id)) ?? null;
}
