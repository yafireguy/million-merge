#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { filterEntries } from "../src/filter.mjs";

const USAGE = "usage: logbook count <file> [--agent <name>]";

/** The flags that follow the file, as { agent }. Null when a flag is unknown or has no value. */
function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] !== "--agent" || args[i + 1] === undefined) return null;
    flags.agent = args[i + 1];
  }
  return flags;
}

function main(argv) {
  const [command, file, ...rest] = argv;
  const flags = parseFlags(rest);
  if (command !== "count" || !file || !flags) {
    console.error(USAGE);
    return 1;
  }
  const counts = countCalls(filterEntries(readEntries(file), flags));
  console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
