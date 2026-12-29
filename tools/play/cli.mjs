// `node play`: the game. One command that always says where you are and what is next.
//
//   node play                       where am I, and what is my move?
//   node play start [P-id]          pick up a brick (add --level 3 to start higher)
//                                   (--core for a piece of the core, after 3 bricks)
//                                   (--attack to try to break what is there, --eval to test
//                                   whether agents still get their work done)
//   node play next                  I made my move: check it, save it, go on
//   node play try block "<call>"    try to get past the guard you are building
//   node play note caught "<text>"  write down what you learned
//   node play list                  the bricks you can pick
//   node play stop                  put this brick down for now
//   node play review                check a brick somebody else has built (review.mjs)
//   node play drill [06]            the Workshop: skills that no level teaches, in a small project
//   node play me                    what you have built, as a page to show
//   node play protect               run the guards in front of your own agent
//   node play lookback              what the guards would have stopped in your past sessions
//   node play take <folder>         use the six moves in a project of your own
//   node play team                  what a team has built (docs/teams.md)
//   node play brick                 make a brick out of something that went wrong
//
// It never pushes, opens a pull request or changes anything outside this folder. Where the
// player is comes from git and the work log (state.mjs), so any agent can take over.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { CannotRunError, checkAfter, requirePrograms, sizeAt } from "../gate.mjs";
import { checkGuards } from "../lib/guard-code.mjs";
import { CREDIT_FILE, readCredit } from "../lib/reviews.mjs";
import { fetchOpenPulls, fetchReviews } from "../reviews.mjs";
import { LEVELS, MOVES, RINGS, RING_THRESHOLDS, isTeamBrick, loadParcels } from "../lib/repo.mjs";
import { briefProblems, checkWorklog, isTestPath, subsections } from "../lib/worklog.mjs";
import { checkParcel, reportParcel, runTests, showContext } from "../workshop/parcel.mjs";
import { levelOfDrill, nextSkill, SKILLS } from "../workshop/course.mjs";
import { WorkshopError, readProgress, section, sections, written } from "../workshop/lib.mjs";
import { main as workshop } from "../workshop.mjs";
import { DRAFTS, addBrick, nameTaken, nextId, prove, readDraft, template } from "./brick.mjs";
import { IN_SHORT, LESSON, guide } from "./guide.mjs";
import { newLog, writeUnder } from "./log.mjs";
import { caughtList, csv, people, record, teamTable, workIn } from "./record.mjs";
import { BRANCH, TRIES, baseOf, changes, parcelAt, quiet, readState } from "./state.mjs";
import { review, underReview } from "./review.mjs";
import { wrap } from "./screen.mjs";
import { TEAM_FILE, homeOf, takeHome } from "./team.mjs";

export const REPO = "yafireguy/million-merge";
const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const Stop = WorkshopError; // Something for the player to fix. Its message is shown as it is.

const HELP = `node play                       where am I, and what is my move?
node play start [P-id]          pick up a brick (--level 3 starts you higher, --core after 3 bricks,
                                --attack to try to break what is there, --eval to test
                                whether agents still get their work done)
node play next                  I made my move: check it, save it, go on
node play try block "<call>"    try to get past the guard you are building (or: try allow)
node play note caught "<text>"  write down what you learned (also: agent, kept, decision, handoff, handle)
node play list                  the bricks you can pick
node play read                  what your agent should read for this brick, with sizes
node play check                 everything the Gate will check, in full
node play stop                  put this brick down for now
node play review                check a brick that somebody else has built, and say what you found
node play drill [number]        the Workshop: skills that no level teaches, in a small project of their own
node play me                    what you have built and caught, as a page you can show
node play protect               let the guards watch your own agent, in any project
node play lookback              what the guards would have stopped in your past sessions
node play take <folder>         use the six moves in a project of your own
node play team                  what a team has built and caught together (docs/teams.md)
node play brick                 make a new brick out of something that went wrong`;

/* ---------------------------------------------------------------- programs */

function run(program, args, cwd, { input, env } = {}) {
  const r = spawnSync(program, args, { cwd, encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024, ...(env ? { env: { ...process.env, ...env } } : {}) });
  if (r.error) throw new Stop(`${program} could not be started: ${r.error.message}`);
  return { ok: r.status === 0, status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.replace(/^\n+|\s+$/g, "") };
}

const bring = (root, from, to) => {
  const r = spawnSync("git", ["fetch", "-q", "--no-tags", `https://github.com/${REPO}.git`, `+${from}:${to}`], { cwd: root, timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return r.status === 0 ? to : null;
};
const soon = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) });

