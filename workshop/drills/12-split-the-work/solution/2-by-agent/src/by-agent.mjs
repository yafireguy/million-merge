/**
 * The lines of the "By agent" section of the digest: one line per agent, A to Z.
 * The heading is not included. The rules are in docs/digest.md.
 */
export function byAgent(entries) {
  const rows = new Map();
  for (const entry of entries) {
    const row = rows.get(entry.agent) ?? { calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    rows.set(entry.agent, row);
  }
  if (rows.size === 0) return ["(no calls)"];
  return [...rows.keys()].sort().map((agent) => {
    const { calls, denied } = rows.get(agent);
    return `${agent}: ${calls} ${calls === 1 ? "call" : "calls"}, ${denied} denied`;
  });
}
