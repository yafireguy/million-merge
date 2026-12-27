#!/usr/bin/env node
// The Gate, part 1: every file in epics/ and parcels/ must be well formed.
//
// Usage: node tools/validate-parcels.mjs [--root <dir>]
//
// Parcels are the contract between the people who split the work and the people (and agents)
// who do it, so the format is strict: unknown keys are errors, not warnings.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  REPO_ROOT, RINGS, SUBSYSTEMS, CLASSES, SIZES, PARCEL_STATES, LEVELS, isTeamBrick, loadEpics, loadParcels,
} from "./lib/repo.mjs";

const EPIC_KEYS = ["id", "title", "ring", "subsystem", "planned", "summary"];
const PARCEL_KEYS = [
  "id", "title", "epic", "ring", "class", "act", "size", "state", "builder",
  "touches", "context", "accept", "spec",
];
/** Keys a parcel may have and usually does not. */
const OPTIONAL_PARCEL_KEYS = ["after", "level"];
/** What a parcel may wait for: another parcel, or a decision record being accepted. */
export const AFTER_PARCEL = /^P-\d{6}$/;
export const AFTER_RECORD = /^docs\/adr\/\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/** Paths a parcel may never list under `touches`. Changing these needs a maintainer.
 *  `sponsors/` is the sponsor ledger (ADR 0024): a name on the wall is never a player's to add. */
export const PROTECTED_PREFIXES = [".github/", "tools/", "sponsors/", "MAINTAINERS", "LICENSE", "CODE_OF_CONDUCT.md", "SECURITY.md"];

/** The exceptions inside a protected directory. Reference solutions for Yard levels are
 *  data read by the tests, never code the Gate runs with privileges. */
export const PARCEL_WRITABLE_PREFIXES = ["tools/yard/solutions/"];

const isProtected = (p) =>
  !PARCEL_WRITABLE_PREFIXES.some((prefix) => p.startsWith(prefix) && p.length > prefix.length) &&
  PROTECTED_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix));

/** Programs an `accept` command may start with. Everything else is refused. */
export const ACCEPT_PROGRAMS = ["cargo", "node", "npm"];

/** The module of one Yard level: site/yard/engine/levels/11-injection.js is level 11. */
const YARD_LEVEL = /^site\/yard\/engine\/levels\/(\d\d)-[^/]+\.js$/;

const ACCEPT_PATTERN = /^[A-Za-z0-9 _./:=@,+-]+$/;
const HANDLE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
export const MAX_SPEC_LINES = 80;

const isString = (v) => typeof v === "string" && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);

