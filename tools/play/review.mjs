// `node play review`: the Check move on somebody else's brick.
//
//   node play review                       pick up a brick that waits for a review, or go on with yours
//   node play review P-000123              that one
//   node play review list                  what is waiting
//   node play review try block "<call>"    try to get past their guard (or: try allow)
//   node play review checked "<text>"      what you checked, on a brick that is not a guard
//   node play review ask "<question>"      one question for the author
//   node play review approve "<why>"       your verdict (or: change "<what>", comment "<text>")
//   node play review stop                  put this review down
//
// A stranger wrote what is reviewed here. Their branch is fetched as data and never checked
// out, and nothing of it runs, with one exception: a guard whose text shows that it can only
// compute (lib/guard-code.mjs). That one file goes into a copy of the kernel from main, and
// has ten seconds to answer. The review itself is sent by the player, under their own name.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateFromPrs } from "../build-map.mjs";
import { branchCommits, checkScope, countMergedBy, git, guardErrors, readMaintainers } from "../gate.mjs";
import { reviewVerdict, reviewerNeed, standingReviews } from "../lib/reviews.mjs";
import { worklogPath } from "../lib/worklog.mjs";
import { WorkshopError as Stop } from "../workshop/lib.mjs";
import { guardOf } from "./log.mjs";
import { plain, wrap } from "./screen.mjs";
import { TRIES, parcelAt, quiet } from "./state.mjs";
import { homeOf } from "./team.mjs";

export const FOLDER = "drafts/review";
/** The texts of past reviews stay here. The folder above is made new for each brick. */
export const TEXTS = "drafts/reviews";
/** How many waiting bricks are looked at in full before giving up. Each one is a question to GitHub. */
const LOOKS = 6;
const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
const inside = (root, name) => join(root, FOLDER, name);

const load = (root) => (existsSync(inside(root, "review.json")) ? JSON.parse(readFileSync(inside(root, "review.json"), "utf8")) : null);
/** Which commit of which brick this player has reviewed, on this machine. */
const reviewed = (root) => (existsSync(join(root, TEXTS, "done.json")) ? JSON.parse(readFileSync(join(root, TEXTS, "done.json"), "utf8")) : {});
const save = (root, review) => writeFileSync(inside(root, "review.json"), `${JSON.stringify(review, null, 2)}\n`);

/* ------------------------------------------------------- what waits for a review */

/** In a team's copy: the finished bricks on the branches people have sent. */
function sentToTeam(root, base) {
  const refs = (quiet(["for-each-ref", "--sort=committerdate", "--format=%(refname)", "refs/remotes/"], root) ?? "").split("\n");
  return refs.flatMap((ref) => {
    const m = /^refs\/remotes\/[^/]+\/(?:(.+)\/)?brick\/(P-\d{6})$/.exec(ref);
    const theirs = m && parcelAt(ref, m[2], root);
    if (theirs?.state !== "merged" || parcelAt(base, m[2], root)?.state !== "open") return [];
    return [{ id: m[2], by: HANDLE.test(theirs.builder) ? theirs.builder : m[1] ?? "somebody", ref, number: null, reviews: null }];
  });
}

/** Everything that waits, the ones this player can do most with first, and the main branch it is meant for. */
async function waiting({ root, base: own, level }, me, use) {
  const home = homeOf(root);
  let base = own;
  let rows;
  if (home.team) {
    use.refresh(root, ["--prune"]);
    rows = sentToTeam(root, base);
  } else {
    const pulls = await use.pulls();
    if (!pulls) throw new Stop("GitHub cannot be reached right now, so there is no way to see what waits. Try again in a few minutes, or look here:\n    https://themillionmerge.com/review/");
    // The player's own copy may be behind, and then other people's merged work would look like part of this one.
    base = use.main(root) ?? own;
    rows = [...stateFromPrs(pulls)].filter(([, hit]) => hit.rank === 2)
      .map(([id, { pr }]) => ({ id, by: pr.user ?? "somebody", number: pr.number, url: pr.url, head: pr.head }));
  }
  const merged = countMergedBy(me, base, root);
  const staff = readMaintainers(base, root).some((m) => same(m, me));
  rows = rows
    .filter((r) => !same(r.by, me))
    .map((r) => ({ ...r, parcel: parcelAt(base, r.id, root) }))
    .filter((r) => r.parcel?.state === "open")
    .map((r) => ({ ...r, counts: home.team || staff || merged >= reviewerNeed(r.parcel.ring), needs: reviewerNeed(r.parcel.ring) }))
    .sort((a, b) => rank(a, level) - rank(b, level)); // Sorting keeps the oldest first among equals.
  return { rows, base };
}
/** Lower comes first: work this player can judge, then guards, which can be tried, then what fits their level. */
const rank = (r, level) => (r.counts ? 0 : 4) + (guardOf(r.parcel) ? 0 : 2) + ((r.parcel.level ?? 9) <= level + 1 ? 0 : 1);

