import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GAP_SECONDS, findSessions } from "../src/sessions.mjs";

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

test("a pause of exactly the gap is the same session, and one second more starts a new one", () => {
  const found = findSessions([call("amy", 0), call("amy", GAP_SECONDS), call("amy", 2 * GAP_SECONDS + 1)]);
  assert.deepEqual(found, [session("amy", 0, GAP_SECONDS, 2), session("amy", 2 * GAP_SECONDS + 1, 2 * GAP_SECONDS + 1, 1)]);
});

test("the pause is counted from the call before, so a session can last longer than the gap", () => {
  const found = findSessions([call("amy", 0), call("amy", 500), call("amy", 1000), call("amy", 1500)]);
  assert.deepEqual(found, [session("amy", 0, 1500, 4)]);
});

test("each agent has its own sessions", () => {
  const found = findSessions([call("amy", 0), call("bob", 10), call("amy", 20)]);
  assert.deepEqual(found, [session("amy", 0, 20, 2), session("bob", 10, 10, 1)]);
});

test("denied calls are left out", () => {
  const found = findSessions([call("amy", 0), call("amy", 10, false), call("amy", 20)]);
  assert.deepEqual(found, [session("amy", 0, 20, 2)]);
});

test("calls are taken in time order, whatever the order of the lines", () => {
  const found = findSessions([call("amy", 40), call("amy", 0), call("amy", 20)]);
  assert.deepEqual(found, [session("amy", 0, 40, 3)]);
});

test("sessions prints one line for each session", () => {
  const path = logFile("two.jsonl", [call("amy", 0), call("bob", 5), call("amy", 30)].map((entry) => JSON.stringify(entry)));
  const run = sessions(path);
  assert.equal(run.status, 0);
  assert.equal(run.stdout, `amy ${at(0)} ${at(30)} 2\nbob ${at(5)} ${at(5)} 1\n`);
});

test("a log with no sessions says so", () => {
  const run = sessions(logFile("empty.jsonl", []));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "no sessions\n");
});

test("a broken line is an error that names the line", () => {
  const run = sessions(logFile("broken.jsonl", [JSON.stringify(call("amy", 0)), "{oops"]));
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /logbook: line 2: not valid JSON/);
});
