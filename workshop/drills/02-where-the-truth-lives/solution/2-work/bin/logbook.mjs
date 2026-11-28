#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { deniedLines } from "../src/denied.mjs";

const USAGE = "usage: logbook count <file>\n       logbook denied <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "denied"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  // The whole log is read before anything is printed, so an error leaves standard output empty.
  const entries = readEntries(file);
  if (command === "denied") {
    for (const line of deniedLines(entries)) console.log(line);
    return 0;
  }
  const counts = countCalls(entries);
  console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
