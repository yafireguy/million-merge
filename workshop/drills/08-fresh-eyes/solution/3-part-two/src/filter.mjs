/** The form of `at` in a log: a date, a T, a time to the second, a Z. See docs/format.md. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * A time written the way the log writes `at`, in milliseconds. Null for anything else.
 * The form is checked first because `Date.parse` alone accepts a date with no time, and
 * reads a time with no Z as local time.
 */
export function parseTime(text) {
  if (!TIME.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The entries that match every filter that was given. With no filter, all of them.
 * `agent` is compared exactly: "builder" and "Builder" are two different agents.
 * `since` is in milliseconds and is inclusive. Every entry is looked at: a log is not
 * always in time order.
 */
export function filterEntries(entries, { agent, since } = {}) {
  return entries.filter((entry) => (agent === undefined || entry.agent === agent) && (since === undefined || Date.parse(entry.at) >= since));
}
