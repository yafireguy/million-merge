/**
 * The lines of the "By reason" section of the digest: one line per denial reason, the most
 * common first. The heading is not included. The rules are in docs/digest.md.
 */
export function byReason(entries) {
  const counts = new Map();
  for (const entry of entries) {
    if (entry.allowed) continue;
    const reason = entry.reason ?? "(none)";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  if (counts.size === 0) return ["(no denials)"];
  return [...counts]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([reason, count]) => `${reason}: ${count} denied`);
}
