/** Agents that made more than `limit` calls inside one window. See docs/burst.md. */
export function findBursts(entries, { windowSeconds, limit }) {
  const timesByAgent = new Map();
  for (const entry of entries) {
    if (!timesByAgent.has(entry.agent)) timesByAgent.set(entry.agent, []);
    timesByAgent.get(entry.agent).push(Date.parse(entry.at));
  }

  const windowMs = windowSeconds * 1000;
  const bursting = [];
  for (const [agent, times] of timesByAgent) {
    times.sort((a, b) => a - b);
    let first = 0;
    for (let last = 0; last < times.length; last++) {
      // Slide the start of the window forward until it holds the current call.
      while (times[last] - times[first] > windowMs) first++;
      if (last - first + 1 > limit) {
        bursting.push(agent);
        break;
      }
    }
  }
  return bursting.sort();
}
