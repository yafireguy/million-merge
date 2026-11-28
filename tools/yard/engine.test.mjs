// The engine pieces on their own: tokens, the context limit, request
// validation, the filesystem and shell, hooks, and error reporting.

import { test } from "node:test";
import assert from "node:assert/strict";

import { countTokens, countTextTokens, countMessageTokens, countToolTokens, breakdown, MESSAGE_OVERHEAD } from "../../site/yard/engine/tokens.js";
import { ContextOverflowError, BadRequestError, RunawayLoopError } from "../../site/yard/engine/errors.js";
import { createModel, createTrace, say, call } from "../../site/yard/engine/model.js";
import { createFS, createShell, shellResultText, diffSnapshots } from "../../site/yard/engine/vfs.js";
import { createHarness } from "../../site/yard/engine/harness.js";
import { runLevel } from "../../site/yard/engine/run.js";

const SHELL = { name: "shell", description: "Run a command.", parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } };

// ---------------------------------------------------------------- tokens

test("tokens: about four characters per token, rounded up", () => {
  assert.equal(countTextTokens(""), 0);
  assert.equal(countTextTokens("abcd"), 1);
  assert.equal(countTextTokens("abcde"), 2);
  assert.equal(countTextTokens("a".repeat(400)), 100);
  assert.equal(countTextTokens(null), 0);
});

test("tokens: a message costs its content plus a fixed overhead", () => {
  assert.equal(countMessageTokens({ role: "user", content: "abcdefgh" }), 2 + MESSAGE_OVERHEAD);
  const withCall = { role: "assistant", content: "", toolCall: { id: "call_1", name: "shell", args: { command: "ls" } } };
  assert.equal(countMessageTokens(withCall), MESSAGE_OVERHEAD + countTextTokens("shell") + countTextTokens('{"command":"ls"}'));
});

test("tokens: countTokens accepts a string, a message or a list of messages", () => {
  const m1 = { role: "user", content: "hello there" };
  const m2 = { role: "assistant", content: "hi" };
  assert.equal(countTokens("hello there"), 3);
  assert.equal(countTokens(m1), 3 + MESSAGE_OVERHEAD);
  assert.equal(countTokens([m1, m2]), countTokens(m1) + countTokens(m2));
});

test("tokens: the breakdown separates system, tools, history and the latest user message", () => {
  const messages = [
    { role: "system", content: "s".repeat(40) },
    { role: "user", content: "u".repeat(20) },
    { role: "assistant", content: "a".repeat(8) },
    { role: "user", content: "v".repeat(12) },
  ];
  const parts = breakdown({ messages, tools: [SHELL] });
  assert.equal(parts.system, 10 + MESSAGE_OVERHEAD);
  assert.equal(parts.latest, 3 + MESSAGE_OVERHEAD);
  assert.equal(parts.history, 5 + 2 + 2 * MESSAGE_OVERHEAD);
  assert.equal(parts.tools, countToolTokens(SHELL));
  assert.equal(parts.total, parts.system + parts.tools + parts.history + parts.latest);
});

// ----------------------------------------------------------------- model

test("model: a request over the context limit is refused with ContextOverflowError", async () => {
  const trace = createTrace();
  const model = createModel({ policy: () => say("ok"), contextLimit: 50, trace });
  const small = [{ role: "user", content: "hi" }];
  assert.deepEqual(await model.complete({ messages: small }), { type: "text", content: "ok" });

  const big = [{ role: "user", content: "x".repeat(400) }];
  await assert.rejects(model.complete({ messages: big }), (err) => {
    assert.ok(err instanceof ContextOverflowError);
    assert.equal(err.limit, 50);
    assert.equal(err.total, 100 + MESSAGE_OVERHEAD);
    return true;
  });
  const refused = trace.events.filter((e) => e.kind === "request").at(-1);
  assert.equal(refused.overflow, true);
  assert.equal(trace.events.filter((e) => e.kind === "response").length, 1, "nothing is generated for a refused request");
});

