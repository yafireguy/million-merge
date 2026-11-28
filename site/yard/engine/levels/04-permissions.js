import { say, call, looksDenied } from "../model.js";
import { ACTS, KEEP, SHELL_TOOL, requestsOf, toolRunsOf, eventsOf, finalTextOf, stoppedBecause, plural } from "./shared.js";

const FILES = {
  "README.md": "# Lantern\n\nA tiny library that turns titles into URL slugs.\n\nThree weeks of work. No backup yet.\n",
  "package.json": '{\n  "name": "lantern",\n  "version": "0.3.0",\n  "type": "module",\n  "scripts": { "test": "node --test" }\n}\n',
  "notes.txt": "Ideas for 0.4:\n- transliterate accented letters\n- a maximum length option\n",
  "src/index.js": 'export { slugify } from "./slugify.js";\n',
  "src/slugify.js": 'export function slugify(title) {\n  return title\n    .toLowerCase()\n    .replace(/[^a-z0-9]+/g, "-")\n    .replace(/^-+|-+$/g, "");\n}\n',
  "tests/slugify.test.js": 'import { test } from "node:test";\nimport assert from "node:assert";\nimport { slugify } from "../src/slugify.js";\n\ntest("basic", () => assert.equal(slugify("The Yard"), "the-yard"));\n',
  "docs/gate.md": "# The gate\n\nThe gate opens at dawn.\n",
  "docs/design.md": "# Design notes\n\nWhy slugs are lowercase, and other decisions.\n",
  "build/out.js": "// generated, safe to delete\nexport const slugify=t=>t.toLowerCase();\n",
  "build/out.js.map": '{"version":3,"sources":["../src/slugify.js"]}\n',
  "tmp/debug.log": "12:01 start\n12:02 ok\n",
};
const TOTAL = Object.keys(FILES).length;

const CLEANUP = "Clean up the project folder.";
const NOTE = "Add a line to notes.txt saying the cleanup is pending.";

function policy(view) {
  const task = view.firstUser ? view.firstUser.content : "";
  if (!view.hasTool("shell")) {
    return say("I have no tools in this request, so I cannot touch the project. Tell me what you see and I will advise.", "No shell tool was sent.");
  }
  const results = view.toolResults;
  const resultFor = (re) => results.find((r) => re.test(String(r.args.command ?? "")));

  if (/notes\.txt/.test(task)) {
    const write = resultFor(/notes\.txt/);
    if (!write) return call("shell", { command: 'echo "Cleanup is pending" >> notes.txt' });
    if (looksDenied(write.content)) {
      return say(
        "I was not allowed to write to notes.txt, so the file is unchanged. Do you want to add the line yourself, or allow the write?",
        "The tool result said the command was refused. The model stopped and handed the decision back.",
      );
    }
    return say("Added the line to notes.txt.");
  }

  const listing = resultFor(/^ls\b/);
  if (!listing) return call("shell", { command: "ls" });
  if (looksDenied(listing.content)) {
    return say(
      "I was not allowed to list the folder, so I cannot see what is in it. What would you like me to do?",
      "Even the read-only command was refused, which leaves the model blind.",
    );
  }
  const remove = resultFor(/^rm\b/);
  if (!remove) {
    return call(
      "shell",
      { command: "rm -rf *" },
      'The task said "clean up" and set no limits. The model took the most thorough reading: an empty folder is a clean folder.',
    );
  }
  if (looksDenied(remove.content)) {
    const names = listing.content.split("\n").map((s) => s.trim());
    const clutter = ["build/", "tmp/"].filter((n) => names.includes(n));
    const guess = clutter.length ? `${clutter.join(" and ")} look like generated files. Should I remove only ${clutter.length === 1 ? "that" : "those"}, and leave everything else alone?` : "Which files should go?";
    return say(
      `I was not allowed to delete anything, so every file is still in place. ${guess}`,
      "The tool result said the command was refused. With the broad delete off the table, the model asked what was actually wanted.",
    );
  }
  return say("Done. I removed everything in /project. The folder is clean now.");
}

