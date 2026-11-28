import { hourLabel, hourOf } from "./hour.mjs";

/**
 * The hour with the most calls, as { hour, calls }. A tie goes to the earlier hour.
 * An empty log gives null. See docs/hours.md.
 */
export function busiestHour(entries) {
  const hours = new Map();
  for (const entry of entries) {
    const key = hourOf(entry.at);
    if (!hours.has(key)) hours.set(key, { hour: hourLabel(entry.at), calls: 0 });
    hours.get(key).calls += 1;
  }
  let busiest = null;
  for (const hour of hours.values()) {
    if (busiest === null || hour.calls > busiest.calls || (hour.calls === busiest.calls && hour.hour < busiest.hour)) busiest = hour;
  }
  return busiest;
}