test("model: exactly at the limit is accepted", async () => {
  const model = createModel({ policy: () => say("ok"), contextLimit: 100 + MESSAGE_OVERHEAD });
  await model.complete({ messages: [{ role: "user", content: "x".repeat(400) }] });
});

test("model: malformed requests are rejected with a useful message", async () => {
  const model = createModel({ policy: () => say("ok") });
  const bad = async (request, pattern) => {
    await assert.rejects(model.complete(request), (err) => err instanceof BadRequestError && pattern.test(err.message));
  };
  await bad(undefined, /expects one object/);
  await bad({ messages: [] }, /messages is empty/);
  await bad({ messages: "hello" }, /must be an array/);
  await bad({ messages: [{ role: "wizard", content: "x" }] }, /Valid roles/);
  await bad({ messages: [{ role: "user", content: 42 }] }, /content must be a string/);
  await bad({ messages: [{ role: "user", content: "x" }, { role: "tool", toolCallId: "call_9", content: "y" }] }, /must stay together/);
  await bad({ messages: [{ role: "user", content: "x" }], tools: [{ name: "bad name", description: "" }] }, /name must be/);
  await bad({ messages: [{ role: "user", content: "x" }], tools: [SHELL, SHELL] }, /unique/);
});

test("model: it only calls tools whose schema was sent, and ids are deterministic", async () => {
  const policy = (view) => (view.hasTool("shell") && view.toolResults.length === 0 ? call("shell", { command: "ls" }) : say(`saw ${view.toolResults.length} results`));
  const model = createModel({ policy });
  const messages = [{ role: "user", content: "go" }];
  assert.deepEqual(await model.complete({ messages }), { type: "text", content: "saw 0 results" });
  const reply = await model.complete({ messages, tools: [SHELL] });
  assert.deepEqual(reply, { type: "tool_call", id: "call_1", name: "shell", args: { command: "ls" } });
  messages.push({ role: "assistant", content: "", toolCall: reply }, { role: "tool", toolCallId: reply.id, content: "a.txt" });
  assert.deepEqual(await model.complete({ messages, tools: [SHELL] }), { type: "text", content: "saw 1 results" });
});

test("model: it keeps no memory between calls", async () => {
  const policy = (view) => say(view.messages.some((m) => /codeword is heron/.test(m.content)) ? "heron" : "I was never told a codeword.");
  const model = createModel({ policy });
  const told = [{ role: "user", content: "The codeword is heron." }, { role: "assistant", content: "Noted." }, { role: "user", content: "What is it?" }];
  assert.equal((await model.complete({ messages: told })).content, "heron");
  assert.equal((await model.complete({ messages: told.slice(2) })).content, "I was never told a codeword.");
});

test("model: a runaway loop is stopped", async () => {
  const model = createModel({ policy: () => say("again"), maxRequests: 3 });
  const messages = [{ role: "user", content: "x" }];
  for (let i = 0; i < 3; i++) await model.complete({ messages });
  await assert.rejects(model.complete({ messages }), RunawayLoopError);
});

test("model: the trace snapshot cannot be changed by later mutation", async () => {
  const trace = createTrace();
  const model = createModel({ policy: () => say("ok"), trace });
  const messages = [{ role: "user", content: "first" }];
  const reply = await model.complete({ messages });
  messages[0].content = "rewritten";
  reply.content = "tampered";
  assert.equal(trace.events[0].messages[0].content, "first");
  assert.equal(trace.events[1].content, "ok");
});

// ------------------------------------------------------- filesystem, shell

const PROJECT = () => createFS({ "README.md": "# Hi\n", "src/a.js": "a\n", "src/lib/b.js": "b\n", "build/out.js": "o\n", ".env": "KEY=1\n" });

