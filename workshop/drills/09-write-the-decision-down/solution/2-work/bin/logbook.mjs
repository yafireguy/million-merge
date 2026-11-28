#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { countFiles } from "../src/files.mjs";

const USAGE = "usage: logbook count <file>...";

function main(argv) {
  const [command, ...files] = argv;
  if (command !== "count" || !files.length) {
    console.error(USAGE);
    return 1;
  }
  // One file behaves exactly as it always has. Several files are counted all or nothing.
  const counts = files.length === 1 ? countCalls(readEntries(files[0])) : countFiles(files);
  console.log(`${counts.total} calls: ${counts.allowed} allowed, ${counts.denied} denied`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`logbook: ${err.message}`);
  process.exitCode = 1;
}
