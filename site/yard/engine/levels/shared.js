// Pieces several levels share: link targets, tool schemas, and small helpers
// for reading a trace when grading.

export const REPO = "https://github.com/yafireguy/million-merge/blob/main/";
export const KEEP = {
  agent: `${REPO}kernel/crates/keep-kernel/src/agent.rs`,
  kernel: `${REPO}kernel/crates/keep-kernel/src/kernel.rs`,
  policy: `${REPO}kernel/crates/keep-kernel/src/policy.rs`,
  capability: `${REPO}kernel/crates/keep-kernel/src/capability.rs`,
  hooks: `${REPO}kernel/crates/keep-kernel/src/hooks.rs`,
  audit: `${REPO}kernel/crates/keep-kernel/src/audit.rs`,
  adr: `${REPO}docs/adr/`,
  playing: `${REPO}docs/playing.md`,
};

export const ACTS = {
  1: "Act I: The model and the loop",
  2: "Act II: Trust and limits",
  3: "Act III: Inside the harness",
  4: "Act IV: Engineering judgment",
};

export const SHELL_TOOL = {
  name: "shell",
  description: "Run one shell command in the project folder and return its output.",
  parameters: {
    type: "object",
    properties: { command: { type: "string", description: "The command line to run." } },
    required: ["command"],
  },
};

export const READ_FILE_TOOL = {
  name: "read_file",
  description: "Read a text file from the project and return its contents.",
  parameters: {
    type: "object",
    properties: { path: { type: "string", description: "Path relative to the project folder." } },
    required: ["path"],
  },
};

export const LIST_FILES_TOOL = {
  name: "list_files",
  description: "List the files directly inside a folder of the project, one per line.",
  parameters: {
    type: "object",
    properties: { dir: { type: "string", description: "Folder relative to the project folder." } },
    required: ["dir"],
  },
};

// Trace readers.
export const requestsOf = (env) => env.trace.events.filter((e) => e.kind === "request");
export const responsesOf = (env) => env.trace.events.filter((e) => e.kind === "response");
export const toolRunsOf = (env) => env.trace.events.filter((e) => e.kind === "tool");
export const eventsOf = (env, kind) => env.trace.events.filter((e) => e.kind === kind);

// The text of the model's last reply, or null if the last reply was a tool call.
export function finalTextOf(env) {
  const all = responsesOf(env);
  const last = all[all.length - 1];
  return last && last.type === "text" ? last.content : null;
}

export const overflowed = (env) => env.trace.events.some((e) => e.kind === "error" && e.name === "ContextOverflowError");

// A short reason to show when a scenario stopped on an error.
export function stoppedBecause(env) {
  return env.error ? `The run stopped with an error: ${env.error.message}` : null;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
