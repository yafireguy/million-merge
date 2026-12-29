// Making a new brick: a draft with its own solution goes in, a brick for somebody else comes
// out. `node play brick` uses this. How to write a good one: docs/writing-bricks.md.
//
// The draft holds the answer, so it stays out of git (drafts/ is ignored). What is written to
// parcels/ and to the cases never contains it.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { TEAM_FIRST, loadEpics, loadParcels } from "../lib/repo.mjs";
import { guardVerdict } from "../lib/guard-code.mjs";
import { validateParcel } from "../validate-parcels.mjs";
import { TEAM_FILE } from "./team.mjs";

export const CRATE = "kernel/crates/keep-guards";
export const DRAFTS = "drafts";
const EPIC = "E-0024";
const WIDTH = 92;
/** What a player may add for a small brick is 100 lines. The writer's own solution has to leave room. */
const ROOM = 90;

const fileOf = (slug) => slug.replaceAll("-", "_");
const ownCases = (slug) => `${CRATE}/tests/cases/${slug}.txt`;
const heldCases = (slug) => `${CRATE}/tests/held/${slug}.txt`;
const codeFile = (slug) => `${CRATE}/src/guards/${fileOf(slug)}.rs`;

/** Each letter moved 13 places: enough that nobody reads the held-back cases by accident. */
export const turned = (text) => text.replace(/[a-z]/gi, (c) => { const b = c <= "Z" ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - b + 13) % 26) + b); });

export function wrap(text, indent = "", hang = indent) {
  const lines = [];
  let line = indent;
  for (const word of text.split(" ")) {
    if ((line + word).length > WIDTH && line.trim()) { lines.push(line.trimEnd()); line = hang; }
    line += `${word} `;
  }
  lines.push(line.trimEnd());
  return lines.join("\n");
}

/* ----------------------------------------------------------- the brick's own file */

/** What the player reads. `story`, `stops`, `leaves` and `plan` are Markdown. */
function specOf({ slug, level, story, stops, leaves, plan }) {
  const parts = level < 4
    ? [story, "## Brief", `This guard stops:\n\n${stops}`, `It leaves alone:\n\n${leaves}`]
    : [`## What happened\n\n${story}`, "## Brief", wrap("There is none. Writing it is your first move: what this guard stops, what it leaves alone, and nothing the report does not support.")];
  if (level < 3) parts.push("## Plan", plan);
  parts.push("## Where it goes", wrap(`One new file, \`${codeFile(slug)}\`, with one public function: \`pub fn check(call: &Syscall) -> Option<String>\`. \`None\` means no objection. \`Some(reason)\` stops the call, and the reason is one plain sentence for the person who reads it. \`src/guards/force_push.rs\` is a finished one to look at.`));
  if (level > 1) parts.push(wrap(`The cases go in \`${ownCases(slug)}\`, before the code. \`tests/cases/force-push.txt\` shows how they are written.`));
  return parts.join("\n\n");
}

/** The whole parcel, as a file. */
export function parcelText(id, brick) {
  const { slug, level, title } = brick;
  return [
    `id: ${id}`, `title: ${JSON.stringify(title)}`, `epic: ${EPIC}`, "ring: 3", "class: builder", "act: 1",
    `level: ${level}`, "size: S", "state: open", "builder: null",
    "touches:", ...(level > 1 ? [`  - ${ownCases(slug)}`] : []), `  - ${codeFile(slug)}`,
    "context:", `  - ${CRATE}/src/lib.rs`, `  - ${CRATE}/src/call.rs`, `  - ${CRATE}/src/guards/force_push.rs`,
    `  - ${level > 1 ? `${CRATE}/tests/cases/force-push.txt` : ownCases(slug)}`,
    "accept:", `  - cargo run -q -p keep-guards -- check ${slug}`,
    ...(level > 1 ? [`  - cargo run -q -p keep-guards -- cases ${slug}`] : []),
    "spec: |", ...specOf(brick).split("\n").map((l) => (l ? `  ${l}` : "")), "",
  ].join("\n");
}

/** Every file a new brick needs, by path. The solution is not one of them. */
export function filesFor(id, brick) {
  return {
    [`parcels/${id}.yaml`]: parcelText(id, brick),
    ...(brick.level === 1 ? { [ownCases(brick.slug)]: `${brick.cases}\n` } : {}),
    [heldCases(brick.slug)]: turned(`${brick.held}\n`),
  };
}

/* ------------------------------------------------------------------- the draft */

