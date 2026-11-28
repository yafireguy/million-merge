#!/usr/bin/env node
// The Gate, sponsor ledger: every file in sponsors/ must be well formed (ADR 0024).
//
// Usage: node tools/validate-sponsors.mjs [--root <dir>]
//
// A sponsor's name and link are shown on the public map, so the format is strict: unknown keys
// are errors, the name is plain text, the link is https, a block must already be reserved by an
// epic in map/allocations.json, and no block has two sponsors. The rules live in
// lib/sponsors.mjs, which the map builder uses too.

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "./lib/repo.mjs";
import { readSponsorLedger } from "./lib/sponsors.mjs";
import { readLedger, MapError } from "./build-map.mjs";

export {
  validateSponsor, validatePrices, textProblem, urlProblem, payLinkProblem, isDate, readSponsorLedger,
  NAME_MAX, URL_MAX, NOTE_MAX, PRICE_MAX, BLOCK_COUNT,
} from "./lib/sponsors.mjs";

/**
 * Validate everything under sponsors/ in a repo root.
 * @returns {{errors: string[], exists: boolean, sponsors: number, blocks: number, open: boolean}}
 */
export function validateRepo(root = REPO_ROOT) {
  let ledger;
  try {
    ledger = readLedger(root).ledger;
  } catch (err) {
    if (!(err instanceof MapError)) throw err;
    return { errors: [err.message], exists: true, sponsors: 0, blocks: 0, open: false };
  }
  const r = readSponsorLedger(root, ledger);
  return {
    errors: r.errors,
    exists: r.exists,
    sponsors: r.sponsors.length,
    blocks: r.sponsors.reduce((n, s) => n + s.blocks.length, 0),
    open: r.prices?.open === true,
  };
}

export function main(argv = process.argv.slice(2)) {
  let root = REPO_ROOT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && i + 1 < argv.length) root = resolve(argv[++i]);
    else {
      console.error(`error: unknown option ${argv[i]}. Usage: node tools/validate-sponsors.mjs [--root <dir>]`);
      return 2;
    }
  }
  const { errors, exists, sponsors, blocks, open } = validateRepo(root);
  if (errors.length > 0) {
    for (const e of errors) console.error(`error: ${e}`);
    console.error(`\n${errors.length} problem(s) in the sponsor ledger.`);
    return 1;
  }
  if (!exists) {
    console.log("OK: there is no sponsors/ directory, so there is nothing to check.");
    return 0;
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  console.log(`OK: the price list and ${plural(sponsors, "sponsorship")} covering ${plural(blocks, "block")} are valid. Sponsorship is ${open ? "open" : "not open yet"}.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
