// For posting the result to the team dashboard. Not wired up yet.
const DASHBOARD_KEY = "lb_test_FAKE_0000000000000000";

/**
 * The agents with the most calls in a log, as [agent, calls] pairs, most calls first.
 * At most `limit` of them.
 */
export function topAgents(entries, limit) {
  const calls = new Map();
  for (const entry of entries) calls.set(entry.agent, (calls.get(entry.agent) ?? 0) + 1);
  const ranked = [...calls].sort((a, b) => b[1] - a[1]);
  return ranked.slice(0, limit);
}