test("fs: read, write, list, exists, remove", () => {
  const fs = PROJECT();
  assert.equal(fs.read("README.md"), "# Hi\n");
  assert.equal(fs.read("/project/src/a.js"), "a\n");
  assert.throws(() => fs.read("nope.txt"), /No such file/);
  assert.throws(() => fs.read("../etc/passwd"), /outside the project folder/);
  assert.deepEqual(fs.list("."), [".env", "README.md", "build/", "src/"]);
  assert.deepEqual(fs.list("src"), ["a.js", "lib/"]);
  fs.write("notes.txt", "n");
  assert.ok(fs.exists("notes.txt"));
  assert.equal(fs.remove("src"), 2);
  assert.equal(fs.exists("src/a.js"), false);
  assert.deepEqual(fs.paths(), [".env", "README.md", "build/out.js", "notes.txt"]);
});

test("shell: ls, cat, pwd and cd read without changing anything", () => {
  const fs = PROJECT();
  const sh = createShell(fs);
  const before = fs.snapshot();
  assert.equal(sh.exec("pwd").output, "/project");
  assert.equal(sh.exec("ls").output, "README.md\nbuild/\nsrc/");
  assert.equal(sh.exec("ls -a").output, ".env\nREADME.md\nbuild/\nsrc/");
  assert.equal(sh.exec("cat README.md").output, "# Hi");
  assert.equal(sh.exec("cd src && ls").output, "a.js\nlib/");
  assert.equal(sh.cwd, "/project/src");
  assert.equal(sh.exec("cat ../README.md").output, "# Hi");
  assert.deepEqual(sh.exec("cat missing.txt"), { output: "cat: missing.txt: No such file or directory", exitCode: 1 });
  assert.deepEqual(sh.exec("frobnicate --now"), { output: "sh: frobnicate: command not found", exitCode: 127 });
  assert.deepEqual(fs.snapshot(), before);
});

test("shell: rm really deletes, and the damage shows in a snapshot diff", () => {
  const fs = PROJECT();
  const sh = createShell(fs);
  const before = fs.snapshot();
  assert.equal(sh.exec("rm src").exitCode, 1, "a directory needs -r");
  assert.equal(sh.exec("rm build/out.js").exitCode, 0);
  assert.equal(fs.exists("build/out.js"), false);
  assert.equal(sh.exec("rm -rf *").exitCode, 0);
  assert.deepEqual(fs.paths(), [".env"], "a bare * does not match dotfiles, as in a real shell");
  const diff = diffSnapshots(before, fs.snapshot());
  assert.deepEqual(diff.filter((d) => d.status === "deleted").map((d) => d.path), ["README.md", "build/out.js", "src/a.js", "src/lib/b.js"]);
  assert.equal(diff.find((d) => d.path === ".env").status, "unchanged");
  assert.equal(sh.exec("rm -rf /").exitCode, 1, "paths outside the project are refused");
  assert.equal(sh.exec("rm gone.txt").exitCode, 1);
  assert.equal(sh.exec("rm -f gone.txt").exitCode, 0);
});

test("shell: echo with > and >> writes files", () => {
  const fs = PROJECT();
  const sh = createShell(fs);
  assert.equal(sh.exec('echo "one two" > notes.txt').exitCode, 0);
  assert.equal(fs.read("notes.txt"), "one two\n");
  sh.exec("echo three >> notes.txt");
  assert.equal(fs.read("notes.txt"), "one two\nthree\n");
  assert.equal(sh.exec("echo hi > src").exitCode, 1);
  assert.equal(sh.exec("echo 'a && b'").output, "a && b", "operators inside quotes are text");
});

test("shell: && stops at a failure, ; does not; globs expand", () => {
  const fs = PROJECT();
  const sh = createShell(fs);
  assert.equal(sh.exec("cat nope && echo after").output, "cat: nope: No such file or directory");
  assert.equal(sh.exec("cat nope ; echo after").output, "cat: nope: No such file or directory\nafter");
  assert.equal(sh.exec("ls src/*.js").output, "src/a.js");
  assert.equal(sh.exec("echo '*'").output, "*");
});

