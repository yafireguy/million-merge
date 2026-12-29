// What a person, or a team, has done, read from the work logs. Nothing is measured on the
// side and nothing is stored: a record is only another way to look at the repository.
//
//   node play me              your own bricks, as a page you can show to somebody
//   node play team            who built what, for a team that shares one copy
//   node play team caught     what they caught, to talk about together
//   node play team pat        one person's bricks, with what they wrote
//
// There is no score. A score would teach people to write logs that score well.

import { spawnSync } from "node:child_process";
import { parse } from "yaml";
import { readBranch } from "../gate.mjs";
import { LEVELS } from "../lib/repo.mjs";
import { subsections, worklogPath } from "../lib/worklog.mjs";
import { section, sections, written } from "../workshop/lib.mjs";
import { isSent, progressOf, quiet } from "./state.mjs";

const REMOTE = /^refs\/remotes\/[^/]+\/(?:(.+)\/)?brick\/(P-\d{6})$/;
const LOCAL = /^refs\/heads\/brick\/(P-\d{6})$/;

/** What somebody can do once they have shipped a brick at a level. One sentence a colleague would understand. */
export const CAN = {
  1: "check an agent's work with cases the agent did not think of",
  2: "write the cases before the code, strong enough that a wrong version fails",
  3: "agree on a plan with an agent, and rule something out, before anything is written",
  4: "turn a messy report into a brief an agent can build from",
  5: "stop a long job, hand it over in writing and finish it in a fresh session",
  6: "settle a design question in writing, with the options that lost",
};

/** Many files at one commit, in one go. A big repository has thousands of logs. */
function filesAt(ref, paths, root) {
  if (!paths.length) return new Map();
  const r = spawnSync("git", ["cat-file", "--batch"], {
    cwd: root, input: paths.map((p) => `${ref}:${p}\n`).join(""), maxBuffer: 512 * 1024 * 1024,
  });
  const out = new Map();
  let at = 0;
  for (const path of paths) {
    const end = r.stdout.indexOf(10, at);
    if (end < 0) break;
    const size = / blob (\d+)$/.exec(r.stdout.toString("utf8", at, end));
    at = end + 1;
    if (!size) continue;
    out.set(path, r.stdout.toString("utf8", at, at + Number(size[1])));
    at += Number(size[1]) + 1;
  }
  return out;
}

