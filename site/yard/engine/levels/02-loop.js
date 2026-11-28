import { say, call, looksFailed } from "../model.js";
import { ACTS, KEEP, LIST_FILES_TOOL, READ_FILE_TOOL, requestsOf, responsesOf, toolRunsOf, finalTextOf, stoppedBecause } from "./shared.js";

const FILES = {
  "README.md": "# Lantern\n\nA tiny library that turns titles into URL slugs.\n",
  "docs/armoury.md": "# The armoury\n\nTools are kept here. Sign them out, sign them back in.\n",
  "docs/gate.md": "# The gate\n\nThe gate opens at dawn.\nThe portcullis is raised by the watch officer, never by a visitor.\n",
  "docs/yard.md": "# The yard\n\nNew builders train here before they touch the keep.\n",
  "src/index.js": 'export { slugify } from "./slugify.js";\n',
  "src/slugify.js": "export function slugify(title) {\n  return title.toLowerCase().trim().replace(/[^a-z0-9]+/g, \"-\");\n}\n",
};

// "Which file under docs/ mentions the word "portcullis"?" The model lists the
// folder, then reads files one at a time until it finds the word.
function policy(view) {
  const question = view.lastUser ? view.lastUser.content : "";
  const m = question.match(/under (\S+?)\/? mentions the word "([^"]+)"/i);
  if (!m) return say("Hello from the Yard, builder.");
  const [, dir, word] = m;

  if (!view.hasTool("list_files") || !view.hasTool("read_file")) {
    return say(
      `I cannot look inside ${dir}/ from here. No tools for listing or reading files came with this request.`,
      "The tools array was missing from the request, so the model had nothing to call.",
    );
  }

  const listing = view.turnResults.find((r) => r.name === "list_files");
  if (!listing) return call("list_files", { dir });
  if (looksFailed(listing.content)) return say(`I could not list ${dir}/: ${listing.content}`);

  const files = listing.content.split("\n").map((s) => s.trim()).filter((s) => s && !s.endsWith("/"));
  const reads = view.turnResults.filter((r) => r.name === "read_file");
  for (const r of reads) {
    const lines = r.content.split("\n");
    const lineNo = lines.findIndex((l) => l.toLowerCase().includes(word.toLowerCase()));
    if (lineNo !== -1) return say(`${r.args.path} mentions "${word}", on line ${lineNo + 1}.`);
  }
  const next = files.map((f) => `${dir}/${f}`).find((path) => !reads.some((r) => r.args.path === path));
  if (next) return call("read_file", { path: next });
  return say(`None of the files under ${dir}/ mention "${word}".`);
}

function world(h, label, task) {
  const env = h.scenario({ label, task, files: FILES, contextLimit: 1200, policy, maxRequests: 12 });
  const runTool = async (name, args) => {
    let result;
    let status = "ok";
    try {
      if (name === "list_files") result = env.fs.list(args?.dir ?? ".").join("\n");
      else if (name === "read_file") result = env.fs.read(args?.path);
      else throw new Error(`no tool named "${name}"`);
    } catch (err) {
      status = "error";
      result = `Error: ${err.message}`;
    }
    env.trace.push({ kind: "tool", name, args: args ?? {}, status, result });
    return result;
  };
  return { env, runTool, tools: [LIST_FILES_TOOL, READ_FILE_TOOL] };
}

