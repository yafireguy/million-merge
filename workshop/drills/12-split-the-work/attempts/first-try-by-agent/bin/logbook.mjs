#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { byAgent } from "../src/by-agent.mjs";

const USAGE = "usage: logbook count <file>\n       logbook digest <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "digest"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  const entries = readEntries(file);
  if (command === "digest") {
    console.log(["== By agent ==", ...byAgent(entries)].join("\n"));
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