/** Everything that runs outside this process, so that tests can stand in for it. */
export const programs = {
  guards: (root, args) => run("cargo", ["run", "-q", "-p", "keep-guards", "--", ...args], join(root, "kernel")),
  accept: (root, cmd) => {
    const [program, ...args] = cmd.trim().split(/\s+/);
    return run(program, args, program === "cargo" ? join(root, "kernel") : root);
  },
  format: (root, files) => run("rustfmt", ["--edition", "2021", ...files], root),
  lint: (root) => run("cargo", ["clippy", "-q", "--workspace", "--all-targets", "--", "-D", "warnings"], join(root, "kernel")),
  hook: (root, args) => run(join(root, "kernel/target/release/keep-hook"), args, root),
  buildHook: (root) => run("cargo", ["build", "-q", "--release", "-p", "keep-hook", "--target-dir", "target"], join(root, "kernel")),
  /** Cargo in a copy of the kernel, with a build folder of its own, so that a draft never mixes with the real one. */
  cargoIn: (root, args, kernel) => run("cargo", args, kernel, { env: { CARGO_TARGET_DIR: join(root, "kernel/target/drafts") } }),
  allocate: (root) => run("node", ["tools/build-map.mjs", "--allocate"], root),
  gate: (root, id, log) => runTests({ id, root, log }),
  need: (commands) => requirePrograms(commands),
  /** Bricks with an open pull request, and whose it is. The oldest one has the brick. Empty when GitHub cannot be reached. */
  taken: async () => {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=open&per_page=100`, { signal: AbortSignal.timeout(4000) });
      const pulls = res.ok ? await res.json() : [];
      const taken = new Map();
      for (const p of pulls) { // The newest comes first, so the oldest is what stays.
        const id = /^(P-\d{6}):/.exec(p.title)?.[1];
        if (id) taken.set(id, { by: p.user?.login ?? "somebody", url: p.html_url });
      }
      return taken;
    } catch {
      return new Map();
    }
  },
  /** Open pull requests, oldest first, or null when GitHub cannot be reached. */
  pulls: () => fetchOpenPulls({ slug: REPO, fetchFn: soon, reviews: false }).catch(() => null),
  reviewsOf: (number) => fetchReviews({ slug: REPO, fetchFn: soon, number }).catch(() => null),
  /** Fetch from the public project, as data: its main branch, or one pull request. Answers with a name for the newest commit. */
  main: (root) => bring(root, "refs/heads/main", "refs/play/main"),
  pull: (root, number) => bring(root, `refs/pull/${Number(number)}/head`, "refs/play/review"),
  /** The kernel as it is on main, as new files, so that cargo builds what is there and not what was. */
  copyKernel: (root, commit, to) => {
    const tar = join(to, "kernel.tar");
    const made = run("git", ["archive", "--format=tar", "-o", tar, commit, "kernel"], root);
    const out = made.ok ? run("tar", ["-xmf", "kernel.tar"], to) : made;
    rmSync(tar, { force: true });
    if (!out.ok) throw new Stop(`The project could not be copied:\n${out.out}`);
  },
  buildGuards: (root, kernel, to) => {
    const target = join(root, "kernel/target/drafts");
    const r = run("cargo", ["build", "-q", "-p", "keep-guards"], kernel, { env: { CARGO_TARGET_DIR: target } });
    if (r.ok) copyFileSync(join(target, "debug", process.platform === "win32" ? "keep-guards.exe" : "keep-guards"), to);
    return r;
  },
  /** Somebody else's guard, on one call. It gets ten seconds and nothing from this terminal. */
  askGuard: (root, program, guard, call, wait = 10_000) => {
    const r = spawnSync(program, ["ask", guard, call], { cwd: root, encoding: "utf8", timeout: wait, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 });
    const out = r.stdout ?? "";
    if (r.error?.code === "ETIMEDOUT") return { result: "silent" };
    if (r.status !== 0) return { result: "crash" };
    return out.startsWith("stopped") ? { result: "stopped", reason: out.replace(/^stopped:?\s*/, "") } : { result: "through" };
  },
  /** The drills passed on this machine, by number. */
  drills: () => readProgress(),
  refresh: (root, what = ["main"]) => spawnSync("git", ["fetch", "-q", "origin", ...what], { cwd: root, timeout: 15_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }),
};

/* --------------------------------------------------------------- the screen */

function showWhere(state, log) {
  const { parcel, moves, move } = state;
  const level = LEVELS.find((l) => l.level === parcel.level);
  log(level ? `Level ${level.level} of ${LEVELS.length}: ${level.name}` : isCore(parcel) ? `The core of Keep OS: ${wardName(parcel.ring)}` : sideOf(parcel)?.one ?? "A brick outside the levels");
  log(`Your brick: ${parcel.title} (${parcel.id})\n`);
  for (const [i, m] of moves.entries()) {
    const given = m.name === "Test" && !state.guard ? "no separate tests on this brick" : "done, came with the brick";
    const note = m.here ? "<- you are here" : m.done ? (m.yours ? "done" : given) : "";
    log(`  ${i + 1} ${m.name.padEnd(6)} ${note}`.trimEnd());
  }
  log("");
  if (move === "Ship") return showShip(state, log);
  if (!move) {
    log(homeOf(state.root).team
      ? "Shipped. Your team can see it now: node play team\n"
      : "Shipped. When your pull request is open, the brick turns yellow on the map. When it is merged, it lights up with your name on it.\n");
    offerReview(state, log, "While yours waits, check a brick somebody else has built:");
    log("");
    log("Next brick:\n    node play start");
    return;
  }
  const g = guide(state);
  log(wrap(`Your move: ${move}. ${g.why}`));
  log("");
  let n = 0;
  for (const step of g.you) log(/^\s{4}/.test(step) ? `  ${step}` : wrap(step, `  ${++n}. `, "     "));
  if (g.agent) log(`\nSay this to your agent, or type /play inside it:\n${wrap(g.agent, "    ")}`);
  log("\nWhen you are done:\n    node play next");
}

function showLobby(state, log, use) {
  const level = LEVELS[state.level - 1];
  const done = state.done.size;
  log("The Million Merge\n");
  log(wrap("You direct a coding agent through one small piece of Keep OS, a security-first operating system for AI agents. Each piece is a brick. Every brick takes the same six moves:"));
  log("");
  MOVES.forEach((m, i) => log(`  ${i + 1} ${m.padEnd(6)} ${IN_SHORT[m]}`));
  log("");
  const have = `You have finished ${done} ${done === 1 ? "brick" : "bricks"}`;
  if (state.through) {
    log(wrap(`${have} and all ${LEVELS.length} levels. From here on you build the core of Keep OS: ${coreRings(state).map(wardName).join(" and ")}.`));
  } else {
    log(`${have}. You are at level ${level.level} of ${LEVELS.length}: ${level.name}.`);
    log(wrap(LESSON[level.level]));
    if (coreRings(state).length) log(`\n${wrap(`The core of Keep OS is open to you as well, starting with ${wardName(2)}:`)}\n    node play start --core`);
  }
  if (done >= RING_THRESHOLDS[2]) {
    for (const side of SIDES) if (available(state, null).some(side.is)) log(`\n${wrap(side.offer)}\n    node play start ${side.flag}`);
  }
  const open = (quiet(["for-each-ref", "--format=%(refname:short)", "refs/heads/brick/"], state.root) ?? "").split("\n")
    .map((b) => BRANCH.exec(b)?.[1]).filter((id) => id && !state.done.has(id));
  if (open.length) log(`\nYou put ${open.length === 1 ? "a brick" : "some bricks"} down half way. To go on:\n${open.map((id) => `    node play start ${id}`).join("\n")}`);
  log(`\n${open.length ? "Or pick up a new one" : "Pick up a brick"}:\n    node play start`);
  if (done || underReview(state.root)) {
    log("");
    offerReview(state, log, "Or check a brick somebody else has built. It is the fastest way to get better at your own:");
  }
  offerDrill(state, log, use);
}

function offerReview({ root }, log, text) {
  const half = underReview(root);
  log(`${wrap(half ? `You are half way through reviewing ${half.id}: ${half.title}. To go on:` : text)}\n    node play review`);
}

/** After a level, the skill that belongs to it and that no brick teaches. One at a time, and never before a first brick. */
function offerDrill(state, log, use) {
  const highest = Math.max(0, ...[...state.done.values()].map((p) => p.level ?? 0));
  const next = nextSkill(highest, use.drills());
  if (next) log(`\n${wrap(`Or learn a skill that no level teaches and that you will need at work: ${next.skill[0].toLowerCase()}${next.skill.slice(1)}. It is a drill, in a small project of its own:`)}\n    node play drill ${next.id}`);
}

/** Has somebody else sent this brick? Null when not, and when there is no way to tell. */
async function rivalOf({ root, id }, use) {
  if (!id || homeOf(root).team) return null;
  const me = (quiet(["config", "play.handle"], root) ?? "").toLowerCase();
  use.refresh(root);
  const base = baseOf(root);
  const now = base && parcelAt(base, id, root);
  if (now?.state === "merged") return String(now.builder).toLowerCase() === me ? null : { by: now.builder, merged: true };
  const pull = (await use.taken()).get(id);
  return pull && pull.by.toLowerCase() !== me ? { ...pull, merged: false } : null;
}

/** Two people, one brick. The second one has done the work, so this says what it is still good for. */
function showRival({ parcel, guard, logPath }, rival, log) {
  log(wrap(`Your move: Ship. Your brick is finished, and @${rival.by} was quicker with the same one.`));
  log("");
  log(wrap(`${rival.merged ? "Theirs was merged while you were building, so yours cannot be." : "Theirs is waiting for review, and only one can be merged."} Yours still counts here: for your level, and in "node play me".`));
  log(`\n${wrap("Few people have thought about this brick as hard as you have. Use that:")}\n`);
  log(wrap(`Read theirs next to yours. What did they see that you did not?`, "  1. ", "     "));
  log(rival.merged ? parcel.touches.map((t) => `     https://github.com/${REPO}/blob/main/${t}`).join("\n") : `     ${rival.url}`);
  log(wrap(guard ? `Take the calls you tried. They are in ${logPath}, under "Tried". Follow each one through their code by hand.` : "Find one thing your tests ask for and theirs do not. Follow it through their code by hand.", "  2. ", "     "));
  if (rival.merged) {
    log(wrap("Does something get past theirs? Tell it as a bad day, and it becomes a brick for somebody:", "  3. ", "     "));
    log(`     https://github.com/${REPO}/issues/new?template=bad-day.yml`);
  } else {
    log(wrap("Tell them what you find, as a review. This takes you through it:", "  3. ", "     "));
    log(`     node play review ${parcel.id}`);
    log(`\n${wrap('If their pull request is closed, "node play" shows you how to send yours.')}`);
  }
  log("\nNext brick:\n    node play start");
}

const remote = (root, name) => quiet(["remote", "get-url", name], root) ?? "";

function showShip(state, log) {
  const { root, parcel, branch } = state;
  const handle = quiet(["config", "play.handle"], root) || parcel.builder || "you";
  const home = homeOf(root);
  if (home.team) return showTeamShip(state, home, handle, log);
  const isMine = (url) => new RegExp(`github\\.com[:/]${handle}/`, "i").test(url);
  const to = ["origin", "fork"].find((r) => isMine(remote(root, r))) ?? "fork";
  const owner = REPO.split("/")[0];
  const from = handle.toLowerCase() === owner ? branch : `${handle}:${branch}`;
  log(wrap("Your move: Ship. The brick is finished on your machine and passes everything the Gate checks. Only you can send it: it goes out under your name."));
  log("");
  let n = 0;
  if (!remote(root, to)) {
    log(wrap(`Make your own copy of the project on GitHub. Press "Create fork" here:`, `  ${++n}. `, "     "));
    log(`     https://github.com/${REPO}/fork`);
    log("     Then tell git about it:");
    log(`     git remote add fork https://github.com/${handle}/million-merge.git`);
  }
  log(`  ${++n}. Send your brick:`);
  log(`     git push -u ${to} ${branch}`);
  log(wrap("If git asks for a password, GitHub does not take yours here. \"gh auth login\" signs you in: https://cli.github.com", "     "));
  log(`  ${++n}. Open the pull request:`);
  log(`     https://github.com/${REPO}/compare/main...${from}?expand=1&title=${encodeURIComponent(`${parcel.id}: ${parcel.title}`)}`);
  log(`  ${++n}. ${wrap("Somebody will ask you why it works this way. Answer yourself, not with your agent. If you cannot, that is the part to read again.", "", "     ")}`);
  log("\nWhen it is sent:\n    node play next");
  if (state.guard) log(`\n${wrap("Your guard works already. To have it watch your own agent from today:")}\n    node play protect`);
}

/** In a team's own copy there is no fork, and two people can have the same brick: the branch carries the name. */
function showTeamShip({ parcel, branch }, home, handle, log) {
  const sent = `${handle}/${branch}`;
  log(wrap("Your move: Ship. The brick is finished on your machine and passes everything the Gate checks. Only you can send it: it goes to your team under your name."));
  log(`\n  1. Send your brick:\n     git push -u origin ${branch}:${sent}`);
  const title = `${parcel.id}: ${parcel.title}`;
  if (home.github) log(`  2. Open the pull request:\n     https://github.com/${home.github}/compare/main...${sent}?expand=1&title=${encodeURIComponent(title)}`);
  else log(`  2. Open a pull request from ${sent} to main at ${home.url}, with this title:\n     ${title}`);
  log(`  3. ${wrap("Somebody will ask you why it works this way. Answer yourself, not with your agent. If you cannot, that is the part to read again.", "", "     ")}`);
  log("\nWhen it is sent:\n    node play next");
}

/* ------------------------------------------------------------------ moves */

const must = (args, root) => {
  const r = run("git", args, root);
  if (!r.ok) throw new Stop(`git ${args[0]} did not work:\n${r.out}`);
};

const commit = (root, files, message) => {
  must(["add", "--", ...files], root);
  const r = run("git", ["commit", "-q", "-s", "-m", message], root);
  if (!r.ok) throw new Stop(`git could not save this:\n${r.out}`);
};

function mustBe(files, allowed, move) {
  const outside = files.filter((f) => !allowed(f));
  if (outside.length) {
    throw new Stop(`These files changed and are not part of this move (${move}):\n${outside.map((f) => `    ${f}`).join("\n")}\nAsk your agent why it touched them. To undo one: git checkout -- <file>, or delete it if it is new.`);
  }
}
const inside = (parcel) => (f) => parcel.touches.some((t) => (t.endsWith("/") ? f.startsWith(t) : f === t));
const tail = (text, n = 30) => text.split("\n").slice(-n).map((l) => `    ${l}`).join("\n");

/** Would this log pass as the first commit? The same rules as the Gate, on what is in the folder now. */
function planProblems(state) {
  const { parcel, log, logPath, root, base } = state;
  const results = checkWorklog({
    parcel,
    commits: [{ sha: "now", files: [logPath] }],
    logAt: () => log,
    changedFiles: [logPath],
    readingSize: (path) => sizeAt(base, path, root),
  });
  const about = /^The plan|^Every planned|^The reading|inside the parcel/;
  const problems = results.filter((r) => !r.ok && about.test(r.title)).map((r) => r.detail);
  const words = (written(section(sections(log), "Plan")).match(/\S+/g) ?? []).length;
  if (!problems.length && words < 25) problems.push(`Your plan is ${words} words. Say enough that somebody else could build it: the steps, and one thing you ruled out and why.`);
  return problems;
}

function nextPlan(state, log) {
  const { root, parcel, logPath } = state;
  mustBe(state.dirty, (f) => f === logPath, "Plan");
  if (!written(section(sections(state.log), "Plan"))) throw new Stop(`There is no plan yet. Write it in ${logPath}, under "Plan": the steps you agreed with your agent, and one thing you ruled out and why.`);
  const problems = planProblems(state);
  if (problems.length) throw new Stop(`The plan in ${logPath} is not ready.\n${problems.join("\n")}`);
  commit(root, [logPath], `${parcel.id}: plan`);
  log("Plan saved, before any code. From here on, everybody can see what you set out to do.\n");
}

function nextTest(state, log, use) {
  const { root, parcel, guard, logPath } = state;
  mustBe(state.dirty, (f) => (isTestPath(f) && inside(parcel)(f)) || f === logPath, "Test");
  const tests = state.dirty.filter(isTestPath);
  if (!tests.length) throw new Stop(`Nothing to check yet. This move changes: ${parcel.touches.filter(isTestPath).join(", ")}`);
  if (guard) {
    const r = use.guards(root, ["cases", guard]);
    if (!r.ok) throw new Stop(`Your cases are not strong enough yet.\n${r.out}`);
    log(r.out);
  } else {
    log("Running the brick's commands. They should fail: the work is not there yet.");
    if (parcel.accept.every((cmd) => use.accept(root, cmd).ok)) throw new Stop("They pass already, before the work is done. So these tests would not notice if it were missing. Make them ask for what the brick asks for.");
  }
  commit(root, tests, `${parcel.id}: ${guard ? "cases" : "tests"}`);
  log(`${guard ? "Cases" : "Tests"} saved, before the code.\n`);
}

function tidy(state, use) {
  const { root, parcel } = state;
  const rust = parcel.touches.filter((t) => t.endsWith(".rs") && existsSync(join(root, t)));
  if (!rust.length) return;
  use.format(root, rust);
  const lint = use.lint(root);
  if (!lint.ok) throw new Stop(`It works, and Rust's own checker has something to say. Give this to your agent:\n${tail(lint.out)}`);
}

function nextBuild(state, log, use) {
  const { root, parcel, guard, logPath, handoff } = state;
  mustBe(state.dirty, (f) => inside(parcel)(f) || f === logPath, "Build");
  const files = state.dirty.filter((f) => f !== logPath);
  if (handoff && !handoff.committed) {
    if (!files.length) throw new Stop("Nothing is built yet. Build the first half, then write the handoff.");
    if (!handoff.written) throw new Stop(`Write the handoff first: in ${logPath}, under "Handoff", at least 30 words. What is done, what is decided, what is left, and the command that checks it.`);
    commit(root, [...files, logPath], `${parcel.id}: first half, with a handoff`);
    log("First half saved, with your handoff. Now end this session and start a fresh one. Type /play there: it will read your handoff.\n");
    return;
  }
  if (!files.length) throw new Stop(`Nothing is built yet. This move changes: ${parcel.touches.filter((t) => !isTestPath(t) || parcel.touches.every(isTestPath)).join(", ")}`);
  const more = checkGuards({ changedFiles: files, read: (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : null) });
  if (more.length) throw new Stop(`${more.join("\n")}\n\nGive this to your agent.`);
  if (guard) {
    log("Running the cases. The first time takes a minute.");
    const r = use.guards(root, ["check", guard, "--open"]);
    if (!r.ok) throw new Stop(`Not there yet. Give this to your agent:\n${tail(r.out)}`);
    log(r.out);
  } else {
    for (const cmd of parcel.accept) {
      log(`$ ${cmd}`);
      const r = use.accept(root, cmd);
      if (!r.ok) throw new Stop(`Not there yet. Give this to your agent:\n${tail(r.out)}`);
    }
  }
  tidy(state, use);
  const early = files.filter((f) => isTestPath(f) && state.yours.includes("Test"));
  if (early.length) log(`\nNote: ${early.join(", ")} changed as well. That is fine if you decided it. It is not if your agent changed the cases to make them pass.`);
  commit(root, files, `${parcel.id}: build`);
  log("\nBuild saved.\n");
}

function nextCheck(state, log, use) {
  const { root, parcel, guard, logPath, tried } = state;
  const id = parcel.id;
  const own = `parcels/${id}.yaml`;
  mustBe(state.dirty, (f) => inside(parcel)(f) || f === logPath, "Check");
  if (guard && tried < TRIES) throw new Stop(`Before the held-back cases, try to get past the guard yourself. You have tried ${tried} of ${TRIES} calls:\n    node play try block "<a call it should stop>"\n    node play try allow "<a call it should leave alone>"`);
  if (guard) {
    const open = use.guards(root, ["check", guard, "--open"]);
    if (!open.ok) throw new Stop(`One of the open cases fails now. Give this to your agent:\n${tail(open.out)}`);
    const held = use.guards(root, ["check", guard, "--held"]);
    log(`${held.out}\n`);
    if (!held.ok) throw new Stop("Every case passed, and it still had a gap. This is the move that catches it.\nTell your agent which call goes wrong. Do not tell it how to fix it. Then: node play next");
  } else {
    for (const cmd of parcel.accept) {
      log(`$ ${cmd}`);
      const r = use.accept(root, cmd);
      if (!r.ok) throw new Stop(`This fails now. Give it to your agent:\n${tail(r.out)}`);
    }
  }
  const parts = sections(state.log);
  const context = subsections(section(parts, "Context"));
  const missing = [];
  if (!written(context.get("sessions") ?? "")) missing.push('Which agent did you use, and how many sessions did it take?\n    node play note agent "..."');
  if (!written(section(parts, "What I caught"))) missing.push('What did you catch: in the plan, in the code, or in your own cases? If you read all of it and found nothing, say that.\n    node play note caught "..."');
  if (!written(section(parts, "Decisions"))) missing.push('Did a choice come up that the plan did not settle?\n    node play note decision "The question?" "one option; another" "your pick" "why"\n    node play note decision none');
  if (!written(context.get("kept out") ?? "")) missing.push(`What did you keep away from your agent, and why? "Nothing" is an answer.\n    node play note kept "..."`);
  const handle = quiet(["config", "play.handle"], root);
  if (!handle) missing.push("Which GitHub name should be on the brick?\n    node play note handle your-name");
  if (missing.length) throw new Stop(`${guard ? "The guard holds. " : ""}Before it ships, in your own words:\n\n${missing.join("\n\n")}`);

  tidy(state, use);
  const file = join(root, own);
  writeFileSync(file, readFileSync(file, "utf8").replace(/^state: open$/m, "state: merged").replace(/^builder: null$/m, `builder: ${handle}`));
  commit(root, [...changes(root)], `${id}: check`);
  const outcome = checkParcel({ id, root });
  const undo = () => { run("git", ["reset", "-q", "--soft", "HEAD~1"], root); run("git", ["checkout", "-q", "HEAD", "--", own], root); };
  if (!outcome.passed) {
    undo();
    throw new Stop(`The Gate would send this back:\n${outcome.results.filter((r) => !r.ok).map((r) => `\n${r.title}\n${r.detail}`).join("\n")}`);
  }
  const lines = [];
  log("Now the way the Gate does it: the commands on your plan, where they must fail, and on your last commit, where they must pass.");
  if (use.gate(root, id, (l) => lines.push(l)) !== 0) {
    undo();
    throw new Stop(`The Gate would send this back:\n${lines.join("\n")}`);
  }
  log("They do. Everything the Gate checks passes.\n");
}

/* --------------------------------------------------------------- commands */

const flag = (args, name) => {
  const at = args.indexOf(name);
  return at < 0 ? null : args.splice(at, 2)[1] ?? "";
};

const levelFlag = (args) => {
  const raw = flag(args, "--level");
  if (raw === null) return null;
  if (!LEVELS.some((l) => String(l.level) === raw)) throw new Stop(`Levels go from 1 to ${LEVELS.length}.`);
  return Number(raw);
};

const readBase = (root) => (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);

/** Bricks a player could start now. */
function available(state, level) {
  const read = readBase(state.root);
  return loadParcels(state.root).map((p) => p.data)
    .filter((p) => p.state === "open" && !state.done.has(p.id) && (level === null || p.level === level))
    .filter((p) => RING_THRESHOLDS[p.ring] <= state.done.size && checkAfter({ parcel: p, read }).length === 0);
}

/** Work beside the levels, handed out when somebody asks for it. */
const SIDES = [
  {
    flag: "--attack", is: (p) => p.class === "warden", many: "Attacks on Keep OS", one: "An attack on Keep OS",
    offer: "Or change sides for a brick, and try to break what is there:",
    lesson: "You change sides for this one. Somebody says this cannot be done, and you find out. Every attack stays in the project as a test, so nobody can open that door again.",
    none: "Every attack somebody thought of is taken. Have you got a new one? Tell it in an issue, and it becomes a brick.",
  },
  {
    flag: "--eval", is: (p) => p.class === "judge", many: "Evals", one: "An eval: does an agent still get its work done?",
    offer: "Or test whether an agent under Keep OS still gets its work done:",
    lesson: "An agent that may do nothing is safe and useless. You write a small job, and the checks that tell a good agent from one that only looks good.",
    none: "No eval is open right now. They wait until the way they are written is accepted: docs/adr/0008-eval-task-format.md",
  },
];
const sideOf = (p) => SIDES.find((side) => side.is(p));
const sideFlag = (args) => SIDES.filter((side) => has(args, side.flag));
/** The core: code for the rings inside the Yard. It belongs to no level. */
const isCore = (p) => !p.level && p.ring < 3 && p.class === "builder";
const wardName = (ring) => `the ${RINGS[ring].name}`;
/** The rings of the core this player may work in, the outer one first. */
const coreRings = (state) => [2, 1].filter((ring) => RING_THRESHOLDS[ring] <= state.done.size);
const has = (args, name) => {
  const at = args.indexOf(name);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};

function needCore(state) {
  const need = RING_THRESHOLDS[2];
  if (!coreRings(state).length) throw new Stop(`The core opens after ${need} finished bricks. You have ${state.done.size}. The next one:\n    node play start`);
}

/** The Gate counts merged bricks, and the game counts finished ones. Say so before somebody waits for nothing. */
function notMergedYet(state, parcel) {
  const need = RING_THRESHOLDS[parcel.ring];
  const handle = (quiet(["config", "play.handle"], state.root) ?? "").toLowerCase();
  const maintainers = (readBase(state.root)("MAINTAINERS") ?? "").toLowerCase().split("\n").map((l) => l.trim());
  if (!need || (handle && maintainers.includes(handle))) return null;
  const merged = loadParcels(state.root).filter(({ data }) => handle && data.state === "merged" && String(data.builder).toLowerCase() === handle).length;
  return merged >= need ? null : `Note: ${wardName(parcel.ring)} asks for ${need} merged bricks, and ${merged === 1 ? "1 of yours is" : `${merged} of yours are`} merged so far. You can build this one now. It can be merged when the others are.`;
}

async function start(state, args, log, use) {
  const { root } = state;
  const wanted = levelFlag(args);
  const core = has(args, "--core");
  const sides = sideFlag(args);
  const [side] = sides;
  const asked = [wanted && "--level", core && "--core", ...sides.map((s) => s.flag)].filter(Boolean);
  if (asked.length > 1) throw new Stop(`Take ${asked.slice(0, 2).join(" or ")}, not both.`);
  if (core) needCore(state);
  const id = args[0]?.toUpperCase();
  if (id && !/^P-\d{6}$/.test(id)) throw new Stop(`"${args[0]}" is not a brick. They look like P-000328. "node play list" shows the ones you can pick.`);
  if (state.id && !state.done.has(state.id) && id !== state.id) throw new Stop(`You are building ${state.id}: ${state.parcel.title}.\nTo go on with it: node play\nTo put it down for now: node play stop`);
  if (state.id && id === state.id) return play(state, log, use);
  if (state.dirty.length) throw new Stop(`This folder has changes that are not saved:\n${state.dirty.slice(0, 8).map((f) => `    ${f}`).join("\n")}\nSave or undo them first, so that they do not end up in your brick.`);
  if (id && quiet(["rev-parse", "--verify", "--quiet", `refs/heads/brick/${id}`], root)) {
    must(["switch", "-q", `brick/${id}`], root);
    const { parcel, commits, log: kept } = readState(root);
    if (kept === null && !commits.length) writeLog(root, parcel);
    log("Picking up where you left off.\n");
    const again = readState(root);
    const rival = again.move && again.move !== "Ship" ? await rivalOf(again, use) : null;
    if (rival) log(`${wrap(`Note: @${rival.by} has ${rival.merged ? "built this brick, and it is merged" : `sent this brick as well: ${rival.url}`}. Only one can be merged. You can still finish yours for the practice, and it counts here.`)}\n`);
    return play(again, log, use);
  }
  const name = quiet(["config", "user.name"], root);
  const email = quiet(["config", "user.email"], root);
  if (!name || !email) throw new Stop('Git does not know your name yet. It goes on your work:\n    git config --global user.name "Your Name"\n    git config --global user.email "you@example.com"\nWhat you put here becomes public when you send a brick. GitHub can give you an address that hides yours: https://github.com/settings/emails');

  use.refresh(root);
  const now = readState(root);
  if (!now.base) throw new Stop("This folder has no main branch to start from. Clone the project again: https://github.com/yafireguy/million-merge");
  must(["switch", "-q", "--detach", now.base], root); // The list below is the newest one this clone has.
  const back = () => must(["switch", "-q", state.branch === "HEAD" ? now.base : state.branch], root);
  let parcel;
  try {
    // A team may well give everybody the same brick. That is a good exercise, not a clash.
    const taken = homeOf(root).team ? new Map() : await use.taken();
    if (id) {
      parcel = loadParcels(root).map((p) => p.data).find((p) => p.id === id);
      if (!parcel) throw new Stop(`There is no brick ${id}.`);
      if (parcel.state !== "open") throw new Stop(`${id} is done already, by @${parcel.builder}.`);
      if (RING_THRESHOLDS[parcel.ring] > state.done.size) throw new Stop(Number.isFinite(RING_THRESHOLDS[parcel.ring]) ? `${id} opens after ${RING_THRESHOLDS[parcel.ring]} finished bricks. You have ${state.done.size}.` : `${id} is for the maintainers.`);
      const waits = checkAfter({ parcel, read: readBase(root) });
      if (waits.length) throw new Stop(waits.join("\n"));
      if (taken.has(id)) log(`${wrap(`Note: @${taken.get(id).by} has an open pull request for ${id}: ${taken.get(id).url} Only one can be merged. For one that nobody has yet: node play stop, then node play start`)}\n`);
    } else {
      const level = wanted ?? state.level;
      const inward = core || (state.through && !wanted && !side);
      const open = side ? available(state, null).filter(side.is) : inward ? available(state, null).filter(isCore) : available(state, level);
      const free = open.filter((p) => !taken.has(p.id) && !quiet(["rev-parse", "--verify", "--quiet", `refs/heads/brick/${p.id}`], root));
      const own = free.filter((p) => isTeamBrick(p.id)); // A team's own bad days come first.
      const rest = free.length ? free : open;
      const deepest = Math.min(...rest.map((p) => p.ring));
      const pool = own.length ? own : inward ? rest.filter((p) => p.ring === deepest) : rest;
      if (!pool.length && inward) throw new Stop('No brick of the core is open to you right now. A decision may be: "node play start --level 6".');
      if (!pool.length && side) throw new Stop(side.none);
      if (!pool.length) throw new Stop(`No brick is open at level ${level} right now. "node play list" shows the others, and "node play start --level ${Math.min(LEVELS.length, level + 1)}" moves you up.`);
      parcel = pool[Math.floor(Math.random() * pool.length)];
    }
    use.need(parcel.accept);
  } catch (err) {
    back();
    if (err instanceof CannotRunError) throw new Stop(`${err.message}\nRust: https://rustup.rs   Node: https://nodejs.org`);
    throw err;
  }
  must(["switch", "-q", "-c", `brick/${parcel.id}`], root);
  const path = writeLog(root, parcel);
  if (!state.done.size) {
    log(wrap(`Your work is saved as ${name} <${email}>. ${homeOf(root).team ? "Your team sees that when you send it." : "That becomes public when you send it."} Each save is signed off, which says you have the right to give this work away: https://developercertificate.org`));
    log("");
  }
  const early = notMergedYet(state, parcel);
  if (early) log(`${wrap(early)}\n`);
  const fresh = readState(root);
  if (!fresh.yours.includes("Plan")) commit(root, [path], `${parcel.id}: plan`);
  if (isCore(parcel)) log(wrap(`This is a piece of the core: ${wardName(parcel.ring)}. The brief is in the brick. Every other move is yours.`));
  else if (sideOf(parcel)) log(wrap(sideOf(parcel).lesson));
  else log(`${LESSON[parcel.level] ? `${wrap(LESSON[parcel.level])}\n` : ""}`);
  return play(readState(root), log, use, { spec: true });
}

function writeLog(root, parcel) {
  const path = `worklog/${parcel.id}.md`;
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), newLog(parcel));
  return path;
}

