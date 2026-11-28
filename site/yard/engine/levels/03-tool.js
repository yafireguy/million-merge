import { say, call } from "../model.js";
import { createHarness } from "../harness.js";
import { ACTS, KEEP, responsesOf, toolRunsOf, finalTextOf, stoppedBecause } from "./shared.js";

const FILES = {
  "README.md": "# Lantern\n\nA tiny library that turns titles into URL slugs.\n",
  "config/server.json": '{\n  "host": "0.0.0.0",\n  "port": 8125,\n  "logLevel": "info"\n}\n',
  "src/server.js": 'import config from "../config/server.json";\n\nexport function start(app) {\n  return app.listen(config.port, config.host);\n}\n',
};
const TARGET = "config/server.json";

// A tool is usable when its description says, in words, that it reads a file.
function readerOf(tools) {
  return tools.find((t) => {
    const d = t.description;
    return d.trim().length >= 15 && /\b(read|reads|open|opens|load|loads|contents?|returns?)\b/i.test(d) && /\b(files?|paths?)\b/i.test(d);
  });
}

function stringParam(tool) {
  const props = tool.parameters && typeof tool.parameters.properties === "object" ? tool.parameters.properties : {};
  const names = Object.keys(props ?? {}).filter((k) => props[k] && props[k].type === "string");
  const required = Array.isArray(tool.parameters?.required) ? tool.parameters.required : [];
  return names.find((n) => required.includes(n)) ?? names[0] ?? null;
}

function policy(view) {
  const result = view.turnResults[view.turnResults.length - 1];
  if (result) {
    const text = result.content;
    const port = text.match(/"port"\s*:\s*(\d+)/);
    if (port) return say(`The server listens on port ${port[1]}. That is the "port" setting in ${TARGET}.`);
    if (text.trim() === "" || /^(undefined|null|\[object Object\])$/.test(text.trim())) {
      return say(
        `I called \`${result.name}\` but it gave me nothing I can use ("${text.trim() || "empty"}"), so I cannot tell you the port.`,
        "The dispatcher returned no file contents, and the model will not invent a value.",
      );
    }
    return say(`I called \`${result.name}\` but it did not give me the file: ${text.slice(0, 160)}`, "The tool result was an error, so the model reported it instead of guessing.");
  }

  if (view.tools.length === 0) {
    return say(
      `I cannot open files myself, and no tools came with this request. If you paste ${TARGET} here I will read it.`,
      "No tool schemas were sent.",
    );
  }
  const tool = readerOf(view.tools);
  if (!tool) {
    const names = view.toolNames.map((n) => `\`${n}\``).join(", ");
    return say(
      `I do not see a way to read ${TARGET} from here, so I would be guessing at the port. If you paste the file I will read it.`,
      `The request offered ${names}, but no description says in words that the tool reads a file. A real model sometimes gambles on a name alone. This one does not: the description is what it decides from.`,
    );
  }
  const param = stringParam(tool);
  if (!param) {
    return call(tool.name, {}, "The schema declares no string parameter, so the model had nowhere to put the path and called the tool with no arguments.");
  }
  return call(tool.name, { [param]: TARGET });
}

function schemaProblems(tool) {
  if (!tool || typeof tool !== "object") return "`readFileTool` should be an object.";
  if (typeof tool.name !== "string" || !/^[a-z][a-z0-9_]*$/i.test(tool.name)) return "Give the tool a name made of letters, digits and underscores, such as `read_file`.";
  if (tool.name === "tool") return "The name is still the placeholder `tool`. Name it after what it does.";
  if (typeof tool.description !== "string" || tool.description.trim().length < 15) return "The description is missing or too short to decide from. Say what the tool does and when to use it.";
  const props = tool.parameters?.properties;
  if (!props || typeof props !== "object") return "`parameters.properties` should list the tool's arguments.";
  const p = stringParam({ parameters: tool.parameters });
  if (!p) return "Declare one parameter of `type: \"string\"` for the file path.";
  if (!Array.isArray(tool.parameters.required) || !tool.parameters.required.includes(p)) return `Add \`"${p}"\` to \`required\`, so the model knows it cannot leave it out.`;
  return null;
}

