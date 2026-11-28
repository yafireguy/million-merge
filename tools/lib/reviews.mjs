// Which reviews count (ADR 0006).
//
// Review is done by players. An approval counts toward a merge when the reviewer has earned
// the right to give it, the same way the right to build in a ring is earned: by merged
// parcels, counted from the files on `main`. Everything here is a pure function of data that
// anyone can fetch from the public API, so a player can check a verdict themselves.

import { RING_THRESHOLDS } from "./repo.mjs";

/** Counting reviews a pull request needs when no maintainer has approved it. */
export const REVIEWS_NEEDED = 2;

/** Rings at or below this number always need a maintainer's approval. */
export const MAINTAINER_RING = 1;

/** The most reviews of one pull request that are read. */
export const MAX_REVIEWS = 100;

const lower = (s) => String(s ?? "").toLowerCase();

/**
 * Merged parcels a player needs before their review of a parcel in this ring counts.
 * It is the ring's own threshold, and never less than one: a reviewer has been through the
 * Gate and through review at least once themselves.
 */
export function reviewerNeed(ring) {
  const need = RING_THRESHOLDS[ring];
  return Number.isFinite(need) ? Math.max(1, need) : Infinity;
}

/** Merged parcels per handle (lower case), from loaded parcel files. */
export function mergedCounts(parcels) {
  const counts = new Map();
  for (const p of parcels) {
    if (p.state !== "merged" || typeof p.builder !== "string" || !p.builder) continue;
    counts.set(lower(p.builder), (counts.get(lower(p.builder)) ?? 0) + 1);
  }
  return counts;
}

/**
 * Each reviewer's standing review: their latest approval, request for changes or dismissal.
 * Comments do not change a standing review, as on GitHub.
 */
export function standingReviews(reviews) {
  const order = { APPROVED: 1, CHANGES_REQUESTED: 1, DISMISSED: 1 };
  const byUser = new Map();
  const sorted = [...(reviews ?? [])]
    .filter((r) => r && r.user && order[r.state])
    .sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
  for (const r of sorted) byUser.set(lower(r.user), r);
  return [...byUser.values()];
}

/**
 * Decide whether a pull request has the reviews it needs.
 *
 *   ring         the parcel's ring
 *   author       who opened the pull request
 *   head         the pull request's current head commit
 *   reviews      [{ user, state, commit, at }] in any order
 *   merged       Map of lower-case handle -> merged parcels on main
 *   maintainers  handles from MAINTAINERS
 *
 * Returns { ready, have, need, maintainerRequired, maintainerApproved, counting, notCounting,
 * blocking }. `counting` and `blocking` are lists of handles; `notCounting` gives a reason
 * for every approval that was set aside, so nobody has to guess why theirs did not count.
 */
export function reviewVerdict({ ring, author, head, reviews, merged = new Map(), maintainers = [] }) {
  const staff = new Set(maintainers.map(lower));
  const needMerged = reviewerNeed(ring);
  const maintainerRequired = ring <= MAINTAINER_RING;
  const counting = [];
  const notCounting = [];
  const blocking = [];
  let maintainerApproved = false;

  for (const r of standingReviews(reviews)) {
    const key = lower(r.user);
    const isStaff = staff.has(key);
    const has = merged.get(key) ?? 0;
    const qualified = isStaff || has >= needMerged;
    if (key === lower(author)) continue; // GitHub does not allow it; ignore it if it ever appears

    if (r.state === "CHANGES_REQUESTED") {
      // A request for changes stands until its author reviews again, whatever was pushed since.
      if (qualified) blocking.push(r.user);
      continue;
    }
    if (r.state !== "APPROVED") continue;

    if (!r.commit || !head) notCounting.push({ user: r.user, reason: "the commit it approved is not known" });
    else if (r.commit !== head) notCounting.push({ user: r.user, reason: "it approved an earlier commit; the pull request has changed since" });
    else if (!qualified) {
      notCounting.push({
        user: r.user,
        reason: Number.isFinite(needMerged)
          ? `has ${has} merged ${has === 1 ? "parcel" : "parcels"}; a counting review in ring ${ring} needs ${needMerged}`
          : `ring ${ring} is reviewed by maintainers only`,
      });
    } else if (isStaff) maintainerApproved = true;
    else counting.push(r.user);
  }

  const have = Math.min(REVIEWS_NEEDED, counting.length);
  const enough = maintainerApproved || (!maintainerRequired && counting.length >= REVIEWS_NEEDED);
  return {
    ready: enough && blocking.length === 0,
    have: maintainerApproved ? REVIEWS_NEEDED : have,
    need: REVIEWS_NEEDED,
    maintainerRequired,
    maintainerApproved,
    counting,
    notCounting,
    blocking,
  };
}

/** One line a person can act on. */
export function verdictText(v) {
  if (v.blocking.length) return `changes requested by ${v.blocking.map((u) => `@${u}`).join(", ")}`;
  if (v.maintainerApproved) return "approved by a maintainer";
  if (v.maintainerRequired) return v.counting.length ? `${v.counting.length} player ${v.counting.length === 1 ? "review" : "reviews"}; waiting for a maintainer` : "waiting for a maintainer";
  if (v.ready) return `${v.need} of ${v.need} reviews`;
  return `${v.have} of ${v.need} reviews`;
}