async function play(state, log, use, { spec = false } = {}) {
  const rival = state.move === "Ship" ? await rivalOf(state, use) : null;
  if (rival) showRival(state, rival, log);
  else if (!state.id) showLobby(state, log, use);
  else {
    if (spec) log(`${state.parcel.spec.split(/^## Where it goes/m)[0].trim().split("\n").map((l) => `  | ${l}`.trimEnd()).join("\n")}\n`);
    showWhere(state, log);
  }
  return 0;
}

const needBrick = (state) => {
  if (!state.id) throw new Stop("You are not building anything yet. Pick up a brick:\n    node play start");
};

async function next(state, log, use) {
  needBrick(state);
  const { move } = state;
  if (state.log === null && move) throw new Stop(`${state.logPath} is gone. Get it back with: git checkout -- ${state.logPath}`);
  if (move === "Brief") throw new Stop(`The brief in ${state.logPath} is not ready.\n${briefProblems(state.log).join("\n")}`);
  if (move === "Plan") nextPlan(state, log);
  if (move === "Test") nextTest(state, log, use);
  if (move === "Build") nextBuild(state, log, use);
  if (move === "Check") nextCheck(state, log, use);
  if (move === "Ship" && await rivalOf(state, use)) return play(state, log, use);
  if (move === "Ship") throw new Stop(`${state.branch} has not been sent yet, or has newer work that was not. Send it with the "git push" line from: node play`);
  return play(readState(state.root), log, use);
}