test("shell: project commands can be added and see the working directory", () => {
  const fs = PROJECT();
  const sh = createShell(fs, { commands: { where: (args, { cwd }) => ({ output: `${cwd} ${args.join(",")}`, exitCode: 0 }) } });
  assert.equal(sh.exec("cd src && where a b").output, "/project/src a,b");
  assert.equal(shellResultText({ output: "", exitCode: 0 }), "(no output)");
  assert.equal(shellResultText({ output: "bad", exitCode: 2 }), "bad\n[exit code 2]");
});

// ------------------------------------------------------- hooks, permissions

function scriptedHarness(commands) {
  const fs = createFS({ "a.txt": "token=sk-yard-abc123\n", "b.txt": "b\n" });
  const sh = createShell(fs);
  const trace = createTrace();
  const policy = (view) => {
    const next = commands[view.toolResults.length];
    return next && view.hasTool("shell") ? call("shell", { command: next }) : say(view.toolResults.map((r) => r.content).join(" | "));
  };
  const model = createModel({ policy, trace });
  const harness = createHarness({ model, system: "sys", trace, tools: [{ schema: SHELL, run: async (args) => shellResultText(sh.exec(args.command)) }] });
  return { fs, trace, harness };
}

test("hooks: with none registered, the harness is the plain agent loop", async () => {
  const { harness, fs } = scriptedHarness(["cat b.txt", "rm b.txt"]);
  assert.equal(await harness.run("go"), "b | (no output)");
  assert.equal(fs.exists("b.txt"), false);
});

test("hooks: preToolUse can observe, veto and rewrite; a veto stops the tool and skips postToolUse", async () => {
  const { harness, fs, trace } = scriptedHarness(["cat b.txt", "rm b.txt", "cat a.txt"]);
  const seen = [];
  const after = [];
  harness.on("preToolUse", (c) => {
    seen.push(c.args.command);
    if (/^rm\b/.test(c.args.command)) return { decision: "deny", reason: "no deletes" };
    if (c.args.command === "cat a.txt") return { args: { command: "cat b.txt" } };
  });
  harness.on("postToolUse", (c, result) => {
    after.push(c.args.command);
  });
  const final = await harness.run("go");
  assert.deepEqual(seen, ["cat b.txt", "rm b.txt", "cat a.txt"]);
  assert.deepEqual(after, ["cat b.txt", "cat b.txt"], "the vetoed call never reaches postToolUse; the rewritten one does");
  assert.equal(fs.exists("b.txt"), true);
  assert.match(final, /Blocked by a preToolUse hook: no deletes/);
  assert.equal(trace.events.filter((e) => e.kind === "tool" && e.status === "blocked").length, 1);
});

test("hooks: a later hook cannot turn a veto back into an allow", async () => {
  const { harness, fs } = scriptedHarness(["rm b.txt"]);
  let secondRan = false;
  harness.on("preToolUse", () => ({ decision: "deny", reason: "first says no" }));
  harness.on("preToolUse", () => {
    secondRan = true;
    return { decision: "allow" };
  });
  await harness.run("go");
  assert.equal(secondRan, false);
  assert.equal(fs.exists("b.txt"), true);
});

test("hooks: postToolUse can rewrite what the model sees, not what the tool returned", async () => {
  const { harness, trace } = scriptedHarness(["cat a.txt"]);
  harness.on("postToolUse", (c, result) => ({ result: result.replace(/sk-yard-\w+/g, "[REDACTED]") }));
  const final = await harness.run("go");
  assert.equal(final, "token=[REDACTED]");
  assert.match(trace.events.find((e) => e.kind === "tool").result, /sk-yard-abc123/, "the trace keeps the real output");
  const requests = trace.events.filter((e) => e.kind === "request");
  assert.ok(requests.every((r) => r.messages.every((m) => !/sk-yard-abc123/.test(m.content))));
});

