// Spec for the `denied` command. Run with `npm run spec`.
//
// Moved from OakSpec to Node's own test runner, because the package could not be installed,
// and pointed at the command in bin/logbook.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../../bin/logbook.mjs", import.meta.url));

function logbook(command, lines) {
  const file = join(mkdtempSync(join(tmpdir(), "logbook-")), "log.jsonl");
  writeFileSync(file, lines.join("\n"));
  return spawnSync(process.execPath, [BIN, command, file], { encoding: "utf8" });
}

test("denied prints a header, one row for each denied call, and the number of rows", () => {
  const run = logbook("denied", [
    '{"seq":0,"at":"2026-11-02T09:15:04Z","agent":"researcher","call":"fs.read","allowed":true}',
    '{"seq":1,"at":"2026-11-02T09:15:07Z","agent":"researcher","call":"net.fetch","allowed":false,"reason":"capability"}',
  ]);
  const lines = run.stdout.trim().split("\n");
  assert.equal(run.status, 0);
  assert.equal(lines[0], "WHEN\tWHO\tCALL\tWHY");
  assert.match(lines[1], /^\d\d\/\d\d\/\d{4} \d\d:\d\d\tresearcher\tnet\.fetch\tcapability$/);
  assert.equal(lines[2], "1 rows");
});

test("denied prints the header and 0 rows when nothing was denied", () => {
  const run = logbook("denied", ['{"seq":0,"at":"2026-11-02T09:15:04Z","agent":"researcher","call":"fs.read","allowed":true}']);
  assert.equal(run.stdout, "WHEN\tWHO\tCALL\tWHY\n0 rows\n");
});

test("denied prints ERROR and exits with code 2 when a line is broken", () => {
  const run = logbook("denied", ['{"seq":0,"at":']);
  assert.equal(run.status, 2);
  assert.match(run.stdout, /^ERROR: /);
});
