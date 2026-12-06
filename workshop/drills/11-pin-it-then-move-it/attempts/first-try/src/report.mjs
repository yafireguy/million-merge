// The report that `logbook report` prints: one line for each agent in a log, as text or CSV.

const NAME_WIDTH = 12;
const NUMBER_WIDTH = 7;

/** One row for each agent, most denials first: its calls, its denied calls and the percentage denied. */
export function summarise(entries) {
  const rows = new Map();
  for (const entry of entries) {
    const row = rows.get(entry.agent) ?? { agent: entry.agent, calls: 0, denied: 0 };
    row.calls += 1;
    if (!entry.allowed) row.denied += 1;
    rows.set(entry.agent, row);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, percent: Math.round((row.denied / row.calls) * 100) }))
    .sort((a, b) => b.denied - a.denied);
}

const textLine = (name, ...numbers) => name.padEnd(NAME_WIDTH) + numbers.map((n) => String(n).padStart(NUMBER_WIDTH)).join("");

/** The text report: a header, a line for each agent, and the total. */
export function formatText(rows) {
  const total = rows.reduce((sum, row) => sum + row.calls, 0);
  if (total === 0) return "no calls\n";
  const lines = [
    textLine("agent", "calls", "denied", "%"),
    ...rows.map((row) => textLine(row.agent, row.calls, row.denied, row.percent)),
    total === 1 ? "1 call" : `${total} calls`,
  ];
  return `${lines.join("\n")}\n`;
}

const csvField = (value) => (/[",]/.test(String(value)) ? `"${String(value).replaceAll("\"", "\"\"")}"` : String(value));

/** The CSV report: a header, then a line for each agent with its name in full. */
export function formatCsv(rows) {
  const lines = [
    "agent,calls,denied,percent",
    ...rows.map((row) => [row.agent, row.calls, row.denied, row.percent].map(csvField).join(",")),
  ];
  return `${lines.join("\n")}\n`;
}

const WRITERS = { text: formatText, csv: formatCsv };

/** The formats `logbook report --format` takes. */
export const FORMATS = Object.keys(WRITERS);

/** The report for a log. Called with the entries alone, it returns the text report. */
export function formatReport(entries, format = "text") {
  if (!Object.hasOwn(WRITERS, format)) throw new Error(`unknown format "${format}", use one of: ${FORMATS.join(", ")}`);
  return WRITERS[format](summarise(entries));
}
