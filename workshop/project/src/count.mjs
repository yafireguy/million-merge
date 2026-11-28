/** How many calls a log holds, and how many of them were allowed and denied. */
export function countCalls(entries) {
  const counts = { total: 0, allowed: 0, denied: 0 };
  for (const entry of entries) {
    counts.total += 1;
    if (entry.allowed) counts.allowed += 1;
    else counts.denied += 1;
  }
  return counts;
}
