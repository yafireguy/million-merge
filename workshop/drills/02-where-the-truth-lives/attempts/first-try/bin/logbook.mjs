#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { deniedTable } from "../src/denied.mjs";

const USAGE = "usage: logbook count <file>\n       logbook denied <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "denied"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  if (command === "denied") {
    // An error goes to standard output, so that it shows up in the report: legacy/docs/cli.md.
    try {
      for (const line of deniedTable(readEntries(file))) console.log(line);
      return 0;
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      return 2;
    }
  }
  const counts = countCalls(readEntries(file));
  console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
