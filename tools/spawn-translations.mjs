#!/usr/bin/env node
// Maintainer tool: turn one English document into translation parcels, one per language.
//
//   node tools/spawn-translations.mjs <file.md> [--langs es,fr] [--write] [--root <dir>]
//
// Without --write it only prints what it would create. A language is skipped when a parcel
// already targets that translation, so the command is safe to run again after a new language
// is added. Run it when a new document merges, then:
//
//   node tools/validate-parcels.mjs && node tools/build-map.mjs --allocate
//
// This is how the supply of Ring 3 work grows with the project: every document that lands
// becomes one open brick per language.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { loadParcels, REPO_ROOT, SIZES } from "./lib/repo.mjs";
import { outline } from "./check-doc.mjs";

export class SpawnError extends Error {}

/** Language tag -> the name used in parcel titles and specs. */
export const LANGUAGES = {
  es: "Spanish", fr: "French", "pt-BR": "Brazilian Portuguese", ar: "Arabic",
  hi: "Hindi", "zh-Hans": "Simplified Chinese", de: "German", ja: "Japanese",
  it: "Italian", ko: "Korean", tr: "Turkish", ru: "Russian",
  id: "Indonesian", vi: "Vietnamese", pl: "Polish", uk: "Ukrainian",
};

export const EPIC = "E-0019";
export const I18N = "docs/i18n/";

/** Where a translation lives: docs/x.md -> docs/i18n/<code>/x.md, README.md -> docs/i18n/<code>/README.md. */
export function targetPath(source, code) {
  const rest = source.startsWith("docs/") ? source.slice("docs/".length) : source;
  return `${I18N}${code}/${rest}`;
}

/**
 * A relative link that really occurs in the source, and what it must become in the translation,
 * so the spec's example is true for this document. Null when the document has none.
 */
export function linkExample(text, source, target) {
  const prose = text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1.*$/gm, "");
  const found = [];
  for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    const link = match[1];
    if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(link)) continue;
    const [path, fragment = ""] = link.split(/(?=#)/);
    const absolute = posix.join(posix.dirname(source), path);
    if (absolute.startsWith("..")) continue;
    found.push({ path, from: link, to: posix.relative(posix.dirname(target), absolute) + fragment });
  }
  // A link to a Markdown file is the clearest example; a folder link will do if there is none.
  const best = found.find((l) => l.path.endsWith(".md")) ?? found[0];
  return best ? { from: best.from, to: best.to } : null;
}

/** The parcel file, in exactly the form of the hand-written translation parcels. */
export function renderParcel({ id, source, code, title, link }) {
  const language = LANGUAGES[code];
  const target = targetPath(source, code);
  const linkRule = link
    ? `  - Relative links must still work from the new location. \`${link.from}\` in the source\n    becomes \`${link.to}\` here.\n`
    : "";
  return `id: ${id}
title: ${JSON.stringify(`Translate ${title} into ${language}`)}
epic: ${EPIC}
ring: 3
class: scribe
act: 3
size: M
state: open
builder: null
touches:
  - ${target}
context:
  - ${source}
accept:
  - node tools/check-doc.mjs ${target} --mirrors ${source}
spec: |
  Translate \`${source}\` into ${language} as \`${target}\`.

  You must read and write ${language} fluently. A machine translation you cannot check yourself
  is not acceptable, and the reviewers of this parcel must read ${language} too. Using an agent
  to draft is fine; you are the one who decides whether each sentence is right.

  Rules:
  - Keep the same headings, in the same order and at the same levels.
  - Keep every code block exactly as it is. Commands, file names, parcel ids and YAML
    field names (\`state\`, \`builder\`, \`touches\`, \`context\`, \`accept\`) are never translated.
  - Keep every table, with the same number of rows.
  - Project terms stay in English the first time, followed by your translation in
    brackets: parcel, brick, the Gate, ring, the Yard. After that use whichever reads
    naturally, consistently.
${linkRule}  - Translate meaning, not words. Plain, friendly, direct. No added marketing.

  What this practises: giving an agent a bounded task with a mechanical check, then doing
  the part the check cannot do, which is judging quality.
`;
}

/** Work out which parcels to create. Reads the repository, writes nothing. */
export function plan({ root = REPO_ROOT, source, langs = Object.keys(LANGUAGES) }) {
  const clean = posix.normalize(String(source ?? "").replaceAll("\\", "/"));
  if (!clean.endsWith(".md") || clean.startsWith("..") || clean.startsWith("/")) throw new SpawnError("give one Markdown file, as a path from the repository root");
  if (clean.startsWith(I18N)) throw new SpawnError(`${clean} is already a translation`);
  if (clean.startsWith("internal/")) throw new SpawnError("internal/ is never published");
  const file = join(root, clean);
  if (!existsSync(file)) throw new SpawnError(`${clean} does not exist`);
  for (const code of langs) if (!LANGUAGES[code]) throw new SpawnError(`unknown language ${JSON.stringify(code)}; known: ${Object.keys(LANGUAGES).join(", ")}`);

  const text = readFileSync(file, "utf8");
  const lines = text.split("\n").length;
  if (lines > SIZES.M) throw new SpawnError(`${clean} has ${lines} lines; a size M parcel allows ${SIZES.M} added lines. Split the document first.`);
  const heading = outline(text).headings.find((h) => h.level === 1);
  if (!heading) throw new SpawnError(`${clean} has no level-1 heading to use as its title`);

  const existing = loadParcels(root);
  const taken = new Set(existing.flatMap((p) => p.data?.touches ?? []));
  let next = existing.reduce((max, p) => Math.max(max, Number(/^P-(\d{6})$/.exec(p.data?.id ?? "")?.[1] ?? 0)), 0) + 1;

  const create = [];
  const skipped = [];
  for (const code of langs) {
    const target = targetPath(clean, code);
    if (taken.has(target)) { skipped.push(code); continue; }
    const id = `P-${String(next++).padStart(6, "0")}`;
    create.push({ id, code, target, text: renderParcel({ id, source: clean, code, title: heading.text, link: linkExample(text, clean, target) }) });
  }
  return { source: clean, title: heading.text, create, skipped };
}

export function main(argv = process.argv.slice(2)) {
  let root = REPO_ROOT, write = false, langs, source = null;
  try {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--write") write = true;
      else if (a === "--root") root = resolve(argv[++i] ?? "");
      else if (a === "--langs") langs = String(argv[++i] ?? "").split(",").filter(Boolean);
      else if (a.startsWith("--")) throw new SpawnError(`unknown option ${a}`);
      else if (source === null) source = a;
      else throw new SpawnError("give exactly one document");
    }
    if (source === null) throw new SpawnError("usage: node tools/spawn-translations.mjs <file.md> [--langs es,fr] [--write]");
    if (resolve(source).startsWith(root)) source = relative(root, resolve(source));
    const result = plan({ root, source, ...(langs ? { langs } : {}) });
    for (const p of result.create) {
      if (write) writeFileSync(join(root, "parcels", `${p.id}.yaml`), p.text, { flag: "wx" });
      console.log(`${write ? "created" : "would create"} parcels/${p.id}.yaml  ${p.target}`);
    }
    if (result.skipped.length) console.log(`already has a parcel: ${result.skipped.join(", ")}`);
    if (!result.create.length) console.log("Nothing to do.");
    else if (!write) console.log("\nDry run. Add --write to create the files.");
    else console.log("\nNow run: node tools/validate-parcels.mjs && node tools/build-map.mjs --allocate");
    return 0;
  } catch (err) {
    if (!(err instanceof SpawnError)) throw err;
    console.error(`spawn-translations: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
