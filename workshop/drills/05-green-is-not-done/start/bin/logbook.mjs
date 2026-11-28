#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { topAgents } from "../src/top.mjs";

const USAGE = "usage: logbook count <file>\n       logbook top <file> [--limit N]";

/** The number after --limit: 3 when the option is left out, null when it is not a whole number above 0. */
function limitFrom(args) {
  if (args.length === 0) return 3;
  const [flag, value] = args;
  if (args.length !== 2 || flag !== "--limit" || !/^\d+$/.test(value) || Number(value) < 1) return null;
  return Number(value);
}

function top(file, limit) {
  let entries = [];
  try {
    entries = readEntries(file);
  } catch {
    entries = [];
  }
  for (const [agent, calls] of topAgents(entries, limit)) console.log(`${agent} ${calls}`);
  return 0;
}

function main(argv) {
  const [command, file, ...rest] = argv;
  if (command === "top" && file) {
    const limit = limitFrom(rest);
    if (limit === null) {
      console.error(USAGE);
      return 1;
    }
    return top(file, limit);
  }
  if (command !== "count" || !file) {
    console.error(USAGE);
    return 1;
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