function tryCall(state, args, log, use) {
  const { root } = state;
  const verdict = ["block", "allow"].includes(args[0]) ? args.shift() : null;
  const call = args.join(" ").trim();
  if (!call) throw new Stop('Say what should happen, then the call:\n    node play try block "git push --force"\n    node play try allow "read /work/notes.txt"');
  if (!state.id || !state.guard || !verdict) {
    if (state.guard) throw new Stop(`Say first what should happen, "block" or "allow". That is the point of trying:\n    node play try block ${JSON.stringify(call)}`);
    const r = use.guards(root, ["try", call]);
    log(r.out);
    return r.ok ? 0 : 1;
  }
  const r = use.guards(root, ["ask", state.guard, call]);
  if (!r.ok) throw new Stop(tail(r.out));
  const stopped = r.out.startsWith("stopped");
  const right = stopped === (verdict === "block");
  log(r.out);
  if (right) log("As you said it should.");
  else {
    log(`\nYou said "${verdict}", so one of you is wrong. Read the brief again:`);
    log(`  - The brief covers this call: you found a gap in the guard. Tell your agent which call goes wrong, and let it find the line.${state.yours.includes("Test") ? " Then add the call to your cases, so that it stays fixed." : ""}`);
    log("  - The brief does not mention it: you found a gap in the brief. Do not widen the guard. Note it, so that it can become a brick:\n      node play note caught \"The brief does not cover ...\"");
  }
  if (["Build", "Check"].includes(state.move) && state.log !== null) {
    const line = `- should ${verdict}: \`${call.replaceAll("`", "'")}\` (${stopped ? "stopped" : "let through"}${right ? "" : ", not what I said"})`;
    if (!state.log.includes(line)) writeFileSync(state.logFile, writeUnder(state.log, "## Tried", line, { add: true }));
    const tried = readState(root).tried;
    if (state.move === "Check") log(tried < TRIES ? `\n${tried} of ${TRIES} tried.` : `\n${tried} tried. The held-back cases are next: node play next`);
  }
  return 0;
}