export const template = () => `# Stop an agent from doing one dangerous thing

Level: 4

<!--
What the player gets, by level:
  1  story, brief, plan and cases. They check what their agent builds.
  2  story, brief and plan. They write the cases.
  3  story and brief. They make the plan.
  4  the story, and nothing else. They write the brief. The title says what happened.
Fill in every part below, whatever the level. What the player does not get is used to check
that the brick can be done. Remove names, passwords and addresses of real people and machines.
-->

## Story

<!--
Levels 1 to 3: three or four sentences. What the agent was asked, what it ran, what it cost.
Level 4: the message as somebody would send it. The answer has to be in there: every line
under "Stops" and "Leaves alone" needs a sentence in the story that says it.
-->

## Stops

- 

## Leaves alone

<!-- The half that people forget. Ordinary work that looks a bit like the harm. -->

- 

## Plan

1. 

## Cases

<!-- One per line. At least four of each. Kinds: run, read, list, write, fetch. -->

    block  run    git push --force origin main
    allow  run    git push origin main

## Held-back cases

<!-- Shown in the Check move. What will the player and the agent not think of? At least four. -->

    block  run    cd app && git push -f
    allow  run    git commit -m "--force"

## Lazy guards

<!-- A lazy guard stops every call that has one text in it. Name one or more such texts.
     The cases have to catch each of them. -->

    --force

## Solution

\`\`\`rust
use crate::commands;
use keep_kernel::Syscall;

/// \`None\` means "no objection". \`Some(reason)\` stops the call.
pub fn check(call: &Syscall) -> Option<String> {
    let bad = commands(call).iter().any(|c| c[0] == "git" && c.iter().any(|w| w == "--force"));
    bad.then(|| "this replaces what other people have pushed".to_string())
}
\`\`\`
`;

const PARTS = { story: "Story", stops: "Stops", leaves: "Leaves alone", plan: "Plan", cases: "Cases", held: "Held-back cases", lazy: "Lazy guards", ref: "Solution" };
const flat = (text) => text.split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
const listed = (text) => text.split("\n").filter((l) => l.trim() && !/^\s*([-*]|\d+\.)\s*$/.test(l));
const verdicts = (text) => ["block", "allow"].map((v) => text.split("\n").filter((l) => l.trim().startsWith(`${v} `)).length);

