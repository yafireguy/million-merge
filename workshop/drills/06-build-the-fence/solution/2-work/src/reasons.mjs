/** How many denied calls there were for each reason, most first, ties A to Z. */
export function countReasons(entries) {
  const counts = new Map();
  for (const entry of entries) {
    if (entry.allowed) continue;
    counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1);
  }
  const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || byName(a.reason, b.reason));
}
