// Two ways the game leaves this repository: a team plays in its own copy, and a player takes
// the six moves to a project of their own.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const PUBLIC_REPO = "yafireguy/million-merge";
/** In a team's own copy, this file on main says where finished bricks go. */
export const TEAM_FILE = "team.json";

const GITHUB = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

/** Where finished bricks go: `github` is "owner/name", `url` is an address on another git host. */
export function homeOf(root, given = null) {
  let repo = given?.repo;
  if (!given && existsSync(join(root, TEAM_FILE))) {
    try { repo = JSON.parse(readFileSync(join(root, TEAM_FILE), "utf8")).repo; } catch { repo = null; }
  }
  const name = String(repo ?? "").replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/, "");
  if (GITHUB.test(name)) return { team: name.toLowerCase() !== PUBLIC_REPO, github: name, url: `https://github.com/${name}` };
  if (/^https:\/\/[^\s]+$/.test(name)) return { team: true, github: null, url: name };
  return { team: false, github: PUBLIC_REPO, url: `https://github.com/${PUBLIC_REPO}` };
}

const SKILL = "six-moves/SKILL.md";
/** Where each agent looks for a skill inside a project. */
const PLACES = [".claude/skills", ".agents/skills"];

/** Add the six moves to a project, for both agents. A file that is there and differs is left alone. */
export function takeHome(root, folder) {
  const text = readFileSync(join(root, "take-home", SKILL), "utf8");
  const added = [];
  const kept = [];
  for (const place of PLACES) {
    const path = `${place}/${SKILL}`;
    const to = join(folder, path);
    if (existsSync(to)) {
      if (readFileSync(to, "utf8") !== text) kept.push(path);
      continue;
    }
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, text);
    added.push(path);
  }
  return { added, kept };
}