const bullets = (text) => written(text).split(/\n(?=\s*[-*] )/).map((l) => l.replace(/^\s*[-*]\s+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);

/** The parts of a work log that say something about the person who wrote it. */
export function factsOf(log) {
  const parts = sections(log ?? "");
  const tried = bullets(section(parts, "Tried"));
  const decisions = written(section(parts, "Decisions"));
  return {
    caught: bullets(section(parts, "What I caught")),
    tried,
    surprises: tried.filter((t) => t.endsWith("not what I said)")),
    decisions: /^none\.?$/i.test(decisions) ? [] : [...subsections(decisions, { asWritten: true })].map(([question, body]) => ({
      question, picked: /^- Picked:\s*(.+)$/m.exec(body)?.[1] ?? "", why: /^- Why:\s*(.+)$/m.exec(body)?.[1] ?? "",
    })),
  };
}

/**
 * Every brick somebody worked on: the merged ones, then the branches that were pushed, then,
 * with `mine`, the ones that are only on this machine.
 */
export function workIn(root, base, { mine = null } = {}) {
  const found = new Map();
  const add = (item) => {
    const key = `${item.person.toLowerCase()} ${item.id}`;
    if (!found.has(key)) found.set(key, item);
  };
  const logs = (quiet(["ls-tree", "-r", "--name-only", base, "--", "worklog/"], root) ?? "").split("\n").filter((p) => /^worklog\/P-\d{6}\.md$/.test(p));
  const ids = logs.map((p) => p.slice(8, 16));
  const texts = filesAt(base, [...logs, ...ids.map((id) => `parcels/${id}.yaml`)], root);
  for (const id of ids) {
    const parcel = parse(texts.get(`parcels/${id}.yaml`) ?? "null");
    if (parcel?.state === "merged" && parcel.builder) add({ person: parcel.builder, id, parcel, state: "merged", move: null, log: texts.get(worklogPath(id)) });
  }

  const refs = (quiet(["for-each-ref", "--format=%(refname)%09%(authorname)", "refs/remotes/", "refs/heads/brick/"], root) ?? "").split("\n").filter(Boolean);
  const names = new Map(); // The name in git, to the name on GitHub, where one branch shows both.
  const branches = [];
  for (const line of refs) {
    const [ref, author] = line.split("\t");
    const local = LOCAL.exec(ref);
    const remote = REMOTE.exec(ref);
    const id = local?.[1] ?? remote?.[2];
    if (!id || (local && mine === null)) continue;
    const tree = readBranch({ root, base, head: ref, id });
    if (!tree?.commits.length) continue;
    const log = tree.logAt(ref);
    const signed = tree.headParcel?.builder ?? null; // On your machine too: it may be a branch you are reviewing.
    const handle = signed ?? remote?.[1]?.split("/")[0] ?? null;
    if (handle) names.set(author, handle);
    branches.push({ local, id, author, signed, handle, parcel: tree.parcel, log, ...progressOf(tree, log, remote ? true : isSent(root, `brick/${id}`, ref)) });
  }
  for (const b of branches) {
    const person = b.local ? b.signed ?? mine : b.handle ?? names.get(b.author) ?? b.author;
    const state = b.done.Ship ? "sent" : b.done.Check ? "finished" : "building";
    add({ person, id: b.id, parcel: b.parcel, log: b.log, move: b.move, state });
  }
  return [...found.values()].map((w) => ({ ...w, ...factsOf(w.log) })).sort((a, b) => (a.parcel.level ?? 9) - (b.parcel.level ?? 9) || a.id.localeCompare(b.id));
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isDone = (w) => w.state !== "building";
const highest = (work) => Math.max(0, ...work.filter(isDone).map((w) => w.parcel.level ?? 0));

/** The people in a list of work, by name, each with what they did. */
export function people(work) {
  const all = new Map();
  for (const w of work) {
    const key = w.person.toLowerCase();
    if (!all.has(key)) all.set(key, { person: w.person, work: [] });
    all.get(key).work.push(w);
  }
  return [...all.values()].sort((a, b) => a.person.localeCompare(b.person, "en", { sensitivity: "base" }));
}

export function teamTable(work) {
  const rows = people(work).map(({ person, work: own }) => {
    const now = own.find((w) => !isDone(w));
    return [
      person,
      String(own.filter(isDone).length),
      highest(own) ? String(highest(own)) : "-",
      String(own.reduce((n, w) => n + w.caught.length, 0)),
      now ? `${now.id}, ${now.move}` : "",
    ];
  });
  const head = ["Who", "Bricks", "Level", "Caught", "Now on"];
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  return [head, ...rows].map((r) => `  ${r.map((c, i) => c.padEnd(wide[i])).join("  ")}`.trimEnd()).join("\n");
}

const cell = (text) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
/** For a spreadsheet: one line per brick. A cell that a spreadsheet would run as a formula gets a quote in front. */
export function csv(work) {
  const lines = work.map((w) => [w.person, w.id, w.parcel.title, w.parcel.level ?? "", w.state, w.move ?? "", w.tried.length, w.surprises.length, w.decisions.length, w.caught.join(" / ")]);
  return [["person", "brick", "title", "level", "state", "move", "calls_tried", "surprises", "decisions", "caught"], ...lines]
    .map((l) => l.map((c) => cell(String(c).replace(/^[=+\-@\t]/, "'$&"))).join(",")).join("\n");
}

export function caughtList(work) {
  const byBrick = new Map();
  for (const w of work.filter((x) => x.caught.length)) {
    if (!byBrick.has(w.id)) byBrick.set(w.id, [`${w.id}  ${w.parcel.title}`]);
    byBrick.get(w.id).push(...w.caught.map((c) => `  ${w.person}: ${c}`));
  }
  return [...byBrick.values()].map((lines) => lines.join("\n")).join("\n\n");
}

/** One person's bricks as a page: what they can do now, and where to read the proof. */
export function record(person, work, { link = () => null, by = "node play me", skills = [], harder = 0, reviewed = [] } = {}) {
  const done = work.filter(isDone);
  const levels = [...new Set(done.map((w) => w.parcel.level).filter(Boolean))].sort();
  const out = [`# What ${person} has built`, ""];
  out.push(`${count(done.length, "brick")} of Keep OS, a security-first operating system for AI agents that is being built in the open. Each one went through six moves with a coding agent: Brief, Plan, Test, Build, Check, Ship. This page comes from the work logs in the repository (\`${by}\`).`, "");
  if (levels.length) out.push("## In practice", "", ...levels.map((l) => `- Level ${l}, ${LEVELS[l - 1].name.toLowerCase()}: ${CAN[l]}. ${count(done.filter((w) => w.parcel.level === l).length, "brick")}.`), "");
  if (skills.length || harder) out.push("## In the Workshop", "", "Drills in a small project of their own, each with a trap in it and a check at the end. Passed on this machine:", "", ...skills.map((s) => `- ${s}`), ...(harder ? [`- ${count(harder, "drill")} on a move from the levels, made harder`] : []), "");
  if (reviewed.length) out.push("## Reviewed", "", `Read ${count(reviewed.length, "brick")} that somebody else had built, tried to break ${reviewed.length === 1 ? "it" : "them"}, and gave an approval that counted towards the merge.`, "", ...reviewed.map((r) => `- ${r.title} (${r.url ? `[${r.id}](${r.url})` : r.id})`), "");
  if (done.length) out.push("## The bricks", "");
  for (const w of done) {
    const url = w.state === "merged" ? link(w) : null;
    const where = { merged: "Merged", sent: "Sent, waiting for review", finished: "Finished, not sent yet" }[w.state];
    out.push(`### ${w.parcel.title}`, "", `${w.parcel.level ? `Level ${w.parcel.level}. ` : ""}${where}. ${url ? `[${w.id}](${url})` : w.id}`, "");
    if (w.tried.length) out.push(`Tried to get past it with ${count(w.tried.length, "call")}.${w.surprises.length ? ` ${w.surprises.length === 1 ? "One" : w.surprises.length} did not do what was expected.` : ""}`, "");
    if (w.caught.length) out.push("Caught:", "", ...w.caught.map((c) => `- ${c}`), "");
    if (w.decisions.length) out.push("Decided:", "", ...w.decisions.map((d) => `- ${d.question} ${d.picked}${d.why ? `, because ${d.why.replace(/^because /i, "")}` : ""}`.replace(/\.?$/, ".")), "");
  }
  const now = work.filter((w) => !isDone(w));
  if (now.length) out.push("## In progress", "", ...now.map((w) => `- ${w.parcel.title} (${w.id}), at ${w.move}`), "");
  out.push("This is a record of work, not a certificate. Nobody examined anybody. The logs, the plans and the reviews are there to read.");
  return out.join("\n");
}