/** A repo-relative path that cannot escape the repository. A trailing slash means "this directory". */
export function isSafePath(p) {
  if (!isString(p) || p.startsWith("/") || p.includes("\\") || p.includes("\0")) return false;
  const parts = p.replace(/\/$/, "").split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

/** True when an `accept` command is one the Gate is willing to run. */
export function isSafeAcceptCommand(cmd) {
  if (!isString(cmd) || !ACCEPT_PATTERN.test(cmd)) return false;
  return ACCEPT_PROGRAMS.includes(cmd.trim().split(/\s+/)[0]);
}

function unknownKeys(data, allowed) {
  return Object.keys(data).filter((k) => !allowed.includes(k));
}

/** @returns {string[]} problems with one epic; empty when it is valid */
export function validateEpic(data, name) {
  const errors = [];
  if (data === null || typeof data !== "object" || Array.isArray(data)) return ["is not a YAML mapping"];
  for (const key of unknownKeys(data, EPIC_KEYS)) errors.push(`unknown key "${key}"`);
  if (!/^E-\d{4}$/.test(data.id ?? "")) errors.push(`id must look like E-0001`);
  else if (!name.startsWith(`${data.id}-`)) errors.push(`file name must start with "${data.id}-"`);
  if (!isString(data.title)) errors.push("title is required");
  if (!isInt(data.ring) || !RINGS.some((r) => r.ring === data.ring)) errors.push("ring must be 0, 1, 2 or 3");
  if (!SUBSYSTEMS.includes(data.subsystem)) errors.push(`subsystem must be one of: ${SUBSYSTEMS.join(", ")}`);
  if (!isInt(data.planned) || data.planned < 1) errors.push("planned must be a positive whole number");
  if (!isString(data.summary)) errors.push("summary is required");
  return errors;
}

/**
 * @param {object} data parsed parcel
 * @param {string} name file name
 * @param {{epics: Map<string, object>, fileExists: (path: string) => boolean}} ctx
 * @returns {string[]} problems with one parcel; empty when it is valid
 */
export function validateParcel(data, name, ctx) {
  const errors = [];
  if (data === null || typeof data !== "object" || Array.isArray(data)) return ["is not a YAML mapping"];
  for (const key of unknownKeys(data, [...PARCEL_KEYS, ...OPTIONAL_PARCEL_KEYS])) errors.push(`unknown key "${key}"`);
  if ("after" in data) {
    if (!Array.isArray(data.after) || data.after.length === 0) errors.push("after must list at least one parcel or decision record; leave the key out if the parcel waits for nothing");
    else {
      for (const item of data.after) {
        if (typeof item !== "string" || !(AFTER_PARCEL.test(item) || AFTER_RECORD.test(item))) {
          errors.push(`after: ${JSON.stringify(item)} must be a parcel id (P-000001) or a decision record (docs/adr/0001-title.md)`);
        } else if (item === data.id) errors.push("after: a parcel cannot wait for itself");
      }
    }
  }
  for (const key of PARCEL_KEYS) if (!(key in data)) errors.push(`missing key "${key}"`);

  if (!/^P-\d{6}$/.test(data.id ?? "")) errors.push("id must look like P-000001");
  else if (name !== `${data.id}.yaml`) errors.push(`file must be named ${data.id}.yaml`);
  else if (isTeamBrick(data.id) && !ctx.fileExists("team.json")) errors.push("numbers from P-900001 on are for the bricks a team makes in its own copy");
  if (!isString(data.title)) errors.push("title is required");

  const epic = ctx.epics.get(data.epic);
  if (!epic) errors.push(`epic "${data.epic}" does not exist`);
  else if (data.ring !== epic.ring) errors.push(`ring ${data.ring} differs from ${epic.id}'s ring ${epic.ring}`);

  if (!CLASSES.includes(data.class)) errors.push(`class must be one of: ${CLASSES.join(", ")}`);
  if (!isInt(data.act) || data.act < 1 || data.act > 10) errors.push("act must be a whole number from 1 to 10");
  if ("level" in data && !LEVELS.some((l) => l.level === data.level)) errors.push(`level must be a whole number from 1 to ${LEVELS.length}; leave the key out if the parcel belongs to no level`);
  if (!(data.size in SIZES)) errors.push(`size must be one of: ${Object.keys(SIZES).join(", ")}`);
  if (!PARCEL_STATES.includes(data.state)) errors.push(`state must be one of: ${PARCEL_STATES.join(", ")}`);
  if (data.state === "open" && data.builder !== null) errors.push("an open parcel must have builder: null");
  if (data.state === "merged" && !(typeof data.builder === "string" && HANDLE_PATTERN.test(data.builder))) {
    errors.push("a merged parcel needs builder set to a GitHub handle");
  }

  if (!Array.isArray(data.touches) || data.touches.length === 0) errors.push("touches must list at least one path");
  else {
    for (const p of data.touches) {
      if (!isSafePath(p)) errors.push(`touches: "${p}" is not a safe repo-relative path`);
      else if (isProtected(p)) {
        errors.push(`touches: "${p}" is protected and cannot be part of a parcel`);
      } else if (p.startsWith("parcels/") || p.startsWith("epics/") || p.startsWith("map/")) {
        if (data.class !== "architect") errors.push(`touches: only architect parcels may change "${p}"`);
      }
    }
  }

  if (!Array.isArray(data.context)) errors.push("context must be a list (it may be empty)");
  else {
    for (const p of data.context) {
      if (!isSafePath(p)) errors.push(`context: "${p}" is not a safe repo-relative path`);
      else if (!ctx.fileExists(p)) errors.push(`context: "${p}" does not exist`);
    }
  }

  if (!Array.isArray(data.accept) || data.accept.length === 0) errors.push("accept must list at least one command");
  else {
    for (const cmd of data.accept) {
      if (!isSafeAcceptCommand(cmd)) {
        errors.push(`accept: "${cmd}" must start with ${ACCEPT_PROGRAMS.join(", ")} and use no shell syntax`);
      }
    }
  }

  // A parcel that adds a Yard level must name the command that fails until the level is there.
  // The level tests only test the levels that exist, so on their own they pass before the work.
  if (data.state === "open" && Array.isArray(data.touches) && Array.isArray(data.accept)) {
    for (const p of data.touches) {
      const level = YARD_LEVEL.exec(isString(p) ? p : "");
      const command = level && `node tools/yard/level.mjs ${Number(level[1])}`;
      if (level && !ctx.fileExists(p) && !data.accept.includes(command)) {
        errors.push(`accept: a parcel that adds Yard level ${Number(level[1])} must list "${command}", so that its commands fail before the level is written`);
      }
    }
  }

  if (!isString(data.spec)) errors.push("spec is required");
  else if (data.spec.trimEnd().split("\n").length > MAX_SPEC_LINES) {
    errors.push(`spec is longer than ${MAX_SPEC_LINES} lines; a parcel should fit on one page`);
  }
  return errors;
}

/** Validate everything under a repo root. @returns {{errors: string[], epics: number, parcels: number}} */
export function validateRepo(root = REPO_ROOT) {
  const errors = [];
  const epics = new Map();
  const epicFiles = loadEpics(root);
  for (const { name, data } of epicFiles) {
    for (const e of validateEpic(data, name)) errors.push(`epics/${name}: ${e}`);
    if (data?.id) {
      if (epics.has(data.id)) errors.push(`epics/${name}: duplicate id ${data.id}`);
      epics.set(data.id, data);
    }
  }
  for (const ring of RINGS) {
    const inner = RINGS.find((r) => r.ring === ring.ring - 1)?.half ?? 0;
    const cells = (ring.half * 2) ** 2 - (inner * 2) ** 2;
    const planned = [...epics.values()].filter((e) => e.ring === ring.ring).reduce((n, e) => n + (e.planned || 0), 0);
    if (planned > cells) errors.push(`ring ${ring.ring} has ${planned} bricks planned but only ${cells} cells`);
  }

  const seen = new Set();
  const parcelFiles = loadParcels(root);
  const ctx = { epics, fileExists: (p) => existsSync(join(root, p)) };
  for (const { name, data } of parcelFiles) {
    for (const e of validateParcel(data, name, ctx)) errors.push(`parcels/${name}: ${e}`);
    if (data?.id) {
      if (seen.has(data.id)) errors.push(`parcels/${name}: duplicate id ${data.id}`);
      seen.add(data.id);
    }
  }
  // What each parcel waits for must exist, and waiting must not go round in a circle.
  const waits = new Map(parcelFiles.filter(({ data }) => Array.isArray(data?.after))
    .map(({ data }) => [data.id, data.after.filter((a) => AFTER_PARCEL.test(a) && a !== data.id)]));
  for (const [id, after] of waits) {
    for (const other of after) if (!seen.has(other)) errors.push(`parcels/${id}.yaml: after: ${other} does not exist`);
    const visited = new Set();
    const wayBack = (at, trail) => {
      for (const next of waits.get(at) ?? []) {
        if (next === id) return trail;
        if (visited.has(next)) continue;
        visited.add(next);
        const found = wayBack(next, [...trail, next]);
        if (found) return found;
      }
      return null;
    };
    const circle = wayBack(id, []);
    if (circle) errors.push(`parcels/${id}.yaml: after: it waits for itself, through ${circle.join(" and ")}`);
  }
  return { errors, epics: epicFiles.length, parcels: parcelFiles.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rootFlag = process.argv.indexOf("--root");
  const root = rootFlag > -1 ? process.argv[rootFlag + 1] : REPO_ROOT;
  const { errors, epics, parcels } = validateRepo(root);
  if (errors.length > 0) {
    for (const e of errors) console.error(`error: ${e}`);
    console.error(`\n${errors.length} problem(s) in ${epics} epics and ${parcels} parcels.`);
    process.exit(1);
  }
  console.log(`OK: ${epics} epics and ${parcels} parcels are valid.`);
}
