// Tests for the site's Workshop page data: the briefing reader, the builder, and the page's own helpers.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBriefing, parseInline, plainTexts } from "./workshop/briefing.mjs";
import { buildWorkshop, WorkshopBuildError } from "./build-workshop.mjs";
import { PARTS, SKILLS, levelOfDrill } from "./workshop/course.mjs";
import { loadDrills } from "./workshop/lib.mjs";
import { TOOLS, NOTE_SECTIONS } from "./workshop/course.mjs";
import { notesLine } from "./workshop.mjs";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { timeLabel, startCommand, drillAnchor, drillFromHash, isCourse, safeHref, systemOf, copyTextOf } from "../site/assets/workshop/lib.js";

/* ------------------------------------------------------------------ the briefing reader */

test("a line is split into text, code, bold, italic and links", () => {
  assert.deepEqual(parseInline("Run `npm test` now"), [{ t: "text", v: "Run " }, { t: "code", v: "npm test" }, { t: "text", v: " now" }]);
  assert.deepEqual(parseInline("**The habit:** ask"), [{ t: "b", text: [{ t: "text", v: "The habit:" }] }, { t: "text", v: " ask" }]);
  assert.deepEqual(parseInline("an *honest* note"), [{ t: "text", v: "an " }, { t: "i", text: [{ t: "text", v: "honest" }] }, { t: "text", v: " note" }]);
  assert.deepEqual(parseInline("see [the guide](https://example.org/a)"), [{ t: "text", v: "see " }, { t: "a", href: "https://example.org/a", text: [{ t: "text", v: "the guide" }] }]);
});

test("stars and underscores inside code are left alone", () => {
  assert.deepEqual(parseInline("`a * b * c` and `__name__`"), [{ t: "code", v: "a * b * c" }, { t: "text", v: " and " }, { t: "code", v: "__name__" }]);
});

test("a link that is not https or on the site stays plain text", () => {
  for (const href of ["javascript:alert(1)", "http://example.org", "data:text/html,x", "//example.org"]) {
    const pieces = parseInline(`[click](${href})`);
    assert.ok(pieces.every((p) => p.t !== "a"), `${href} became a link`);
  }
});

test("a briefing becomes headings, paragraphs, code, quotes and lists", () => {
  const blocks = parseBriefing([
    "# Drill 99: A title",
    "",
    "**The habit:** do the thing.",
    "",
    "## The situation",
    "",
    "A paragraph that runs",
    "over two lines.",
    "",
    "> A quoted ask.",
    "",
    "```",
    "node tools/workshop.mjs check 99",
    "```",
    "",
    "1. First step:",
    "",
    "       indented code",
    "",
    "2. Second step",
    "   - a nested point",
    "",
    "- loose",
    "- list",
  ].join("\n"));
  assert.deepEqual(blocks.map((b) => b.t), ["h", "p", "h", "p", "quote", "code", "ol", "ul"]);
  assert.equal(blocks[0].level, 1);
  assert.deepEqual(blocks[3].text, [{ t: "text", v: "A paragraph that runs over two lines." }]);
  assert.equal(blocks[4].blocks[0].t, "p");
  assert.equal(blocks[5].text, "node tools/workshop.mjs check 99");
  const [first, second] = blocks[6].items;
  assert.deepEqual(first.map((b) => b.t), ["p", "code"]);
  assert.equal(first[1].text, "indented code");
  assert.deepEqual(second.map((b) => b.t), ["p", "ul"]);
  assert.equal(blocks[7].items.length, 2);
});

test("text inside a code block is never read as Markdown", () => {
  const [code] = parseBriefing("```\n# not a heading\n- not a list\n**not bold**\n```");
  assert.equal(code.t, "code");
  assert.equal(code.text, "# not a heading\n- not a list\n**not bold**");
  assert.deepEqual(plainTexts([code]), []);
});

/* ------------------------------------------------------------------ the builder */

test("the course is built from every drill, in the order the parts give", async () => {
  const drills = await loadDrills();
  const course = await buildWorkshop({ drills });
  const ids = course.parts.flatMap((p) => p.drills.map((d) => d.id));
  assert.deepEqual(ids, PARTS.flatMap((p) => p.drills).filter((id) => drills.some((d) => d.id === id)));
  assert.equal(course.drills, drills.length);
  assert.equal(course.minutes, drills.reduce((n, d) => n + d.minutes, 0));
  assert.ok(isCourse(course), "the page would refuse this data");
  course.parts.forEach((p, at) => assert.ok(p.number > (course.parts[at - 1]?.number ?? 0)));
});