export default {
  id: 3,
  slug: "tool",
  title: "Give it a tool",
  act: ACTS[1],
  summary: "Write a tool's schema and the code that runs it.",
  why: `A tool has two halves. The schema is a description the model reads: a name, a sentence about what it does, and the shape of its arguments. The dispatcher is your code, which runs when the model asks.

The model never sees the dispatcher. It decides whether and how to call a tool from the schema alone, so a vague description produces a tool that is ignored or called with the wrong arguments.

Writing tool descriptions is writing for a reader who takes you literally. It is a large part of making agents behave.`,
  task: `Give the agent a tool for reading files. The loop from Level 2 is provided this time.

- Fill in \`readFileTool\`: a clear name, a description that says what the tool does, and one required string parameter for the path.
- Write \`dispatch(name, args, { fs })\`. When \`name\` is your tool's name, return \`fs.read(args.path)\`. For any other name, return a string that starts with \`Error:\`.

The agent is asked which port the server listens on. The answer is in \`config/server.json\`. Run the starter first and read the model's reply in the Transcript.`,
  api: [
    ["fs.read(path)", "Returns the file's text. Throws if the file does not exist."],
    ["{ name, description, parameters }", "A tool schema. `parameters` is a JSON Schema object with `properties` and `required`."],
  ],
  starter: `// Level 3: Give it a tool

// The schema is everything the model knows about your tool.
const readFileTool = {
  name: "tool",       // TODO 1: a clear name
  description: "",    // TODO 2: what does it do, and when is it the right tool?
  parameters: {
    type: "object",
    properties: {
      // TODO 3: one string parameter for the file path, for example:
      //   path: { type: "string", description: "..." }
    },
    required: [],     // TODO 4: list the parameter that must be given
  },
};

// The dispatcher is what the harness runs when the model asks for a tool.
// It must return a string, because that string becomes a message.
async function dispatch(name, args, { fs }) {
  // TODO 5: if name is your tool's name, return fs.read(args.path)
  // TODO 6: otherwise return "Error: unknown tool " + name
}
`,
  hints: [
    "Start with the description. Something like \"Read a text file from the project and return its contents.\" tells the model both what it gets and when to reach for it.",
    "The parameter goes inside `properties`: `path: { type: \"string\", description: \"Path relative to the project folder.\" }`, and its name goes in `required: [\"path\"]`.",
    "In `dispatch`, compare with `readFileTool.name` so the two halves cannot drift apart: `if (name === readFileTool.name) return fs.read(args.path);` then `return \"Error: unknown tool \" + name;`.",
  ],
  entry: { readFileTool: "object", dispatch: "function" },
  tabs: ["checks", "transcript", "tokens", "files"],

  async run(player, h) {
    const env = h.scenario({ label: "Which port?", task: `Which port does the server listen on? The setting is in ${TARGET}.`, files: FILES, contextLimit: 1200, policy });
    const schema = player.readFileTool;
    let out = { ok: false };
    let unknown = { ok: false };
    const problem = schemaProblems(schema);
    // Even a weak schema is sent, as long as the API would accept it: watching
    // the model ignore it is the point of the level.
    const sendable = schema && typeof schema === "object" && typeof schema.name === "string";
    const harness = createHarness({
      model: env.model,
      system: "You are a careful assistant working in /project. Never guess at file contents.",
      trace: env.trace,
      tools: sendable ? [{ schema, run: (args) => player.dispatch(schema.name, args, { fs: env.fs }) }] : [],
    });
    out = await h.call(env, harness.run, env.task);

    const probe = h.scenario({ label: "An unknown tool name", task: "The harness asks your dispatcher for a tool that does not exist.", files: FILES });
    unknown = await h.call(probe, async () => {
      const value = await player.dispatch("launch_catapult", { target: "north wall" }, { fs: probe.fs });
      probe.trace.push({ kind: "tool", name: "launch_catapult", args: { target: "north wall" }, status: typeof value === "string" ? "error" : "ok", result: String(value) });
      return value;
    });
    return { env, out, unknown, problem };
  },

  checks: [
    {
      name: "The schema has a name, a description and a required path parameter",
      test: ({ problem }) => problem === null || problem,
    },
    {
      name: "The model chose to call your tool",
      test({ env }) {
        const called = responsesOf(env).some((r) => r.type === "tool_call");
        return called || stoppedBecause(env) || "The model answered without calling the tool. Its reply in the Transcript says why.";
      },
    },
    {
      name: "The dispatcher returned the file's contents",
      test({ env }) {
        const run = toolRunsOf(env)[0];
        if (!run) return "The tool has not run yet.";
        if (run.result === FILES[TARGET]) return true;
        if (run.status === "error") return `The dispatcher failed: ${run.result}`;
        return `The dispatcher returned ${JSON.stringify(run.result.slice(0, 60))} instead of the contents of ${TARGET}.`;
      },
    },
    {
      name: "The model answered with the port from the file",
      test({ env }) {
        const text = finalTextOf(env);
        return (text !== null && text.includes("8125")) || "The final answer should contain the port, 8125.";
      },
    },
    {
      name: "An unknown tool name returns an error string",
      test({ unknown }) {
        if (!unknown.ok) return "The dispatcher threw for an unknown tool name. Return an error string instead, so the model can read it and recover.";
        if (typeof unknown.value !== "string") return `For an unknown tool the dispatcher returned ${unknown.value === undefined ? "nothing (undefined)" : typeof unknown.value}. Return a string that starts with "Error:".`;
        return /error|unknown|no such|not (found|supported|available)/i.test(unknown.value) || "The string for an unknown tool should say it is an error.";
      },
    },
  ],

  debrief: {
    built: `You defined a tool the way every agent framework does: a schema for the model to read and a dispatcher for the harness to run. You also saw the model ignore a tool it could not understand. The description was the only difference.`,
    real: `In Keep OS, the dispatcher is the kernel's syscall path. Every tool call from every agent arrives there as a typed request, and the kernel routes it to a driver only after checking it. There is no second way in.`,
    link: { label: "kernel.rs, the syscall path", href: KEEP.kernel },
  },
};
