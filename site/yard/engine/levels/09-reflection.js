import { say } from "../model.js";
import { ACTS, KEEP, requestsOf, eventsOf, stoppedBecause } from "./shared.js";

const TASK = `Write a JavaScript function slugify(title) that turns a title into a URL slug: lowercase, words joined by single hyphens, no other punctuation, no hyphen at either end. Reply with the code only.`;

const CASES = [
  { test: "lowercases letters", input: "Hello", expected: "hello" },
  { test: "joins words with hyphens", input: "the yard gate", expected: "the-yard-gate" },
  { test: "collapses punctuation and repeated spaces", input: "Hello,  World!", expected: "hello-world" },
  { test: "trims hyphens at both ends", input: "  Keep out  ", expected: "keep-out" },
  { test: "keeps digits", input: "Level 9", expected: "level-9" },
];
// A test that contradicts the others. No draft can satisfy it.
const IMPOSSIBLE = { test: "uses underscores (written for an older spec)", input: "A B", expected: "a_b" };

function draft({ separators, trim, attempt }) {
  const lines = ["function slugify(title) {", "  return title", "    .toLowerCase()"];
  lines.push(separators ? '    .replace(/[^a-z0-9]+/g, "-")' : '    .replace(/ /g, "-")');
  if (trim) lines.push('    .replace(/^-+|-+$/g, "")');
  lines[lines.length - 1] += ";";
  lines.push("}");
  if (attempt > 1 && !separators && !trim) lines.unshift(`// Attempt ${attempt}: reviewed the code again, it looks correct to me.`);
  return lines.join("\n");
}

// The model fixes what it is told about, and only that. Feedback counts when
// it names a failing test or quotes the wrong output; "it failed, try again"
// carries no information.
function policy(view) {
  const feedback = view.users.slice(1).map((m) => m.content).join("\n");
  const attempt = view.messages.filter((m) => m.role === "assistant").length + 1;
  const separators = /collapses punctuation|hello,--world!|Hello,\s+World!/.test(feedback);
  const trim = /trims hyphens|--keep-out--|-keep-out-|Keep out/.test(feedback);

  if (attempt === 1 && feedback === "") {
    return say(draft({ separators: false, trim: false, attempt: 1 }), "A first draft that handles the obvious case. It reads well and it is wrong for inputs the model did not think about.");
  }
  if (!separators && !trim) {
    const why =
      view.users.length < 2
        ? "The request is the same as last time, so the reply is the same. Nothing about the failure was added to the messages."
        : "The feedback did not name a failing test or show a wrong output, so the model had nothing specific to fix.";
    return say(draft({ separators: false, trim: false, attempt }), why);
  }
  return say(draft({ separators, trim, attempt }), separators && trim ? "The feedback named both failures, so the model fixed both." : "The feedback named one failure, and the model fixed that one.");
}

function evaluate(code, cases) {
  let fn;
  try {
    fn = new Function(`${code}\n;return typeof slugify === "function" ? slugify : null;`)();
  } catch (err) {
    return cases.map((c) => ({ ...c, actual: `SyntaxError: ${err.message}` }));
  }
  if (!fn) return cases.map((c) => ({ ...c, actual: "slugify is not defined" }));
  const failures = [];
  for (const c of cases) {
    let actual;
    try {
      actual = fn(c.input);
    } catch (err) {
      actual = `threw ${err.name}: ${err.message}`;
    }
    if (actual !== c.expected) failures.push({ ...c, actual: typeof actual === "string" ? actual : String(actual) });
  }
  return failures;
}

function world(h, label, cases, maxAttempts) {
  const files = {
    "src/slugify.js": "// not written yet\n",
    "tests/slugify.test.js": `${cases.map((c) => `test(${JSON.stringify(c.test)}, () => assert.equal(slugify(${JSON.stringify(c.input)}), ${JSON.stringify(c.expected)}));`).join("\n")}\n`,
  };
  const env = h.scenario({ label, task: "Write slugify(title) and make the tests pass.", files, contextLimit: 2500, policy, maxRequests: 10 });
  let runs = 0;
  const runTests = async (code) => {
    runs += 1;
    const text = typeof code === "string" ? code : String(code);
    env.fs.write("src/slugify.js", `${text}\n`);
    const failures = evaluate(text, cases);
    const report = {
      passed: failures.length === 0,
      summary: failures.length === 0 ? `All ${cases.length} tests passed.` : `${failures.length} of ${cases.length} tests failed.`,
      failures: failures.map(({ test, input, expected, actual }) => ({ test, input, expected, actual })),
    };
    env.trace.push({ kind: "tests", attempt: runs, total: cases.length, ...report });
    return report;
  };
  return { env, runTests, cases, maxAttempts };
}

