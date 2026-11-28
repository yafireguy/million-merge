import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewVerdict, reviewerNeed, standingReviews, mergedCounts, verdictText, REVIEWS_NEEDED } from "./reviews.mjs";

const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const merged = new Map([["ada", 12], ["bob", 3], ["cy", 1], ["newbie", 0]]);
const maintainers = ["Root"];
const r = (user, state, commit = HEAD, at = "2026-01-01T00:00:00Z") => ({ user, state, commit, at });
const verdict = (ring, reviews, author = "zed") => reviewVerdict({ ring, author, head: HEAD, reviews, merged, maintainers });

test("a reviewer needs the ring's own threshold, and never less than one merged parcel", () => {
  assert.equal(reviewerNeed(3), 1);
  assert.equal(reviewerNeed(2), 3);
  assert.equal(reviewerNeed(1), 10);
  assert.equal(reviewerNeed(0), Infinity);
});

test("two counting reviews make a Yard parcel ready; one does not", () => {
  assert.equal(REVIEWS_NEEDED, 2);
  const one = verdict(3, [r("cy", "APPROVED")]);
  assert.deepEqual([one.ready, one.have, one.need], [false, 1, 2]);
  const two = verdict(3, [r("cy", "APPROVED"), r("bob", "APPROVED")]);
  assert.equal(two.ready, true);
  assert.deepEqual(two.counting.sort(), ["bob", "cy"]);
  assert.equal(verdictText(two), "2 of 2 reviews");
});

test("an approval from someone who has not earned it is set aside, with the reason", () => {
  const v = verdict(3, [r("newbie", "APPROVED"), r("stranger", "APPROVED"), r("cy", "APPROVED")]);
  assert.equal(v.ready, false);
  assert.deepEqual(v.counting, ["cy"]);
  assert.deepEqual(v.notCounting.map((n) => n.user).sort(), ["newbie", "stranger"]);
  assert.match(v.notCounting[0].reason, /has 0 merged parcels; a counting review in ring 3 needs 1/);
  // The same reviewer counts in the Yard and not in the Outer Ward.
  assert.deepEqual(verdict(2, [r("cy", "APPROVED"), r("bob", "APPROVED")]).counting, ["bob"]);
});

test("an approval of an earlier commit does not count", () => {
  const v = verdict(3, [r("cy", "APPROVED", OLD), r("bob", "APPROVED")]);
  assert.equal(v.ready, false);
  assert.match(v.notCounting[0].reason, /earlier commit/);
  const unknown = verdict(3, [r("cy", "APPROVED", null), r("bob", "APPROVED")]);
  assert.equal(unknown.ready, false);
  assert.match(unknown.notCounting[0].reason, /not known/);
});

test("only a reviewer's latest standing review is used, and comments do not replace it", () => {
  const reviews = [
    r("cy", "CHANGES_REQUESTED", OLD, "2026-01-01T00:00:00Z"),
    r("cy", "APPROVED", HEAD, "2026-01-02T00:00:00Z"),
    r("cy", "COMMENTED", HEAD, "2026-01-03T00:00:00Z"),
    r("bob", "APPROVED", HEAD, "2026-01-01T00:00:00Z"),
    r("Bob", "DISMISSED", HEAD, "2026-01-04T00:00:00Z"),
  ];
  assert.equal(standingReviews(reviews).length, 2);
  const v = verdict(3, reviews);
  assert.deepEqual(v.counting, ["cy"]);
  assert.equal(v.ready, false);
});

test("a request for changes from a qualified reviewer blocks, even on an older commit", () => {
  const v = verdict(3, [r("cy", "APPROVED"), r("bob", "APPROVED"), r("ada", "CHANGES_REQUESTED", OLD)]);
  assert.equal(v.ready, false);
  assert.deepEqual(v.blocking, ["ada"]);
  assert.match(verdictText(v), /changes requested by @ada/);
  // Someone who could not approve cannot block either.
  assert.equal(verdict(3, [r("cy", "APPROVED"), r("bob", "APPROVED"), r("newbie", "CHANGES_REQUESTED")]).ready, true);
});

test("a maintainer's approval is enough on its own, and is required in the inner rings", () => {
  const alone = verdict(3, [r("root", "APPROVED")]);
  assert.deepEqual([alone.ready, alone.maintainerApproved, alone.have], [true, true, 2]);
  const inner = verdict(1, [r("ada", "APPROVED"), r("ada2", "APPROVED")]);
  assert.equal(inner.ready, false);
  assert.equal(inner.maintainerRequired, true);
  assert.match(verdictText(inner), /waiting for a maintainer/);
  assert.equal(verdict(1, [r("ada", "APPROVED"), r("Root", "APPROVED")]).ready, true);
  const keep = verdict(0, [r("ada", "APPROVED")]);
  assert.equal(keep.ready, false);
  assert.match(keep.notCounting[0].reason, /maintainers only/);
  assert.equal(verdict(0, [r("root", "APPROVED", OLD)]).ready, false);
});

test("an author's own approval is ignored", () => {
  const v = verdict(3, [r("Cy", "APPROVED"), r("bob", "APPROVED")], "cy");
  assert.deepEqual(v.counting, ["bob"]);
  assert.equal(v.ready, false);
});

test("merged counts ignore case and open parcels", () => {
  const counts = mergedCounts([
    { state: "merged", builder: "Ada" }, { state: "merged", builder: "ada" },
    { state: "open", builder: null }, { state: "merged", builder: null },
  ]);
  assert.deepEqual([...counts], [["ada", 2]]);
});
