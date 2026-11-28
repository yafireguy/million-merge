// The sponsor ledger: sponsors/S-NNNN.yaml, one file per sponsorship, and sponsors/prices.yaml
// (ADR 0024). The validator and the map builder both read the ledger through this module, so a
// name or a link that the validator would refuse can never reach the public map.
//
// Everything a sponsor supplies is untrusted text. The rules here are strict on purpose: plain
// text for the name, an https link, nothing invisible, nothing that looks like HTML.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { RINGS } from "./repo.mjs";

export const SPONSOR_DIR = "sponsors";
export const PRICES_FILE = "prices.yaml";
export const NAME_MAX = 60;
export const URL_MAX = 200;
export const NOTE_MAX = 200;
/** A sponsor file is a handful of short lines. Anything larger is refused unread. */
export const MAX_FILE_BYTES = 4096;
/** The most one brick may cost, in whole units of the currency. A guard against a typing slip. */
export const PRICE_MAX = 100000;
/** Blocks on the map: a 100 by 100 grid of blocks, each 10 by 10 cells. */
export const BLOCK_COUNT = 10000;

const SPONSOR_KEYS = ["id", "name", "url", "since", "blocks", "note"];
const SPONSOR_REQUIRED = ["id", "name", "url", "since", "blocks"];
const PRICE_KEYS = ["open", "currency", "per_brick", "or_more", "pay", "terms"];
const RING_IDS = RINGS.map((r) => r.ring);

// Control characters, invisible formatting characters (which can reorder or hide text),
// private-use and unassigned code points, and line and paragraph separators.
const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}\p{Zl}\p{Zp}]/u;
const ODD_SPACE = /[^\S ]/u; // any white space that is not a plain space
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const isMapping = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const length = (s) => [...s].length;

/**
 * Why a piece of sponsor text is refused, or null when it is acceptable.
 * @param {unknown} value @param {number} max the most characters allowed
 */
export function textProblem(value, max) {
  if (typeof value !== "string") return "must be text";
  if (value.length === 0) return "must not be empty";
  if (UNSAFE_CHARS.test(value)) return "contains a control or invisible character";
  if (ODD_SPACE.test(value)) return "contains white space other than a plain space";
  if (value !== value.trim()) return "must not start or end with a space";
  if (/ {2}/.test(value)) return "contains two spaces in a row";
  if (/[<>]/.test(value)) return "contains < or >; HTML is not allowed";
  if (length(value) > max) return `is ${length(value)} characters long; the limit is ${max}`;
  return null;
}

/** Why a sponsor link is refused, or null when it is acceptable. Only plain https links pass. */
export function urlProblem(value) {
  if (typeof value !== "string") return "must be text";
  if (value.length > URL_MAX) return `is ${value.length} characters long; the limit is ${URL_MAX}`;
  if (!value.startsWith("https://")) return "must start with https://";
  if (!/^[\x21-\x7e]+$/.test(value)) return "may hold only printable ASCII characters, with no spaces";
  if (/[<>"'`\\^{|}]/.test(value)) return "contains a character that is not allowed in a link: < > \" ' ` \\ ^ { | }";
  let url;
  try {
    url = new URL(value);
  } catch {
    return "is not a valid link";
  }
  if (url.protocol !== "https:") return "must start with https://";
  if (url.username || url.password) return "must not hold a user name or a password";
  if (url.port) return "must not name a port";
  if (!HOST.test(url.hostname)) return `must point at a domain name; "${url.hostname}" is not one`;
  if (url.href !== value && url.href !== `${value}/`) return `is not written in its plain form; write it as ${url.href}`;
  return null;
}

/** A Stripe payment link, live mode: Stripe's own checkout host and a plain code. */
export const PAY_LINK = /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]{8,64}$/;
/** Where the sponsor terms may live: one Markdown file in docs/. */
export const TERMS_PATH = /^docs\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

/**
 * Why a payment link is refused, or null when it is acceptable. Only a live Stripe payment link
 * passes: the site sends a sponsor's money nowhere else, and a test link must never go live.
 */
export function payLinkProblem(value) {
  if (typeof value !== "string") return "must be text";
  if (/^https:\/\/buy\.stripe\.com\/test_/.test(value)) return "is a Stripe test link; only a live link may be listed";
  if (!PAY_LINK.test(value)) return "must be a Stripe payment link, written https://buy.stripe.com/ and its code, with nothing after it";
  return null;
}

/** True when the text is a real calendar date written YYYY-MM-DD. */
export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === value;
}