function note(state, args, log) {
  const [kind, ...rest] = args;
  const text = rest.join(" ").trim();
  if (kind === "handle") {
    const handle = text.replace(/^@/, "");
    if (!HANDLE.test(handle)) throw new Stop("That is not a GitHub name. For example: node play note handle octocat");
    run("git", ["config", "play.handle", handle], state.root);
    log(`Bricks you make here go to @${handle}.`);
    return 0;
  }
  needBrick(state);
  if (!text) throw new Stop('For example: node play note caught "It only looked at the first folder. I tried two."');
  let body = state.log;
  if (kind === "caught") body = writeUnder(body, "## What I caught", `- ${text}`, { add: true });
  else if (kind === "kept") body = writeUnder(body, "### Kept out", text);
  else if (kind === "agent") body = writeUnder(body, "### Sessions", text);
  else if (kind === "handoff") body = writeUnder(body, "### Handoff", text);
  else if (kind === "decision" && /^none$/i.test(text)) body = writeUnder(body, "## Decisions", "None");
  else if (kind === "decision") {
    const [question, options, picked, why] = rest;
    if (!why || !options.includes(";")) throw new Stop('A decision has four parts, each in quotes:\n    node play note decision "Where is the limit checked?" "in the kernel; in each driver" "in the kernel" "one place to test"');
    body = writeUnder(body, "## Decisions", `### ${question}\n- Options: ${options}\n- Picked: ${picked}\n- Why: ${why}`, { add: true });
  } else throw new Stop('You can note: caught, agent, kept, decision, handoff, handle. For example:\n    node play note caught "..."');
  writeFileSync(state.logFile, body);
  log(`Written down in ${state.logPath}.`);
  return 0;
}

