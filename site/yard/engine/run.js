// The one entry point for running a level.
//
// The browser Worker and the Node tests both call `runLevel(levelId, code)`,
// so what the tests prove is what the player gets. The result is plain data
// (no functions, no class instances) and can be sent with postMessage.

import { getLevel } from "./levels/index.js";
import { createFS, createShell, shellResultText, diffSnapshots } from "./vfs.js";
import { createModel, createTrace } from "./model.js";
import { compilePlayer, describeError } from "./sandbox.js";

function formatLogArg(a) {
  if (typeof a === "string") return a;
  if (a instanceof Error) return `${a.name}: ${a.message}`;
  try {
    const s = JSON.stringify(a, null, 2);
    return s === undefined ? String(a) : s;
  } catch {
    return String(a);
  }
}

export async function runLevel(levelId, code) {
  const level = getLevel(levelId);
  if (!level) throw new Error(`No level ${levelId}`);
  const source = String(code ?? "");
  const sourceLines = source.split("\n").length;

  const envs = [];
  const artifacts = [];
  const looseLogs = [];
  let active = null;
  let firstError = null;

  const log = (level_) => (...args) => {
    const event = { kind: "log", level: level_, text: args.map(formatLogArg).join(" ") };
    if (active) active.trace.push(event);
    else looseLogs.push(event);
  };
  const consoleProxy = { log: log("log"), info: log("log"), debug: log("log"), warn: log("warn"), error: log("error") };

  const noteError = (error, phase, env) => {
    const described = { phase, ...error };
    if (env) {
      env.error = described;
      // Model errors are already on the trace; add the others.
      const last = env.trace.events[env.trace.events.length - 1];
      if (!(last && last.kind === "error" && last.message === described.message)) {
        env.trace.push({ kind: "error", source: "code", name: described.name, message: described.message, line: described.line });
      }
    }
    if (!firstError) firstError = { ...described, run: env ? env.label : null };
    return described;
  };

  const helpers = {
    // One isolated world: its own files, shell, model and trace.
    scenario({ label, task = "", files = null, contextLimit = 2000, policy, commands = {}, maxRequests = 30, budget = null }) {
      const trace = createTrace();
      const fs = files ? createFS(files) : null;
      const shell = fs ? createShell(fs, { commands }) : null;
      const model = policy ? createModel({ policy, contextLimit, trace, maxRequests }) : null;
      const env = {
        label,
        task,
        limit: contextLimit,
        budget,
        trace,
        fs,
        shell,
        model,
        before: fs ? fs.snapshot() : null,
        error: null,
        // Runs a shell command, records it, and returns the text a model would be shown.
        runShell(command, extra = {}) {
          const outcome = shell.exec(command);
          const result = shellResultText(outcome);
          trace.push({ kind: "tool", name: "shell", args: { command }, status: outcome.exitCode === 0 ? "ok" : "error", result, ...extra });
          return result;
        },
      };
      envs.push(env);
      return env;
    },

    // Calls into the player's code. Never throws: an error is recorded on the
    // scenario and returned, so the checks can still report what did happen.
    async call(env, fn, ...args) {
      const previous = active;
      active = env;
      try {
        return { ok: true, value: await fn(...args) };
      } catch (err) {
        return { ok: false, error: noteError(describeError(err, sourceLines), "runtime", env) };
      } finally {
        active = previous;
      }
    },

    artifact(item) {
      artifacts.push(item);
    },
  };

  const finish = (checks, spotlight = null) => ({
    levelId: level.id,
    passed: checks.length > 0 && checks.every((c) => c.pass),
    error: firstError,
    checks,
    spotlight,
    logs: looseLogs,
    artifacts,
    runs: envs.map((env) => ({
      label: env.label,
      task: env.task,
      limit: env.limit,
      budget: env.budget,
      hasModel: Boolean(env.model),
      trace: env.trace.events,
      files: env.fs ? diffSnapshots(env.before, env.fs.snapshot()) : null,
      error: env.error,
    })),
  });
  const notRun = (detail) => level.checks.map((c) => ({ name: c.name, pass: false, detail }));

  // 1. Compile.
  const names = Object.keys(level.entry);
  let player;
  try {
    player = compilePlayer(source, names, consoleProxy);
  } catch (err) {
    const phase = err instanceof SyntaxError ? "syntax" : "runtime";
    noteError(describeError(err, sourceLines), phase, null);
    return finish(notRun("Not run: fix the error above first."));
  }

  // 2. Make sure the level can find what it needs.
  for (const [name, kind] of Object.entries(level.entry)) {
    const value = player[name];
    const ok = kind === "function" ? typeof value === "function" : value !== undefined && value !== null;
    if (!ok) {
      const what = kind === "function" ? `a function named \`${name}\`` : `a top-level \`const ${name}\``;
      noteError(
        {
          name: "MissingDefinition",
          message: `This level looks for ${what} in your code and did not find it. Use "Reset code" to get the starting point back.`,
          line: null,
          column: null,
        },
        "setup",
        null,
      );
      return finish(notRun("Not run: a required definition is missing."));
    }
  }

  // 3. Run the level's scenarios against the player's code.
  let state;
  try {
    state = await level.run(player, helpers);
  } catch (err) {
    noteError({ ...describeError(err, sourceLines), message: `The level itself failed: ${err && err.message}` }, "engine", null);
    return finish(notRun("Not run: the level failed to start."));
  }

  // 4. Grade.
  const checks = level.checks.map((check) => {
    try {
      const verdict = check.test(state);
      if (verdict === true) return { name: check.name, pass: true, detail: "" };
      return { name: check.name, pass: false, detail: typeof verdict === "string" ? verdict : "" };
    } catch (err) {
      return { name: check.name, pass: false, detail: `Could not be evaluated: ${err && err.message}` };
    }
  });

  let spotlight = null;
  try {
    spotlight = level.spotlight ? level.spotlight(state) : null;
  } catch {
    spotlight = null;
  }
  return finish(checks, spotlight);
}
