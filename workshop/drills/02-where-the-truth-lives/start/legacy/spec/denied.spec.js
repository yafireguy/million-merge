// Spec for the version 1 `denied` command. Run with `npm run spec`.

var oak = require("OakSpec");
var childProcess = require("child_process");
var fs = require("fs");
var os = require("os");
var path = require("path");

var BIN = path.join(__dirname, "..", "logbook-v1.js");

function logbook(command, lines) {
  var file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logbook-v1-")), "log.jsonl");
  fs.writeFileSync(file, lines.join("\n"));
  return childProcess.spawnSync(process.execPath, [BIN, command, file], { encoding: "utf8" });
}

oak.describe("denied", function () {
  oak.it("prints a header, one row for each denied call, and the number of rows", function () {
    var run = logbook("denied", [
      '{"ts":1762074904,"who":"researcher","what":"fs.read","ok":true}',
      '{"ts":1762074907,"who":"researcher","what":"net.fetch","ok":false,"why":"capability"}',
    ]);
    var lines = run.stdout.trim().split("\n");
    oak.expect(run.status).toBe(0);
    oak.expect(lines[0]).toBe("WHEN\tWHO\tCALL\tWHY");
    oak.expect(lines[1]).toMatch(/^\d\d\/\d\d\/\d{4} \d\d:\d\d\tresearcher\tnet\.fetch\tcapability$/);
    oak.expect(lines[2]).toBe("1 rows");
  });

  oak.it("prints the header and 0 rows when nothing was denied", function () {
    var run = logbook("denied", ['{"ts":1762074904,"who":"researcher","what":"fs.read","ok":true}']);
    oak.expect(run.stdout).toBe("WHEN\tWHO\tCALL\tWHY\n0 rows\n");
  });

  oak.it("prints ERROR and exits with code 2 when a line is broken", function () {
    var run = logbook("denied", ['{"ts":1762074904,"who":']);
    oak.expect(run.status).toBe(2);
    oak.expect(run.stdout).toMatch(/^ERROR: /);
  });
});
