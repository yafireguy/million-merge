#!/usr/bin/env node
// Reads open pull requests and their reviews from the public GitHub API and says which
// parcels have the reviews they need (ADR 0006).
//
//   node tools/reviews.mjs                  the merge queue: every parcel waiting on review
//   node tools/reviews.mjs 42               one pull request, with the reason for each review
//   node tools/reviews.mjs --out prs.json   the list the map builder reads (used by CI)
//   node tools/reviews.mjs --record         add the reviews of merged parcels to map/reviews.json
//
// Nothing here approves, merges or comments. `--record` writes one file in your checkout, and
// nothing on GitHub. CI does it for every build of the site, so credit shows without anybody
// doing anything; a maintainer commits the file now and then, to keep it. Merged-parcel counts come from
// the parcel files in your checkout, so pull `main` first. Without a token GitHub allows 60
// requests an hour; set GITHUB_TOKEN for more.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEpics, loadParcels, REPO_ROOT } from "./lib/repo.mjs";
import { gitMerge, normalise, readMaintainers, stateFromPrs, REPO_URL } from "./build-map.mjs";
import { CREDIT_FILE, MAX_REVIEWS, creditFor, creditText, mergedCounts, readCredit, reviewVerdict, verdictText } from "./lib/reviews.mjs";

export class ReviewsError extends Error {}

const API = "https://api.github.com";
/** Pull requests listed per run, and how many of them have their reviews fetched. */
export const MAX_PRS = 1000;
export const MAX_REVIEW_FETCHES = 300;
/** Merged parcels whose reviews are looked up in one run. Each one is two questions to GitHub. */
export const MAX_CREDITS = 150;

const PARCEL_TITLE = /^(P-\d{6})\b/;

export function repoSlug(url = REPO_URL) {
  const m = /github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url);
  if (!m) throw new ReviewsError(`cannot read owner/name from ${url}`);
  return m[1];
}

