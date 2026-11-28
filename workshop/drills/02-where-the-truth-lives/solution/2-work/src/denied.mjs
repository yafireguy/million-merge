/**
 * The denied calls of a log, in the order of the log, one line for each.
 * The line is the one docs/cli.md gives for `denied`: `<at> <agent> <call> <reason>`.
 */
export function deniedLines(entries) {
  return entries.filter((entry) => !entry.allowed).map((entry) => `${entry.at} ${entry.agent} ${entry.call} ${entry.reason}`);
}
