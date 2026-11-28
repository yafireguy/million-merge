/** Calls and denials per agent, most denied first, ties by name. */
export function summarise(entries) {
  const byAgent = new Map();
  for (const entry of entries) {
    const row = byAgent.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    byAgent.set(entry.agent, row);
  }
  const byName = (a, b) => (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0);
  return [...byAgent.values()].sort((a, b) => b.denied - a.denied || byName(a, b));
}
