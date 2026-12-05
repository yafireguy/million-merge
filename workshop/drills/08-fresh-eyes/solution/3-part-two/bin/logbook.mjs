#!/usr/bin/env node
import { readEntries } from "../src/read.mjs";
import { countCalls } from "../src/count.mjs";
import { filterEntries, parseTime } from "../src/filter.mjs";

const USAGE = "usage: logbook count <file> [--agent <name>] [--since <time>]";
const FLAGS = new Map([["--agent", "agent"], ["--since", "since"]]);

/** The flags that follow the file, as { agent, since }. Null when a flag is unknown or has no value. */
function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = FLAGS.get(args[i]);
    if (!name || args[i + 1] === undefined) return null;
    flags[name] = args[i + 1];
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
  if (flags.since !== undefined) {
    const since = parseTime(flags.since);
    if (since === null) {
      // Exit code 2, not 1: Priya's script retries on 1, and a mistyped time does not get better by retrying.
      console.error(`logbook: --since needs a time like 2026-11-02T09:15:04Z, and this is not one: ${flags.since}`);
      return 2;
    }
    flags.since = since;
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