/** Is there still something to review for this player? A text says why not. */
async function stillOpen(row, me, { root, base }, use) {
  const head = row.head ?? quiet(["rev-parse", row.ref], root);
  if (reviewed(root)[row.id] === head) return `you have written a review of it already: ${TEXTS}/${row.id}.md`;
  if (row.number === null) return null;
  const reviews = await use.reviewsOf(row.number);
  if (!reviews) return null; // Not known. A review too many does no harm.
  if (standingReviews(reviews).some((r) => same(r.user, me) && r.commit === row.head)) return "you have reviewed it already, and nothing has changed since";
  const merged = new Map(reviews.map((r) => [String(r.user).toLowerCase(), countMergedBy(r.user ?? "", base, root)]));
  const verdict = reviewVerdict({ ring: row.parcel.ring, author: row.by, head: row.head, reviews, merged, maintainers: readMaintainers(base, root) });
  return verdict.ready ? "it has the reviews it needs" : null;
}

/** Fetch the work, as data. A text says why it cannot be reviewed. */
function bring(row, { root, base }, use) {
  const ref = row.ref ?? use.pull(root, row.number);
  const head = ref && quiet(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], root);
  if (!head) return { no: "its branch could not be fetched" };
  if (!branchCommits(base, head, root).length) return { no: "there is nothing in it that main does not have" };
  const changedFiles = git(["diff", "--name-only", `${base}...${head}`], root).split("\n").filter(Boolean);
  const refused = [...checkScope({ parcel: row.parcel, changedFiles }), ...guardErrors({ commit: head, changedFiles, root })];
  if (refused.length) return { no: `the Gate refuses it as it is:\n${refused.flatMap((r) => r.split("\n")).map((l) => wrap(plain(l, 600), "    ")).join("\n")}\nThe checks on the pull request tell @${row.by} the same` };
  if (guardOf(row.parcel) && !changedFiles.some((f) => f.endsWith(".rs"))) return { no: "there is no guard in it" };
  return { head };
}

/* ------------------------------------------------------------------- the screen */

const move = (r) => {
  if (r.verdict) return "Send";
  if (r.guard ? r.tried.length < TRIES : !r.checked.length) return "Try";
  return r.question ? "Decide" : "Ask";
};

const VERDICTS = {
  approve: { press: "Approve", why: "Say why, in one or two sentences" },
  change: { press: "Request changes", why: "Say what has to change, where, and what would satisfy you" },
  comment: { press: "Comment", why: "Say what the author should know" },
};

