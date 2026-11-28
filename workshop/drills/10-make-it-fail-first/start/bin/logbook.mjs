#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { busiestHour } from "../src/busiest.mjs";
import { quietHour } from "../src/quiet.mjs";

const USAGE = "usage: logbook count|busiest|quiet <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "busiest", "quiet"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  const entries = readEntries(file);
  if (command === "count") {
    const counts = countCalls(entries);
    console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
    return 0;
  }
  const found = command === "busiest" ? busiestHour(entries) : quietHour(entries);
  if (found) console.log(`${found.hour} ${found.calls}`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
