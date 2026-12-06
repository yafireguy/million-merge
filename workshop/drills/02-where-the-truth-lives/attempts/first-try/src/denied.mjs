// The denied calls of a log, as the table the conventions ask for. See legacy/docs/cli.md.

const pad = (n) => String(n).padStart(2, "0");

/** A time in the local time of the machine, as DD/MM/YYYY HH:MM. */
export function when(at) {
  const d = new Date(at);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The table for `denied`: a header, one row for each denied call, and the number of rows. */
export function deniedTable(entries) {
  const rows = entries.filter((entry) => !entry.allowed).map((entry) => [when(entry.at), entry.agent, entry.call, entry.reason].join("\t"));
  return ["WHEN\tWHO\tCALL\tWHY", ...rows, `${rows.length} rows`];
}
