#!/usr/bin/env node
// Acceptance check for documentation parcels.
//
//   node tools/check-doc.mjs <file.md> [--min-words N] [--sections A,B,C] [--mirrors <source.md>]
//
// Always: the file exists, ends with a newline, and every relative link points at a real file.
// --min-words   the prose (code blocks excluded) has at least N words
// --sections    each named heading exists (matched case-insensitively at the start of a heading)
// --mirrors     the file is a translation of <source.md>: same heading levels in the same order,
//               same tables, and byte-identical code blocks (commands are never translated)

import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "./lib/repo.mjs";

/** Split markdown into the pieces the checks care about. */
export function outline(text) {
  const headings = [];
  const codeBlocks = [];
  const prose = [];
  let tableRows = 0;
  let fence = null;
  let block = [];
  for (const line of text.split("\n")) {
    const fenceMatch = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1] === fence) {
        codeBlocks.push(block.join("\n"));
        fence = null;
        block = [];
      } else block.push(line);
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    const heading = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (heading) headings.push({ level: heading[1].length, text: heading[2] });
    else if (/^\s*\|.*\|\s*$/.test(line)) tableRows += 1;
    prose.push(line);
  }
  return { headings, codeBlocks, tableRows, prose: prose.join("\n"), unclosedFence: fence !== null };
}

/** Relative link targets in the prose (anchors, absolute URLs and mail links are skipped). */
export function relativeLinks(prose) {
  const links = [];
  for (const match of prose.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1].split("#")[0];
    if (target && !/^[a-z][a-z0-9+.-]*:/i.test(target)) links.push(target);
  }
  return links;
}

/** Share of the document's prose lines that also appear, unchanged, in the source (link targets ignored). */
export function untranslatedShare(prose, sourceProse) {
  const lines = (text) =>
    text.split("\n").map((l) => l.replace(/\]\([^)]*\)/g, "]()").trim()).filter((l) => /\p{L}/u.test(l));
  const source = new Set(lines(sourceProse));
  const own = lines(prose);
  return own.length === 0 ? 1 : own.filter((l) => source.has(l)).length / own.length;
}

export function countWords(prose) {
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * @param {string} file repo-relative path of the document
 * @param {{minWords?: number, sections?: string[], mirrors?: string, root?: string}} options
 * @returns {string[]} problems; empty when the document passes
 */
export function checkDoc(file, { minWords, sections, mirrors, root = REPO_ROOT } = {}) {
  const path = join(root, file);
  if (!existsSync(path)) return [`${file} does not exist`];
  const text = readFileSync(path, "utf8");
  const errors = [];
  if (!text.endsWith("\n")) errors.push("file must end with a newline");
  const doc = outline(text);
  if (doc.unclosedFence) errors.push("a code block is never closed");
  if (doc.headings.length === 0 || doc.headings[0].level !== 1) errors.push("the first heading must be a level-1 title");

  for (const link of relativeLinks(doc.prose)) {
    const target = resolve(dirname(path), link);
    if (!target.startsWith(resolve(root))) errors.push(`link leaves the repository: ${link}`);
    else if (!existsSync(target)) errors.push(`broken link: ${link}`);
  }

  if (minWords !== undefined && countWords(doc.prose) < minWords) {
    errors.push(`needs at least ${minWords} words of prose, found ${countWords(doc.prose)}`);
  }
  for (const section of sections ?? []) {
    if (!doc.headings.some((h) => h.text.toLowerCase().startsWith(section.toLowerCase()))) {
      errors.push(`missing a heading that starts with "${section}"`);
    }
  }

  if (mirrors) {
    const sourcePath = join(root, mirrors);
    if (!existsSync(sourcePath)) return [...errors, `source ${mirrors} does not exist`];
    const source = outline(readFileSync(sourcePath, "utf8"));
    const levels = (d) => d.headings.map((h) => h.level).join(" ");
    if (levels(doc) !== levels(source)) {
      errors.push(`headings do not match ${mirrors}: expected levels [${levels(source)}], found [${levels(doc)}]`);
    }
    if (doc.tableRows !== source.tableRows) {
      errors.push(`expected ${source.tableRows} table rows as in ${mirrors}, found ${doc.tableRows}`);
    }
    if (doc.codeBlocks.length !== source.codeBlocks.length) {
      errors.push(`expected ${source.codeBlocks.length} code blocks as in ${mirrors}, found ${doc.codeBlocks.length}`);
    } else {
      doc.codeBlocks.forEach((block, i) => {
        if (block !== source.codeBlocks[i]) errors.push(`code block ${i + 1} differs from ${mirrors}; code is not translated`);
      });
    }
    if (countWords(doc.prose) < countWords(source.prose) * 0.5) {
      errors.push("translation is less than half the length of the source; it looks incomplete");
    }
    if (untranslatedShare(doc.prose, source.prose) >= 0.5) {
      errors.push("at least half of the prose lines are identical to the source; this is not a translation");
    }
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const file = args[0];
  if (!file || file.startsWith("--")) {
    console.error("usage: node tools/check-doc.mjs <file.md> [--min-words N] [--sections A,B] [--mirrors source.md]");
    process.exit(2);
  }
  const errors = checkDoc(file, {
    minWords: flag("--min-words") ? Number(flag("--min-words")) : undefined,
    sections: flag("--sections")?.split(",").filter(Boolean),
    mirrors: flag("--mirrors"),
  });
  if (errors.length > 0) {
    for (const e of errors) console.error(`error: ${file}: ${e}`);
    process.exit(1);
  }
  console.log(`OK: ${file}`);
}
