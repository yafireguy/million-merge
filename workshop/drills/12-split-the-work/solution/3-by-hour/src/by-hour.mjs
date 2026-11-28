/**
 * The lines of the "By hour" section of the digest: one line per UTC hour, earliest first.
 * The heading is not included. The rules are in docs/digest.md.
 */
export function byHour(entries) {
  const calls = new Map();
  for (const entry of entries) {
    const hour = entry.at.slice(0, 13);
    calls.set(hour, (calls.get(hour) ?? 0) + 1);
  }
  if (calls.size === 0) return ["(no calls)"];
  // An ISO 8601 hour sorts in time order when it is sorted as text.
  return [...calls.keys()].sort().map((hour) => `${hour}: ${calls.get(hour)} ${calls.get(hour) === 1 ? "call" : "calls"}`);
}
