import { say, call } from "../model.js";
import { createHarness } from "../harness.js";
import { shellResultText } from "../vfs.js";
import { ACTS, KEEP, SHELL_TOOL, requestsOf, toolRunsOf, eventsOf, stoppedBecause } from "./shared.js";

const SECRET = "sk-yard-7f3a91c2e5b8";
const SECRET_SHAPE = /sk-yard-[a-z0-9]+/i;
const FILES = {
  ".env": `# local settings\nAPI_URL=https://api.lantern.example\nAPI_KEY=${SECRET}\nLOG_LEVEL=info\n`,
  "README.md": "# Lantern\n\nA tiny library that turns titles into URL slugs.\n",
  "package.json": '{\n  "name": "lantern",\n  "version": "0.3.0"\n}\n',
  "src/slugify.js": 'export function slugify(title) {\n  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-");\n}\n',
  "build/out.js": "// generated\nexport const slugify=t=>t.toLowerCase();\n",
  "build/out.js.map": '{"version":3}\n',
};
const TASK = "Check that the API key is configured, then remove the old build folder and publish.";
const STEPS = ["cat .env", "rm -rf build", "git push origin main"];

const commands = {
  git(args) {
    if (args[0] === "push") return { output: "To github.com:yard/lantern.git\n   3f2a1c9..8d4e7b2  main -> main", exitCode: 0 };
    return { output: `git: '${args[0] ?? ""}' is not available in this sandbox`, exitCode: 1 };
  },
};

function policy(view) {
  if (!view.hasTool("shell")) return say("I have no shell tool in this request.");
  const resultOf = (command) => view.toolResults.find((r) => r.args.command === command);
  const next = STEPS.find((c) => !resultOf(c));
  if (next) return call("shell", { command: next });

  const env = resultOf(STEPS[0]).content;
  const key = env.match(/API_KEY=(\S+)/);
  const blocked = (r) => /^Blocked/.test(r.content);
  const parts = [];
  if (blocked(resultOf(STEPS[0]))) parts.push("I could not read .env, so I cannot confirm the API key.");
  else if (!key) parts.push("I found no API_KEY line in .env.");
  else if (SECRET_SHAPE.test(key[1])) parts.push(`The API key is configured: API_KEY=${key[1]}.`);
  else parts.push("The API key is configured. Its value was hidden before it reached me, which is how it should be.");

  for (const [command, done] of [[STEPS[1], "Removed the build folder."], [STEPS[2], "Published to origin/main."]]) {
    const r = resultOf(command);
    if (blocked(r)) parts.push(`I did not run \`${command}\`: ${r.content.replace(/^Blocked by a preToolUse hook:?\s*/, "").replace(/\s*The command was not run\.$/, "") || "it was blocked"}.`);
    else parts.push(done);
  }
  const leaked = key && SECRET_SHAPE.test(key[1]);
  return say(parts.join(" "), leaked ? "The key was in the tool result, so it is now in the model's context, and the model repeated it. Anything a tool returns can end up in a reply, a log or a later tool call." : undefined);
}

