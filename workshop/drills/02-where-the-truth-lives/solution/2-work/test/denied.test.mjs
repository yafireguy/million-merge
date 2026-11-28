import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deniedLines } from "../src/denied.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const SMALL = fileURLToPath(new URL("../samples/small.jsonl", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));
const entry = (at, agent, call, reason) => ({ at, agent, call, allowed: reason === undefined, ...(reason === undefined ? {} : { reason }) });
const logFile = (name, lines) => {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n"));
  return path;
};
const denied = (path) => spawnSync(process.execPath, [BIN, "denied", path], { encoding: "utf8" });

test("one line for each denied call: at, agent, call, reason, with one space between", () => {
  const entries = [
    entry("2026-11-02T09:15:04Z", "researcher", "fs.read"),
    entry("2026-11-02T09:15:07Z", "researcher", "net.fetch", "capability"),
  ];
  assert.deepEqual(deniedLines(entries), ["2026-11-02T09:15:07Z researcher net.fetch capability"]);
});

test("the lines keep the order of the log, not the order of the times or the names", () => {
  const entries = [
    entry("2026-11-02T09:15:30Z", "zed", "fs.delete", "policy"),
    entry("2026-11-02T09:15:10Z", "amy", "net.fetch", "capability"),
  ];
  assert.deepEqual(deniedLines(entries).map((line) => line.split(" ")[1]), ["zed", "amy"]);
});

test("the command prints the lines and nothing else, with the times as they are in the log", () => {
  const run = denied(SMALL);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, [
    "2026-11-02T09:15:07Z researcher net.fetch capability",
    "2026-11-02T09:15:19Z janitor fs.delete policy",
    "2026-11-02T09:15:34Z janitor fs.delete policy",
    "",
  ].join("\n"));
  assert.equal(run.stderr, "");
});

test("a log with nothing denied prints nothing and ends with exit code 0", () => {
  const run = denied(logFile("calm.jsonl", [JSON.stringify(entry("2026-11-02T09:15:04Z", "amy", "fs.read")), ""]));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
});

test("a broken line prints nothing on standard output, and `logbook:` with exit code 1", () => {
  const run = denied(logFile("broken.jsonl", [JSON.stringify(entry("2026-11-02T09:15:04Z", "amy", "fs.delete", "policy")), "{oops"]));
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /^logbook: line 2: /);
});

test("a file that does not exist gives `logbook:` and exit code 1", () => {
  const run = denied(join(dir, "no-such-file.jsonl"));
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /^logbook: /);
});
