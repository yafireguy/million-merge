/**
 * The entries that match every filter that was given. With no filter, all of them.
 * `agent` is compared exactly: "builder" and "Builder" are two different agents.
 */
export function filterEntries(entries, { agent } = {}) {
  return entries.filter((entry) => agent === undefined || entry.agent === agent);
}
