#!/usr/bin/env node
// Acceptance check for documentation parcels.
//
//   node tools/check-doc.mjs <file.md> [--min-words N] [--max-words N] [--sections A,B,C] [--mirrors <source.md>]
//                                      [--adr] [--status Proposed]
//
// Always: the file exists, ends with a newline, and every relative link points at a real file.
// --min-words   the prose (code blocks excluded) has at least N words
// --sections    each named heading exists (matched case-insensitively at the start of a heading)
// --max-words   the prose has at most N words
// --adr         the file is a decision record in the shape docs/adr/README.md asks for: a numbered
//               title that matches the file name, a status, a date, the four sections with something
//               in each, and at least two alternatives that say why they were not chosen
// --status      with --adr: the status line says exactly this (a new record is "Proposed")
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

export const ADR_SECTIONS = ["Context", "Decision", "Consequences", "Alternatives considered"];
/** The fewest words a section of a decision record may hold and still say something. */
export const ADR_SECTION_WORDS = 25;
/** A status, with an optional note in brackets after it. */
const ADR_STATUS = /^(Proposed|Accepted|Superseded by \d{4})(?: \(.+\))?$/;
const TEMPLATE_LINES = [
  "What forces are in play?", "What we will do, stated plainly.", "What becomes easier, what becomes harder",
  "What else we looked at and why we did not choose it.", "Title stating the decision",
];

/** The text under each level-2 heading, by heading. Code blocks are left out. */
function bodies(text) {
  const parts = new Map();
  let current = null;
  let fence = null;
  for (const line of text.split("\n")) {
    const fenceMatch = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1] === fence) fence = null;
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    const heading = /^##\s+(.*\S)\s*$/.exec(line);
    if (heading) {
      current = heading[1];
      parts.set(current, []);
    } else if (current !== null) parts.get(current).push(line);
  }
  return new Map([...parts].map(([name, lines]) => [name, lines.join("\n")]));
}

/** The alternatives a record weighs: top-level list items, or level-3 headings with their text. */
export function alternatives(body) {
  const items = [];
  for (const line of body.split("\n")) {
    if (/^([-*]|\d+\.)\s+\S/.test(line) || /^###\s+\S/.test(line)) items.push(line);
    else if (items.length > 0 && line.trim() !== "") items[items.length - 1] += ` ${line.trim()}`;
  }
  return items;
}

/**
 * The shape of a decision record. It cannot tell a good decision from a bad one; it can tell
 * a record from a note.
 * @returns {string[]} problems; empty when the record has the shape
 */
export function checkAdr(file, text, { status } = {}) {
  const errors = [];
  const name = /(?:^|\/)(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.exec(file);
  if (!name) errors.push("a decision record is named NNNN-short-title.md, in lower case with hyphens");
  const title = /^# (\d{4})\. \S/.exec(text.split("\n").find((l) => l.startsWith("# ")) ?? "");
  if (!title) errors.push('the title must look like "# NNNN. Title stating the decision"');
  else if (name && title[1] !== name[1]) errors.push(`the title says ${title[1]} but the file is numbered ${name[1]}`);

  const found = /^- Status: (.*\S)\s*$/m.exec(text)?.[1];
  if (!found) errors.push('missing the line "- Status: Proposed" under the title');
  else if (!ADR_STATUS.test(found)) errors.push(`status "${found}" must be Proposed, Accepted or "Superseded by NNNN"`);
  else if (status && ADR_STATUS.exec(found)[1] !== status) errors.push(`status is "${found}"; this record must be "${status}"`);
  const date = /^- Date: (.*\S)\s*$/m.exec(text)?.[1];
  if (!date) errors.push('missing the line "- Date: YYYY-MM-DD" under the title');
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) errors.push(`date "${date}" must be a real date written YYYY-MM-DD`);

  for (const line of TEMPLATE_LINES) if (text.includes(line)) errors.push(`the template's own words are still there: "${line}"`);

  const parts = bodies(text);
  const order = [...parts.keys()].filter((h) => ADR_SECTIONS.includes(h));
  for (const section of ADR_SECTIONS) {
    if (!parts.has(section)) errors.push(`missing the section "## ${section}"`);
    else if (section !== "Alternatives considered" && countWords(parts.get(section)) < ADR_SECTION_WORDS) {
      errors.push(`"${section}" has ${countWords(parts.get(section))} words; it needs at least ${ADR_SECTION_WORDS} to say something`);
    }
  }
  if (order.length === ADR_SECTIONS.length && order.join() !== ADR_SECTIONS.join()) {
    errors.push(`the sections must come in this order: ${ADR_SECTIONS.join(", ")}`);
  }
  if (parts.has("Alternatives considered")) {
    const weighed = alternatives(parts.get("Alternatives considered"));
    if (weighed.length < 2) {
      errors.push(`"Alternatives considered" lists ${weighed.length} ${weighed.length === 1 ? "alternative" : "alternatives"}; a decision has at least two, each as its own list item`);
    }
    const thin = weighed.filter((item) => countWords(item) < 8);
    if (thin.length > 0) errors.push(`${thin.length === 1 ? "an alternative names" : `${thin.length} alternatives name`} an option without saying why it was not chosen: ${thin.map((t) => `"${t.trim()}"`).join(", ")}`);
  }
  return errors;
}

/**
 * @param {string} file repo-relative path of the document
 * @param {{minWords?: number, maxWords?: number, sections?: string[], mirrors?: string, adr?: boolean, status?: string, root?: string}} options
 * @returns {string[]} problems; empty when the document passes
 */
export function checkDoc(file, { minWords, maxWords, sections, mirrors, adr, status, root = REPO_ROOT } = {}) {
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
  if (maxWords !== undefined && countWords(doc.prose) > maxWords) {
    errors.push(`may have at most ${maxWords} words of prose, found ${countWords(doc.prose)}`);
  }
  if (adr) errors.push(...checkAdr(file, text, { status }));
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
    console.error("usage: node tools/check-doc.mjs <file.md> [--min-words N] [--max-words N] [--sections A,B] [--mirrors source.md] [--adr] [--status Proposed]");
    process.exit(2);
  }
  const errors = checkDoc(file, {
    minWords: flag("--min-words") ? Number(flag("--min-words")) : undefined,
    maxWords: flag("--max-words") ? Number(flag("--max-words")) : undefined,
    adr: args.includes("--adr"),
    status: flag("--status"),
    sections: flag("--sections")?.split(",").filter(Boolean),
    mirrors: flag("--mirrors"),
  });
  if (errors.length > 0) {
    for (const e of errors) console.error(`error: ${file}: ${e}`);
    process.exit(1);
  }
  console.log(`OK: ${file}`);
}
