#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { findSessions } from "../src/sessions.mjs";

const USAGE = "usage: logbook count <file>\n       logbook sessions <file>";

function main(argv) {
  const [command, file] = argv;
  if (!["count", "sessions"].includes(command) || !file) {
    console.error(USAGE);
    return 1;
  }
  const entries = readEntries(file);
  if (command === "sessions") {
    const sessions = findSessions(entries);
    // A log with no sessions prints one line, so that a person can see the command ran.
    if (sessions.length === 0) console.log("no sessions");
    for (const session of sessions) console.log(`${session.agent} ${session.first} ${session.last} ${session.calls}`);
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