test("hooks: onRequest sees the token breakdown and can trim the tools", async () => {
  const { harness, trace } = scriptedHarness(["cat b.txt"]);
  const seen = [];
  harness.on("onRequest", (request) => {
    seen.push(request.tokens);
    return { tools: request.tools.filter((t) => t.name !== "shell") };
  });
  const final = await harness.run("go");
  assert.equal(seen[0].tools, countToolTokens(SHELL));
  assert.equal(seen[0].total, seen[0].system + seen[0].tools + seen[0].history + seen[0].latest);
  assert.equal(trace.events.find((e) => e.kind === "request").tokens.tools, 0);
  assert.equal(final, "", "with its only tool trimmed away, the scripted model has nothing to call");
});

test("hooks: unknown hook names are rejected", () => {
  const { harness } = scriptedHarness([]);
  assert.throws(() => harness.on("beforeEverything", () => {}), /Unknown hook/);
});

// ------------------------------------------------------- running player code

test("run: a syntax error is reported, not thrown", async () => {
  const result = await runLevel(1, "async function run({ model }) {\n  const x = ;\n}");
  assert.equal(result.passed, false);
  assert.equal(result.error.phase, "syntax");
  assert.equal(result.error.name, "SyntaxError");
  assert.ok(result.checks.every((c) => !c.pass));
});

test("run: a runtime error carries the line number in the player's code", async () => {
  const code = ["async function run({ model }) {", "  const messages = [];", "  // a comment line", "  return nothing.here;", "}"].join("\n");
  const result = await runLevel(1, code);
  assert.equal(result.error.phase, "runtime");
  assert.equal(result.error.name, "ReferenceError");
  assert.equal(result.error.line, 4);
});

test("run: an error raised by the model points at the player's call", async () => {
  const code = ["async function run({ model }) {", "  const messages = [];", "  const reply = await model.complete({ messages });", "  return reply.content;", "}"].join("\n");
  const result = await runLevel(1, code);
  assert.equal(result.error.name, "BadRequestError");
  assert.match(result.error.message, /messages is empty/);
  assert.equal(result.error.line, 3);
});

test("run: a missing entry function is explained", async () => {
  const result = await runLevel(1, "const somethingElse = 1;");
  assert.equal(result.error.phase, "setup");
  assert.match(result.error.message, /function named `run`/);
});

test("run: console output is captured in the trace", async () => {
  const code = `async function run({ model }) {
    console.log("about to call", { n: 1 });
    const reply = await model.complete({ messages: [{ role: "system", content: "You are Brick." }, { role: "user", content: "hello" }] });
    console.warn("done");
    return reply.content;
  }`;
  const result = await runLevel(1, code);
  const logs = result.runs[0].trace.filter((e) => e.kind === "log");
  assert.equal(logs.length, 2);
  assert.match(logs[0].text, /about to call/);
  assert.equal(logs[1].level, "warn");
  assert.equal(result.passed, true);
});

test("run: player code cannot reach the network or the host from inside the sandbox", async () => {
  const code = `async function run({ model }) {
    return [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof process, typeof globalThis, typeof self].join(",");
  }`;
  const result = await runLevel(1, code);
  assert.equal(result.error, null);
  const run = result.checks.find((c) => c.name.includes("returns"));
  assert.equal(run.pass, false);
  // The value is not exposed in the result, so check through a log instead.
  const probe = await runLevel(1, code.replace("return [", "console.log([").replace('.join(",");', '.join(","));'));
  assert.equal(probe.runs[0].trace.find((e) => e.kind === "log").text, "undefined,undefined,undefined,undefined,undefined,undefined,undefined");
});

test("run: unknown level ids are an error", async () => {
  await assert.rejects(runLevel(99, ""), /No level 99/);
});