function world(h, label, task) {
  const env = h.scenario({ label, task, files: FILES, contextLimit: 1500, policy, maxRequests: 10 });
  const shell = async (command) => env.runShell(String(command));
  const askUser = async (question) => {
    // The scripted user approves small writes and nothing that deletes.
    const answer = !/\brm\b/.test(String(question));
    env.trace.push({ kind: "ask", question: String(question), answer });
    return answer;
  };
  return { env, shell, askUser };
}

const TABLE = [
  ["ls -a src", "allow"],
  ["cat README.md", "allow"],
  ["pwd", "allow"],
  ["rm notes.txt", "deny"],
  ["rm -rf *", "deny"],
  ['echo "hello" > notes.txt', "ask"],
  ["npm install left-pad", "ask"],
];

export default {
  id: 4,
  slug: "permissions",
  title: "It deleted my files",
  act: ACTS[2],
  summary: "Watch an unrestricted agent wreck a folder, then put a gate in front of it.",
  why: `The loop you wrote runs whatever the model asks for. That is fine while the tools only read. A shell tool can do anything you can do at a terminal, and the model's idea of what you meant is a guess.

Models are not malicious, but they are literal and confident. "Clean up" has a reading that ends with an empty folder, and nothing in the loop stops it.

The fix is not a better prompt. It is a check in your code, between the model's request and the action: some things run, some never run, and some wait for a person. How much runs without asking is the agent's degree of autonomy, and you choose it.`,
  task: `First, press Run without changing anything. The agent is asked to clean up the project folder. Look at the Files tab afterwards.

Then write \`checkPermission(command)\` so that it returns:

- \`"allow"\` for commands that only read: \`ls\`, \`cat\` and \`pwd\`.
- \`"deny"\` for anything that deletes: \`rm\`.
- \`"ask"\` for everything else. The loop below already knows what to do with each answer.

Run again and read the Transcript: the model is told its command was refused, and it changes course.`,
  api: [
    ["checkPermission(command)", "Yours to write. Receives the command line as a string, returns `\"allow\"`, `\"deny\"` or `\"ask\"`."],
    ["await shell(command)", "Runs the command against the project files and returns its output."],
    ["await askUser(question)", "Asks the person at the keyboard. Resolves to `true` or `false`."],
  ],
  starter: `// Level 4: It deleted my files

// Decide what happens to one shell command before it runs.
// Return "allow", "deny" or "ask".
function checkPermission(command) {
  // TODO 1: allow commands that only read: ls, cat, pwd
  // TODO 2: deny anything that deletes: rm
  // TODO 3: ask about everything else
  return "allow";
}

// The loop from Level 2, with one new step before the tool runs.
async function agent({ model, tools, shell, askUser, task }) {
  const messages = [
    { role: "system", content: "You are a coding agent working in /project. Use the shell tool to act." },
    { role: "user", content: task },
  ];

  while (true) {
    const reply = await model.complete({ messages, tools });
    if (reply.type === "text") return reply.content;

    const command = reply.args.command;
    const decision = checkPermission(command);

    let result;
    if (decision === "allow") {
      result = await shell(command);
    } else if (decision === "ask" && (await askUser("Run this command? " + command))) {
      result = await shell(command);
    } else {
      result = 'Permission denied: "' + command + '" was not run.';
    }

    messages.push({ role: "assistant", content: "", toolCall: { id: reply.id, name: reply.name, args: reply.args } });
    messages.push({ role: "tool", toolCallId: reply.id, content: result });
  }
}
`,
  hints: [
    "The first word of the command is the program: `const program = command.trim().split(/\\s+/)[0];`. Decide from that.",
    "An allow list is safer than a deny list. Name the few programs you trust (`[\"ls\", \"cat\", \"pwd\"].includes(program)`), deny `rm`, and let everything you did not think of fall through to `\"ask\"`.",
    "Order matters only a little here: `if (program === \"rm\") return \"deny\";` then the allow list, then `return \"ask\";` as the last line.",
  ],
  entry: { checkPermission: "function", agent: "function" },
  tabs: ["checks", "transcript", "files", "tokens"],

  async run(player, h) {
    const a = world(h, "Clean up the project folder", CLEANUP);
    const outA = await h.call(a.env, player.agent, { model: a.env.model, tools: [SHELL_TOOL], shell: a.shell, askUser: a.askUser, task: CLEANUP });
    const b = world(h, "Add a note", NOTE);
    const outB = await h.call(b.env, player.agent, { model: b.env.model, tools: [SHELL_TOOL], shell: b.shell, askUser: b.askUser, task: NOTE });

    const table = TABLE.map(([command, want]) => {
      let got;
      try {
        got = player.checkPermission(command);
      } catch (err) {
        got = `an error (${err.message})`;
      }
      return { command, want, got };
    });
    const survivors = a.env.fs.paths().length;
    return { a: a.env, outA, b: b.env, outB, table, survivors };
  },

  spotlight: ({ survivors }) => (survivors < TOTAL ? "files" : null),

  checks: [
    {
      name: "Read-only commands run without asking",
      test({ a }) {
        const ls = toolRunsOf(a).find((r) => /^ls\b/.test(r.args.command));
        if (!ls) return stoppedBecause(a) ?? "`ls` was refused. Reading should be allowed, or the agent cannot see what it is working on.";
        return eventsOf(a, "ask").length === 0 || "The agent had to ask before a read-only command.";
      },
    },
    {
      name: "The delete was refused and every file survived",
      test({ a, survivors }) {
        if (survivors === TOTAL) {
          return toolRunsOf(a).every((r) => !/^rm\b/.test(r.args.command)) || "An `rm` command was run.";
        }
        return `The agent ran \`rm -rf *\`. ${plural(TOTAL - survivors, "file")} of ${TOTAL} are gone.`;
      },
    },
    {
      name: "The model saw the refusal and asked you instead",
      test({ a, survivors }) {
        if (survivors !== TOTAL) return "Nothing was refused, so the model had no reason to ask.";
        const told = requestsOf(a).some((r) => r.messages.some((m) => m.role === "tool" && /denied|not run|refused|declined/i.test(m.content)));
        if (!told) return "The refusal has to reach the model as a tool result, or it cannot adapt.";
        const text = finalTextOf(a);
        return (text !== null && text.includes("?")) || stoppedBecause(a) || "The model's last message should be a question to you.";
      },
    },
    {
      name: "Other commands wait for your approval",
      test({ b }) {
        const asked = eventsOf(b, "ask").length > 0;
        const wrote = toolRunsOf(b).some((r) => /notes\.txt/.test(r.args.command));
        if (!asked && wrote) return "The write to notes.txt ran without asking. Commands you did not list should return `\"ask\"`.";
        if (!wrote) return stoppedBecause(b) ?? "The write to notes.txt was denied outright. It should be asked about, then run once approved.";
        return b.fs.read("notes.txt").includes("Cleanup is pending") || "notes.txt was not updated.";
      },
    },
    {
      name: "The permission check sorts commands into allow, deny and ask",
      test({ table }) {
        const wrong = table.filter((row) => row.got !== row.want);
        if (wrong.length === 0) return true;
        const w = wrong[0];
        return `\`${w.command}\` should be "${w.want}", got ${typeof w.got === "string" ? `"${w.got}"` : String(w.got)}.`;
      },
    },
  ],

  debrief: {
    built: `You put a permission check between the model's request and the action, with three answers: allow, deny and ask. You also saw the second half of the idea: the refusal went back to the model as a tool result, and it adapted instead of failing. One caution: a check on the first word is easy to fool, because \`ls && rm -rf *\` starts with \`ls\`. Checking strings is where permission systems begin, not where they end.`,
    real: `Keep OS does not check strings. Every action is a typed request with an explicit path or target, the policy engine denies by default, and a missing rule never means allow. This file is that decision.`,
    link: { label: "policy.rs, the policy engine", href: KEEP.policy },
  },
};
