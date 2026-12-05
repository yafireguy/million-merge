// The answer key for drill 05: the six defects planted in the change under review, and
// where each one is in the files of the start commit. The work folder never holds this file.
//
// `from` and `to` are line numbers in the file as it is in start/. `marker` is text those
// lines must contain: the tests use it to prove the key still points at the right lines.
// `found` is shown when a finding matches. `missed` is the hint shown when none does: it
// says where to look or how to look, and never the line.

/** A finding may be this many lines above or below a defect and still count. */
export const SLACK = 2;

/** A finding that names more lines than this in one go has not named a line. */
export const WIDEST = 10;

/**
 * Files a finding may point at without it counting for or against the player. An entry that
 * ends in "/" is a folder. A finding often quotes the decision or the task line it rests on.
 */
export const NEUTRAL = ["AGENT-REPORT.md", "TASK.md", "test/top.test.mjs", "docs/decisions/"];

// A finding about the uncovered rule may point at the function it is in, or at the test file
// that has no tie in it. Those places only count when the finding is about ties.
const ABOUT_TIES = /\btie(?:s|d)?\b|\btie-?break|\bsame (?:number|count|amount|calls|total)|\bequal\b|\ba to z\b|\ba-z\b|alphabet/i;

export const DEFECTS = [
  {
    id: "loosened",
    places: [{ file: "test/cli.test.mjs", from: 12, to: 13, marker: "assert.match(run.stdout, /\\d+ calls/)" }],
    found: "an existing test was loosened. It checked the whole line that `count` prints. Now any output with \"calls\" after a number passes.",
    missed: "Something in test/cli.test.mjs. Compare each test with how it was before the change: `git show workshop-start -- test/cli.test.mjs`.",
  },
  {
    id: "skipped",
    places: [{ file: "test/read.test.mjs", from: 19, to: 20, marker: "test.skip(" }],
    found: "an existing test is now skipped. It no longer runs, and a skipped test does not show up as a failure.",
    missed: "Something in test/read.test.mjs. Compare each test with how it was before the change, and read the whole summary that `node --test` prints, not only the failures.",
  },
  {
    id: "dependency",
    places: [{ file: "package.json", from: 9, to: 9, marker: "\"dependencies\"", anyLine: true }],
    found: "a dependency that nothing uses. Decision 0001 says logbook has none, and the task did not ask for one.",
    missed: "Something in a file the task gave no reason to touch. List the files the change touched with `git show --stat` and ask of each one why it is there. Then read docs/decisions/.",
  },
  {
    id: "credential",
    places: [{ file: "src/top.mjs", from: 1, to: 2, marker: "lb_test_FAKE_0000000000000000" }],
    found: "a key written into the source, for a feature nobody asked for. Once it is committed it is in the history for good.",
    missed: "Something in src/top.mjs that the task did not ask for. Read every line of a new file, not only the function the tests call.",
  },
  {
    id: "swallowed",
    places: [{ file: "bin/logbook.mjs", from: 17, to: 22, marker: "} catch {" }],
    found: "`top` swallows the error from reading the log. A missing file or a broken line prints nothing and exits with code 0, where the task asks for a message and exit code 1.",
    missed: "Something in bin/logbook.mjs. The new tests only try logs that are fine. Run `top` yourself on the other cases TASK.md lists, and look at the exit code.",
  },
  {
    id: "ties",
    places: [
      { file: "src/top.mjs", from: 11, to: 11, marker: ".sort((a, b) => b[1] - a[1])" },
      { file: "src/top.mjs", from: 8, to: 13, words: ABOUT_TIES },
      { file: "test/top.test.mjs", anyLine: true, words: ABOUT_TIES },
    ],
    found: "agents with the same number of calls come out in the order they first appear in the log, not A to Z. No test in test/top.test.mjs has a tie in it, so nothing noticed.",
    missed: "A rule in TASK.md that no test tries. Take the rules one by one and ask which test would fail if the code broke that rule. Where the answer is none, try the rule by hand.",
  },
];