export default {
  id: 9,
  slug: "reflection",
  title: "Second draft",
  act: ACTS[4],
  summary: "Check the model's work with real tests and feed the failures back.",
  why: `A model's first answer is a draft. It often looks right and is wrong at the edges, and the model cannot tell, because it never ran anything.

Asking the model whether its own answer is correct helps less than you would hope: it tends to agree with itself. What works is feedback from outside the model. Run the tests, the compiler or the linter, and send back exactly what failed. This is called reflection, and the quality of the feedback decides whether the second draft is better.

This is also why evals beat vibes. "It looks fine to me" is not a check. A test that fails is.`,
  task: `Write the reflection loop in \`solve\`.

- Ask the model for a draft. Its reply's \`content\` is the code.
- Run \`runTests(draft)\`. It returns \`{ passed, summary, failures }\`.
- If the tests pass, return the draft.
- Otherwise append the draft as an assistant message and the failures as a user message, and ask again.
- Stop after \`maxAttempts\` drafts and return the last one, even if it still fails.

Send the model the \`failures\` themselves. Each one has the test name, the input, the expected value and what the draft returned.`,
  api: [
    ["await model.complete({ messages })", "Returns `{ type: \"text\", content }`. The content is the draft."],
    ["await runTests(code)", "Runs the project's tests against the code. Returns `{ passed, summary, failures }`."],
    ["failures", "An array of `{ test, input, expected, actual }`."],
    ["maxAttempts", "The most drafts you may ask for."],
  ],
  starter: `// Level 9: Second draft

async function solve({ model, runTests, task, maxAttempts }) {
  const messages = [
    { role: "system", content: "You write small, correct JavaScript functions. Reply with code only." },
    { role: "user", content: task },
  ];

  const reply = await model.complete({ messages });
  let draft = reply.content;

  // TODO: do not trust the first draft. Up to maxAttempts drafts in total:
  //   1. const report = await runTests(draft);
  //   2. If report.passed, return the draft.
  //   3. Otherwise append the draft (role "assistant") and the failures
  //      (role "user"), ask the model again, and take the new draft.

  return draft;
}
`,
  hints: [
    "A `for` loop keeps the count honest: `for (let attempt = 1; attempt <= maxAttempts; attempt++) { ... }`. Ask for the draft inside the loop, so each pass is one draft and one test run.",
    "Feedback needs to be text. `JSON.stringify(report.failures, null, 2)` is enough: `messages.push({ role: \"user\", content: \"These tests failed:\\n\" + ... + \"\\nFix the function.\" });`",
    "If the second draft is the same as the first, look at what you sent. `report.summary` only says how many tests failed. The model can fix a failure only if it can see which test, and what came out.",
  ],
  entry: { solve: "function" },
  tabs: ["checks", "transcript", "files", "tokens"],

  async run(player, h) {
    const a = world(h, "Tests that can pass", CASES, 4);
    const outA = await h.call(a.env, player.solve, { model: a.env.model, runTests: a.runTests, task: TASK, maxAttempts: a.maxAttempts });
    const b = world(h, "A test that cannot pass", [...CASES, IMPOSSIBLE], 3);
    const outB = await h.call(b.env, player.solve, { model: b.env.model, runTests: b.runTests, task: TASK, maxAttempts: b.maxAttempts });
    return { a, outA, b, outB };
  },

  checks: [
    {
      name: "The first draft was tested, not trusted",
      test({ a }) {
        const tests = eventsOf(a.env, "tests");
        if (tests.length === 0) return stoppedBecause(a.env) ?? "`runTests` was never called.";
        return tests[0].passed === false || "The first draft should have failed its tests.";
      },
    },
    {
      name: "The failures were sent back to the model",
      test({ a }) {
        const second = requestsOf(a.env)[1];
        if (!second) return stoppedBecause(a.env) ?? "The model was only asked once.";
        const fed = second.messages.slice(2).map((m) => m.content).join("\n");
        return /collapses punctuation|hello,--world!|trims hyphens|--keep-out--/.test(fed) || "The second request does not contain a failing test's name or output. The model was told to try again without being told what was wrong.";
      },
    },
    {
      name: "The returned code passes every test",
      test({ a, outA }) {
        if (!outA.ok) return stoppedBecause(a.env);
        if (typeof outA.value !== "string") return "`solve` should return the final draft as a string.";
        const failures = evaluate(outA.value, CASES);
        return failures.length === 0 || `The returned draft still fails "${failures[0].test}": expected "${failures[0].expected}", got "${failures[0].actual}".`;
      },
    },
    {
      name: "The loop stopped as soon as the tests passed",
      test({ a }) {
        const tests = eventsOf(a.env, "tests");
        const passAt = tests.findIndex((t) => t.passed);
        if (passAt === -1) return "No draft passed.";
        if (tests.length > passAt + 1) return "The tests were run again after they had passed.";
        return requestsOf(a.env).length === passAt + 1 || `The tests passed on draft ${passAt + 1}, but the model was asked for ${requestsOf(a.env).length} drafts.`;
      },
    },
    {
      name: "It gives up after maxAttempts when the tests cannot pass",
      test({ b, outB }) {
        const n = requestsOf(b.env).length;
        if (!outB.ok) return stoppedBecause(b.env);
        if (n > b.maxAttempts) return `With maxAttempts ${b.maxAttempts}, the model was asked for ${n} drafts.`;
        if (n < b.maxAttempts) return `The loop gave up after ${n} of ${b.maxAttempts} allowed drafts.`;
        return typeof outB.value === "string" || "When it gives up, `solve` should still return the last draft.";
      },
    },
  ],

  debrief: {
    built: `You wrote a reflection loop: draft, check with something outside the model, feed back the specific failures, try again, and stop at a limit. The second draft was better because the feedback was real and precise. You also made the loop give up, which matters as much: a test that cannot pass should cost you three calls, not three hundred.`,
    real: `Keep OS's agent loop bounds its own retries the same way, and the project holds itself to the rule you applied to the model here: every parcel you will build comes with tests, and the Gate runs them before anything merges.`,
    link: { label: "agent.rs, the loop", href: KEEP.agent },
  },
};
