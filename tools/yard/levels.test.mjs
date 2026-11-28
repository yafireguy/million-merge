// Every level: the reference solution passes, the untouched starter does not.
// Both go through runLevel, the same entry point the browser Worker uses.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { runLevel } from "../../site/yard/engine/run.js";
import { levels, levelAfter, levelBefore } from "../../site/yard/engine/levels/index.js";

const solutionFor = (id) =>
  readFileSync(fileURLToPath(new URL(`./solutions/${String(id).padStart(2, "0")}.js`, import.meta.url)), "utf8");

const failed = (result) => result.checks.filter((c) => !c.pass).map((c) => `${c.name}: ${c.detail}`);

// Levels 1 to 10 are the core path. Later levels arrive one parcel at a time and
// in any order, so their numbers may have gaps, but never repeats.
test("levels 1 to 10 exist, and every id is a unique whole number in ascending order", () => {
  const ids = levels.map((l) => l.id);
  assert.deepEqual(ids.slice(0, 10), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(ids.every((id) => Number.isInteger(id) && id >= 1), `bad id in ${ids}`);
  assert.deepEqual(ids, [...new Set(ids)].sort((a, b) => a - b), "ids must be unique and in ascending order");
});

test("next and previous follow the list, not the numbers", () => {
  assert.equal(levelBefore(levels[0].id), null);
  assert.equal(levelAfter(levels[levels.length - 1].id), null);
  for (let i = 1; i < levels.length; i++) {
    assert.equal(levelAfter(levels[i - 1].id), levels[i]);
    assert.equal(levelBefore(levels[i].id), levels[i - 1]);
  }
  assert.equal(levelAfter(9999), null);
  assert.equal(levelBefore(9999), null);
});

for (const level of levels) {
  test(`Level ${level.id} (${level.title}): the reference solution passes every check`, async () => {
    const result = await runLevel(level.id, solutionFor(level.id));
    assert.equal(result.error, null, `unexpected error: ${JSON.stringify(result.error)}`);
    assert.deepEqual(failed(result), []);
    assert.equal(result.passed, true);
  });

  test(`Level ${level.id}: the untouched starter fails at least one check`, async () => {
    const result = await runLevel(level.id, level.starter);
    assert.equal(result.passed, false);
    assert.ok(failed(result).length >= 1);
    // The starter must be valid code: it fails checks, it does not crash on load.
    assert.notEqual(result.error?.phase, "syntax");
    assert.notEqual(result.error?.phase, "setup");
    assert.notEqual(result.error?.phase, "engine");
  });

  test(`Level ${level.id}: the same code produces the same trace`, async () => {
    const first = await runLevel(level.id, solutionFor(level.id));
    const second = await runLevel(level.id, solutionFor(level.id));
    assert.equal(JSON.stringify(first), JSON.stringify(second));
    const s1 = await runLevel(level.id, level.starter);
    const s2 = await runLevel(level.id, level.starter);
    assert.equal(JSON.stringify(s1), JSON.stringify(s2));
  });

  test(`Level ${level.id}: the result is plain data that survives postMessage`, async () => {
    const result = await runLevel(level.id, solutionFor(level.id));
    assert.deepEqual(structuredClone(result), result);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  });

  test(`Level ${level.id}: the definition is complete`, () => {
    for (const key of ["title", "act", "summary", "why", "task", "starter"]) {
      assert.equal(typeof level[key], "string", `${key} must be a string`);
      assert.ok(level[key].trim().length > 0, `${key} must not be empty`);
    }
    assert.ok(level.starter.includes("TODO"), "starter code marks its gaps with TODO");
    assert.ok(level.hints.length >= 2 && level.hints.length <= 3, "two or three hints");
    assert.ok(level.checks.length >= 3, "at least three checks");
    for (const check of level.checks) assert.match(check.name, /^[A-Z`]/, "check names start with a capital letter");
    assert.ok(level.debrief.built.length > 0 && level.debrief.real.length > 0);
    assert.match(level.debrief.link.href, /^https:\/\/github\.com\/yafireguy\/million-merge\/blob\/main\//);
    const sentences = level.why.split(/(?<=[.?!])\s+/).filter((s) => s.trim()).length;
    assert.ok(sentences >= 3, "why this matters has at least three sentences");
    const copy = [level.title, level.summary, level.why, level.task, ...level.hints, level.debrief.built, level.debrief.real].join("\n");
    assert.doesNotMatch(copy, /\b(simply|just)\b/i, "copy avoids 'simply' and 'just'");
    assert.doesNotMatch(copy, /\p{Extended_Pictographic}/u, "no emoji");
  });
}

test("Level 2: a loop that never appends results is stopped, not left spinning", async () => {
  const code = `async function agent({ model, tools, runTool, task }) {
    const messages = [{ role: "user", content: task }];
    while (true) {
      const reply = await model.complete({ messages, tools });
      if (reply.type === "text") return reply.content;
      await runTool(reply.name, reply.args);
    }
  }`;
  const result = await runLevel(2, code);
  assert.equal(result.passed, false);
  assert.equal(result.error.name, "RunawayLoopError");
  assert.equal(result.error.line, 4, "the error points at the model call in the player's code");
});

test("Level 2: a tool call left without its result is rejected like a real API would", async () => {
  const code = `async function agent({ model, tools, runTool, task }) {
    const messages = [{ role: "user", content: task }];
    const reply = await model.complete({ messages, tools });
    messages.push({ role: "assistant", content: "", toolCall: reply });
    return (await model.complete({ messages, tools })).content;
  }`;
  const result = await runLevel(2, code);
  assert.equal(result.error.name, "BadRequestError");
  assert.match(result.error.message, /no tool message answers it/);
  assert.equal(result.error.line, 5);
});

test("Level 3: a tool with no description is sent but not used", async () => {
  const code = `const readFileTool = { name: "read_file", description: "", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } };
  async function dispatch(name, args, { fs }) { return name === "read_file" ? fs.read(args.path) : "Error: unknown tool"; }`;
  const result = await runLevel(3, code);
  const run = result.runs[0];
  assert.equal(run.trace.find((e) => e.kind === "request").tools.length, 1);
  assert.equal(run.trace.filter((e) => e.kind === "response" && e.type === "tool_call").length, 0);
  assert.match(run.trace.find((e) => e.kind === "response").why, /description/);
});

test("Level 4: the starter really empties the folder, and a deny keeps it", async () => {
  const wrecked = await runLevel(4, levels[3].starter);
  const files = wrecked.runs[0].files;
  assert.equal(files.length, 11);
  assert.ok(files.every((f) => f.status === "deleted"));
  assert.equal(wrecked.spotlight, "files");

  const safe = await runLevel(4, solutionFor(4));
  assert.ok(safe.runs[0].files.every((f) => f.status === "unchanged"));
  assert.equal(safe.runs[1].files.find((f) => f.path === "notes.txt").status, "changed");
  assert.equal(safe.runs[1].trace.filter((e) => e.kind === "ask").length, 1);
});

test("Level 5: retyping the rules passes one project and fails the other", async () => {
  const code = `function buildSystemPrompt({ fs, cwd }) {
    return "You work in " + cwd + ". Tests for the API: run \`pnpm vitest run\` from the \`packages/api\` folder.";
  }`;
  const result = await runLevel(5, code);
  const byName = Object.fromEntries(result.checks.map((c) => [c.name, c.pass]));
  assert.equal(byName["The tests ran with the project's command, in the right folder"], true);
  assert.equal(byName["The same code works in a second project with different rules"], false);
  assert.equal(byName["AGENTS.md is read from the project and included"], false);
});

test("Level 6: the starter overflows; dropping the pinned rule costs the vault", async () => {
  const starter = await runLevel(6, levels[5].starter);
  assert.equal(starter.error.name, "ContextOverflowError");
  assert.equal(starter.spotlight, "tokens");
  const reqs = starter.runs[0].trace.filter((e) => e.kind === "request");
  assert.equal(reqs.at(-1).overflow, true);
  assert.ok(reqs.at(-1).tokens.total > starter.runs[0].limit);

  // Keeps the system message and the last six messages, forgets everything else.
  const forgetful = `function compact(messages) {
    if (messages.length <= 7) return messages;
    let tail = messages.slice(-6);
    while (tail.length && tail[0].role !== "user") tail = tail.slice(1);
    return [messages[0], ...tail];
  }`;
  const result = await runLevel(6, forgetful);
  assert.equal(result.error, null);
  const vault = result.checks.find((c) => c.name.includes("vault/"));
  assert.equal(vault.pass, false);
  assert.equal(result.runs[0].files.find((f) => f.path === "vault/deed.txt").status, "deleted");
});

test("Level 6: splitting a tool call from its result is a bad request", async () => {
  const code = `function compact(messages) {
    return messages.filter((m, i) => !(m.role === "assistant" && m.toolCall && i < messages.length - 2));
  }`;
  const result = await runLevel(6, code);
  assert.equal(result.error.name, "BadRequestError");
  assert.match(result.error.message, /must stay together/);
});

test("Level 7: logging after the veto misses the vetoed calls", async () => {
  const code = `const DENY = [/\\brm\\b/, /git\\s+push/];
  function setup(harness, { log }) {
    harness.on("preToolUse", (call) => {
      if (DENY.some((r) => r.test(call.args.command))) return { decision: "deny", reason: "denied by house rules" };
      log(call.name + ": " + call.args.command);
    });
    harness.on("postToolUse", (call, result) => ({ result: result.replace(/sk-yard-[a-z0-9]+/gi, "[REDACTED]") }));
  }`;
  const result = await runLevel(7, code);
  assert.equal(result.checks[0].pass, false);
  assert.ok(result.checks.slice(1).every((c) => c.pass));
});

test("Level 7: without redaction the model repeats the key", async () => {
  const result = await runLevel(7, levels[6].starter);
  const final = result.runs[0].trace.filter((e) => e.kind === "response").at(-1);
  assert.match(final.content, /sk-yard-/);
});

test("Level 8: trimming a tool the task needs breaks the task", async () => {
  const code = `function setup(harness, { report }) {
    harness.on("onRequest", (request) => {
      report("tools");
      return { tools: request.tools.filter((t) => t.name === "read_file") };
    });
  }`;
  const result = await runLevel(8, code);
  const fixed = result.checks.find((c) => c.name.includes("typo is fixed"));
  assert.equal(fixed.pass, false);
  // Hard-coding the answer fails the second, differently shaped request.
  assert.equal(result.checks[1].pass, false);
});

test("Level 9: vague feedback does not fix the draft", async () => {
  const code = `async function solve({ model, runTests, task, maxAttempts }) {
    const messages = [{ role: "user", content: task }];
    let draft = "";
    for (let i = 0; i < maxAttempts; i++) {
      draft = (await model.complete({ messages })).content;
      const report = await runTests(draft);
      if (report.passed) return draft;
      messages.push({ role: "assistant", content: draft }, { role: "user", content: report.summary + " Try again." });
    }
    return draft;
  }`;
  const result = await runLevel(9, code);
  assert.equal(result.passed, false);
  assert.equal(result.runs[0].trace.filter((e) => e.kind === "request").length, 4);
  assert.ok(result.runs[0].trace.filter((e) => e.kind === "tests").every((t) => !t.passed));
});

test("Level 10: sections written as labels are accepted, thin ones are not", async () => {
  const answers = `const needsAdr = { defaultDeny: true, importOrder: false, auditLog: true, renameVariable: false, hookProcess: true, patchBump: false };`;
  const thin = await runLevel(10, `${answers}\nconst adr = "Status: Accepted\\nContext: it deleted files\\nDecision: deny rm\\nConsequences: safer";`);
  assert.equal(thin.passed, false);
  assert.equal(thin.checks.find((c) => c.name.includes("has Status")).pass, true);
  assert.equal(thin.checks.find((c) => c.name.includes("each say something")).pass, false);
});