async function getJson(fetchFn, url, token) {
  const headers = { accept: "application/vnd.github+json", "user-agent": "million-merge-tools" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetchFn(url, { headers });
  if (!res.ok) throw new ReviewsError(`GitHub answered ${res.status} for ${url.replace(API, "")}`);
  return res.json();
}

const pullShape = (p) => ({
  number: p.number,
  title: String(p.title ?? ""),
  draft: Boolean(p.draft),
  user: p.user?.login ?? null,
  url: p.html_url ?? null,
  head: p.head?.sha ?? null,
  reviews: null,
});

const reviewShape = (r) => ({ user: r.user?.login ?? null, state: r.state, commit: r.commit_id ?? null, at: r.submitted_at ?? null });

/** The reviews of one pull request, in the order they were given. */
export async function fetchReviews({ slug = repoSlug(), token = null, fetchFn = fetch, number }) {
  const list = await getJson(fetchFn, `${API}/repos/${slug}/pulls/${number}/reviews?per_page=${MAX_REVIEWS}`, token);
  return list.map(reviewShape);
}

/**
 * Open pull requests, oldest first, with reviews attached to the ones that can use them:
 * ready (not draft) and titled like a parcel. `reviews` stays null where they were not
 * fetched or could not be, and the map then shows no count instead of a wrong one.
 */
export async function fetchOpenPulls({ slug = repoSlug(), token = null, fetchFn = fetch, only = null, reviews = true } = {}) {
  let pulls = [];
  if (only !== null) {
    pulls = [pullShape(await getJson(fetchFn, `${API}/repos/${slug}/pulls/${only}`, token))];
  } else {
    for (let page = 1; pulls.length < MAX_PRS; page++) {
      const batch = await getJson(fetchFn, `${API}/repos/${slug}/pulls?state=open&sort=created&direction=asc&per_page=100&page=${page}`, token);
      pulls.push(...batch.map(pullShape));
      if (batch.length < 100) break;
    }
  }
  if (!reviews) return pulls;
  let fetched = 0;
  for (const pr of pulls) {
    if (pr.draft || !PARCEL_TITLE.test(pr.title.trim()) || fetched >= MAX_REVIEW_FETCHES) continue;
    fetched++;
    try {
      pr.reviews = await fetchReviews({ slug, token, fetchFn, number: pr.number });
    } catch (err) {
      if (!(err instanceof ReviewsError)) throw err;
      pr.reviews = null;
    }
  }
  return pulls;
}

/** "passing", "failing", "pending" or "unknown" for a commit's check runs. */
export async function fetchChecks({ slug = repoSlug(), token = null, fetchFn = fetch, sha }) {
  try {
    const data = await getJson(fetchFn, `${API}/repos/${slug}/commits/${sha}/check-runs?per_page=100`, token);
    const runs = data.check_runs ?? [];
    if (runs.length === 0) return "unknown";
    if (runs.some((r) => r.status !== "completed")) return "pending";
    return runs.every((r) => ["success", "skipped", "neutral"].includes(r.conclusion)) ? "passing" : "failing";
  } catch (err) {
    if (!(err instanceof ReviewsError)) throw err;
    return "unknown";
  }
}

/** One row per parcel in review, oldest pull request first. Reads the repository, no network. */
export function queue({ root = REPO_ROOT, pulls }) {
  const { parcels } = normalise(root, loadEpics(root), loadParcels(root));
  const byId = new Map(parcels.map((p) => [p.id, p]));
  const merged = mergedCounts(parcels);
  const maintainers = readMaintainers(root);
  const rows = [];
  for (const [id, hit] of stateFromPrs(pulls)) {
    const parcel = byId.get(id);
    if (!parcel || parcel.state === "merged" || hit.rank !== 2) continue;
    const pr = hit.pr;
    const verdict = Array.isArray(pr.reviews)
      ? reviewVerdict({ ring: parcel.ring, author: pr.user, head: pr.head, reviews: pr.reviews, merged, maintainers })
      : null;
    rows.push({ id, title: parcel.title, ring: parcel.ring, pr, verdict });
  }
  return rows.sort((a, b) => a.pr.number - b.pr.number);
}

const creditOf = (root) => {
  const file = join(root, CREDIT_FILE);
  try {
    return readCredit(existsSync(file) ? readFileSync(file, "utf8") : null);
  } catch (err) {
    throw new ReviewsError(err.message);
  }
};

/** Merged parcels that came through a pull request and have no line in the credit file yet, newest first. */
export function withoutCredit({ root = REPO_ROOT, merge = gitMerge } = {}) {
  const { parcels } = normalise(root, loadEpics(root), loadParcels(root));
  const known = new Set(creditOf(root).map((r) => r.id));
  return parcels.filter((p) => p.state === "merged" && !known.has(p.id))
    .map((p) => ({ parcel: p, pr: merge(root, p.file).pr }))
    .filter((r) => r.pr).sort((a, b) => b.pr - a.pr);
}

/** Look up who reviewed what was merged, and add it to the credit file. Keeps what it has when GitHub stops answering. */
export async function record({ root = REPO_ROOT, slug = repoSlug(), token = null, fetchFn = fetch, merge = gitMerge } = {}) {
  const { parcels } = normalise(root, loadEpics(root), loadParcels(root));
  const merged = mergedCounts(parcels);
  const maintainers = readMaintainers(root);
  const missing = withoutCredit({ root, merge });
  const added = [];
  let stopped = null;
  for (const { parcel, pr } of missing.slice(0, MAX_CREDITS)) {
    try {
      const pull = await getJson(fetchFn, `${API}/repos/${slug}/pulls/${pr}`, token);
      if (PARCEL_TITLE.exec(String(pull.title ?? "").trim())?.[1] !== parcel.id || !pull.merged_at) continue;
      const reviews = await fetchReviews({ slug, token, fetchFn, number: pr });
      added.push({ id: parcel.id, pr, by: creditFor({ ring: parcel.ring, author: pull.user?.login, head: pull.head?.sha, mergedAt: pull.merged_at, reviews, merged, maintainers }) });
    } catch (err) {
      if (!(err instanceof ReviewsError)) throw err;
      stopped = err.message;
      break;
    }
  }
  if (added.length) writeFileSync(join(root, CREDIT_FILE), creditText([...creditOf(root), ...added]));
  return { added, left: missing.length - added.length, stopped };
}

function printQueue(rows, checks) {
  if (rows.length === 0) return console.log("No parcel is waiting on review.");
  const ready = rows.filter((r) => r.verdict?.ready);
  const waiting = rows.filter((r) => !r.verdict?.ready);
  const line = (r) => `  #${String(r.pr.number).padEnd(5)} ${r.id}  ring ${r.ring}  @${r.pr.user}  ${r.verdict ? verdictText(r.verdict) : "reviews not loaded"}`;
  if (ready.length) {
    console.log(`Reviewed, ${ready.length}:`);
    for (const r of ready) console.log(`${line(r)}  checks ${checks.get(r.pr.number) ?? "unknown"}`);
    console.log("\nMerge only the ones whose checks are passing. See docs/reviewing.md for what a maintainer still looks at.");
  }
  if (waiting.length) {
    console.log(`${ready.length ? "\n" : ""}Waiting, ${waiting.length}:`);
    for (const r of waiting) console.log(line(r));
  }
}

function printOne(row, check) {
  const v = row.verdict;
  console.log(`#${row.pr.number} ${row.id}: ${row.title}`);
  console.log(`ring ${row.ring}, by @${row.pr.user}, checks ${check}`);
  if (!v) return console.log("Its reviews could not be loaded.");
  console.log(`${v.ready ? "Has the reviews it needs" : "Not reviewed yet"}: ${verdictText(v)}.`);
  for (const u of v.counting) console.log(`  counts      @${u}`);
  if (v.maintainerApproved) console.log("  counts      a maintainer's approval");
  for (const u of v.blocking) console.log(`  blocks      @${u} asked for changes`);
  for (const n of v.notCounting) console.log(`  set aside   @${n.user}: ${n.reason}`);
}

export async function main(argv = process.argv.slice(2), { fetchFn = fetch, env = process.env, merge = gitMerge } = {}) {
  let root = REPO_ROOT, out = null, only = null, credit = false;
  try {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--out") out = resolve(argv[++i] ?? "");
      else if (a === "--root") root = resolve(argv[++i] ?? "");
      else if (a === "--record") credit = true;
      else if (/^\d+$/.test(a) && only === null) only = Number(a);
      else throw new ReviewsError("usage: node tools/reviews.mjs [<pull request number>] [--out <file.json>] [--record]");
    }
    const token = env.GITHUB_TOKEN || env.GH_TOKEN || null;
    const slug = env.GITHUB_REPOSITORY || repoSlug();
    if (credit) {
      const { added, left, stopped } = await record({ root, slug, token, fetchFn, merge });
      console.log(`reviews: ${added.length} merged parcel(s) added to ${CREDIT_FILE}${left ? `, ${left} left` : ""}`);
      if (stopped) console.log(`reviews: ${stopped}. What was found is kept; run it again later.`);
      return 0;
    }
    const pulls = await fetchOpenPulls({ slug, token, fetchFn, only });
    if (out) {
      writeFileSync(out, `${JSON.stringify(pulls, null, 2)}\n`);
      console.log(`reviews: wrote ${pulls.length} open pull request(s), ${pulls.filter((p) => p.reviews).length} with reviews`);
      return 0;
    }
    const rows = queue({ root, pulls });
    const checks = new Map();
    for (const r of rows) {
      if ((only !== null || r.verdict?.ready) && r.pr.head) checks.set(r.pr.number, await fetchChecks({ slug, token, fetchFn, sha: r.pr.head }));
    }
    if (only !== null) {
      if (rows.length === 0) throw new ReviewsError(`#${only} is not a ready pull request for an open parcel (is it a draft, or is the title not "P-NNNNNN: ..."?)`);
      printOne(rows[0], checks.get(rows[0].pr.number) ?? "unknown");
    } else {
      printQueue(rows, checks);
      const missing = withoutCredit({ root, merge }).length;
      if (missing) console.log(`\n${missing} merged parcel(s) have no line in ${CREDIT_FILE} yet. The site shows the credit already. To keep it:\n  node tools/reviews.mjs --record\nand commit the file.`);
    }
    return 0;
  } catch (err) {
    if (!(err instanceof ReviewsError)) throw err;
    console.error(`reviews: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
