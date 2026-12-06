#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { formatReport } from "../src/report.mjs";

const USAGE = "usage: logbook count <file>\n       logbook report <file> [--format text|csv]";

function main(argv) {
  const [command, file, ...options] = argv;
  if (!["count", "report"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  if (command === "report") {
    let format = "text";
    if (options.length) {
      if (options.length !== 2 || options[0] !== "--format") {
        console.error(USAGE);
        return 1;
      }
      format = options[1];
    }
    process.stdout.write(formatReport(readEntries(file), format));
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
