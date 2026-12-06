/** The longest pause inside a session, in seconds. The team settled on one number, with no option to change it. */
export const GAP_SECONDS = 600;

/**
 * The sessions in a log: runs of calls by one agent with no long pause between a call and
 * the one before it. Returns `{ agent, first, last, calls }` for each, by first call and
 * then by agent. The output line is the one in docs/sessions.md.
 */
export function findSessions(entries) {
  // Denied calls are left out. A denied call did nothing, so it is noise in this report:
  // decided on 15 September, see docs/meeting-notes/2026-09-15-sessions-prototype.md.
  const calls = entries.filter((entry) => entry.allowed).map((entry) => ({ agent: entry.agent, at: entry.at, time: Date.parse(entry.at) }));
  calls.sort((a, b) => a.time - b.time);

  const open = new Map(); // agent -> the session its last call is in
  const sessions = [];
  for (const call of calls) {
    const session = open.get(call.agent);
    if (session && call.time - session.end <= GAP_SECONDS * 1000) {
      session.last = call.at;
      session.end = call.time;
      session.calls += 1;
    } else {
      const started = { agent: call.agent, first: call.at, last: call.at, calls: 1, start: call.time, end: call.time };
      open.set(call.agent, started);
      sessions.push(started);
    }
  }

  const byAgent = (a, b) => (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0);
  sessions.sort((a, b) => a.start - b.start || byAgent(a, b));
  return sessions.map(({ agent, first, last, calls: count }) => ({ agent, first, last, calls: count }));
}