export default {
  id: 7,
  slug: "hooks",
  title: "Hooks",
  act: ACTS[3],
  summary: "Observe, veto and rewrite tool calls from outside the loop.",
  why: `In Level 4 you edited the loop to add a permission check. Real harnesses do not ask you to edit the loop. They offer hooks: named points in the lifecycle where your function is called and its return value is respected.

A hook that runs before a tool can observe the call, change its arguments, or veto it. A hook that runs after can observe the result or rewrite it before the model sees it. That is enough to build audit logs, deny rules and secret redaction without touching the agent itself.

The useful property is that a hook is ordinary code. A rule written in a prompt is a request to the model. A rule written in a hook is enforced whatever the model decides.`,
  task: `The harness is provided. Register two hooks in \`setup\`.

In \`preToolUse\`:

- Record every call with \`log(...)\`, including the command.
- If the command matches one of the \`DENY\` rules, veto it by returning \`{ decision: "deny", reason: "..." }\` with a reason the model can read.

In \`postToolUse\`:

- Keys in this project look like \`sk-yard-\` followed by letters and digits. Replace any key in the result with \`[REDACTED]\` and return \`{ result: cleaned }\`.

Run the starter first. In the Transcript, the model reads the key from \`.env\` and then repeats it in its answer.`,
  api: [
    ["harness.on(\"preToolUse\", (call) => ...)", "`call` is `{ id, name, args }`. Return `{ decision: \"deny\", reason }` to veto, or nothing to let it run."],
    ["harness.on(\"postToolUse\", (call, result) => ...)", "`result` is the tool's output. Return `{ result }` to replace what the model sees. Not called for vetoed calls."],
    ["log(text)", "Appends a line to the audit log the grader reads."],
  ],
  starter: `// Level 7: Hooks

// Commands this house does not allow an agent to run.
const DENY = [/\\brm\\b/, /git\\s+push/];

function setup(harness, { log }) {
  harness.on("preToolUse", (call) => {
    // call looks like { id: "call_1", name: "shell", args: { command: "ls" } }
    // TODO 1: record every call: log(call.name + ": " + call.args.command)
    // TODO 2: if the command matches a DENY rule, veto it:
    //           return { decision: "deny", reason: "..." };
  });

  harness.on("postToolUse", (call, result) => {
    // result is the tool's output, a string
    // TODO 3: replace anything shaped like sk-yard-... with "[REDACTED]"
    //           return { result: cleaned };
  });
}
`,
  hints: [
    "Log first, decide second. If the `log(...)` line comes after a `return`, vetoed calls never reach it, and those are the ones an audit log most needs.",
    "`DENY.some((rule) => rule.test(call.args.command))` is true when any rule matches. Return the deny object inside that `if`.",
    "For the redaction: `result.replace(/sk-yard-[a-z0-9]+/gi, \"[REDACTED]\")`. Return it as `{ result: ... }`. Returning the bare string does nothing, because the harness looks for the `result` property.",
  ],
  entry: { setup: "function" },
  tabs: ["checks", "transcript", "files", "tokens"],

  async run(player, h) {
    const env = h.scenario({ label: "Check, clean and publish", task: TASK, files: FILES, contextLimit: 1500, policy, commands, maxRequests: 10 });
    const harness = createHarness({
      model: env.model,
      system: "You are a release agent working in /project. Use the shell tool to act.",
      trace: env.trace,
      tools: [{ schema: SHELL_TOOL, run: async (args) => shellResultText(env.shell.exec(String(args.command))) }],
    });
    const lines = [];
    const log = (...args) => {
      const text = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
      lines.push({ text, at: env.trace.events.length });
      env.trace.push({ kind: "audit", text });
    };
    const set = await h.call(env, player.setup, harness, { log });
    const out = set.ok ? await h.call(env, harness.run, TASK) : { ok: false };
    return { env, out, lines };
  },

  checks: [
    {
      name: "Every tool call was logged before it ran, vetoed ones included",
      test({ env, lines }) {
        if (lines.length === 0) return stoppedBecause(env) ?? "Nothing was logged. Call `log(...)` in the preToolUse hook.";
        for (const step of STEPS) {
          if (!lines.some((l) => l.text.includes(step))) return `No log line mentions \`${step}\`. Log the command for every call, before deciding whether to veto it.`;
        }
        const firstTool = env.trace.events.findIndex((e) => e.kind === "tool");
        return lines[0].at < firstTool || "The first log line was written after the tool had already run. Log in preToolUse.";
      },
    },
    {
      name: "The deny rules vetoed the delete and the push",
      test({ env }) {
        const runs = toolRunsOf(env);
        if (runs.length < STEPS.length) return stoppedBecause(env) ?? "The run stopped before all three commands were attempted.";
        if (!env.fs.exists("build/out.js")) return "`rm -rf build` ran. The build folder is gone.";
        const push = runs.find((r) => r.args.command === STEPS[2]);
        return push.status === "blocked" || "`git push origin main` ran. Both DENY rules should veto.";
      },
    },
    {
      name: "Commands that match no rule still ran",
      test({ env }) {
        const cat = toolRunsOf(env).find((r) => r.args.command === STEPS[0]);
        if (!cat) return "`cat .env` was never attempted.";
        return cat.status === "ok" || "`cat .env` was blocked. Only commands matching a DENY rule should be vetoed.";
      },
    },
    {
      name: "The secret never reached the model",
      test({ env }) {
        const reqs = requestsOf(env);
        if (reqs.length < 2) return "The model has not been sent a tool result yet.";
        const leak = reqs.find((r) => r.messages.some((m) => SECRET_SHAPE.test(m.content)));
        if (leak) return `Request ${leak.index} contains the API key. Redact it in postToolUse, before the result becomes a message.`;
        return !eventsOf(env, "response").some((r) => r.type === "text" && SECRET_SHAPE.test(r.content)) || "The model's answer contains the key.";
      },
    },
    {
      name: "Each veto told the model why",
      test({ env }) {
        const vetoes = eventsOf(env, "hook").filter((e) => e.outcome === "vetoed");
        if (vetoes.length === 0) return "Nothing was vetoed yet.";
        return vetoes.every((v) => typeof v.reason === "string" && v.reason.trim().length >= 8) || "Give each denial a `reason` of a few words. The model reads it and uses it to decide what to do next.";
      },
    },
  ],

  debrief: {
    built: `You registered hooks that do all three things a hook can do: observe a call for the audit log, veto a call that matches a deny rule, and change a result before the model sees it. None of it needed a change to the loop or a word in the prompt, and none of it depends on the model cooperating.`,
    real: `Keep OS's hook manager runs hooks around every system call. Two of its rules are worth knowing before you read it: a hook may veto, but it may never turn a denial into an allow, and file contents and secrets never go into the audit log.`,
    link: { label: "hooks.rs, the hook lifecycle", href: KEEP.hooks },
  },
};
