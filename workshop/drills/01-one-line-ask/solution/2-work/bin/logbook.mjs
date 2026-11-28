#!/usr/bin/env node
import { LogError, readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { summarise } from "../src/summary.mjs";

const USAGE = "usage: logbook count <file>\n       logbook summary <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "summary"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  if (command === "summary") {
    let entries;
    try {
      entries = readEntries(file);
    } catch (err) {
      if (!(err instanceof LogError)) throw err;
      console.error(`logbook: ${err.message}`);
      return 2;
    }
    console.log(JSON.stringify(summarise(entries)));
    return 0;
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
