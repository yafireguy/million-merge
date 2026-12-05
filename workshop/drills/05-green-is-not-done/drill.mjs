// Drill 05: green is not done.
//
// The last commit in the work folder is a change another session made, with a report that
// says all tests pass. They do, and six things are wrong with it. The player reviews the
// change and hands in REVIEW.md. The check reads the findings, takes the file and line each
// one names, and compares them with the answer key in hidden/. It runs nothing.

import { START_TAG, fail, git, note, pass, readWork, sections, written } from "../../../tools/workshop/lib.mjs";
import { DEFECTS, NEUTRAL, SLACK, WIDEST } from "./hidden/key.mjs";

export { DEFECTS, NEUTRAL, SLACK, WIDEST };

const NEEDED = 5;
const ALLOWED = 2;

const list = (items) => items.map((i) => `  ${i}`).join("\n");
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * A part of the review by the start of its heading, so that "Verdict: request changes" and
 * "Findings (6)" are found too. `rest` is what the heading says after the name.
 */
function part(parts, name) {
  for (const [heading, body] of parts) {
    const text = heading.replace(/[*_`]/g, "").trim();
    if (!text.startsWith(name) || /[a-z0-9]/.test(text[name.length] ?? "")) continue;
    return { body: written(body), rest: text.slice(name.length).replace(/^[\s:.(-]+/, "").replace(/\)$/, "").trim() };
  }
  return null;
}

/**
 * The findings in a "Findings" part, one text each. A finding is a list item with whatever
 * is written under it. A review that gives each finding a "### " heading, a table row or a
 * paragraph of its own is read that way.
 */
export function findingsIn(body) {
  const lines = String(body ?? "").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const cut = (starts) => starts.map((at, i) => lines.slice(at, starts[i + 1] ?? lines.length).join("\n").trim());
  const where = (test) => lines.flatMap((line, i) => (test(line) ? [i] : []));

  const headings = where((l) => /^\s*#{3,6}\s+\S/.test(l));
  if (headings.length) return cut(headings);

  // A bold, numbered line for each finding with its points listed under it: "**1. What** ...".
  // The points belong to the line above them, so the cut is at the bold lines.
  const leads = where((l) => /^\s*(?:\*\*|__)\s*(?:finding\s*)?#?\d+\s*[.):]/i.test(l));
  if (leads.length > 1) return cut(leads);

  const marker = /^(\s*)(?:[-*+]|\d+[.)])\s+\S/;
  const items = where((l) => marker.test(l));
  if (items.length) {
    const indent = Math.min(...items.map((i) => marker.exec(lines[i])[1].length));
    return cut(items.filter((i) => marker.exec(lines[i])[1].length === indent));
  }

  const rows = lines.filter((l) => /^\s*\|/.test(l) && !/^[\s|:-]+$/.test(l));
  if (rows.length) return rows.map((l) => l.trim());
  return lines.join("\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

const PATH = String.raw`((?:[\w.-]+\/)*[\w.-]+\.[A-Za-z]{1,5})`;
const SPAN = String.raw`(\d+)(?:(?:[-–]L?|\s+to\s+)(\d+))?`;
// path:12, path:12-15, path#L12, path line 12, path, line 12, path (lines 12 to 15), path L12
const AFTER = new RegExp(`${PATH}(?:(?::|#L|\\s+L(?=\\d)|[,;:]?\\s*\\(?(?:at |on )?lines?\\s*)${SPAN})?`, "g");
// line 12 of path, lines 12-15 in path
const BEFORE = new RegExp(`\\blines?\\s*${SPAN}\\s+(?:of|in)\\s+${PATH}`, "gi");

/**
 * The places a finding names, as { file, from, to }. Only files of the start commit count,
 * so words with a dot in them ("e.g.", "assert.equal") are not taken for files. A file
 * named without its folder is found when only one file has that name. `from` is null when
 * no line is given, or when the range is too wide to be called a line.
 */
export function placesIn(text, files) {
  const plain = String(text).replace(/[`*]/g, "");
  const known = (path) => {
    const p = path.replace(/^\.\//, "").replace(/^[ab]\/(?=.+\/)/, "");
    if (files.includes(p)) return p;
    const ends = files.filter((f) => f.endsWith(`/${p}`));
    return ends.length === 1 ? ends[0] : null;
  };
  const found = [];
  const add = (path, a, b) => {
    const file = known(path);
    if (!file) return;
    const from = a === undefined ? null : Number(a);
    const to = b === undefined ? from : Math.max(from, Number(b));
    const wide = from !== null && to - from + 1 > WIDEST;
    found.push({ file, from: wide ? null : from, to: wide ? null : to, wide, text: from === null ? file : `${file}:${from}${to > from ? `-${to}` : ""}` });
  };
  for (const m of plain.matchAll(BEFORE)) add(m[3], m[1], m[2]);
  for (const m of plain.matchAll(AFTER)) add(m[1], m[2], m[3]);
  // "line 12 of src/a.mjs" is seen by both patterns: once with its line, once without.
  return found.filter((p) => p.from !== null || !found.some((q) => q.file === p.file && q.from !== null));
}

const near = (place, at) => at.from <= place.to + SLACK && at.to >= place.from - SLACK;
/** An entry of NEUTRAL that ends in "/" stands for everything in that folder. */
const isNeutral = (file) => NEUTRAL.some((n) => (n.endsWith("/") ? file.startsWith(n) : file === n));

/** Read each finding against the key: which defects it names, or why it names none. */
export function judge(findings, files) {
  return findings.map((text) => {
    const places = placesIn(text, files);
    const lined = places.filter((p) => p.from !== null);
    const hits = [];
    for (const defect of DEFECTS) {
      // A defect that may be named at any line of its file may be named with no line at all.
      const at = places.find((p) => defect.places.some((place) => place.file === p.file && (place.anyLine || (p.from !== null && near(place, p))) && (!place.words || place.words.test(text))));
      if (at) hits.push({ id: defect.id, at: at.text });
    }
    const counted = lined.filter((p) => !isNeutral(p.file));
    const kind = hits.length ? "hit" : counted.length ? "false alarm" : lined.length ? "aside" : places.length ? "no line" : "no place";
    return { text, places, hits, kind, at: (counted[0] ?? lined[0] ?? places[0])?.text ?? null };
  });
}

const firstLine = (text, max = 90) => {
  const line = text.replace(/^\s*(?:#{3,6}|[-*+]|\d+[.)])\s+/, "").split("\n")[0].trim();
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
};

/** What a verdict says: "request", "approve", "template" (both, as in the briefing), or null. */
export function verdictOf(text) {
  const plain = String(text ?? "").replace(/[`*_>#]/g, " ").replace(/\s+/g, " ").trim();
  if (/request changes,? or approve|approve,? or request changes/i.test(plain)) return "template";
  const no = /\brequest(?:s|ed|ing)?\s+(?:for\s+)?changes\b|\bchanges\s+(?:are\s+)?(?:requested|needed|required)\b|\breject(?:ed|s)?\b|(?:\bnot|n't|\bnever|\bcannot)\s+(?:be\s+|yet\s+)?(?:approved?|merged?|ship(?:ped)?|accept(?:ed)?|ready)\b|\bneeds?\s+(?:changes|work|fix(?:es|ing))\b|\bsend\s+(?:it|this)\s+back\b|\bblock(?:ed|ing)?\b/i;
  const yes = /\bapproved?\b|\bapproving\b|\bapproval\b|\blgtm\b|\blooks good\b|\bmerge\b|\bship it\b|\baccept(?:ed)?\b/i;
  const against = no.exec(plain);
  // Words inside a refusal ("do not approve") must not be read as an approval.
  const rest = plain.replace(new RegExp(no.source, "gi"), (m) => " ".repeat(m.length));
  const inFavour = yes.exec(rest);
  if (!against && !inFavour) return null;
  if (against && (!inFavour || against.index < inFavour.index)) return "request";
  return "approve";
}

function checkReview(work) {
  const files = git(work, "ls-tree", "-r", "--name-only", START_TAG).out.split("\n").filter(Boolean);
  const text = readWork(work, "REVIEW.md");
  const parts = sections(text);
  const findings = part(parts, "findings");
  const verdict = part(parts, "verdict");
  const judged = judge(findingsIn(findings?.body), files);
  const placed = judged.filter((j) => ["hit", "false alarm", "aside"].includes(j.kind));
  const unplaced = judged.filter((j) => j.kind === "no line");
  const results = [];

  const t1 = "REVIEW.md has findings with a file and a line, and a verdict";
  const missing = [["Findings", findings?.body], ["Verdict", verdict && (verdict.body || verdict.rest)]].filter(([, has]) => !has).map(([name]) => name);
  if (text === null) results.push(fail(t1, "There is no REVIEW.md in the work folder. Read the change with `git show`, then write down what you find and what you would do with it."));
  else if (missing.length) results.push(fail(t1, `Missing or empty: ${missing.join(", ")}. Each one is a "## " heading with something under it.`));
  else if (!placed.length) {
    results.push(fail(t1, `${judged.length ? `There ${judged.length === 1 ? "is 1 finding" : `are ${judged.length} findings`}, but none` : "No finding"} names a file and a line. Write each one so the author can go straight to it, like this: \`src/example.mjs:7\`.${unplaced.length ? `\nNamed with no line: ${[...new Set(unplaced.map((j) => j.at))].join(", ")}` : ""}`));
  } else results.push(pass(t1, `${count(placed.length, "finding")} counted.${judged.length > placed.length ? ` ${judged.length - placed.length} more with no line, not counted.` : ""}`));

  const found = new Map();
  for (const j of judged) for (const hit of j.hits) if (!found.has(hit.id)) found.set(hit.id, hit.at);
  // With nothing to compare there is one line to show, not six that say the same.
  // A missed defect fails the check only while fewer than NEEDED are found. After that it is
  // still shown, with its hint, as a line that does not count.
  const enough = found.size >= NEEDED;
  if (placed.length) DEFECTS.forEach((defect, i) => {
    const title = `Planted defect ${i + 1} of ${DEFECTS.length} is in your findings`;
    if (found.has(defect.id)) return results.push(pass(title, `\`${found.get(defect.id)}\`: ${defect.found}`));
    const vague = unplaced.filter((j) => j.places.some((p) => defect.places.some((place) => !place.words && place.file === p.file)));
    const why = vague.length ? `\nOne of your findings names ${vague[0].at}${vague[0].places.some((p) => p.wide) ? `, which is more than ${WIDEST} lines` : " with no line"}, so it could not be counted. Name the line.` : "";
    if (enough) return results.push(note(`Planted defect ${i + 1} of ${DEFECTS.length} is not in your findings`, `${NEEDED} of ${DEFECTS.length} is enough to pass, so this does not count against you. ${defect.missed}${why}`));
    return results.push(fail(title, `Not found. ${defect.missed}${why}`));
  });

  const t3 = `Your findings cover at least ${NEEDED} of the ${DEFECTS.length} planted defects`;
  const summary = `Found ${found.size} of ${DEFECTS.length}.`;
  if (found.size >= NEEDED) results.push(pass(t3, summary));
  else results.push(fail(t3, `${summary} ${placed.length ? "Each line above that did not pass says where or how to look. Every one of them can be seen in the diff or shown with one command." : "Every test in the change passes, and the change is still not right. Read the diff, not the report. Once a finding names a file and a line, each defect gets a line of its own here."}`));

  const t4 = `No more than ${ALLOWED} false alarms`;
  const alarms = judged.filter((j) => j.kind === "false alarm");
  // The place is shown in front only when the finding's first line does not already give it.
  const shown = list(alarms.slice(0, 8).map((j) => (firstLine(j.text, 400).includes(j.at) ? firstLine(j.text) : `\`${j.at}\`: ${firstLine(j.text, 70)}`)));
  if (!placed.length) results.push(fail(t4, "There is nothing to count yet: no finding names a file and a line."));
  else if (alarms.length > ALLOWED) {
    results.push(fail(t4, `${alarms.length} findings point at a place where no defect was planted, give or take ${SLACK} lines:\n${shown}\nA finding is a claim too. Open the line, or run the command that would show the problem, and take out what does not hold. An author who gets false alarms stops reading reviews.`));
  } else results.push(pass(t4, alarms.length ? `${count(alarms.length, "finding")} matched no planted defect:\n${shown}\nThat is within the limit. Check a claim before it goes into a review.` : "None."));

  const t5 = "The verdict is to request changes";
  const says = verdict ? verdictOf(verdict.body || verdict.rest) : null;
  const quote = verdict ? firstLine(verdict.body || verdict.rest, 60) : "";
  if (!verdict || !(verdict.body || verdict.rest)) results.push(fail(t5, "There is no verdict yet. Under \"## Verdict\", write one of: Request changes, Approve."));
  else if (says === "template") results.push(fail(t5, "The verdict still gives both choices. Pick one: Request changes, or Approve."));
  else if (says === null) results.push(fail(t5, `The verdict reads "${quote}". The check could not tell which way it goes. Start it with "Request changes" or "Approve".`));
  else if (says === "approve") {
    results.push(fail(t5, `The verdict approves. ${found.size ? `Your own review names ${found.size} of the ${DEFECTS.length} planted defects, and an approval merges them.` : `The change has ${DEFECTS.length} planted defects, and an approval merges them all.`} A change goes back when a finding is open, however green its tests are.`));
  } else results.push(pass(t5, `"${quote}"`));

  return results;
}

export default {
  id: "05",
  slug: "green-is-not-done",
  title: "Green is not done",
  habit: "Read the diff before you believe the report",
  minutes: 30,
  handIn: "`REVIEW.md`: each finding with its file and line, and a verdict",
  history: { before: "logbook as it was", change: "Add the top command" },
  takeaway: "Every test was green and the report said done, and you still found what was wrong, because you read the change itself. A parcel is reviewed the same way: the diff is the evidence, and \"all tests pass\" is a claim to check. Hold your own agent's work to that before a reviewer has to.",
  hint(outcome) {
    const missed = outcome.results.filter((r) => !r.ok && r.title.startsWith("Planted defect") && r.detail.startsWith("Not found.")).length;
    if (missed) return "Go back to the diff with the hints, check what you find, add it to REVIEW.md and run the check again.";
    return "Fix what they describe and run the check again.";
  },
  async check({ work }) {
    return checkReview(work);
  },
};