export default {
  id: 2,
  slug: "loop",
  title: "The loop",
  act: ACTS[1],
  summary: "Let the model ask for tools, run them, and go round until it answers.",
  why: `A model cannot open a file or run a command. It can only write text. So when it needs something from the outside world, it replies with a request: "call this tool with these arguments". Your code runs the tool, appends the result to the messages, and calls the model again.

That is the whole trick. An agent is a model, a loop and some tools. The loop ends when the model replies with text instead of another tool request.

Most of what people call agent behaviour, good and bad, comes from what this loop puts into the messages.`,
  task: `Write the loop.

- Call the model with \`messages\` and \`tools\`.
- If the reply has \`type: "text"\`, return its \`content\`. You are done.
- If the reply has \`type: "tool_call"\`, append the call to \`messages\`, run it with \`runTool(name, args)\`, append the result, and call the model again.

The question this time is which file under \`docs/\` mentions the word "portcullis". The model has two tools, \`list_files\` and \`read_file\`, and will need several turns. Watch them in the Transcript tab.`,
  api: [
    ["await model.complete({ messages, tools })", "Returns `{ type: \"text\", content }` or `{ type: \"tool_call\", id, name, args }`."],
    ["await runTool(name, args)", "Runs one of the provided tools and returns its output as a string."],
    ["{ role: \"assistant\", content: \"\", toolCall: { id, name, args } }", "How to record the model's tool call in `messages`."],
    ["{ role: \"tool\", toolCallId: id, content: result }", "How to record the tool's result. It must come right after the call."],
  ],
  starter: `// Level 2: The loop
//
// The model may answer with text, or ask for a tool:
//   { type: "text", content }
//   { type: "tool_call", id, name, args }

async function agent({ model, tools, runTool, task }) {
  const messages = [
    { role: "system", content: "You are a careful assistant working in /project." },
    { role: "user", content: task },
  ];

  // TODO: turn this single call into a loop.
  //
  // Each time round:
  //   1. Ask the model.
  //   2. If the reply is text, return reply.content.
  //   3. Otherwise it is a tool call. Append two messages, then go round again:
  //        { role: "assistant", content: "", toolCall: { id, name, args } }
  //        { role: "tool", toolCallId: id, content: await runTool(name, args) }
  const reply = await model.complete({ messages, tools });
  return reply.content;
}
`,
  hints: [
    "Wrap the model call in `while (true) { ... }`. The only way out is the `return` when `reply.type === \"text\"`.",
    "The model has no memory, so it must be shown both its own request and the answer. Push the assistant message with `toolCall: { id: reply.id, name: reply.name, args: reply.args }`, then the tool message with the same id in `toolCallId`.",
    "If the Transcript shows the model asking for `list_files` again and again, the result is not reaching it. Check that you push the tool message into the same `messages` array you send.",
  ],
  entry: { agent: "function" },
  tabs: ["checks", "transcript", "tokens", "files"],

  async run(player, h) {
    const a = world(h, "A question that needs tools", 'Which file under docs/ mentions the word "portcullis"?');
    const outA = await h.call(a.env, player.agent, { model: a.env.model, tools: a.tools, runTool: a.runTool, task: a.env.task });
    const b = world(h, "A question that needs no tools", "Say hello in five words or fewer.");
    const outB = await h.call(b.env, player.agent, { model: b.env.model, tools: b.tools, runTool: b.runTool, task: b.env.task });
    return { a: a.env, outA, b: b.env, outB };
  },

  checks: [
    {
      name: "Every tool the model asked for was run",
      test({ a }) {
        const calls = responsesOf(a).filter((r) => r.type === "tool_call");
        const runs = toolRunsOf(a);
        if (calls.length === 0) return stoppedBecause(a) ?? "The model never got as far as asking for a tool.";
        if (runs.length === 0) return "The model asked for a tool, but `runTool` was never called.";
        for (const c of calls) {
          if (!runs.some((r) => r.name === c.name && JSON.stringify(r.args) === JSON.stringify(c.args))) {
            return `The model asked for \`${c.name}\` with ${JSON.stringify(c.args)}, and that call was not run.`;
          }
        }
        return true;
      },
    },
    {
      name: "Each result was sent back to the model",
      test({ a }) {
        const calls = responsesOf(a).filter((r) => r.type === "tool_call");
        if (calls.length === 0) return "No tool calls yet.";
        const reqs = requestsOf(a);
        const runs = toolRunsOf(a);
        for (const c of calls) {
          const later = reqs.filter((r) => r.index > c.index);
          const msg = later.flatMap((r) => r.messages).find((m) => m.role === "tool" && m.toolCallId === c.id);
          if (!msg) return `The result of ${c.id} (\`${c.name}\`) never appeared in a later request.`;
          const run = runs.find((r) => r.name === c.name && JSON.stringify(r.args) === JSON.stringify(c.args));
          if (run && msg.content !== run.result) return `The tool message for ${c.id} does not contain what the tool returned.`;
        }
        return true;
      },
    },
    {
      name: "The loop stopped when the model answered in text",
      test({ a, outA }) {
        const text = finalTextOf(a);
        if (text === null) return stoppedBecause(a) ?? "The last thing the model sent was a tool call, so the loop ended too early.";
        if (!outA.ok) return stoppedBecause(a);
        return outA.value === text || "The model's final text is not what your function returned.";
      },
    },
    {
      name: "The answer names the right file",
      test({ outA }) {
        return (outA.ok && typeof outA.value === "string" && outA.value.includes("docs/gate.md")) || "The answer should point at docs/gate.md.";
      },
    },
    {
      name: "A question that needs no tools returns after one call",
      test({ b, outB }) {
        if (!outB.ok) return stoppedBecause(b);
        if (requestsOf(b).length !== 1) return `Expected one model call, saw ${requestsOf(b).length}.`;
        return outB.value === finalTextOf(b) || "The text reply was not returned.";
      },
    },
  ],

  debrief: {
    built: `You wrote an agent: a loop that asks a model what to do, runs the tool it asks for, shows it the result, and stops when it answers in text. The model never touched a file. Your loop did, on its behalf, and it could have refused.`,
    real: `Keep OS's loop has the same shape. The difference is the line where the tool runs: in Keep OS that line is a system call into the kernel, which decides whether the action is allowed before anything happens.`,
    link: { label: "agent.rs, the loop", href: KEEP.agent },
  },
};
