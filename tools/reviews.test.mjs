import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { REPO_ROOT } from "./lib/repo.mjs";
import { fetchOpenPulls, fetchChecks, queue, repoSlug, main } from "./reviews.mjs";

const DEMO = join(REPO_ROOT, "tools", "fixtures", "demo");
const HEAD = "c".repeat(40);

/** A stand-in for the GitHub API: a map of path -> JSON body, or a status number. */
function fakeApi(routes) {
  const calls = [];
  const fetchFn = async (url, init) => {
    const path = url.replace("https://api.github.com", "");
    calls.push({ path, auth: init.headers.authorization ?? null });
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    const body = key ? routes[key] : 404;
    return typeof body === "number" ? { ok: false, status: body, json: async () => ({}) } : { ok: true, status: 200, json: async () => body };
  };
  return { fetchFn, calls };
}
const pull = (number, title, draft, login) => ({ number, title, draft, user: { login }, html_url: `https://github.com/o/r/pull/${number}`, head: { sha: HEAD } });
const review = (login, state, commit_id = HEAD) => ({ user: { login }, state, commit_id, submitted_at: "2026-01-01T00:00:00Z" });

test("the repository slug comes from the project URL", () => {
  assert.equal(repoSlug("https://github.com/yafireguy/million-merge"), "yafireguy/million-merge");
});

test("reviews are fetched only for ready pull requests titled like a parcel", async () => {
  const { fetchFn, calls } = fakeApi({
    "/repos/o/r/pulls?": [pull(1, "P-000025: Fixture", false, "ann"), pull(2, "P-000026: Fixture", true, "bo"), pull(3, "Fix a typo", false, "cy")],
    "/repos/o/r/pulls/1/reviews": [review("dee", "APPROVED")],
  });
  const pulls = await fetchOpenPulls({ slug: "o/r", token: "t0ken", fetchFn });
  assert.deepEqual(pulls.map((p) => [p.number, p.draft, p.user, p.head === HEAD, p.reviews?.length ?? null]), [[1, false, "ann", true, 1], [2, true, "bo", true, null], [3, false, "cy", true, null]]);
  assert.deepEqual(pulls[0].reviews[0], { user: "dee", state: "APPROVED", commit: HEAD, at: "2026-01-01T00:00:00Z" });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.auth === "Bearer t0ken"));
});

test("a failed review fetch leaves reviews unknown; a failed listing is an error", async () => {
  const soft = fakeApi({ "/repos/o/r/pulls?": [pull(1, "P-000025: Fixture", false, "ann")], "/repos/o/r/pulls/1/reviews": 502 });
  assert.equal((await fetchOpenPulls({ slug: "o/r", fetchFn: soft.fetchFn }))[0].reviews, null);
  assert.equal(soft.calls[0].auth, null);
  await assert.rejects(fetchOpenPulls({ slug: "o/r", fetchFn: fakeApi({ "/repos/o/r/pulls?": 403 }).fetchFn }), /GitHub answered 403/);
});

test("check runs are summed up in one word", async () => {
  const runs = (list) => fakeApi({ "/repos/o/r/commits/": { check_runs: list } }).fetchFn;
  const ok = { status: "completed", conclusion: "success" };
  assert.equal(await fetchChecks({ slug: "o/r", sha: HEAD, fetchFn: runs([ok, ok]) }), "passing");
  assert.equal(await fetchChecks({ slug: "o/r", sha: HEAD, fetchFn: runs([ok, { status: "completed", conclusion: "failure" }]) }), "failing");
  assert.equal(await fetchChecks({ slug: "o/r", sha: HEAD, fetchFn: runs([ok, { status: "in_progress", conclusion: null }]) }), "pending");
  assert.equal(await fetchChecks({ slug: "o/r", sha: HEAD, fetchFn: runs([]) }), "unknown");
  assert.equal(await fetchChecks({ slug: "o/r", sha: HEAD, fetchFn: fakeApi({}).fetchFn }), "unknown");
});

test("the queue lists parcels in review with a verdict, oldest pull request first", () => {
  const pulls = [
    { number: 9, title: "P-000052: Fixture", draft: false, user: "octocat", head: HEAD, reviews: [{ user: "ada-l", state: "APPROVED", commit: HEAD, at: "1" }, { user: "grace-h", state: "APPROVED", commit: HEAD, at: "2" }] },
    { number: 4, title: "P-000059: Fixture", draft: false, user: "ada-l", head: HEAD, reviews: [] },
    { number: 5, title: "P-000060: Fixture", draft: true, user: "octocat", head: HEAD, reviews: null },
    { number: 6, title: "P-000082: Fixture", draft: false, user: "octocat", head: HEAD, reviews: null },
    { number: 7, title: "Not a parcel", draft: false, user: "octocat", head: HEAD, reviews: null },
  ];
  const rows = queue({ root: DEMO, pulls });
  assert.deepEqual(rows.map((r) => r.pr.number), [4, 6, 9]);
  assert.equal(rows[0].verdict.have, 0);
  assert.equal(rows[1].verdict, null);
  assert.equal(typeof rows[2].verdict.ready, "boolean");
});

test("the command prints a queue and fails cleanly when GitHub does not answer", async () => {
  const lines = [];
  const log = console.log, error = console.error;
  console.log = (s) => lines.push(String(s));
  console.error = (s) => lines.push(String(s));
  try {
    const empty = fakeApi({ "/repos/o/r/pulls?": [] });
    assert.equal(await main(["--root", DEMO], { fetchFn: empty.fetchFn, env: { GITHUB_REPOSITORY: "o/r" } }), 0);
    assert.match(lines.join("\n"), /No parcel is waiting on review/);
    lines.length = 0;
    assert.equal(await main(["--root", DEMO], { fetchFn: fakeApi({}).fetchFn, env: { GITHUB_REPOSITORY: "o/r" } }), 1);
    assert.match(lines.join("\n"), /GitHub answered 404/);
    lines.length = 0;
    assert.equal(await main(["--bogus"], { fetchFn: empty.fetchFn, env: {} }), 1);
    assert.match(lines.join("\n"), /usage:/);
  } finally {
    console.log = log;
    console.error = error;
  }
});
