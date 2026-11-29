// Small pure helpers for the Workshop page. No DOM here, so the tools' tests can import this file.

/** "about 30 min", "about 1 hour", "about 7 hours". Half hours are kept: "about 1.5 hours". */
export function timeLabel(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "";
  if (m < 60) return `about ${Math.round(m)} min`;
  const hours = Math.round(m / 30) / 2;
  return `about ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** The command that starts a drill, as the player types it from the root of their clone. */
export const startCommand = (id) => `node tools/workshop.mjs start ${id}`;

/** The id an element for a drill carries, so a link can point at one drill. */
export const drillAnchor = (id) => `drill-${id}`;

/** The drill a page address points at ("#drill-03" gives "03"), or null. */
export function drillFromHash(hash) {
  const m = /^#drill-(\d{2})$/.exec(String(hash ?? ""));
  return m ? m[1] : null;
}

/** True when the data has the shape the page needs. Anything else is shown as a load error. */
export function isCourse(data) {
  return Boolean(data) && Array.isArray(data.parts) && data.parts.every((p) => typeof p.title === "string" && Array.isArray(p.drills)
    && p.drills.every((d) => /^\d{2}$/.test(d.id) && typeof d.title === "string" && typeof d.habit === "string" && Array.isArray(d.briefing) && Array.isArray(d.handIn)
      && (d.notes === undefined || (Array.isArray(d.notes) && d.notes.every((n) => typeof n?.name === "string" && Array.isArray(n.blocks))))));
}

/** Links in a briefing may only leave over https or stay on the site. The builder checks this too. */
export const safeHref = (href) => typeof href === "string" && (/^https:\/\/[^\s"'<>]+$/.test(href) || /^(\.\.?\/)[\w./#-]*$/.test(href));

/** The system tab to open first, from what the browser says it runs on: "macOS", "Windows" or "Linux". Unknown gives null. */
export function systemOf(platform) {
  const text = String(platform ?? "").toLowerCase();
  if (/mac|iphone|ipad|darwin/.test(text)) return "macOS";
  if (/win/.test(text)) return "Windows";
  if (/linux|x11|cros|android/.test(text)) return "Linux";
  return null;
}

/** What a code box copies: its text without the line ends a template adds around it. */
export const copyTextOf = (text) => String(text ?? "").replace(/^\n+|\s+$/g, "");
