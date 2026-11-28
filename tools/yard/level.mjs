#!/usr/bin/env node
// Is Yard level N there? Fails until the level is in the list and has a reference solution.
//
//   node tools/yard/level.mjs 11
//
// A parcel that adds a level names this as its first accept command. The level tests
// (`node --test tools/yard/`) test the levels that exist, so on their own they pass before
// the new level is written. This command does not: it is what the Gate sees failing before
// the work and passing after it.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const two = (n) => String(n).padStart(2, "0");

/** The path of a level's reference solution, from the repository root. */
export const solutionPath = (n) => `tools/yard/solutions/${two(n)}.js`;

/**
 * What is missing for level `n`, in plain words. An empty list means it is there.
 * `ids` are the ids in the level list; `hasSolution(n)` says whether its solution file exists.
 */
export function levelProblems(n, { ids, hasSolution }) {
  if (!Number.isInteger(n) || n < 1) return ["Name a level by its number, for example: node tools/yard/level.mjs 11"];
  const problems = [];
  if (!ids.includes(n)) {
    problems.push(`Level ${n} is not in the level list yet. Write its module in site/yard/engine/levels/, with \`id: ${n}\`, and add it to the array in site/yard/engine/levels/index.js.`);
  }
  if (!hasSolution(n)) problems.push(`Level ${n} has no reference solution yet. It belongs in ${solutionPath(n)}.`);
  return problems;
}

async function main(argv) {
  const n = /^\d+$/.test(argv[0] ?? "") ? Number(argv[0]) : NaN;
  let ids;
  try {
    ids = (await import("../../site/yard/engine/levels/index.js")).levels.map((l) => l.id);
  } catch (err) {
    console.error(`The level list could not be loaded: ${err.message}`);
    return 1;
  }
  const hasSolution = (id) => existsSync(fileURLToPath(new URL(`./solutions/${two(id)}.js`, import.meta.url)));
  const problems = levelProblems(n, { ids, hasSolution });
  for (const p of problems) console.error(p);
  if (problems.length === 0) console.log(`Level ${n} is in the list and has a reference solution. The level tests say whether it works: node --test tools/yard/`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
