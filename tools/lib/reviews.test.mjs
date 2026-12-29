import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewVerdict, reviewerNeed, standingReviews, mergedCounts, verdictText, REVIEWS_NEEDED, creditFor, creditText, readCredit } from "./reviews.mjs";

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

test("credit: approvals that counted for the merged commit, a maintainer's too, and nobody else's", () => {
  const at = (user, state, when, commit = "tip") => ({ user, state, commit, at: when });
  const by = creditFor({
    ring: 3, author: "pat", head: "tip", mergedAt: "2026-01-10T00:00:00Z", maintainers: ["boss"],
    merged: new Map([["ann", 1], ["bo", 2], ["cy", 4], ["dee", 1], ["pat", 9]]),
    reviews: [
      at("Bo", "APPROVED", "2026-01-02T00:00:00Z"), at("ann", "APPROVED", "2026-01-03T00:00:00Z"), at("boss", "APPROVED", "2026-01-04T00:00:00Z"),
      at("newcomer", "APPROVED", "2026-01-03T00:00:00Z"), // no merged brick yet
      at("cy", "APPROVED", "2026-01-03T00:00:00Z", "older"), // the author pushed after it
      at("dee", "APPROVED", "2026-01-11T00:00:00Z"), // after the merge
      at("pat", "APPROVED", "2026-01-03T00:00:00Z"),
    ],
  });
  assert.deepEqual(by, ["ann", "Bo", "boss"]);
});

test("credit: somebody who asked for changes and then approved them gets it", () => {
  const pull = { ring: 3, author: "pat", head: "tip", mergedAt: "9", merged: new Map([["ann", 1]]) };
  const asked = { user: "ann", state: "CHANGES_REQUESTED", commit: "older", at: "1" };
  assert.deepEqual(creditFor({ ...pull, reviews: [asked] }), []);
  assert.deepEqual(creditFor({ ...pull, reviews: [asked, { user: "ann", state: "APPROVED", commit: "tip", at: "2" }] }), ["ann"]);
});

test("the credit file: one line for each brick, in order, and checked when it is read", () => {
  const rows = [{ id: "P-000002", pr: 9, by: ["ann", "bo"] }, { id: "P-000001", pr: 4, by: [] }];
  const text = creditText(rows);
  assert.equal(text, `{
  "version": 1,
  "reviews": [
    {"id":"P-000001","pr":4,"by":[]},
    {"id":"P-000002","pr":9,"by":["ann","bo"]}
  ]
}
`);
  assert.deepEqual(readCredit(text), [rows[1], rows[0]]);
  assert.deepEqual(readCredit(creditText([])), []);
  assert.deepEqual(readCredit(null), []);
  const refuse = (value, why) => assert.throws(() => readCredit(typeof value === "string" ? value : JSON.stringify(value)), why);
  refuse("{", /not JSON/);
  refuse({ version: 2, reviews: [] }, /"version": 1/);
  refuse({ version: 1, reviews: [{ id: "P-1", pr: 1, by: [] }] }, /is not \{ "id"/);
  refuse({ version: 1, reviews: [{ id: "P-000001", pr: 1, by: ["<img>"] }] }, /is not \{ "id"/);
  refuse({ version: 1, reviews: [rows[0], rows[0]] }, /P-000002 twice/);
});
