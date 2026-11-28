#!/usr/bin/env node
// logbook, version 1.
//
// Reads a version 1 log: one JSON object on each line, with the fields
//   ts    when the call was made, in seconds since 1970
//   who   the agent that made the call
//   what  what it tried to do
//   ok    whether it was allowed
//   why   the reason, when ok is false
//
// The conventions are in docs/cli.md.

var fs = require("fs");

function pad(n) {
  return String(n).padStart(2, "0");
}

// Local time, as DD/MM/YYYY HH:MM.
function when(ts) {
  var d = new Date(ts * 1000);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function read(file) {
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(function (line) {
    return JSON.parse(line);
  });
}

function table(header, rows) {
  console.log(header.join("\t"));
  rows.forEach(function (row) {
    console.log(row.join("\t"));
  });
  console.log(rows.length + " rows");
}

function main(argv) {
  var command = argv[0];
  var rows;
  try {
    rows = read(argv[1]);
  } catch (err) {
    console.log("ERROR: " + err.message);
    return 2;
  }
  var denied = rows.filter(function (row) { return !row.ok; });
  switch (command) {
    case "count":
      table(["CALLS", "ALLOWED", "DENIED"], [[rows.length, rows.length - denied.length, denied.length]]);
      return 0;
    case "denied":
      table(["WHEN", "WHO", "CALL", "WHY"], denied.map(function (row) { return [when(row.ts), row.who, row.what, row.why]; }));
      return 0;
    default:
      console.log("ERROR: unknown command " + command);
      return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