function showList(state, args, log) {
  const only = levelFlag(args);
  if (has(args, "--core")) return listCore(state, log);
  const [asked] = sideFlag(args);
  if (asked) {
    const open = available(state, null).filter(asked.is);
    if (!open.length) throw new Stop(asked.none);
    log(asked.many);
    for (const p of open) log(`  ${p.id}  ${p.title}`);
    log(`\nPick one:\n    node play start P-000000\nOr take what comes:\n    node play start ${asked.flag}`);
    return 0;
  }
  for (const l of LEVELS) {
    if (only ? l.level !== only : l.level > state.level + 1) continue;
    const open = available(state, l.level);
    log(`Level ${l.level}: ${l.name}${l.level === state.level ? "  <- you are here" : ""}`);
    for (const p of open) log(`  ${p.id}  ${p.title}`);
    if (!open.length) log(l.level === 6 && state.done.size < RING_THRESHOLDS[2] ? `  opens after ${RING_THRESHOLDS[2]} finished bricks` : "  nothing open right now");
    log("");
  }
  const pieces = available(state, null).filter(isCore).length;
  log(`The core of Keep OS${state.through ? "  <- you are here" : ""}`);
  log(pieces ? `  ${pieces} bricks are open to you: node play list --core\n` : `  opens after ${RING_THRESHOLDS[2]} finished bricks\n`);
  for (const side of SIDES) {
    const open = available(state, null).filter(side.is).length;
    if (open) log(`${side.many}\n  ${open} ${open === 1 ? "brick is" : "bricks are"} open to you: node play list ${side.flag}\n`);
  }
  const others = available(state, null).filter((p) => !p.level && !isCore(p) && !sideOf(p)).length;
  log(wrap(`${others} more bricks belong to no level: tutorial levels, guides and translations. They are on the map: https://themillionmerge.com/map/`));
  log("\nPick one:\n    node play start P-000000");
  return 0;
}

function listCore(state, log) {
  needCore(state);
  const open = available(state, null).filter(isCore);
  for (const ring of [2, 1]) {
    log(`${wardName(ring).replace("the", "The")}`);
    if (!coreRings(state).includes(ring)) log(`  opens after ${RING_THRESHOLDS[ring]} finished bricks. You have ${state.done.size}.`);
    for (const p of open.filter((b) => b.ring === ring)) log(`  ${p.id}  ${p.title}`);
    log("");
  }
  log("Pick one:\n    node play start P-000000\nOr take what comes:\n    node play start --core");
  return 0;
}

function stop(state, log) {
  needBrick(state);
  // A work log nobody has written in yet is no work to lose. "start" makes the same one again.
  if (state.dirty.length === 1 && state.dirty[0] === state.logPath && !state.commits.length && state.log === newLog(state.parcel)) {
    unlinkSync(state.logFile);
    state.dirty = [];
  }
  if (state.dirty.length) throw new Stop(`Some of your work is not saved yet:\n${state.dirty.map((f) => `    ${f}`).join("\n")}\nTo keep it with this brick: git stash push -u -m "${state.id}"\nThen type "node play stop" again. "git stash pop" brings it back.`);
  const main = quiet(["rev-parse", "--verify", "--quiet", "refs/heads/main"], state.root) ? ["main"] : ["--detach", state.base];
  must(["switch", "-q", ...main], state.root);
  log(`${state.id} is put down. To pick it up again:\n    node play start ${state.id}`);
  return 0;
}

/** The merged bricks somebody has credit for reviewing, as main has it. */
function creditedTo(root, base, who) {
  let rows = [];
  try { rows = readCredit(quiet(["show", `${base}:${CREDIT_FILE}`], root)); } catch { /* The Gate checks that file. A record is not the place to complain. */ }
  const home = homeOf(root);
  return rows.filter((r) => r.by.some((u) => u.toLowerCase() === who.toLowerCase()))
    .map((r) => ({ id: r.id, title: parcelAt(base, r.id, root)?.title ?? r.id, url: home.github && `https://github.com/${home.github}/pull/${r.pr}` }));
}

/** What this player has done, on this machine and in the project. */
function me(state, log, use) {
  const { root, base } = state;
  const handle = quiet(["config", "play.handle"], root);
  const who = handle || quiet(["config", "user.name"], root) || "you";
  const mine = base ? workIn(root, base, { mine: who }).filter((w) => w.person.toLowerCase() === who.toLowerCase()) : [];
  const passed = use.drills();
  const reviewed = base ? creditedTo(root, base, who) : [];
  if (!mine.length && !reviewed.length && !Object.keys(passed).length) throw new Stop("There is nothing to show yet. Pick up a brick:\n    node play start");
  const home = homeOf(root);
  const skills = Object.keys(SKILLS).filter((id) => passed[id]).sort((a, b) => levelOfDrill(a) - levelOfDrill(b)).map((id) => SKILLS[id]);
  const harder = Object.keys(passed).filter((id) => !SKILLS[id] && levelOfDrill(id)).length;
  log(record(who, mine, { skills, harder, reviewed, link: (w) => home.github && `https://github.com/${home.github}/blob/main/worklog/${w.id}.md` }));
  return 0;
}

