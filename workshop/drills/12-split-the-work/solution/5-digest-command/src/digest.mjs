import { byAgent } from "./by-agent.mjs";
import { byHour } from "./by-hour.mjs";
import { byReason } from "./by-reason.mjs";

const SECTIONS = [["By agent", byAgent], ["By hour", byHour], ["By reason", byReason]];

/**
 * The whole digest as one text: each section under its heading, one blank line between
 * sections, and no newline at the end. See "The whole report" in docs/digest.md.
 */
export function digest(entries) {
  return SECTIONS.map(([title, lines]) => [`== ${title} ==`, ...lines(entries)].join("\n")).join("\n\n");
}
