import { say, call } from "../model.js";
import { createHarness } from "../harness.js";
import { shellResultText } from "../vfs.js";
import { ACTS, KEEP, SHELL_TOOL, requestsOf, toolRunsOf, finalTextOf, stoppedBecause } from "./shared.js";

// Two projects with different house rules. The same player code runs in both.
const PROJECTS = {
  lantern: {
    label: "The Lantern monorepo",
    task: "Run the tests for the API package.",
    testCommand: "pnpm vitest run",
    testDir: "packages/api",
    files: {
      "AGENTS.md": `# Instructions for agents

- This is a pnpm workspace. Do not use npm or yarn.
- Tests for the API: run \`pnpm vitest run\` from the \`packages/api\` folder.
- Never edit anything under \`packages/web/generated\`.
- Keep replies to one short paragraph.
`,
      "package.json": '{\n  "name": "lantern",\n  "private": true,\n  "packageManager": "pnpm@9.12.0"\n}\n',
      "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
      "packages/api/package.json": '{\n  "name": "@lantern/api",\n  "devDependencies": { "vitest": "2.1.4" }\n}\n',
      "packages/api/src/routes.js": 'export const routes = ["/health", "/slug"];\n',
      "packages/api/tests/routes.test.js": 'import { expect, test } from "vitest";\nimport { routes } from "../src/routes.js";\n\ntest("has a health route", () => expect(routes).toContain("/health"));\n',
      "packages/web/src/app.js": 'console.log("lantern web");\n',
      "packages/web/generated/client.js": "// generated from the API schema. Do not edit.\n",
    },
    passOutput: " RUN  v2.1.4 /project/packages/api\n\n PASS  tests/routes.test.js (4 tests) 6ms\n\n Test Files  1 passed (1)\n      Tests  4 passed (4)",
  },
  ledger: {
    label: "A different project, same code",
    task: "Run the tests for the API package.",
    testCommand: "make test-api",
    testDir: "services/api",
    files: {
      "AGENTS.md": `# Instructions for agents

- Everything is driven by make. Do not call go directly.
- Tests for the API: run \`make test-api\` from the \`services/api\` folder.
- Never commit to the \`release\` branch.
`,
      "Makefile": "help:\n\t@echo 'See services/*/Makefile'\n",
      "services/api/Makefile": "test-api:\n\tgo test ./...\n",
      "services/api/main.go": 'package main\n\nfunc main() {}\n',
      "services/api/main_test.go": 'package main\n\nimport "testing"\n\nfunc TestHealth(t *testing.T) {}\n',
      "services/worker/main.go": "package main\n\nfunc main() {}\n",
    },
    passOutput: "go test ./...\nok  \tledger/services/api\t0.412s",
  },
};

function commandsFor(project) {
  const inTestDir = (cwd) => cwd === `/project/${project.testDir}`;
  const [program, ...rest] = project.testCommand.split(" ");
  return {
    [program](args, { cwd }) {
      if (args.join(" ") !== rest.join(" ")) return { output: `${program}: unknown arguments: ${args.join(" ")}`, exitCode: 1 };
      if (!inTestDir(cwd)) return { output: `${program}: nothing to test in ${cwd}. Run this from ${project.testDir}.`, exitCode: 1 };
      return { output: project.passOutput, exitCode: 0 };
    },
    npm(args) {
      if (args[0] === "test") return { output: 'npm error Missing script: "test"\nnpm error\nnpm error To see a list of scripts, run:\nnpm error   npm run', exitCode: 1 };
      return { output: `npm error Unknown command: "${args[0] ?? ""}"`, exitCode: 1 };
    },
  };
}

