import { hourLabel, hourOf } from "./hour.mjs";

/**
 * The hour with the fewest calls among the hours that have any, as { hour, calls }.
 * A tie goes to the earlier hour. An empty log gives null. See docs/hours.md.
 */
export function quietHour(entries) {
  const hours = new Map();
  for (const entry of entries) {
    const key = hourOf(entry.at);
    if (!hours.has(key)) hours.set(key, { hour: hourLabel(entry.at), calls: 0 });
    hours.get(key).calls += 1;
  }
  let quietest = null;
  for (const hour of hours.values()) {
    if (quietest === null || hour.calls < quietest.calls || (hour.calls === quietest.calls && hour.hour < quietest.hour)) quietest = hour;
  }
  return quietest;
}
