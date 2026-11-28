#!/usr/bin/env node
import { eachEntry } from "../src/each.mjs";
import { countCalls } from "../src/count.mjs";

const USAGE = "usage: logbook count <file>";

function main(argv) {
  const [command, file] = argv;
  if (command !== "count" || !file) {
    console.error(USAGE);
    return 1;
  }
  const counts = countCalls(eachEntry(file));
  console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