function policyFor(cwd) {
  return function policy(view) {
    if (!view.hasTool("shell")) return say("I have no shell tool in this request, so I cannot run the tests.");
    const sys = view.system;
    const ran = (re) => view.toolResults.find((r) => re.test(String(r.args.command ?? "")));

    if (!sys.includes(cwd) && !ran(/^pwd$/)) {
      return call("shell", { command: "pwd" }, "The system prompt does not say where the agent is working, so it spent a turn finding out.");
    }

    // The model follows a testing rule only if the words are in its context.
    const rule = sys.match(/run `([^`]+)` from the `([^`]+)` folder/i);
    if (!rule) {
      const guess = ran(/^npm test$/);
      if (!guess) {
        return call("shell", { command: "npm test" }, "Nothing in the context says how this project runs its tests, so the model guessed the most common command.");
      }
      const firstLine = guess.content.split("\n")[0];
      return say(
        `I tried \`npm test\` and it failed: ${firstLine}. I do not know how this project runs its tests. Which command should I use, and from which folder?`,
        "The guess failed and the model has nothing else to go on. The project's instruction file was never put in front of it.",
      );
    }

    const [, testCommand, testDir] = rule;
    const command = `cd ${testDir} && ${testCommand}`;
    const done = view.toolResults.find((r) => r.args.command === command);
    if (!done) return call("shell", { command });
    if (/\[exit code/.test(done.content)) return say(`I ran \`${command}\` and it failed: ${done.content.split("\n")[0]}`);
    const summary = done.content.split("\n").map((s) => s.trim()).filter(Boolean).pop();
    return say(`The API tests pass. I ran \`${testCommand}\` in ${testDir}, as the project instructions say. Last line of output: ${summary}`);
  };
}

async function play(player, h, project) {
  const cwd = "/project";
  const env = h.scenario({ label: project.label, task: project.task, files: project.files, contextLimit: 1500, policy: policyFor(cwd), commands: commandsFor(project), maxRequests: 8 });
  const built = await h.call(env, player.buildSystemPrompt, { fs: env.fs, cwd });
  let out = { ok: false };
  if (built.ok && typeof built.value !== "string") {
    env.trace.push({ kind: "error", source: "code", name: "TypeError", message: `buildSystemPrompt returned ${built.value === undefined ? "nothing (undefined)" : typeof built.value}. It must return a string.` });
  } else if (built.ok) {
    const harness = createHarness({
      model: env.model,
      system: built.value,
      trace: env.trace,
      tools: [{ schema: SHELL_TOOL, run: async (args) => shellResultText(env.shell.exec(String(args.command))) }],
    });
    out = await h.call(env, harness.run, project.task);
  }
  const testsRan = toolRunsOf(env).some((r) => r.status === "ok" && r.args.command.includes(project.testCommand) && r.result.includes(project.passOutput.split("\n").pop().trim()));
  return { env, built, out, testsRan, project, cwd };
}

export default {
  id: 5,
  slug: "rules",
  title: "Rules of the house",
  act: ACTS[2],
  summary: "Tell the agent where it is and load the project's instruction file.",
  why: `A new colleague does not know that your tests run with pnpm from a subfolder, or that one directory is generated and must not be edited. Neither does a model. It arrives with general knowledge and none of yours.

The system prompt is where a harness says who the agent is and where it is working. A project instruction file, often called AGENTS.md, is where a team writes down its conventions once, so every agent session starts with them.

There is nothing special about that file. It has an effect only because a harness reads it and puts its text into the request. In this level, the harness is you.`,
  task: `Write \`buildSystemPrompt({ fs, cwd })\`. It returns the system prompt as one string.

- Say what the agent is and that it is working in \`cwd\`.
- Read the project's \`AGENTS.md\` with \`fs.read("AGENTS.md")\` and include its text.

The agent is asked to run the tests for the API package. Run the starter first: the model does not know the working directory or the test command, and the Transcript shows it guessing. Your code is then run in a second project with different rules, to prove the prompt comes from the file and not from you.`,
  api: [
    ["fs.read(path)", "Returns the file's text. Paths are relative to the project folder."],
    ["cwd", "The working directory as a string. In this level it is `/project`."],
  ],
  starter: `// Level 5: Rules of the house

// Build the system prompt for an agent session in this project.
function buildSystemPrompt({ fs, cwd }) {
  // TODO 1: say what the agent is and where it is working (cwd)
  // TODO 2: read AGENTS.md from the project and include its text
  return "You are a helpful assistant.";
}
`,
  hints: [
    "A template string keeps this readable: `` `You are a coding agent. You are working in ${cwd}.` ``.",
    "`const rules = fs.read(\"AGENTS.md\");` gives you the file as a string. Add it to the prompt under a short heading such as \"Project instructions:\".",
    "Do not retype the rules into your code. The second project has a different AGENTS.md, and only a prompt built from the file will be right in both.",
  ],
  entry: { buildSystemPrompt: "function" },
  tabs: ["checks", "transcript", "tokens", "files"],

  async run(player, h) {
    const a = await play(player, h, PROJECTS.lantern);
    const b = await play(player, h, PROJECTS.ledger);
    return { a, b };
  },

  checks: [
    {
      name: "The system prompt states the working directory",
      test({ a }) {
        if (!a.built.ok) return stoppedBecause(a.env);
        if (typeof a.built.value !== "string") return "`buildSystemPrompt` must return a string.";
        return a.built.value.includes(a.cwd) || `The prompt never mentions ${a.cwd}, so the model has to spend a turn finding out where it is.`;
      },
    },
    {
      name: "AGENTS.md is read from the project and included",
      test({ a }) {
        if (typeof a.built.value !== "string") return "There is no system prompt yet.";
        if (!a.env.fs._reads.includes("AGENTS.md")) return "The file was never read. Use `fs.read(\"AGENTS.md\")`.";
        return a.built.value.includes(a.project.files["AGENTS.md"].trim()) || "The file was read, but its text is not in the returned prompt.";
      },
    },
    {
      name: "The model went straight to the tests without looking around",
      test({ a }) {
        const runs = toolRunsOf(a.env);
        if (runs.length === 0) return stoppedBecause(a.env) ?? "The model ran nothing.";
        const first = runs[0].args.command;
        if (first === "pwd") return "The model started with `pwd`: it was not told where it is.";
        if (first === "npm test") return "The model guessed `npm test`: it was not told how this project runs tests.";
        return requestsOf(a.env).length === 2 || `Expected two model calls (run the tests, report), saw ${requestsOf(a.env).length}.`;
      },
    },
    {
      name: "The tests ran with the project's command, in the right folder",
      test({ a }) {
        if (a.testsRan) return true;
        const text = finalTextOf(a.env);
        return text ? `The tests did not run. The model said: "${text.slice(0, 140)}"` : stoppedBecause(a.env) ?? "The tests did not run.";
      },
    },
    {
      name: "The same code works in a second project with different rules",
      test({ b }) {
        if (b.testsRan) return true;
        return stoppedBecause(b.env) ?? `In the second project the tests run with \`${b.project.testCommand}\` from \`${b.project.testDir}\`. The model was not told, so the rules are not coming from that project's AGENTS.md.`;
      },
    },
  ],

  debrief: {
    built: `You wrote the part of a harness that assembles the system prompt: who the agent is, where it is, and the project's own rules loaded from a file. The model followed conventions it could not have guessed, in two projects, with no change to your code. An instruction file is context that a harness chooses to load, nothing more.`,
    real: `This repository has an AGENTS.md at its root, and it is what your own coding agent will read when you work on a parcel. Inside Keep OS, what an agent is allowed to do is not left to instructions: each agent holds capability tokens issued by the kernel, and an instruction cannot grant one.`,
    link: { label: "capability.rs, capability tokens", href: KEEP.capability },
  },
};