/** @returns {string[]} problems with one sponsor file; empty when it is well formed */
export function validateSponsor(data, name) {
  if (!isMapping(data)) return ["is not a YAML mapping"];
  const errors = [];
  for (const key of Object.keys(data)) if (!SPONSOR_KEYS.includes(key)) errors.push(`unknown key "${key}"`);
  for (const key of SPONSOR_REQUIRED) if (!(key in data)) errors.push(`missing key "${key}"`);

  if (typeof data.id !== "string" || !/^S-\d{4}$/.test(data.id)) errors.push("id must look like S-0001");
  else if (name !== `${data.id}.yaml`) errors.push(`file must be named ${data.id}.yaml`);

  if ("name" in data) {
    const p = textProblem(data.name, NAME_MAX);
    if (p) errors.push(`name ${p}`);
  }
  if ("url" in data) {
    const p = urlProblem(data.url);
    if (p) errors.push(`url ${p}`);
  }
  if ("since" in data && !isDate(data.since)) errors.push("since must be a real date written YYYY-MM-DD");
  if ("note" in data) {
    const p = textProblem(data.note, NOTE_MAX);
    if (p) errors.push(`note ${p}`);
  }
  if ("blocks" in data) {
    if (!Array.isArray(data.blocks) || data.blocks.length === 0) errors.push("blocks must list at least one block number");
    else {
      const seen = new Set();
      for (const b of data.blocks) {
        if (!Number.isInteger(b) || b < 0 || b >= BLOCK_COUNT) errors.push(`blocks: ${JSON.stringify(b)} is not a block number (a whole number from 0 to ${BLOCK_COUNT - 1})`);
        else if (seen.has(b)) errors.push(`blocks: block ${b} is listed twice`);
        seen.add(b);
      }
    }
  }
  return errors;
}

/** @returns {string[]} problems with the price list; empty when it is sane */
export function validatePrices(data) {
  if (!isMapping(data)) return ["is not a YAML mapping"];
  const errors = [];
  for (const key of Object.keys(data)) if (!PRICE_KEYS.includes(key)) errors.push(`unknown key "${key}"`);
  if (typeof data.open !== "boolean") errors.push("open must be true or false");
  if (typeof data.currency !== "string" || !/^[A-Z]{3}$/.test(data.currency)) errors.push("currency must be a three-letter code such as USD");

  const prices = data.per_brick;
  if (!isMapping(prices)) errors.push("per_brick must give a price for each ring: 0, 1, 2 and 3");
  else {
    for (const key of Object.keys(prices)) if (!RING_IDS.map(String).includes(key)) errors.push(`per_brick: "${key}" is not a ring (0, 1, 2 or 3)`);
    let whole = true;
    for (const ring of RING_IDS) {
      const v = prices[ring];
      if (v === undefined) { errors.push(`per_brick: ring ${ring} has no price`); whole = false; }
      else if (!Number.isInteger(v) || v < 1) { errors.push(`per_brick: the price for ring ${ring} must be a whole number of at least 1`); whole = false; }
      else if (v > PRICE_MAX) { errors.push(`per_brick: the price for ring ${ring} is ${v}; the limit is ${PRICE_MAX}`); whole = false; }
    }
    // A brick nearer the kernel is never cheaper than one further out.
    if (whole) {
      for (let i = 1; i < RING_IDS.length; i++) {
        const inner = RING_IDS[i - 1], outer = RING_IDS[i];
        if (prices[inner] < prices[outer]) errors.push(`per_brick: ring ${inner} costs ${prices[inner]}, less than ring ${outer} at ${prices[outer]}; an inner ring is never cheaper`);
      }
    }
  }
  if ("or_more" in data) {
    const list = data.or_more;
    if (!Array.isArray(list) || list.some((r) => !RING_IDS.includes(r)) || new Set(list).size !== list.length) {
      errors.push("or_more must be a list of rings (0, 1, 2 or 3), each named once");
    }
  }
  if ("terms" in data && (typeof data.terms !== "string" || !TERMS_PATH.test(data.terms))) {
    errors.push("terms must be the path of the sponsor terms, a Markdown file in docs/, such as docs/sponsor-terms.md");
  }
  if ("pay" in data) {
    if (!isMapping(data.pay) || Object.keys(data.pay).length === 0) errors.push("pay must give a payment link for at least one ring; leave the key out while there is none");
    else {
      const seen = new Map(); // link -> ring
      for (const [key, link] of Object.entries(data.pay)) {
        if (!RING_IDS.map(String).includes(key)) { errors.push(`pay: "${key}" is not a ring (0, 1, 2 or 3)`); continue; }
        const p = payLinkProblem(link);
        if (p) errors.push(`pay: the link for ring ${key} ${p}`);
        else if (seen.has(link)) errors.push(`pay: rings ${seen.get(link)} and ${key} share one link; each ring has its own price, so each needs its own link`);
        else seen.set(link, key);
      }
    }
  }
  // Nothing is sold without written terms (ADR 0024).
  if (!("terms" in data)) {
    if (data.open === true) errors.push("open is true but there are no terms; sponsorship cannot open before the sponsor terms are written and named under terms");
    if ("pay" in data) errors.push("pay is set but there are no terms; a payment link cannot be listed before the sponsor terms are written and named under terms");
  }
  return errors;
}

