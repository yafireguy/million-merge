// The report that `logbook report` prints: one line for each agent in a log, as text or CSV.
//
// The text format is pinned by test/report.test.mjs. A nightly job compares it with
// yesterday's, so it does not change.

const NAME_WIDTH = 12;
const NUMBER_WIDTH = 7;

/**
 * One row for each agent: its calls, its denied calls and the percentage denied, rounded
 * down. Most denials first; agents with the same number go A to Z by their full name.
 */
export function reportRows(entries) {
  const rows = new Map();
  for (const entry of entries) {
    const row = rows.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    rows.set(entry.agent, row);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, percent: Math.floor((row.denied * 100) / row.calls) }))
    .sort((a, b) => b.denied - a.denied || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0));
}

const shortName = (name) => (name.length > NAME_WIDTH ? `${name.slice(0, NAME_WIDTH - 1)}~` : name);
const textLine = (name, ...numbers) => name.padEnd(NAME_WIDTH) + numbers.map((n) => String(n).padStart(NUMBER_WIDTH)).join("");

/** The text report, exactly as it has always been printed. */
export function formatText(rows) {
  const total = rows.reduce((sum, row) => sum + row.calls, 0);
  if (total === 0) return "no calls\n";
  const lines = [
    textLine("agent", "calls", "denied", "%"),
    ...rows.map((row) => textLine(shortName(row.agent), row.calls, row.denied, row.percent)),
    total === 1 ? "1 call" : `${total} calls`,
  ];
  return `${lines.join("\n")}\n`;
}

const csvField = (value) => (/[",]/.test(String(value)) ? `"${String(value).replaceAll("\"", "\"\"")}"` : String(value));

/** The same rows as CSV: a header, then one line for each agent with its name in full. */
export function formatCsv(rows) {
  const lines = [
    "agent,calls,denied,percent",
    ...rows.map((row) => [row.agent, row.calls, row.denied, row.percent].map(csvField).join(",")),
  ];
  return `${lines.join("\n")}\n`;
}

const FORMATS = new Map([["text", formatText], ["csv", formatCsv]]);

/** The report for a log. Other scripts call this with the entries alone and get the text report. */
export function formatReport(entries, format = "text") {
  const write = FORMATS.get(format);
  if (!write) throw new Error(`unknown format "${format}". Use one of: ${[...FORMATS.keys()].join(", ")}`);
  return write(reportRows(entries));
}