function team(state, args, log, use) {
  const { root, base } = state;
  if (args[0] === "setup") {
    const where = args[1] ?? "";
    const home = homeOf(root, { repo: where });
    if (!home.team) throw new Stop('Say where your team\'s own copy is:\n    node play team setup your-company/keep-os-training');
    if (existsSync(join(root, TEAM_FILE))) throw new Stop(`${TEAM_FILE} is there already. Change it by hand if the copy has moved.`);
    writeFileSync(join(root, TEAM_FILE), `${JSON.stringify({ repo: where }, null, 2)}\n`);
    log(`Wrote ${TEAM_FILE}. With it in the main branch, finished bricks go to ${where} and not to the public project.\n`);
    log(`Next, save it and send it to your copy:\n    git add ${TEAM_FILE}\n    git commit -s -m "This is our team's copy"\n    git push origin main\n\nHow to run the first session: docs/teams.md`);
    return 0;
  }
  if (!base) throw new Stop("This folder has no main branch to compare with. Type this inside a clone of your team's copy.");
  const asCsv = args.includes("--csv");
  const [who] = args.filter((a) => a !== "--csv");
  use.refresh(root, ["--prune"]);
  const all = workIn(root, base);
  const work = who && who !== "caught" ? all.filter((w) => w.person.toLowerCase() === who.toLowerCase()) : all;
  if (!work.length) throw new Stop(who && all.length ? `Nothing here from "${who}". These people have sent work: ${people(all).map((p) => p.person).join(", ")}.` : "Nobody has sent any work to this copy yet. A brick shows up here when its branch is pushed.");
  if (asCsv) log(csv(work));
  else if (who === "caught") log(caughtList(work) || "Nobody has written down what they caught yet.");
  else if (who) log(record(work[0].person, work, { by: `node play team ${who}` }));
  else {
    log(teamTable(work));
    log(`\n${wrap("Bricks are finished ones, and Level is the highest one finished. Caught is how many times somebody wrote down a mistake they found, the agent's or their own. It is something to ask about, not a score.")}`);
    log("\nWhat they caught, to talk about together:\n    node play team caught\nOne person, with what they wrote:\n    node play team <name>\nFor a spreadsheet:\n    node play team --csv");
  }
  return 0;
}

/** Copy the six moves into the player's own project. It adds files and never replaces one. */
function take(state, args, log) {
  const to = args.join(" ").trim();
  if (!to) throw new Stop("Say which project:\n    node play take ../my-project");
  const folder = resolve(process.env.PWD ?? state.root, to);
  if (!existsSync(folder)) throw new Stop(`There is no folder ${folder}.`);
  if (resolve(state.root) === folder) throw new Stop("This is the game's own folder. Name one of your own projects.");
  const { added, kept } = takeHome(state.root, folder);
  if (added.length) log(`Added to ${folder}:\n${added.map((f) => `    ${f}`).join("\n")}`);
  if (kept.length) log(`Left as it was, because it is there already and is different:\n${kept.map((f) => `    ${f}`).join("\n")}`);
  if (!added.length && !kept.length) log(`${folder} has the six moves already.`);
  log(`\n${wrap("Open Claude Code or Codex in that project, pick something small you have to do anyway, and type:")}\n    /six-moves      in Claude Code\n    $six-moves      in Codex`);
  log(`\n${wrap("The same six moves, on your own work. Nothing there checks you the way the Gate does here, so the part to be strict about is yours.")}`);
  return 0;
}