function readYaml(file) {
  if (statSync(file).size > MAX_FILE_BYTES) return { data: null, error: `is larger than ${MAX_FILE_BYTES} bytes` };
  try {
    return { data: parse(readFileSync(file, "utf8")), error: null };
  } catch (err) {
    return { data: null, error: `is not valid YAML (${String(err.message).split("\n")[0]})` };
  }
}

/**
 * Read and check the whole sponsor ledger under a repository root.
 *
 * @param {string} root repository root
 * @param {{epics: Record<string, number[]>}} ledger the position ledger (map/allocations.json);
 *   a sponsored block must be reserved there
 * @returns {{errors: string[], exists: boolean, prices: null | {open: boolean, currency: string,
 *   perBrick: Record<number, number>, orMore: number[], pay: Record<number, string>,
 *   terms: string | null}, sponsors: {id: string, name: string,
 *   url: string, since: string, blocks: number[], note: string | null}[]}}
 *   When `errors` is not empty, `prices` and `sponsors` must not be used.
 */
export function readSponsorLedger(root, ledger) {
  const dir = join(root, SPONSOR_DIR);
  const out = { errors: [], exists: existsSync(dir), prices: null, sponsors: [] };
  if (!out.exists) return out;
  const at = (name) => `${SPONSOR_DIR}/${name}`;

  const pricesFile = join(dir, PRICES_FILE);
  if (!existsSync(pricesFile)) out.errors.push(`${at(PRICES_FILE)}: the price list is missing`);
  else {
    const { data, error } = readYaml(pricesFile);
    const problems = error ? [error] : validatePrices(data);
    if (!problems.length && data.terms && !existsSync(join(root, data.terms))) problems.push(`terms: ${data.terms} does not exist`);
    for (const p of problems) out.errors.push(`${at(PRICES_FILE)}: ${p}`);
    if (!problems.length) {
      out.prices = {
        open: data.open,
        currency: data.currency,
        perBrick: Object.fromEntries(RING_IDS.map((r) => [r, data.per_brick[r]])),
        orMore: [...(data.or_more ?? [])].sort((a, b) => a - b),
        pay: Object.fromEntries(RING_IDS.filter((r) => data.pay?.[r]).map((r) => [r, data.pay[r]])),
        terms: data.terms ?? null,
      };
    }
  }

  const reserved = new Map(); // block -> epic id
  for (const [epic, blocks] of Object.entries(ledger?.epics ?? {})) for (const b of blocks) reserved.set(b, epic);
  const takenBy = new Map(); // block -> sponsor file

  const names = readdirSync(dir).filter((n) => n.endsWith(".yaml") || n.endsWith(".yml")).sort();
  for (const name of names) {
    if (name === PRICES_FILE) continue;
    if (!/^S-\d{4}\.yaml$/.test(name)) {
      out.errors.push(`${at(name)}: a sponsor file is named S-0001.yaml; this file is not expected here`);
      continue;
    }
    const { data, error } = readYaml(join(dir, name));
    const problems = error ? [error] : validateSponsor(data, name);
    if (!problems.length) {
      // The file name is the id, so two files can never share one.
      for (const b of data.blocks) {
        if (!reserved.has(b)) problems.push(`block ${b} is not reserved by any epic in map/allocations.json, so it cannot be sponsored yet`);
        else if (takenBy.has(b)) problems.push(`block ${b} is already sponsored in ${at(takenBy.get(b))}`);
        else takenBy.set(b, name);
      }
    }
    for (const p of problems) out.errors.push(`${at(name)}: ${p}`);
    if (!problems.length) {
      out.sponsors.push({ id: data.id, name: data.name, url: data.url, since: data.since, blocks: [...data.blocks], note: data.note ?? null });
    }
  }
  return out;
}
