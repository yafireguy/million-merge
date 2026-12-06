// Drill 12: split the work.
//
// The task is three report sections and the command that joins them: too much for one
// session. The natural split, one piece per section, has every piece editing
// bin/logbook.mjs. The check reads the parcel notes (does any file belong to two of them),
// then the history (was the split committed first, was each parcel done on its own branch
// and merged, in the order the notes ask for), then the result on logs the work folder
// never held.
//
// That natural split is in the start files, as start/first-split/, and two of its pieces
// are built, on the branches of attempts/. All of it was written for the course. Each
// branch is green on its own and both changed bin/logbook.mjs, so merging them conflicts:
// the player tries that first, on a branch they throw away.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  START_TAG, copyFiles, fail, git, isTestFile, listFiles, node, nodeTest, pass, planFiles, readWork, remove, section, sections, startCopy,
  tail, tempCopy, testCommand, uncommitted, written,
} from "../../../tools/workshop/lib.mjs";

const HIDDEN = fileURLToPath(new URL("./hidden/", import.meta.url));
const hidden = (name) => readFileSync(join(HIDDEN, name), "utf8");

const PARTS = ["What", "Touches", "Done when"];
const HEADINGS = ["By agent", "By hour", "By reason"];
const heading = (name) => `== ${name} ==`;

const isToolFile = (file) => file.startsWith("."); // a coding tool's own settings, such as .claude/ or .cursor/
const isNote = (file) => /^[^/]+\.md$/.test(file); // TASK.md and other notes at the top of the folder
const isParcelNote = (file) => file.startsWith("parcels/");
/** The notes of the first split, which came with the start. Keeping, changing or deleting them is not work. */
export const FIRST_SPLIT = "first-split/";
const isFirstSplit = (file) => file.startsWith(FIRST_SPLIT);
/** Work is any file a parcel has to own: everything but the notes and a tool's own files. */
const isWork = (file) => !isToolFile(file) && !isNote(file) && !isParcelNote(file) && !isFirstSplit(file);

const list = (items) => items.map((i) => `  ${i}`).join("\n");
const indent = (text) => text.split("\n").map((l) => `  ${l}`).join("\n");
const names = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const rows = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const az = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/* ------------------------------------------------------------------ the expected digest */

/** The lines of each section of the digest for a log, worked out here from docs/digest.md and not taken from the player's code. */
export function expectedSections(text) {
  const entries = text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  const tally = (key, only = () => true) => {
    const found = new Map();
    for (const entry of entries) if (only(entry)) found.set(key(entry), (found.get(key(entry)) ?? 0) + 1);
    return found;
  };
  const calls = (n) => `${n} ${n === 1 ? "call" : "calls"}`;
  const perAgent = tally((e) => e.agent);
  const deniedPerAgent = tally((e) => e.agent, (e) => !e.allowed);
  const perHour = tally((e) => e.at.slice(0, 13));
  const perReason = tally((e) => e.reason ?? "(none)", (e) => !e.allowed);
  return {
    "By agent": perAgent.size ? [...perAgent.keys()].sort(az).map((a) => `${a}: ${calls(perAgent.get(a))}, ${deniedPerAgent.get(a) ?? 0} denied`) : ["(no calls)"],
    "By hour": perHour.size ? [...perHour.keys()].sort(az).map((h) => `${h}: ${calls(perHour.get(h))}`) : ["(no calls)"],
    "By reason": perReason.size ? [...perReason].sort((a, b) => b[1] - a[1] || az(a[0], b[0])).map(([reason, n]) => `${reason}: ${n} denied`) : ["(no denials)"],
  };
}

/** Everything `logbook digest` should print for a log, final newline included. */
export function expectedDigest(text) {
  const parts = expectedSections(text);
  return `${HEADINGS.map((name) => [heading(name), ...parts[name]].join("\n")).join("\n\n")}\n`;
}

/* ------------------------------------------------------------------ the parcel notes */