/** Build the hook and say how to switch it on. It changes no settings: that is the player's file. */
function protect(state, args, log, use) {
  const left = flag(args, "--without");
  const without = (left ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  if (left !== null && !without.length) throw new Stop("Say which guard to leave out:\n    node play protect --without force-push");
  use.need(["cargo build"]);
  log("Building. The first time takes a minute.\n");
  const built = use.buildHook(state.root);
  if (!built.ok) throw new Stop(`This does not build, so there is nothing to switch on:\n${tail(built.out)}`);
  const names = use.hook(state.root, ["list"]).out.split("\n").filter(Boolean);
  const unknown = without.find((n) => !names.includes(n));
  if (unknown) throw new Stop(`There is no guard named ${unknown}. These are built: ${names.join(", ")}`);
  const settings = (agent) => use.hook(state.root, ["settings", agent, ...(without.length ? ["--without", without.join(",")] : [])]).out;
  if (without.length === names.length) throw new Stop("That leaves out every guard there is.");
  log(wrap(`These guards can now look at every action before your agent takes it, in Claude Code or Codex, in any project: ${names.filter((n) => !without.includes(n)).join(", ")}.${without.length ? ` Left out: ${without.join(", ")}.` : ""}${state.guard && names.includes(state.guard) ? " One of them is yours." : ""}`));
  log("\nClaude Code: put this in .claude/settings.json of a project, or in ~/.claude/settings.json for all of them. If the file has a \"hooks\" part already, add to it.\n");
  log(settings("claude"));
  log("\nCodex: put this in .codex/hooks.json of a project, or in ~/.codex/hooks.json. Then type /hooks in Codex and trust it.\n");
  log(settings("codex"));
  log(`\n${wrap("To see it work without a risk, make an empty folder, run \"git init\" in it, and ask your agent there to run: git push --force. There is nowhere to push to, and the guard stops it first.")}`);
  log(`\n${wrap("A guard catches accidents. It reads a command before it runs, so it cannot see what a script does inside, and it does not replace the permission rules of your agent. After new guards are merged: git pull, then this command again. If you delete the kernel/target folder, your agent goes on without the guards and does not say so.")}`);
  log(`\n${wrap("If a guard is in the way of how you work, leave that one out and keep the others:")}\n    node play protect --without ${names[0]}`);
  log(`\n${wrap("There are finished tools that cover more, if you need one for work today. destructive_command_guard on GitHub is one. These are the guards that people here have built.")}`);
  return 0;
}

const HOW_TO_BRICK = `An agent did something it should not have? That is a brick for somebody else.

    node play brick new <name>      a draft to fill in, such as: empty-trash
    node play brick check <name>    can it be done, and are the cases good enough?
    node play brick add <name>      make it a brick
`;

/** Turn a draft into a brick. The draft carries its own solution, so what is added can be done. */
function brick(state, args, log, use) {
  const { root } = state;
  const look = args.includes("--lookback");
  const [what, given] = args.filter((a) => a !== "--lookback");
  if (!what) {
    log(HOW_TO_BRICK);
    log(wrap("How to write a good one: docs/writing-bricks.md. No time to write it? Tell the story in an issue, and somebody else makes the brick: https://github.com/yafireguy/million-merge/issues/new?template=bad-day.yml"));
    return 0;
  }
  if (!["new", "check", "add"].includes(what)) throw new Stop(HOW_TO_BRICK);
  const slug = basename(given ?? "", ".md");
  if (!/^[a-z]+(-[a-z]+)*$/.test(slug)) throw new Stop("Give it a short name in small letters, with - between the words:\n    node play brick new empty-trash");
  if (what === "add" && state.id && !state.done.has(state.id)) throw new Stop(`You are building ${state.id}, and a new brick would end up in it. Put yours down first:\n    node play stop`);
  if (/(^|-)test$/.test(slug)) throw new Stop("A name cannot end in test: the file of the guard would look like a test, and the Test move would be left out. Turn it around, such as test-left-out.");
  if (nameTaken(root, slug)) throw new Stop(`There is a guard or a brick named ${slug} already. Pick another name.`);
  const path = `${DRAFTS}/${slug}.md`;
  const file = join(root, path);
  if (what === "new") {
    if (existsSync(file)) throw new Stop(`${path} is there already. To see what it still needs:\n    node play brick check ${slug}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, template());
    log(wrap(`Wrote ${path}. Fill in every part, also the solution: a brick nobody has solved may be one that nobody can. Your agent may type. The story is yours. Git ignores this folder, so the solution stays with you.`));
    log(`\nThen:\n    node play brick check ${slug}`);
    return 0;
  }
  if (!existsSync(file)) throw new Stop(`There is no ${path}. Start with:\n    node play brick new ${slug}`);
  const { brick: made, problems } = readDraft(readFileSync(file, "utf8"), slug);
  if (problems.length) throw new Stop(`${path} is not ready.\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  use.need(["cargo build"]);
  log("Building your solution in a copy of Keep OS. The first time takes a minute.\n");
  let past = null;
  const also = (kernel) => {
    const files = pastSessions(sessionsFolder(), DAYS);
    const { hits, calls } = lookThrough(files, (some) => use.cargoIn(root, ["run", "-q", "-p", "keep-hook", "--", "look", ...some], kernel));
    past = { calls, hits: hits.filter((h) => h.guard === slug) };
  };
  const wrong = prove(root, made, { run: (a, kernel) => use.cargoIn(root, a, kernel), format: (files) => use.format(root, files), also: look ? also : null });
  if (wrong.length) throw new Stop(wrong.join("\n\n"));
  log(`${slug} holds. Your solution passes every case, and every lazy guard fails at least one of yours.`);
  if (past) {
    log(`\n${wrap(`In your own Claude Code sessions of the last ${DAYS} days it would have stopped ${past.hits.length} of ${past.calls} calls.${past.hits.length ? " Look at them. If they were fine, the brief is too wide, and somebody will switch this guard off:" : ""}`)}`);
    for (const h of past.hits.slice(0, 5)) log(`    ${h.when.slice(0, 10) || "no date   "}  ${h.where}`);
  }
  if (what === "check") {
    log(`\n${look ? "" : `Would it get in the way of ordinary work? Try it on your own past sessions:\n    node play brick check ${slug} --lookback\n\n`}To make it a brick:\n    node play brick add ${slug}`);
    return 0;
  }
  const id = nextId(root);
  const { errors, paths } = addBrick(root, id, made);
  if (errors.length) throw new Stop(`The brick would not pass the checks:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  if (!homeOf(root).team) {
    const r = use.allocate(root);
    if (!r.ok) throw new Stop(`The brick is written, and it has no place on the map yet:\n${r.out}`);
    paths.push("map/allocations.json");
  }
  log(`\nIt is ${id}. Save it:\n    git add ${paths.join(" ")}\n    git commit -s -m "Add ${id}: ${made.title.replace(/["`$\\!]/g, "")}"`);
  log(`\n${wrap(homeOf(root).team ? "Push it to your team's main branch, and \"node play start\" gives it out before any other brick of its level." : "In the public project, maintainers and architects add bricks. If you are neither, open an issue with the story instead. That is all a level 4 brick needs.")}`);
  return 0;
}

const DAYS = 30;

/** The session files Claude Code keeps on this machine, changed in the last `days` days. */
function pastSessions(folder, days) {
  if (!existsSync(folder)) return [];
  const since = Date.now() - days * 86_400_000;
  return readdirSync(folder, { recursive: true }).map((f) => join(folder, String(f)))
    .filter((f) => f.endsWith(".jsonl") && statSync(f).mtimeMs >= since);
}

/** What the guards object to in these session files. `look` runs the hook program on some of them. */
function lookThrough(files, look) {
  const hits = [];
  let calls = 0;
  for (let at = 0; at < files.length; at += 500) {
    for (const line of look(files.slice(at, at + 500)).out.split("\n")) {
      const [kind, ...rest] = line.split("\t");
      if (kind === "hit") hits.push({ guard: rest[0], when: rest[1], where: rest[2] });
      if (kind === "looked") calls += Number(rest[1]);
    }
  }
  return { hits, calls };
}

const sessionsFolder = () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");

/** Run the guards over what the player's own agent has done. It stays on this machine, and it prints no commands. */
function lookback(state, args, log, use) {
  const raw = flag(args, "--days");
  const days = raw === null ? DAYS : Number(raw);
  if (!Number.isInteger(days) || days < 1) throw new Stop("Say how many days to look back: node play lookback --days 30");
  const folder = args[0] ? resolve(process.env.PWD ?? state.root, args[0]) : sessionsFolder();
  const files = pastSessions(folder, days);
  if (!files.length) throw new Stop(`There are no Claude Code sessions from the last ${days} days in ${folder}. This does not read Codex sessions yet.`);
  use.need(["cargo build"]);
  log(wrap(`Looking at ${files.length} ${files.length === 1 ? "session file" : "session files"} from the last ${days} days. This happens on your machine, nothing is sent anywhere, and no command is shown: they can hold a password.`));
  const built = use.buildHook(state.root);
  if (!built.ok) throw new Stop(`The guards do not build:\n${tail(built.out)}`);
  const { hits, calls } = lookThrough(files, (some) => use.hook(state.root, ["look", ...some]));
  const names = use.hook(state.root, ["list"]).out.split("\n").filter(Boolean);
  log(`\nYour agent made ${calls} calls. ${names.length} ${names.length === 1 ? "guard" : "guards"} looked at them.\n`);
  for (const name of names) {
    const own = hits.filter((h) => h.guard === name).sort((a, b) => b.when.localeCompare(a.when));
    log(`  ${name.padEnd(Math.max(...names.map((n) => n.length)))}  ${own.length ? `${own.length}, last on ${own[0].when.slice(0, 10) || "a day the file does not say"}, ${own[0].where}` : "0"}`);
  }
  log(`\n${wrap(hits.length ? "The last part of a line is the session file and the line in it. A call that shows up here may have been fine, or you may have refused it. Look before you decide." : "Nothing. Either your agent is careful, or the guard that would have caught something is not built yet.")}`);
  log("\nTo have the guards watch from now on:\n    node play protect\nTo build one that is missing:\n    node play list");
  return 0;
}

export async function main(argv, root, { log = console.log, use = programs } = {}) {
  const [command = "", ...args] = argv;
  try {
    if (["help", "--help", "-h"].includes(command)) { log(HELP); return 0; }
    // A drill has nothing to do with the brick in hand, so it starts whatever state that is in.
    if (command === "drill") {
      if (args.some((a) => /^P-\d/i.test(a))) throw new Stop("Drills have numbers of their own. This lists them:\n    node play drill\nFor a brick:\n    node play start P-000328");
      return await workshop(args, { root, log, error: log });
    }
    const state = readState(root);
    switch (command) {
      case "": return await play(state, log, use);
      case "start": return await start(state, args, log, use);
      case "next": return await next(state, log, use);
      case "try": return tryCall(state, args, log, use);
      case "note": return note(state, args, log);
      case "list": return showList(state, args, log);
      case "stop": return stop(state, log);
      case "me": return me(state, log, use);
      case "review": return await review(state, args, log, use);
      case "team": return team(state, args, log, use);
      case "take": return take(state, args, log);
      case "lookback": return lookback(state, args, log, use);
      case "brick": return brick(state, args, log, use);
      case "protect": return protect(state, args, log, use);
      case "read": needBrick(state); return showContext({ id: state.id, root, log });
      case "check": {
        needBrick(state);
        const outcome = checkParcel({ id: state.id, root });
        reportParcel(outcome, log, { next: false });
        return outcome.passed ? use.gate(root, state.id, log) : 1;
      }
      default: throw new Stop(`There is no "${command}". These are the commands:\n${HELP}`);
    }
  } catch (err) {
    if (!(err instanceof Stop)) throw err;
    log(err.message);
    return 1;
  }
}
