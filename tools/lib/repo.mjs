// Shared loaders for the files that define the work: epics/ and parcels/.
// Every tool in the Gate reads the repo through this module so they all agree on the format.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** Absolute path of the repository root (the directory that contains tools/). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const RINGS = [
  { ring: 0, name: "The Keep", half: 50 },
  { ring: 1, name: "Inner Ward", half: 150 },
  { ring: 2, name: "Outer Ward", half: 300 },
  { ring: 3, name: "The Yard", half: 500 },
];

export const SUBSYSTEMS = [
  "kernel", "security", "hooks", "memory", "scheduler",
  "drivers", "sandbox", "evals", "userland", "docs",
];

export const CLASSES = ["builder", "warden", "judge", "scribe", "architect"];
/** Maximum added lines for a parcel of each size (the parcel file itself and lock files are not counted). */
export const SIZES = { S: 100, M: 300 };

/** Merged parcels a player needs before the Gate lets them work in each ring. Ring 0 is maintainers only. */
export const RING_THRESHOLDS = { 3: 0, 2: 3, 1: 10, 0: Infinity };
/** Bricks a team makes for its own copy start here. They have no place on the public map. */
export const TEAM_FIRST = 900_001;
export const isTeamBrick = (id) => Number(String(id).slice(2)) >= TEAM_FIRST;
export const PARCEL_STATES = ["open", "merged"];

/**
 * The six moves every brick goes through, in order, and the six levels. At level 1 most of
 * the moves come done. Each level hands the player one more (ADR 0026).
 */
export const MOVES = ["Brief", "Plan", "Test", "Build", "Check", "Ship"];
export const LEVELS = [
  { level: 1, name: "Check what the agent built", yours: ["Build", "Check", "Ship"] },
  { level: 2, name: "Write the cases", yours: ["Test", "Build", "Check", "Ship"] },
  { level: 3, name: "Make the plan", yours: ["Plan", "Test", "Build", "Check", "Ship"] },
  { level: 4, name: "Write the brief", yours: MOVES },
  { level: 5, name: "Keep a long job on track", yours: MOVES },
  { level: 6, name: "Decide in writing", yours: MOVES },
];

function loadYamlDir(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((name) => {
      const file = join(dir, name);
      return { file, name, data: parse(readFileSync(file, "utf8")) };
    });
}

/** @returns {{file: string, name: string, data: object}[]} one entry per epics/*.yaml, sorted by file name */
export function loadEpics(root = REPO_ROOT) {
  return loadYamlDir(join(root, "epics"));
}

/** @returns {{file: string, name: string, data: object}[]} one entry per parcels/*.yaml, sorted by file name */
export function loadParcels(root = REPO_ROOT) {
  return loadYamlDir(join(root, "parcels"));
}
