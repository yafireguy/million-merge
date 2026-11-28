import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findSessions } from "../src/sessions.mjs";

const BIN = fileURLToPath(new URL("../bin/logbook.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "logbook-"));

/** A time some seconds after ten o'clock, written as the log writes it. */
const at = (seconds) => new Date(Date.UTC(2026, 9, 19, 10, 0, seconds)).toISOString().replace(".000Z", "Z");
const call = (agent, seconds, allowed = true) => ({ at: at(seconds), agent, call: "fs.read", allowed });
const session = (agent, first, last, calls) => ({ agent, first: at(first), last: at(last), calls });
const logFile = (name, lines) => {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n"));
  return path;
};
const sessions = (path) => spawnSync(process.execPath, [BIN, "sessions", path], { encoding: "utf8" });

test("a pause of exactly 300 seconds is the same session, and 301 starts a new one", () => {
  const found = findSessions([call("amy", 0), call("amy", 300), call("amy", 601)]);
  assert.deepEqual(found, [session("amy", 0, 300, 2), session("amy", 601, 601, 1)]);
});

test("the pause is counted from the call before, so a session can last longer than 300 seconds", () => {
  const found = findSessions([call("amy", 0), call("amy", 250), call("amy", 500), call("amy", 750)]);
  assert.deepEqual(found, [session("amy", 0, 750, 4)]);
});

test("each agent has its own sessions, whatever the others are doing", () => {
  const found = findSessions([call("amy", 0), call("bob", 200), call("bob", 400), call("amy", 600)]);
  assert.deepEqual(found, [session("amy", 0, 0, 1), session("bob", 200, 400, 2), session("amy", 600, 600, 1)]);
});

test("calls are taken in time order, whatever order they come in", () => {
  const found = findSessions([call("amy", 5000), call("amy", 100), call("amy", 0)]);
  assert.deepEqual(found, [session("amy", 0, 100, 2), session("amy", 5000, 5000, 1)]);
});

test("denied calls count, and can hold a session together", () => {
  const found = findSessions([call("amy", 0), call("amy", 250, false), call("amy", 500)]);
  assert.deepEqual(found, [session("amy", 0, 500, 3)]);
});

test("sessions are sorted by first call, and a tie goes by agent A to Z", () => {
  const found = findSessions([call("zed", 0), call("amy", 0), call("bob", 2000), call("amy", 9000)]);
  assert.deepEqual(found.map((s) => s.agent), ["amy", "zed", "bob", "amy"]);
});

test("the command prints the example of docs/sessions.md", () => {
  const run = sessions(logFile("example.jsonl", [
    '{"seq":0,"at":"2026-10-19T14:00:00Z","agent":"researcher","call":"fs.read","allowed":true}',
    '{"seq":1,"at":"2026-10-19T14:02:00Z","agent":"builder","call":"fs.write","allowed":true}',
    '{"seq":2,"at":"2026-10-19T14:05:00Z","agent":"researcher","call":"net.fetch","allowed":false,"reason":"policy"}',
    '{"seq":3,"at":"2026-10-19T14:10:01Z","agent":"researcher","call":"fs.read","allowed":true}',
    '{"seq":4,"at":"2026-10-19T14:10:30Z","agent":"builder","call":"proc.run","allowed":true}',
  ]));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, [
    "researcher 2026-10-19T14:00:00Z 2026-10-19T14:05:00Z 2",
    "builder 2026-10-19T14:02:00Z 2026-10-19T14:02:00Z 1",
    "researcher 2026-10-19T14:10:01Z 2026-10-19T14:10:01Z 1",
    "builder 2026-10-19T14:10:30Z 2026-10-19T14:10:30Z 1",
    "",
  ].join("\n"));
});

test("an empty log prints nothing", () => {
  const run = sessions(logFile("empty.jsonl", []));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
});

test("a broken line gives exit code 1, the line number, and no output", () => {
  const run = sessions(logFile("broken.jsonl", [JSON.stringify(call("amy", 0)), "", "{oops"]));
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /^logbook: line 3/);
});
