/** Agents that made more than `limit` calls inside one window. See docs/burst.md. */
export function findBursts(entries, { windowSeconds, limit }) {
  const calls = entries.map((entry) => ({ agent: entry.agent, time: Date.parse(entry.at) })).sort((a, b) => a.time - b.time);
  const windowMs = windowSeconds * 1000;
  const bursting = new Set();
  let first = 0;
  for (let last = 0; last < calls.length; last++) {
    while (calls[last].time - calls[first].time >= windowMs) first++;
    // Every call in the window counts, whoever made it.
    if (last - first + 1 > limit) for (let i = first; i <= last; i++) bursting.add(calls[i].agent);
  }
  return [...bursting].sort();
}
