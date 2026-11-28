import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { digest } from "../src/digest.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const logFile = (name, text) => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

test("three sections in order, each under its heading, one blank line between them", () => {
  const entries = [
    { at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed: true },
    { at: "2026-11-02T10:00:00Z", agent: "bob", call: "fs.delete", allowed: false, reason: "policy" },
  ];
  assert.equal(digest(entries), [
    "== By agent ==",
    "amy: 1 call, 0 denied",
    "bob: 1 call, 1 denied",
    "",
    "== By hour ==",
    "2026-11-02T09: 1 call",
    "2026-11-02T10: 1 call",
    "",
    "== By reason ==",
    "policy: 1 denied",
  ].join("\n"));
});

test("the command prints the report for the sample and ends with one newline", () => {
  const r = run("digest", SMALL);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, [
    "== By agent ==",
    "builder: 4 calls, 0 denied",
    "janitor: 3 calls, 2 denied",
    "researcher: 5 calls, 1 denied",
    "",
    "== By hour ==",
    "2026-11-02T09: 12 calls",
    "",
    "== By reason ==",
    "policy: 2 denied",
    "capability: 1 denied",
    "",
  ].join("\n"));
});

test("an empty log prints all three sections, each with its empty line", () => {
  const r = run("digest", logFile("empty.jsonl", ""));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "== By agent ==\n(no calls)\n\n== By hour ==\n(no calls)\n\n== By reason ==\n(no denials)\n");
});

test("a broken line gives exit code 1, a message that names the line, and no report", () => {
  const r = run("digest", logFile("broken.jsonl", `${JSON.stringify({ at: "2026-11-02T09:15:04Z", agent: "amy", call: "fs.read", allowed: true })}\n{oops\n`));
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /line 2/);
});

test("a missing file gives exit code 1 and no report", () => {
  const r = run("digest", join(dir, "no-such-file.jsonl"));
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
});

test("`count` prints what it printed before", () => {
  const r = run("count", SMALL);
  assert.equal(r.stdout, "12 calls: 9 allowed, 3 denied\n");
});

test("the usage names both commands", () => {
  const r = run("nonsense", SMALL);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /logbook count <file>/);
  assert.match(r.stderr, /logbook digest <file>/);
});