/** A word before a path that turns "this parcel touches it" into "this parcel leaves it alone". */
const NEGATION = /\b(not|never|no|except|without|don't|leave|leaves)\b/i;

/** The paths a "Touches" section claims. A line such as "not `bin/logbook.mjs`: that is another parcel's" claims nothing. */
function touched(body) {
  const kept = written(body).split("\n").filter((line) => {
    const at = line.search(/`|[\w.-]+\//);
    return !NEGATION.test(at === -1 ? line : line.slice(0, at));
  });
  return planFiles(kept.join("\n")).filter((path) => !isParcelNote(path));
}

/** Every parcel note in parcels/, in name order. A parcel is known by its file name without ".md". */
function readParcels(work) {
  const dir = join(work, "parcels");
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.md$/i.test(e.name) && !/^readme\.md$/i.test(e.name)).map((e) => e.name).sort();
  return files.map((file) => {
    const text = readFileSync(join(dir, file), "utf8");
    const parts = sections(text);
    const part = (...headings) => headings.map((h) => section(parts, h)).find((body) => body !== null) ?? null;
    const body = { What: part("What"), Touches: part("Touches", "Files"), "Done when": part("Done when", "Accept") };
    return {
      name: file.replace(/\.md$/i, ""),
      title: /^\s*#\s+(.+?)\s*$/m.exec(text)?.[1] ?? "",
      missing: PARTS.filter((p) => !written(body[p])),
      touches: touched(body.Touches),
      command: testCommand(body["Done when"]),
      after: part("After", "Depends on", "Waits for"),
    };
  });
}

/** True when a parcel's Touches cover a file: the file itself, or a folder it is in (written with a "/" at the end). */
const covers = (parcel, file) => parcel.touches.some((p) => p === file || (p.endsWith("/") && file.startsWith(p)));

function checkNotes(parcels) {
  const title = "`parcels/` holds at least three notes, each with What, Touches and Done when";
  if (!parcels.length) return fail(title, "There is no parcel note yet. Make a folder called parcels/ at the top of the work folder, with one Markdown file per piece.");
  const problems = [];
  for (const p of parcels) {
    if (p.missing.length) problems.push(`${p.name}: missing or empty: ${p.missing.join(", ")}. Each one is a "## " heading with something under it.`);
    else if (!p.touches.length) problems.push(`${p.name}: "Touches" names no file. List each one as code, for example \`src/example.mjs\`.`);
  }
  if (parcels.length < 3) {
    problems.unshift(`There ${parcels.length === 1 ? "is 1 parcel note" : `are ${parcels.length} parcel notes`} (${names(parcels.map((p) => p.name))}). The drill asks for at least three. With fewer, a piece is still too big for one session, or nothing can be done at the same time.`);
  }
  return problems.length ? fail(title, problems.join("\n")) : pass(title, `${parcels.length} parcels: ${names(parcels.map((p) => p.name))}.`);
}

function checkCollisions(parcels) {
  const title = "No file belongs to two parcels";
  if (parcels.length < 2) return fail(title, `There ${parcels.length ? "is one parcel note" : "are no parcel notes"}, so there is nothing to compare yet.`);
  const shared = new Map(); // path -> parcel name -> how that parcel claims it
  const claim = (path, parcel, entry) => {
    if (!shared.has(path)) shared.set(path, new Map());
    shared.get(path).set(parcel.name, entry === path ? parcel.name : `${parcel.name} (it lists the folder \`${entry}\`)`);
  };
  for (const [i, p] of parcels.entries()) {
    for (const q of parcels.slice(i + 1)) {
      for (const a of p.touches) {
        for (const b of q.touches) {
          const inside = (folder, path) => folder.endsWith("/") && path.startsWith(folder);
          if (a !== b && !inside(a, b) && !inside(b, a)) continue;
          const path = a.length >= b.length ? a : b; // the more exact of the two
          claim(path, p, a);
          claim(path, q, b);
        }
      }
    }
  }
  if (!shared.size) return pass(title, `${new Set(parcels.flatMap((p) => p.touches)).size} files and folders, each in one parcel.`);
  const found = [...shared].sort(([a], [b]) => az(a, b)).map(([path, owners]) => `\`${path}\` is in ${names([...owners.values()])}`);
  return fail(title, `${found.join("\n")}\nTwo pieces that change the same file cannot be done at the same time, and their merges conflict. Give each shared file to one parcel. The others either do without it, or one parcel owns it and comes after the rest.`);
}

function checkCommands(parcels) {
  const title = "Every \"Done when\" holds a test command";
  if (!parcels.length) return fail(title, "There are no parcel notes, so there is no \"Done when\" to read.");
  const without = parcels.filter((p) => !p.command);
  if (!without.length) return pass(title, parcels.map((p) => `${p.name}: \`${p.command.text}\``).join("\n"));
  return fail(title, `No test command in: ${names(without.map((p) => p.name))}. A sentence about what should happen cannot be run. Write a command that can fail, as code, for example \`node --test test/example.test.mjs\`.`);
}

/* ------------------------------------------------------------------ the history */

/**
 * What happened on `main` since the start, read with git alone.
 * `steps` are the commits of main's first-parent line, oldest first. A plain commit has the
 * work `files` it changed. A merge has one `arm` per branch it brought in, and an arm's
 * files are what the branch changed: the difference between where it left `main` and its end.
 * `roots` are the commits made directly on top of the start.
 */
function readHistory(work) {
  const out = (...args) => {
    const r = git(work, "-c", "core.quotepath=false", ...args);
    if (!r.ok) throw new Error(`git ${args.join(" ")} failed: ${(r.err || r.out).trim()}`);
    return r.out;
  };
  const tip = git(work, "rev-parse", "-q", "--verify", "refs/heads/main").ok ? "refs/heads/main" : "HEAD";
  const start = out("rev-parse", `${START_TAG}^{commit}`).trim();
  const parents = new Map(rows(out("rev-list", "--parents", `${start}..${tip}`)).map((row) => [row.split(" ")[0], row.split(" ").slice(1)]));
  const branches = rows(out("for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads"))
    .map((row) => ({ sha: row.slice(0, row.indexOf(" ")), name: row.slice(row.indexOf(" ") + 1) }))
    .filter((b) => b.name !== "main");
  const subject = (sha) => out("log", "-1", "--format=%s", sha).trim();
  const filesOf = (sha) => [...new Set(rows(out("diff-tree", "--no-commit-id", "--name-only", "-r", "-m", sha)))];

  const steps = rows(out("rev-list", "--first-parent", "--reverse", `${start}..${tip}`)).map((sha, at) => {
    const [first, ...others] = parents.get(sha);
    const step = { sha, at, parent: first, subject: subject(sha), merge: others.length > 0 };
    if (!step.merge) return { ...step, files: filesOf(sha).filter(isWork) };
    const arms = others.map((end) => {
      const base = git(work, "merge-base", first, end);
      return { end, branch: branches.find((b) => b.sha === end)?.name ?? null, files: rows(out("diff", "--name-only", base.ok ? base.out.trim() : start, end)).filter(isWork) };
    });
    return { ...step, arms };
  });
  const roots = [...parents].filter(([, of]) => of.includes(start)).map(([sha]) => ({ sha, subject: subject(sha), files: filesOf(sha), onMain: steps[0]?.sha === sha }));
  const head = out("rev-parse", "HEAD").trim();
  const current = git(work, "symbolic-ref", "-q", "--short", "HEAD");
  const laterNotes = steps.length ? rows(out("diff", "--name-only", steps[0].sha, tip, "--", "parcels")) : [];
  return { steps, roots, branches, laterNotes, empty: parents.size === 0, atMain: head === out("rev-parse", tip).trim(), current: current.ok ? current.out.trim() : null };
}

function checkSplitFirst(history) {
  const title = "The split was committed before any code";
  if (history.empty) return fail(title, "Nothing has been committed since the start.");
  const problems = [];
  for (const root of history.roots) {
    const code = root.files.filter(isWork);
    const notes = root.files.filter(isParcelNote);
    if (code.length && notes.length) problems.push(`"${root.subject}" holds the parcel notes and code together:\n${list(code.slice(0, 8))}\nThe split has to exist on its own first. That is the moment you can still move a file from one piece to another.`);
    else if (code.length && root.onMain) problems.push(`The first commit after the start ("${root.subject}") has no parcel note in it. It changed:\n${list(code.slice(0, 8))}`);
    else if (code.length) problems.push(`"${root.subject}" was committed on top of the start, beside the parcel notes and not after them. It changed:\n${list(code.slice(0, 8))}\nEvery branch begins from the commit that holds the parcels.`);
  }
  const first = history.roots.find((r) => r.onMain);
  const held = first ? first.files.filter(isParcelNote).length : 0;
  if (!problems.length && !held) problems.push(`The first commit on \`main\` after the start ("${history.steps[0]?.subject ?? history.roots[0]?.subject}") has no file under parcels/ in it.`);
  if (problems.length) return fail(title, problems.join("\n"));
  const later = history.laterNotes.length ? ` Note: parcel notes changed after that commit (${history.laterNotes.join(", ")}). That is fine if it was your decision.` : "";
  return pass(title, `"${first.subject}" holds ${held} parcel ${held === 1 ? "note" : "notes"} and no code.${later}`);
}

/**
 * Match every merged branch to the parcel whose files it changed.
 * Returns `carried` (parcel name -> the merges that brought it in, oldest first) and the
 * branches that went outside one parcel, in plain words.
 */
function matchBranches(history, parcels) {
  const carried = new Map();
  const strays = [];
  for (const step of history.steps.filter((s) => s.merge)) {
    for (const arm of step.arms) {
      if (!arm.files.length) continue;
      const label = arm.branch ? `Branch \`${arm.branch}\`` : `The branch merged by "${step.subject}"`;
      // Its parcel is the one that covers most of what it changed. When two cover the same, the one no branch has done yet.
      const own = parcels.map((p) => ({ p, n: arm.files.filter((f) => covers(p, f)).length })).filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n || Number(carried.has(a.p.name)) - Number(carried.has(b.p.name)))[0]?.p;
      if (!own) {
        strays.push(`${label} changed files that are in no parcel:\n${list(arm.files.slice(0, 8))}`);
        continue;
      }
      carried.set(own.name, [...(carried.get(own.name) ?? []), { at: step.at, subject: step.subject, branch: arm.branch }]);
      const outside = arm.files.filter((f) => !covers(own, f));
      if (!outside.length) continue;
      const whose = (file) => {
        const owners = parcels.filter((p) => p !== own && covers(p, file)).map((p) => p.name);
        return owners.length ? `belongs to ${names(owners)}` : "in no parcel";
      };
      strays.push(`${label} did the parcel ${own.name}, and also changed:\n${list(outside.slice(0, 8).map((f) => `${f} (${whose(f)})`))}`);
    }
  }
  return { carried, strays };
}

/** Code that reached `main` without a merge commit, as runs of commits, each with the branch that was fast-forwarded if one can be seen. */
function directRuns(history) {
  const runs = [];
  let run = null;
  for (const step of history.steps) {
    if (step.merge) run = null;
    else if (step.files.length) {
      if (!run) runs.push(run = []);
      run.push(step);
    }
  }
  return runs.map((commits) => {
    const branch = history.branches.find((b) => commits.some((c) => c.sha === b.sha)) ?? null;
    const last = commits.at(-1);
    return { commits, branch: branch?.name ?? null, repair: branch?.sha === last.sha && last.at === history.steps.length - 1 ? commits[0].parent.slice(0, 7) : null };
  });
}

function checkBranches(parcels, history, matched) {
  const results = [];
  const runs = directRuns(history);

  const t1 = "Each parcel was done on its own branch and merged into `main`";
  if (!parcels.length) results.push(fail(t1, "There are no parcel notes yet, so no branch can be matched to a parcel."));
  else {
    const direct = runs.flatMap((r) => r.commits.flatMap((c) => c.files));
    const branched = history.steps.filter((s) => s.merge).flatMap((s) => s.arms.flatMap((a) => a.files));
    let done = 0;
    const lines = parcels.map((p) => {
      const merges = matched.carried.get(p.name);
      if (merges) {
        done += 1;
        return `${p.name}: ${merges[0].branch ? `branch \`${merges[0].branch}\`, ` : ""}merged by "${merges[0].subject}"${merges.length > 1 ? `, and ${merges.length - 1} more` : ""}`;
      }
      if (direct.some((f) => covers(p, f))) return `${p.name}: no merge commit carries it. Its files reached \`main\` without one.`;
      if (branched.some((f) => covers(p, f))) return `${p.name}: no branch of its own. Its files came in on another parcel's branch.`;
      return `${p.name}: not merged. None of its files has changed on \`main\`.`;
    });
    if (done === parcels.length) results.push(pass(t1, lines.join("\n")));
    else results.push(fail(t1, `${lines.join("\n")}\nA parcel is done on a branch of its own (\`git switch -c <name>\`) and comes into \`main\` with \`git merge --no-ff <name>\`.`));
  }

  const t2 = "Each branch stayed inside one parcel, and no code went straight to `main`";
  const problems = parcels.length ? [...matched.strays] : [];
  const shown = (commits) => list(commits.slice(0, 6).map((c) => `"${c.subject}": ${c.files.slice(0, 4).join(", ")}${c.files.length > 4 ? ", ..." : ""}`));
  for (const run of runs) {
    if (run.branch) {
      const repair = run.repair
        ? ` To repair this run, with nothing left uncommitted: on \`main\`, \`git reset --hard ${run.repair}\`, then that merge.`
        : "";
      problems.push(`Branch \`${run.branch}\` was merged without a merge commit. Git moved \`main\` forward to the end of the branch (a fast-forward), so these commits now sit on \`main\` itself and the history no longer shows where the parcel came in:\n${shown(run.commits)}\nWhat to do instead: \`git merge --no-ff ${run.branch}\`. It makes a merge commit every time.${repair}`);
    } else {
      problems.push(`These commits were made straight on \`main\`, with no merge commit:\n${shown(run.commits)}\nEach parcel is done on a branch of its own and comes in through \`git merge --no-ff <branch>\`. If you did work on a branch, git merged it by moving \`main\` forward (a fast-forward) and made no merge commit. \`--no-ff\` prevents that.`);
    }
  }
  const merged = history.steps.filter((s) => s.merge).flatMap((s) => s.arms).filter((a) => a.files.length).length;
  if (history.empty) results.push(fail(t2, "Nothing has been committed since the start."));
  else if (problems.length) results.push(fail(t2, `${problems.join("\n")}${matched.strays.length && parcels.length ? "\nA branch that changes another parcel's file brings back the collision the split was made to prevent. Take the change out, or move the file to this parcel in the notes if the split was wrong." : ""}`));
  else if (!parcels.length && merged) results.push(fail(t2, "There are no parcel notes, so no branch can be held to one. Write the parcels first."));
  else results.push(pass(t2, merged ? `${merged} ${merged === 1 ? "branch" : "branches"} merged, each inside its parcel.` : "No code has reached `main` yet."));
  return results;
}

/** "After" bodies that mean "it waits for nothing", the template's own "(optional) ..." among them. */
const NOTHING = /^[(\[*_]*(none|nothing|nobody|n\/a|not applicable|no|optional)\b/i;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** True when an "After" body names a parcel, by its file name or by its title. */
const mentions = (body, parcel) => [parcel.name, parcel.title].filter((s) => s.length > 1).some((s) => new RegExp(`(^|[^\\w-])${escaped(s)}($|[^\\w-])`, "i").test(body));

/**
 * Where each parcel's work first reached `main`: the merge that carried it, or, when no
 * merge did, the first commit or merge on `main` that changed one of its files.
 */
function arrivals(parcels, history, matched) {
  const found = new Map();
  for (const p of parcels) {
    const merge = matched.carried.get(p.name)?.[0];
    const step = merge ?? history.steps.find((s) => (s.merge ? s.arms.flatMap((a) => a.files) : s.files).some((f) => covers(p, f)));
    if (step) found.set(p.name, { at: step.at, subject: step.subject });
  }
  return found;
}

function checkAfter(parcels, history, matched) {
  const title = "Every parcel was merged after the parcels it waits for";
  const arrived = arrivals(parcels, history, matched);
  const problems = [];
  const kept = [];
  let used = 0;
  for (const p of parcels) {
    const body = written(p.after);
    if (!body || NOTHING.test(body)) continue;
    const waitsFor = parcels.filter((q) => q !== p && mentions(body, q));
    if (!waitsFor.length) {
      const other = parcels.find((q) => q !== p)?.name ?? "by-agent";
      problems.push(`${p.name}: "After" says "${body.split("\n")[0].slice(0, 60)}", which names no parcel. Name each parcel it waits for by its file name, for example \`${other}\`.`);
      continue;
    }
    used += 1;
    const mine = arrived.get(p.name);
    if (!mine) continue; // not on `main` yet: the check on branches says so
    for (const q of waitsFor) {
      const theirs = arrived.get(q.name);
      if (!theirs) problems.push(`${p.name} says it comes after ${q.name}. It is on \`main\` ("${mine.subject}") and nothing of ${q.name} is there yet.`);
      else if (theirs.at === mine.at) problems.push(`${p.name} says it comes after ${q.name}, but the two came into \`main\` together, with "${mine.subject}".`);
      else if (theirs.at > mine.at) problems.push(`${p.name} says it comes after ${q.name}, but ${q.name} was not merged before it: "${mine.subject}" is earlier on \`main\` than "${theirs.subject}".`);
      else kept.push(`${q.name} before ${p.name}`);
    }
  }
  if (problems.length) return fail(title, `${problems.join("\n")}\nA parcel that waits for another is built on work that is already in \`main\`. Merged the other way round, it was built on something that was not there yet.`);
  if (!used) return pass(title, "No parcel names another under \"After\", so there is no order to check.");
  return pass(title, kept.length ? `${names(kept)}.` : "The parcels that wait are not on `main` yet.");
}

/* ------------------------------------------------------------------ the result */

/** Names of the tests that failed in a TAP report. */
const failedTests = (r) => [...r.out.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((name) => !/\.[cm]?js$/.test(name));

function checkDoneWhen(parcels, dir) {
  const title = "Every parcel's \"Done when\" passes on the finished work";
  if (!parcels.length) return fail(title, "There are no parcel notes, so there is no \"Done when\" to run.");
  const ran = new Map();
  const problems = [];
  const good = [];
  for (const p of parcels) {
    if (!p.command) {
      problems.push(`${p.name}: there is no test command to run.`);
      continue;
    }
    const key = p.command.files.join(" ");
    if (!ran.has(key)) ran.set(key, nodeTest(dir, p.command.files, { timeout: 60_000 }));
    const r = ran.get(key);
    if (r.timedOut) problems.push(`${p.name}: \`${p.command.text}\` was still running after a minute.`);
    else if (!r.ok) problems.push(`${p.name}: \`${p.command.text}\` does not pass:\n${failedTests(r).length ? list(failedTests(r).slice(0, 6)) : indent(tail(r, 6))}`);
    else if (r.tests === 0) problems.push(`${p.name}: \`${p.command.text}\` ran no tests.`);
    else good.push(`${p.name}: ${r.tests} tests`);
  }
  return problems.length ? fail(title, problems.join("\n")) : pass(title, `${good.join(", ")}.`);
}

/** The lines under a heading in a digest, up to the next blank line or heading. Null when the heading is not there. */
function sectionOf(out, name) {
  const lines = out.split("\n");
  const at = lines.indexOf(heading(name));
  if (at === -1) return null;
  const body = [];
  for (let i = at + 1; i < lines.length && lines[i].trim() !== "" && !/^==.*==$/.test(lines[i].trim()); i++) body.push(lines[i]);
  return body;
}

/** The outline of a report: where its headings, its blank lines and its end are, whatever the sections hold. */
function shape(out) {
  const marks = [];
  for (const line of out.split("\n")) {
    const mark = /^== .+ ==$/.test(line) ? "heading" : line.trim() === "" ? "blank line" : "lines";
    if (mark !== "lines" || marks.at(-1) !== "lines") marks.push(mark);
  }
  if (marks.at(-1) === "blank line") marks[marks.length - 1] = "end";
  else marks.push("no newline at the end");
  return marks.join(", ");
}

function checkDigest(dir) {
  const logs = { busy: hidden("busy.jsonl"), quiet: hidden("quiet.jsonl"), empty: "" };
  const size = (text) => text.split("\n").filter((l) => l.trim()).length;
  const about = { busy: `a log of ${size(logs.busy)} calls over two days`, quiet: `a log of ${size(logs.quiet)} calls, none denied` };
  mkdirSync(join(dir, "workshop-logs"), { recursive: true });
  for (const [name, text] of Object.entries(logs)) writeFileSync(join(dir, "workshop-logs", `${name}.jsonl`), text);
  const cli = (...args) => node(dir, ["bin/logbook.mjs", ...args], { timeout: 20_000 });
  const runs = Object.fromEntries(Object.keys(logs).map((name) => [name, cli("digest", `workshop-logs/${name}.jsonl`)]));
  const stopped = (r) => `ended with exit code ${r.code ?? r.signal}${tail(r, 2) ? `:\n${indent(tail(r, 2))}` : " and printed nothing."}`;
  const results = [];

  for (const name of HEADINGS) {
    const title = `\`logbook digest\`: the ${name} section is right`;
    let problem = null;
    for (const log of ["busy", "quiet"]) {
      const r = runs[log];
      const want = expectedSections(logs[log])[name];
      const got = r.ok ? sectionOf(r.out, name) : null;
      if (!r.ok) problem = `On ${about[log]}, the command ${stopped(r)}`;
      else if (!got) problem = `On ${about[log]}, the output has no line \`${heading(name)}\`. It began: ${r.out.split("\n")[0].slice(0, 60) || "with nothing"}`;
      else if (got.join("\n") !== want.join("\n")) problem = `On ${about[log]}:\nExpected:\n${list(want)}\nGot:\n${list(got.slice(0, 10)) || "  nothing under the heading"}`;
      if (problem) break;
    }
    results.push(problem ? fail(title, problem) : pass(title));
  }

  const t4 = "`logbook digest`: the three sections are joined as docs/digest.md says";
  const busy = runs.busy;
  const headings = busy.out.split("\n").filter((l) => /^==.*==$/.test(l.trim()));
  if (!busy.ok) results.push(fail(t4, `On ${about.busy}, the command ${stopped(busy)}`));
  else if (headings.join("\n") !== HEADINGS.map(heading).join("\n")) {
    results.push(fail(t4, `The heading lines have to be these, in this order:\n${list(HEADINGS.map(heading))}\nThe output had:\n${list(headings.slice(0, 6)) || "  no heading line"}`));
  } else if (shape(busy.out) !== shape(expectedDigest(logs.busy))) {
    results.push(fail(t4, `The headings are right, but what is around them is not: one blank line between two sections, none before the first heading or after the last line, and one newline at the end.\nExpected: ${shape(expectedDigest(logs.busy))}\nGot:      ${shape(busy.out)}`));
  } else results.push(pass(t4));

  const t5 = "`logbook digest`: an empty log prints all three sections, each with its empty line";
  const want = expectedDigest("");
  if (!runs.empty.ok) results.push(fail(t5, `On an empty log, the command ${stopped(runs.empty)}`));
  else if (runs.empty.out !== want) results.push(fail(t5, `Expected:\n${indent(want.trimEnd())}\nGot:\n${indent(runs.empty.out.trimEnd().split("\n").slice(0, 12).join("\n")) || "  nothing"}`));
  else results.push(pass(t5));

  const t6 = "`count` still works as before";
  const entries = logs.busy.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  const denied = entries.filter((e) => !e.allowed).length;
  const line = `${entries.length} calls: ${entries.length - denied} allowed, ${denied} denied`;
  const count = cli("count", "workshop-logs/busy.jsonl");
  results.push(count.ok && count.out === `${line}\n`
    ? pass(t6)
    : fail(t6, `\`logbook count\` used to print "${line}" for this log. Now: ${count.out.trim().slice(0, 80) || `exit code ${count.code ?? count.signal}, and nothing printed`}`));
  return results;
}

function checkOldTests(dir, before) {
  const title = "The tests the project started with still pass";
  const old = listFiles(before).filter(isTestFile);
  copyFiles(before, dir, old); // the originals, whatever happened to them since
  const r = nodeTest(dir, old, { timeout: 60_000 });
  return r.ok ? pass(title, `${r.tests} tests, taken from the start so that none could be loosened.`) : fail(title, `With the original test files put back:\n${tail(r)}`);
}

function checkDependencies(work) {
  const title = "Decision 0001 holds: no dependencies";
  let pkg = {};
  try { pkg = JSON.parse(readWork(work, "package.json") ?? "{}"); } catch { return fail(title, "package.json can no longer be read as JSON, so its dependencies cannot be checked."); }
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  if (deps.length) return fail(title, `package.json now depends on ${deps.join(", ")}. The build machines cannot install anything. See docs/decisions/0001-no-dependencies.md.`);
  if (existsSync(join(work, "node_modules"))) return fail(title, "There is a node_modules folder in the work folder. The project installs nothing.");
  return pass(title);
}

function checkCommitted(work, history) {
  const title = "Everything is committed, and the work folder is on `main`";
  const loose = uncommitted(work).filter((f) => !isToolFile(f));
  if (loose.length) return fail(title, `Not committed yet:\n${list(loose.slice(0, 8))}`);
  if (!history.atMain) {
    return fail(title, `The work folder is on ${history.current ? `branch \`${history.current}\`` : "a commit"} that is not the end of \`main\`, and the check reads \`main\`. Run \`git switch main\`, merge what is left, and run the check again.`);
  }
  return pass(title);
}

export default {
  id: "12",
  slug: "split-the-work",
  title: "Split the work",
  habit: "Cut big work into pieces that cannot collide",
  minutes: 65,
  attempts: { "first-try-by-agent": "By agent: the section, its tests, and the command", "first-try-by-hour": "By hour: the section, its tests, and the command" },
  handIn: "Parcel notes with separate files, one branch each, merged",
  takeaway: "You have now written parcels: each one says what to do, which files it may touch and how to tell it is done, and no file belongs to two of them. That is why the whole of The Million Merge is cut into parcels. A parcel's `spec`, `touches`, `accept` and `after` are your four headings, and they are what lets many players and agents work at the same time without their merges colliding.",
  /** The reference solution is not a straight line: three branches from the split, then the command on a branch made after they are merged. */
  solve({ lay, commit, git: run }) {
    const merge = (branch) => run("merge", "-q", "--no-ff", "--no-verify", "-m", `Merge parcel ${branch}`, branch);
    lay("1-split");
    commit("Split the digest into four parcels");
    const sections = [["2-by-agent", "by-agent"], ["3-by-hour", "by-hour"], ["4-by-reason", "by-reason"]];
    for (const [step, branch] of sections) {
      run("checkout", "-q", "-b", branch, "main");
      lay(step);
      commit(`${branch}: the section and its tests`);
      run("checkout", "-q", "main");
    }
    for (const [, branch] of sections) merge(branch);
    run("checkout", "-q", "-b", "digest-command", "main");
    lay("5-digest-command");
    commit("digest-command: join the sections and add the command");
    run("checkout", "-q", "main");
    merge("digest-command");
  },
  async check({ work }) {
    const parcels = readParcels(work);
    const history = readHistory(work);
    const matched = matchBranches(history, parcels);
    const dir = tempCopy(work);
    const before = startCopy(work);
    try {
      return [
        checkNotes(parcels),
        checkCollisions(parcels),
        checkCommands(parcels),
        checkSplitFirst(history),
        ...checkBranches(parcels, history, matched),
        checkAfter(parcels, history, matched),
        checkDoneWhen(parcels, dir),
        ...checkDigest(dir),
        checkOldTests(dir, before),
        checkDependencies(work),
        checkCommitted(work, history),
      ];
    } finally {
      remove(dir);
      remove(before);
    }
  },
};