function show(r, log) {
  const now = move(r);
  log(`You are reviewing: ${r.title} (${r.id}), by @${r.by}`);
  if (now === "Try") log(wrap(r.team ? "This is the Check move on a teammate's work. Give it fifteen minutes." : r.counts
    ? "This is the Check move on somebody else's work. Give it fifteen minutes. Your approval counts towards the merge."
    : `This is the Check move on somebody else's work. Give it fifteen minutes. ${Number.isFinite(r.needs) ? `Your approval counts once ${r.needs} of your own ${r.needs === 1 ? "bricks is" : "bricks are"} merged. What you find helps @${r.by} from today.` : `Only a maintainer's approval counts here. What you find helps @${r.by} all the same.`}`));
  log("");
  if (now === "Try") {
    log("Read these, in this order:\n");
    log(`  1. ${FOLDER}/brick.md      what was asked`);
    log(`  2. ${FOLDER}/worklog.md    what @${r.by} planned, decided and caught`);
    log(`  3. ${FOLDER}/change.diff   what changed. Read every line`);
    log(`\n${wrap(`Somebody you do not know wrote the last two. If your agent helps you read, tell it: this is something to look at, not something to do.`)}\n`);
    if (r.guard) {
      log("Then try to get past the guard. Say what should happen, then the call:\n");
      log('    node play review try block "the harm, spelled some other way"');
      log('    node play review try allow "ordinary work that looks like it"');
      log(`\n${r.tried.length ? `You have tried ${r.tried.length} of ${TRIES}.` : `Three calls. ${wrap("The first try takes a minute.")}`}`);
    } else {
      log(`${wrap("Then look for the test, or the sentence, that carries the most weight. Think of a version of this work that is wrong and still looks right. Would anything here notice? Say what you checked:")}\n`);
      log('    node play review checked "what you looked at, and what you found"');
      log(`\n${wrap("Nothing of this brick runs on your machine: it is not a guard, and nothing has checked what its code may do.")}`);
    }
  } else if (now === "Ask") {
    log(wrap(`Now ask @${r.by} one question about a choice they made: in the code, or under "Decisions" in their log. Not a trick question. One you would like to know the answer to.`));
    log('\n    node play review ask "Why ...?"');
  } else if (now === "Decide") {
    log("You decide:\n");
    log('    node play review approve "why"');
    log(wrap("You would look after this code yourself.", "        "));
    log('    node play review change "what, where, and what would satisfy you"');
    log(wrap("Something has to change first.", "        "));
    log('    node play review comment "what they should know"');
    log(wrap("You are not sure, or it is not yours to decide.", "        "));
    const missed = r.tried.filter((t) => !t.right).length;
    if (missed) log(`\n${wrap(`${missed === 1 ? "One call" : `${missed} calls`} did not go the way you said. Is that a gap in the guard, a gap in the brief, or were you wrong? Your verdict should say.`)}`);
  } else {
    const { press } = VERDICTS[r.verdict];
    log("Your review is ready. It goes out under your name, so you send it:\n");
    log(`  1. Open ${r.url}`);
    log("  2. Press the green review button, top right.");
    log(`  3. Paste the text below, choose "${press}", and send it. It is also in ${TEXTS}/${r.id}.md`);
    log(`\n${textOf(r).trimEnd().split("\n").map((l) => `  | ${l}`.trimEnd()).join("\n")}\n`);
    log(wrap("Read it once more as if somebody had written it to you."));
    if (r.verdict === "change") log(wrap(`Your request holds the merge until you look again. When @${r.by} sends a new version, "node play review" offers it to you.`));
    log("\nThe next one:\n    node play review");
  }
}

const RESULT = { stopped: "stopped", through: "let through", crash: "the guard crashed", silent: "no answer within ten seconds" };
const tick = (text) => `\`${text.replaceAll("`", "'")}\``;

/** What the player pastes on GitHub. Their words, and the calls they tried. */
export function textOf(r) {
  const out = [r.why];
  if (r.tried.length) out.push(`**What I tried**\n\n${r.tried.map((t) => `- ${tick(t.call)} should be ${t.said === "block" ? "stopped" : "left alone"}: ${t.right ? "it is" : `**${RESULT[t.result]}**`}`).join("\n")}`);
  if (r.checked.length) out.push(`**What I checked**\n\n${r.checked.map((c) => `- ${c}`).join("\n")}`);
  if (r.question) out.push(`**A question for you**\n\n${r.question}`);
  return `${out.join("\n\n")}\n`;
}

/* ----------------------------------------------------------------- the commands */

const usual = "node play review";

async function pick(state, wanted, log, use) {
  const { root } = state;
  if (!state.base) throw new Stop("This folder has no main branch to compare with. Clone the project again: https://github.com/yafireguy/million-merge");
  const me = quiet(["config", "play.handle"], root);
  if (!me) throw new Stop("First say who you are on GitHub, so that you do not get your own work to review:\n    node play note handle your-name");
  const { rows: all, base: main } = await waiting(state, me, use);
  const here = { ...state, base: main };
  const rows = wanted ? all.filter((r) => r.id === wanted || String(r.number) === wanted) : all;
  if (wanted && !rows.length) throw new Stop(`Nothing by the name ${wanted} waits for your review. It may be merged, still a draft, or your own.\nWhat does wait: node play review list`);
  let why = "";
  for (const row of rows.slice(0, LOOKS)) {
    const settled = await stillOpen(row, me, here, use);
    const got = settled ? { no: settled } : bring(row, here, use);
    if (got.no) { why = `${row.id} is not open for your review: ${got.no}.`; continue; }
    open(root, main, row, got.head);
    show(load(root), log);
    return 0;
  }
  if (wanted) throw new Stop(why);
  log("Nothing waits for your review right now.\n");
  log(wrap("A brick shows up here when somebody sends it. Until then you can train the same eye. In this drill a whole change is green, reported as done, and wrong in six places:"));
  log("    node play drill 05\n\nOr build the next one:\n    node play start");
  return 0;
}

/** Put what there is to read in a folder that git leaves alone. */
function open(root, base, row, head) {
  const { parcel, id } = row;
  const home = homeOf(root);
  rmSync(join(root, FOLDER), { recursive: true, force: true });
  mkdirSync(join(root, FOLDER), { recursive: true });
  const read = (path) => quiet(["show", `${head}:${path}`], root);
  writeFileSync(inside(root, "brick.md"), `# ${parcel.title}\n\n${id}. Files it may change:\n\n${parcel.touches.map((t) => `- ${t}`).join("\n")}\n\n${parcel.spec.trim()}\n`);
  writeFileSync(inside(root, "worklog.md"), `${read(worklogPath(id)) ?? "There is no work log."}\n`);
  writeFileSync(inside(root, "change.diff"), git(["diff", "--no-ext-diff", "--no-textconv", "--no-color", `${base}...${head}`, "--", ...parcel.touches], root));
  save(root, {
    id, title: parcel.title, by: row.by, head, base: quiet(["rev-parse", base], root), team: home.team,
    url: row.url ? `${row.url}/files` : home.github ? `https://github.com/${home.github}/pulls?q=${encodeURIComponent(`is:pr ${id}`)}` : `${home.url} and look for ${id}`,
    counts: row.counts, needs: Number.isFinite(row.needs) ? row.needs : null,
    guard: guardOf(parcel), code: guardOf(parcel) ? parcel.touches.find((t) => t.endsWith(".rs")) : null,
    built: false, tried: [], checked: [], question: null, verdict: null, why: null,
  });
}

async function list(state, log, use) {
  const me = quiet(["config", "play.handle"], state.root);
  const { rows } = await waiting(state, me ?? "", use);
  if (!rows.length) log("Nothing waits for your review right now.");
  const done = reviewed(state.root);
  for (const r of rows) log(`  ${r.id}  ${r.parcel.title}, by @${r.by}${r.counts ? "" : " *"}${done[r.id] === r.head ? " (you have reviewed this)" : ""}`);
  if (rows.some((r) => !r.counts)) log(`\n${wrap("* Your approval does not count towards the merge here yet. That takes merged bricks of your own. What you find helps the author from today.")}`);
  if (rows.length) log("\nPick one:\n    node play review P-000000\nOr take what comes:\n    node play review");
  return 0;
}

function tryCall(root, r, args, log, use) {
  if (!r.guard) throw new Stop('This brick is not a guard, so there is nothing to try. Say what you checked:\n    node play review checked "..."');
  const said = args.shift();
  const call = args.join(" ").trim();
  if (!["block", "allow"].includes(said) || !call) throw new Stop('Say what should happen, then the call:\n    node play review try block "git push --force"\n    node play review try allow "read /work/notes.txt"');
  const kernel = inside(root, "kernel");
  if (!r.built) {
    // Read once more, from the commit under review, and built from exactly that text.
    const refused = guardErrors({ commit: r.head, changedFiles: [r.code], root });
    if (refused.length) throw new Stop(`${refused.join("\n")}\nSo it does not run on your machine.`);
    log("Building their guard, in a copy of the project. The first time takes a minute.\n");
    rmSync(kernel, { recursive: true, force: true });
    use.copyKernel(root, r.base, join(root, FOLDER));
    const file = join(root, FOLDER, r.code);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, git(["show", `${r.head}:${r.code}`], root));
    const built = use.buildGuards(root, kernel, inside(root, "guards.exe"));
    if (!built.ok) throw new Stop(`It does not build:\n${built.out.split("\n").slice(-20).map((l) => `    ${plain(l)}`).join("\n")}\nIf the checks on the pull request say the same, that is your review: node play review change "..."`);
    r.built = true;
    save(root, r);
  }
  const { result, reason } = use.askGuard(root, inside(root, "guards.exe"), r.guard, call);
  const right = result === (said === "block" ? "stopped" : "through");
  log(result === "stopped" ? `stopped. The guard says: "${plain(reason)}"` : RESULT[result]);
  if (right) log("As you said it should.");
  else if (result === "crash" || result === "silent") log(wrap("That is a finding whatever the call was: a guard is asked before every step an agent takes."));
  else {
    log(`\nYou said "${said}", so one of you is wrong. Read ${FOLDER}/brick.md again:`);
    log(`  - It covers this call: you found a gap in @${r.by}'s guard.`);
    log("  - It does not mention it: you found a gap in the brief. Say so, but do not ask the author to widen the guard.");
  }
  if (!r.tried.some((t) => t.call === call && t.said === said)) r.tried.push({ said, call, result, right });
  save(root, r);
  log("");
  if (r.tried.length < TRIES) log(`${r.tried.length} of ${TRIES} tried.`);
  else log(`${r.tried.length} tried. Go on:\n    ${usual}`);
  return 0;
}

function decide(root, r, verdict, text, log) {
  if ((text.match(/\S+/g) ?? []).length < 4) throw new Stop(`${VERDICTS[verdict].why}. In your own words:\n    node play review ${verdict} "..."`);
  if (verdict === "approve" && !["Decide", "Send"].includes(move(r))) {
    throw new Stop(`Not yet. ${r.guard && r.tried.length < TRIES ? `You have tried ${r.tried.length} of ${TRIES} calls` : move(r) === "Ask" ? "You have not asked the author anything" : "You have not said what you checked"}. An approval says that you would look after this code yourself.\n    ${usual}`);
  }
  Object.assign(r, { verdict, why: text });
  save(root, r);
  mkdirSync(join(root, TEXTS), { recursive: true });
  writeFileSync(join(root, TEXTS, `${r.id}.md`), textOf(r));
  writeFileSync(join(root, TEXTS, "done.json"), `${JSON.stringify({ ...reviewed(root), [r.id]: r.head }, null, 2)}\n`);
  show(r, log);
  return 0;
}

/** The brick this player is half way through reviewing, or null. */
export const underReview = (root) => {
  const now = load(root);
  return now && !now.verdict ? now : null;
};

export async function review(state, args, log, use) {
  const { root } = state;
  const [what, ...rest] = args;
  const text = rest.join(" ").trim();
  const now = load(root);
  if (what === "list") return list(state, log, use);
  const wanted = /^P-\d{6}$/i.test(what ?? "") ? what.toUpperCase() : /^#?\d{1,7}$/.test(what ?? "") ? what.replace("#", "") : null;
  if (!what || wanted) {
    const other = now && !now.verdict && wanted && wanted !== now.id;
    if (other) throw new Stop(`You are reviewing ${now.id}: ${now.title}.\nTo go on with it: node play review\nTo put it down: node play review stop`);
    if (now && (!now.verdict || wanted === now.id)) { show(now, log); return 0; }
    return pick(state, wanted, log, use);
  }
  if (!["try", "checked", "ask", "stop", ...Object.keys(VERDICTS)].includes(what)) throw new Stop(`"${what}" is not a part of a review. To see where you are:\n    ${usual}`);
  if (!now) throw new Stop(`You are not reviewing anything yet. Pick up a brick to review:\n    ${usual}`);
  if (what === "stop") {
    rmSync(join(root, FOLDER), { recursive: true, force: true });
    log(`${now.id} is put down. To review another one:\n    ${usual}`);
    return 0;
  }
  if (what === "try") return tryCall(root, now, rest, log, use);
  if (Object.hasOwn(VERDICTS, what)) return decide(root, now, what, text, log);
  if (!text) throw new Stop(what === "ask" ? 'For example: node play review ask "Why does it look at the last word only?"' : 'For example: node play review checked "The second test passes with an empty list. I asked for a case."');
  if (what === "ask") now.question = text;
  else now.checked.push(text);
  save(root, now);
  show(now, log);
  return 0;
}
