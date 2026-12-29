#!/usr/bin/env node
// Builds site/data/workshop.json: the drills as the site's Workshop page shows them. Everything in
// it comes from the drills themselves (workshop/drills/*/drill.mjs and briefing.md) and from the
// levels in tools/workshop/course.mjs, so the page cannot drift from what the command line runs.
//
//   node tools/build-workshop.mjs [--out <file>] [--check]
//
// --check builds and validates without writing. Needs nothing installed.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PARTS, SKILLS, TOOLS, NOTE_SECTIONS } from "./workshop/course.mjs";
import { REPO_ROOT, briefing, loadDrills, toolNotes } from "./workshop/lib.mjs";
import { parseBriefing, parseInline, plainTexts } from "./workshop/briefing.mjs";

export const REPO_URL = "https://github.com/yafireguy/million-merge";

export class WorkshopBuildError extends Error {}

/** Markup that the briefing reader did not understand shows up as these characters left in plain text. */
const LEFTOVER = /`|\*\*|^\s*\|.*\|\s*$|^#{1,6}\s/m;

/** The briefing without its title line and its "the habit" line, which the page shows itself. */
function bodyOf(drill, text) {
  const blocks = parseBriefing(text);
  const first = blocks[0];
  if (first?.t !== "h" || first.level !== 1) throw new WorkshopBuildError(`drill ${drill.id}: the briefing must start with a "# " title`);
  const rest = blocks.slice(1);
  const habit = rest[0];
  const isHabit = habit?.t === "p" && habit.text[0]?.t === "b" && /^the habit/i.test(habit.text[0].text.map((p) => p.v ?? "").join(""));
  return isHabit ? rest.slice(1) : rest;
}

/**
 * A drill's notes for one tool, as blocks. The title line is dropped (the page writes its own),
 * and the notes must have the three sections every set of notes has, so that a reader finds the
 * same things in the same place for either tool.
 */
function notesOf(drill, note) {
  const blocks = parseBriefing(note.text);
  const where = `drill ${drill.id}, ${note.file}`;
  const first = blocks[0];
  if (first?.t !== "h" || first.level !== 1) throw new WorkshopBuildError(`${where}: the notes must start with a "# " title`);
  const body = blocks.slice(1);
  const headings = body.filter((b) => b.t === "h" && b.level === 2).map((b) => b.text.map((p) => p.v ?? "").join(""));
  if (headings.join("|") !== NOTE_SECTIONS.join("|")) throw new WorkshopBuildError(`${where}: the level-2 headings must be exactly: ${NOTE_SECTIONS.join(", ")}`);
  const odd = plainTexts(body).find((t) => LEFTOVER.test(t));
  if (odd) throw new WorkshopBuildError(`${where}: the notes have Markdown the site cannot show, near: ${odd.trim().slice(0, 80)}`);
  return { tool: note.id, name: note.name, blocks: body };
}

/** The whole course, ready to be written as JSON. Throws if a drill is missing something the page needs. */
export async function buildWorkshop({ drills } = {}) {
  const all = drills ?? await loadDrills();
  const byId = new Map(all.map((d) => [d.id, d]));
  const listed = new Set(PARTS.flatMap((p) => p.drills));
  for (const d of all) if (!listed.has(d.id)) throw new WorkshopBuildError(`drill ${d.id} belongs to no level (tools/workshop/course.mjs)`);

  const parts = PARTS.map((part, at) => ({
    number: at + 1,
    title: part.title,
    about: part.about,
    drills: part.drills.filter((id) => byId.has(id)).map((id) => {
      const d = byId.get(id);
      const blocks = bodyOf(d, briefing(d));
      const odd = plainTexts(blocks).find((t) => LEFTOVER.test(t));
      if (odd) throw new WorkshopBuildError(`drill ${d.id}: the briefing has Markdown the site cannot show, near: ${odd.trim().slice(0, 80)}`);
      return {
        id: d.id,
        slug: d.slug,
        title: d.title,
        ...(SKILLS[d.id] ? { skill: SKILLS[d.id] } : {}),
        habit: d.habit,
        minutes: d.minutes,
        handIn: parseInline(d.handIn),
        takeaway: d.takeaway,
        source: `${REPO_URL}/tree/main/${relative(REPO_ROOT, d.dir).split("\\").join("/")}`,
        briefing: blocks,
        notes: toolNotes(d, TOOLS).map((note) => notesOf(d, note)),
      };
    }),
  })).filter((part) => part.drills.length > 0);

  const drillCount = parts.reduce((n, p) => n + p.drills.length, 0);
  const minutes = parts.reduce((n, p) => n + p.drills.reduce((m, d) => m + d.minutes, 0), 0);
  return { repo: REPO_URL, tools: TOOLS.map((t) => t.name), drills: drillCount, minutes, parts };
}

async function main(argv) {
  let out = join(REPO_ROOT, "site", "data", "workshop.json");
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out" && argv[i + 1]) out = resolve(argv[++i]);
    else if (argv[i] === "--check") check = true;
    else throw new WorkshopBuildError("usage: node tools/build-workshop.mjs [--out <file>] [--check]");
  }
  const course = await buildWorkshop();
  if (!check) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(course)}\n`);
  }
  console.log(`workshop: ${course.drills} drills for ${course.parts.length} levels, about ${Math.round(course.minutes / 30) / 2} hours${check ? "" : `, written to ${relative(process.cwd(), out) || out}`}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof WorkshopBuildError)) throw err;
    console.error(`build-workshop: ${err.message}`);
    process.exitCode = 1;
  }
}