test("every briefing reads cleanly: no title, no habit line, no markup left in the words", async () => {
  const course = await buildWorkshop();
  for (const d of course.parts.flatMap((p) => p.drills)) {
    assert.ok(d.briefing.length > 3, `drill ${d.id} has almost no briefing`);
    assert.ok(d.briefing.every((b) => !(b.t === "h" && b.level === 1)), `drill ${d.id} kept its title`);
    assert.doesNotMatch(JSON.stringify(d.briefing[0]), /The habit:/, `drill ${d.id} kept its habit line, which the page shows itself`);
    for (const heading of ["The situation", "What the check looks at", "What to notice"]) {
      assert.ok(d.briefing.some((b) => b.t === "h" && b.level === 2 && b.text.map((p) => p.v).join("") === heading), `drill ${d.id} has no "${heading}"`);
    }
    for (const text of plainTexts(d.briefing)) assert.doesNotMatch(text, /`|\*\*/, `drill ${d.id} has markup left in: ${text.slice(0, 60)}`);
    assert.match(d.source, /^https:\/\/github\.com\/yafireguy\/million-merge\/tree\/main\/workshop\/drills\/\d{2}-[a-z0-9-]+$/);
    assert.ok(d.handIn.length > 0);
    assert.ok(JSON.stringify(d).length < 20000, `drill ${d.id} is very large for the page`);
  }
});

test("the page data names no file on this machine", async () => {
  const text = JSON.stringify(await buildWorkshop());
  assert.doesNotMatch(text, /\/Users\/|\/home\/|[A-Z]:\\\\/);
});

test("a drill that belongs to no level stops the build, by name", async () => {
  const drills = await loadDrills();
  const stray = { ...drills[0], id: "77" };
  await assert.rejects(buildWorkshop({ drills: [...drills, stray] }), (err) => err instanceof WorkshopBuildError && /drill 77 belongs to no level/.test(err.message));
});

/* ------------------------------------------------------------------ notes for each tool */

/** Drill 01 copied somewhere it can be written to, with notes for one tool beside its briefing. */
async function drillWithNotes(text, file = TOOLS[0].file) {
  const [first] = await loadDrills();
  const dir = join(mkdtempSync(join(tmpdir(), "workshop-notes-")), `${first.id}-${first.slug}`);
  cpSync(first.dir, dir, { recursive: true });
  writeFileSync(join(dir, file), text);
  return { ...first, dir };
}

const NOTES = `# Drill 01 with Claude Code

## Before you start

Open the work folder, and nothing else.

## Step by step

1. Ask for the plan first:

       claude

2. Read what it gives you.

## Where it went wrong

It wrote the brief for me until I told it not to.
`;

test("the course says which tools it is written for, and a drill with no notes has none", async () => {
  const course = await buildWorkshop();
  assert.deepEqual(course.tools, ["Claude Code", "Codex"]);
  assert.deepEqual(TOOLS.map((t) => t.file), ["claude-code.md", "codex.md"]);
  for (const d of course.parts.flatMap((p) => p.drills)) assert.ok(Array.isArray(d.notes), `drill ${d.id} has no notes list`);
});

test("a drill's notes for a tool are built into the page, without their title", async () => {
  const drill = await drillWithNotes(NOTES);
  const course = await buildWorkshop({ drills: [drill] });
  const [built] = course.parts.flatMap((p) => p.drills);
  assert.equal(built.notes.length, 1);
  assert.equal(built.notes[0].name, "Claude Code");
  assert.deepEqual(built.notes[0].blocks.filter((b) => b.t === "h").map((b) => b.text[0].v), NOTE_SECTIONS);
  assert.ok(built.notes[0].blocks.every((b) => !(b.t === "h" && b.level === 1)));
  assert.ok(isCourse(course));
  assert.match(notesLine(drill, drill.dir), /Claude Code: claude-code\.md/);
  assert.doesNotMatch(notesLine(drill, drill.dir), /Codex/);
});

test("notes with other headings, or with Markdown the page cannot show, stop the build", async () => {
  const renamed = await drillWithNotes(NOTES.replace("## Where it went wrong", "## Pitfalls"), "codex.md");
  await assert.rejects(buildWorkshop({ drills: [renamed] }), (err) => err instanceof WorkshopBuildError && /codex\.md: the level-2 headings must be exactly/.test(err.message));
  const table = await drillWithNotes(`${NOTES}\n| a | b |\n|---|---|\n| 1 | 2 |\n`);
  await assert.rejects(buildWorkshop({ drills: [table] }), (err) => err instanceof WorkshopBuildError && /claude-code\.md: the notes have Markdown the site cannot show/.test(err.message));
  const untitled = await drillWithNotes(NOTES.replace("# Drill 01 with Claude Code\n", ""));
  await assert.rejects(buildWorkshop({ drills: [untitled] }), /must start with a "# " title/);
});

test("with no notes written, the command line says nothing about notes: the briefing has to be enough", async () => {
  const [first] = await loadDrills();
  const bare = { ...first, dir: join(mkdtempSync(join(tmpdir(), "workshop-bare-")), "x") };
  assert.equal(notesLine(bare), "");
});

/* ------------------------------------------------------------------ the page's helpers */

test("times are said the way a person would", () => {
  assert.equal(timeLabel(30), "about 30 min");
  assert.equal(timeLabel(60), "about 1 hour");
  assert.equal(timeLabel(90), "about 1.5 hours");
  assert.equal(timeLabel(400), "about 6.5 hours");
  assert.equal(timeLabel(0), "");
  assert.equal(timeLabel(undefined), "");
});

test("a page address opens one drill, and only a well-formed one", () => {
  assert.equal(startCommand("03"), "node play drill 03");
  assert.equal(drillFromHash(`#${drillAnchor("03")}`), "03");
  for (const hash of ["", "#", "#drill-3", "#drill-003", "#drill-ab", "#drill-03 ", null]) assert.equal(drillFromHash(hash), null);
});

test("the system tab that opens first follows the visitor's machine", () => {
  assert.equal(systemOf("MacIntel"), "macOS");
  assert.equal(systemOf("macOS"), "macOS");
  assert.equal(systemOf("Win32"), "Windows");
  assert.equal(systemOf("Windows"), "Windows");
  assert.equal(systemOf("Linux x86_64"), "Linux");
  assert.equal(systemOf("Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"), "Linux");
  for (const unknown of ["", "PlayStation", null, undefined]) assert.equal(systemOf(unknown), null);
});

test("a code box copies its commands and no stray line ends", () => {
  assert.equal(copyTextOf("git clone x\ncd x\n"), "git clone x\ncd x");
  assert.equal(copyTextOf("\n  ## What\n  text  \n\n"), "  ## What\n  text", "indentation inside a template is kept");
  assert.equal(copyTextOf(null), "");
});

test("the Start steps on the page name the folders and commands the tool uses", async () => {
  const { readFileSync } = await import("node:fs");
  const { basename } = await import("node:path");
  const { workshopHome } = await import("./workshop/lib.mjs");
  const page = readFileSync(new URL("../site/workshop/index.html", import.meta.url), "utf8");
  const start = page.slice(page.indexOf('id="start-title"'), page.indexOf('id="course-title"'));
  const folder = basename(workshopHome({}));
  assert.ok(start.includes(`cd ../${folder}/06`), "the work folder is beside the clone, under the tool's own name for it");
  for (const command of [startCommand("06"), "node play drill check 06"]) {
    assert.ok(start.includes(`<code>${command}</code>`), command);
  }
  assert.ok(start.includes(`<code>${folder}/06/</code>`), "the two folders are named");
});

test("the page offers the same new skills as the game, each after its level", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../site/workshop/index.html", import.meta.url), "utf8");
  const listed = [...page.matchAll(/<dt>After level (\d)<\/dt><dd><a href="#drill-(\d\d)">([^<]+)<\/a>/g)].map(([, level, id, skill]) => ({ level: Number(level), id, skill }));
  const ours = Object.entries(SKILLS).map(([id, skill]) => ({ level: levelOfDrill(id), id, skill })).sort((a, b) => a.level - b.level);
  assert.deepEqual(listed, ours);
  const course = await buildWorkshop();
  assert.deepEqual(course.parts.flatMap((p) => p.drills).filter((d) => d.skill).map((d) => d.skill), ours.map((o) => o.skill));
  for (const file of ["../docs/playing.md", "../workshop/README.md"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const { level, id, skill } of ours) assert.match(text, new RegExp(`\\| ${level} \\| ${skill} \\|[^|]*\\b${id}\\b`), `${file} lists drill ${id}`);
  }
});

test("the page refuses data in the wrong shape", () => {
  const drill = { id: "01", title: "T", habit: "H", briefing: [], handIn: [] };
  assert.equal(isCourse({ parts: [{ title: "A", drills: [drill] }] }), true);
  assert.equal(isCourse(null), false);
  assert.equal(isCourse({ parts: "no" }), false);
  assert.equal(isCourse({ parts: [{ title: "A", drills: [{ ...drill, id: "1" }] }] }), false);
  assert.equal(isCourse({ parts: [{ title: "A", drills: [{ ...drill, briefing: "<b>" }] }] }), false);
  assert.equal(isCourse({ parts: [{ title: "A", drills: [{ ...drill, notes: [{ name: "Claude Code", blocks: [] }] }] }] }), true);
  assert.equal(isCourse({ parts: [{ title: "A", drills: [{ ...drill, notes: [{ name: "Claude Code", blocks: "<b>" }] }] }] }), false);
});

test("the page follows only https links and links inside the site", () => {
  for (const ok of ["https://github.com/yafireguy/million-merge", "../yard/", "./#drill-02"]) assert.equal(safeHref(ok), true, ok);
  for (const bad of ["javascript:alert(1)", "http://example.org", "//example.org", "data:text/html,x", "https://a b", "", null]) assert.equal(safeHref(bad), false, String(bad));
});
