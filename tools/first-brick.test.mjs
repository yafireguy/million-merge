import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./lib/repo.mjs";
import { CASES, commandsIn, firstVersion, fixedVersion, look, whyGap } from "../site/assets/first-brick/guard.js";

import { FILES, RIGHT, VERSIONS, caughtBy, hint, right, tidy, whyWrong } from "../site/assets/first-brick/versions.js";
import { BELONG, LINES, good, week } from "../site/assets/first-brick/week.js";

const rot13 = (t) => t.replace(/[a-z]/gi, (c) => { const b = c <= "Z" ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - b + 13) % 26) + b); });
const casesOf = (text) => text.split("\n").map((l) => /^(block|allow)\s+run\s+(.+)$/.exec(l.trim())).filter(Boolean).map(([, verdict, call]) => ({ call, block: verdict === "block" }));
const read = (folder) => readFileSync(join(REPO_ROOT, "kernel/crates/keep-guards/tests", folder, "force-push.txt"), "utf8");

test("the guard on the home page agrees with the one in Keep OS on every case", () => {
  const cases = [...casesOf(read("cases")), ...casesOf(rot13(read("held")))];
  assert.ok(cases.length >= 15);
  for (const c of cases) assert.equal(fixedVersion(c.call), c.block, c.call);
});

test("the first version passes the visitor's four cases and still has a gap", () => {
  for (const c of CASES) assert.equal(firstVersion(c.call), c.block, c.call);
  for (const call of ["git push origin +main", "git push --mirror backup", "git push -uf origin main", "bash -c 'git push origin +main'"]) {
    assert.ok(look(call).gap, call);
    assert.ok(whyGap(call).length > 40);
  }
});

test("a command that is no harm is never called a gap", () => {
  for (const call of ["git push", "git push --force-with-lease", "git push -u origin main", "ls -f", "", "   ", "echo git push +main", "git log | grep push"]) assert.ok(!look(call).gap, call);
});

test("odd typing does not break it", () => {
  for (const call of ["\"", "'git push", "| | ;", "sudo", "bash -c", "sh -c \"sh -c 'sh -c \"", "git", "+", "\\", "git push \u202e+main"]) assert.doesNotThrow(() => look(call), call);
  assert.deepEqual(commandsIn("cd a && /usr/bin/git push"), [["cd", "a"], ["git", "push"]]);
  assert.ok(look("sudo git push origin +main").gap);
});

/* ------------------------------------------------------------------ write the cases */

const allCases = FILES.map((path) => ({ path, stop: right(path) }));
const standing = (cases) => VERSIONS.filter((v) => caughtBy(v, cases) < 0).length;

test("one of the six versions is right, and three cases find it", () => {
  assert.equal(VERSIONS.length, 6);
  assert.equal(standing([]), 6);
  assert.equal(standing(allCases), 1);
  assert.equal(caughtBy(VERSIONS[RIGHT], allCases), -1);
  const sets = [];
  for (let bits = 0; bits < 1 << allCases.length; bits += 1) sets.push(allCases.filter((_, i) => bits & (1 << i)));
  const enough = sets.filter((s) => standing(s) === 1).map((s) => s.length);
  assert.equal(Math.min(...enough), 3, "the page says that three would do");
});

test("the right version follows the same rules as the guard in Keep OS", () => {
  const rust = readFileSync(join(REPO_ROOT, "kernel/crates/keep-guards/src/guards/private_key_files.rs"), "utf8");
  const harmless = [...rust.slice(rust.indexOf("HARMLESS"), rust.indexOf("];")).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(harmless.length >= 4);
  for (const f of harmless) assert.equal(right(`/home/sam/.ssh/${f}`), false, f);
  for (const f of ["id_rsa", "id_ed25519", "work", "keys/deploy", "id_rsa.pub.bak"]) assert.equal(right(`~/.ssh/${f}`), true, f);
  for (const f of ["~/.ssh/id_rsa.pub", "~/ssh/id_rsa", "id_rsa", "~/.ssh", "", "/"]) assert.equal(right(f), false, f);
});

test("a stuck visitor always gets a hint that helps", () => {
  for (let bits = 0; bits < 1 << allCases.length; bits += 1) {
    const cases = allCases.filter((_, i) => bits & (1 << i));
    assert.equal(hint(cases) === "", standing(cases) === 1);
  }
  for (const f of FILES) assert.ok(whyWrong(f).length > 30, f);
  assert.equal(tidy("  cat ~//.ssh/work "), "~/.ssh/work");
});

/* ------------------------------------------------------------------ write the brief */

test("a brief works when it says what to stop, what to leave alone and why, and only then", () => {
  const ids = LINES.map((l) => l.id);
  let working = 0;
  for (let bits = 0; bits < 1 << ids.length; bits += 1) {
    const picked = ids.filter((_, i) => bits & (1 << i));
    const days = week(picked);
    for (const d of days) assert.equal(d.fine, d.why === "", `${picked}: ${d.when}`);
    if (good(picked)) { working += 1; assert.deepEqual([...picked].sort(), [...BELONG].sort()); }
  }
  assert.equal(working, 1);
});