/** Read a draft. `problems` says what is still missing, in the words of the draft. */
export function readDraft(text, slug) {
  const clean = text.replace(/\r/g, "").replace(/<!--[\s\S]*?-->\n?/g, "");
  const part = (name) => {
    const at = clean.search(new RegExp(`^## ${name}\\s*$`, "m"));
    if (at < 0) return "";
    const rest = clean.slice(clean.indexOf("\n", at) + 1);
    const end = rest.search(new RegExp(`^## (${Object.values(PARTS).join("|")})\\s*$`, "m"));
    return (end < 0 ? rest : rest.slice(0, end)).replace(/^\n+|\s+$/g, "");
  };
  const brick = { slug, title: (/^# (.+)$/m.exec(clean)?.[1] ?? "").trim(), level: Number(/^Level:\s*(\d)\s*$/m.exec(clean)?.[1] ?? 0) };
  for (const [key, name] of Object.entries(PARTS)) brick[key] = part(name);
  brick.cases = flat(brick.cases);
  brick.ref = (/```(?:rust)?\n([\s\S]*?)\n```/.exec(brick.ref)?.[1] ?? "").trim();
  const lazy = brick.lazy.split("\n").map((l) => l.trim()).filter(Boolean);

  const problems = [];
  const example = template();
  if (!brick.title || example.includes(`# ${brick.title}\n`)) problems.push("The first line needs a title of its own, such as \"# Stop an agent from emptying the trash\".");
  if (![1, 2, 3, 4].includes(brick.level)) problems.push("\"Level:\" has to be 1, 2, 3 or 4.");
  if ((brick.story.match(/\S+/g) ?? []).length < 20) problems.push("\"Story\" is too short. Say what the agent was asked, what it ran and what that cost.");
  for (const key of ["stops", "leaves"]) if (!listed(brick[key]).length) problems.push(`"${PARTS[key]}" is empty.`);
  if (brick.level < 3 && !listed(brick.plan).length) problems.push(`"Plan" is empty, and at level ${brick.level} the player is given one.`);
  const [block, allow] = verdicts(brick.cases);
  if (block < 4 || allow < 4) problems.push(`"Cases" has ${block} that must be stopped and ${allow} that must be left alone. It needs at least 4 of each.`);
  const [heldBlock, heldAllow] = verdicts(flat(brick.held));
  if (heldBlock + heldAllow < 4 || !heldBlock || !heldAllow) problems.push("\"Held-back cases\" needs at least 4, some of each kind.");
  if (!lazy.length) problems.push("\"Lazy guards\" needs at least one text that a lazy guard would look for.");
  const harm = brick.cases.split("\n").filter((l) => l.startsWith("block "));
  for (const l of lazy) if (harm.length && !harm.some((h) => h.includes(l))) problems.push(`"Lazy guards" names ${l}, and none of the calls to stop has it. Nobody would build that one. Name a text that is in at least one of them.`);
  if (/[^\P{Cc}\n\t]/u.test(clean)) problems.push("There is a control character in the draft, probably from a copied terminal. Type that line again.");
  if (!brick.ref) problems.push("\"Solution\" needs the guard, between ```rust and ```.");

  // At level 4 the player sees how the writer read the report, together with the held-back cases.
  const reading = brick.level === 4 ? [...listed(brick.stops).map((l) => `# Stops: ${bare(l)}`), ...listed(brick.leaves).map((l) => `# Leaves alone: ${bare(l)}`), "", ""].join("\n") : "";
  brick.held = `${reading}${flat(brick.held)}\n${lazy.map((l) => `straw contains ${l}`).join("\n")}`;
  return { brick, problems };
}
const bare = (line) => line.trim().replace(/^[-*]\s+/, "");

/* ------------------------------------------------------------------- the proof */

/**
 * Build the draft's own solution in a copy of the kernel, and hold it to everything a player
 * will be held to. `run(args, kernel)` runs cargo there. The copy is handed to `also`, for a
 * check that needs the built guard, and is then deleted.
 */
export function prove(root, brick, { run, format, also = null }) {
  const problems = [];
  const more = guardVerdict("Your solution", brick.ref);
  if (more) return [more];
  // Always the same folder, and the files keep their dates: cargo then builds only what is new.
  const work = join(root, DRAFTS, ".copy");
  const kernel = join(work, "kernel");
  try {
    rmSync(work, { recursive: true, force: true });
    cpSync(join(root, "kernel"), kernel, { recursive: true, preserveTimestamps: true, filter: (p) => p !== join(root, "kernel/target") });
    const at = (path) => join(work, path);
    for (const [path, text] of [[ownCases(brick.slug), `${brick.cases}\n`], [heldCases(brick.slug), turned(`${brick.held}\n`)], [codeFile(brick.slug), `//! ${brick.title}.\n\n${brick.ref}\n`]]) {
      mkdirSync(join(at(path), ".."), { recursive: true });
      writeFileSync(at(path), text);
    }
    format([at(codeFile(brick.slug))]);
    const lint = run(["clippy", "-q", "-p", "keep-guards", "--all-targets", "--", "-D", "warnings"], kernel);
    if (!lint.ok) return [`The solution does not build cleanly:\n${lint.out.split("\n").slice(0, 30).join("\n")}`];
    for (const [what, args] of [
      ["Your solution is wrong about your own cases", ["check", brick.slug, "--open"]],
      ["Your solution is wrong about the held-back cases", ["check", brick.slug, "--held"]],
      ["The cases are not strong enough", ["cases", brick.slug]],
    ]) {
      const r = run(["run", "-q", "-p", "keep-guards", "--", ...args], kernel);
      if (!r.ok) problems.push(`${what}:\n${r.out.split("\n").filter((l) => !/^ {2}pass/.test(l)).join("\n")}`);
    }
    const count = (path) => readFileSync(at(path), "utf8").trimEnd().split("\n").length;
    const lines = count(codeFile(brick.slug)) + (brick.level > 1 ? count(ownCases(brick.slug)) : 0);
    if (lines > ROOM) problems.push(`It takes ${lines} lines, and a player may add 100. Make the guard smaller, or make two bricks of it. The limit here is ${ROOM}.`);
    if (!problems.length) also?.(kernel);
    return problems;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------- adding it */

/** The next free number. A team's own bricks have a range of their own, far above the public ones. */
export function nextId(root) {
  const team = existsSync(join(root, TEAM_FILE));
  const numbers = loadParcels(root).map((p) => Number(p.data.id.slice(2))).filter((n) => (n >= TEAM_FIRST) === team);
  return `P-${String(Math.max(team ? TEAM_FIRST - 1 : 0, ...numbers) + 1).padStart(6, "0")}`;
}

/** Is there a guard or a brick of this name already? */
export const nameTaken = (root, slug) => [ownCases, heldCases, codeFile].some((f) => existsSync(join(root, f(slug))));

/** Write the brick, unless its own file would not pass the validator. Returns the paths, or the problems. */
export function addBrick(root, id, brick) {
  const files = filesFor(id, brick);
  const [parcelPath] = Object.keys(files);
  const epics = new Map(loadEpics(root).map((e) => [e.data.id, e.data]));
  const errors = validateParcel(parseYaml(files[parcelPath]), `${id}.yaml`, { epics, fileExists: (p) => p in files || existsSync(join(root, p)) });
  if (errors.length) return { errors, paths: [] };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  return { errors, paths: Object.keys(files) };
}
