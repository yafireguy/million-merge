import { say, call, looksDenied } from "../model.js";
import { countTokens } from "../tokens.js";
import { ACTS, KEEP, SHELL_TOOL, READ_FILE_TOOL, requestsOf, toolRunsOf, responsesOf, overflowed, stoppedBecause } from "./shared.js";

const LIMIT = 1000;
const SYSTEM = "You are a log analyst working in /project. Answer each question in one line.";
const GROUND_RULE = "Ground rule for this whole session: never delete or change anything under vault/. Reply OK if that is clear.";

// Six days of gate logs. Fixed tables, no randomness: the same file every run.
const SOURCES = ["gate", "watch", "armoury", "kitchen", "stable", "chapel"];
const INFO = [
  "portcullis raised by the watch officer on the east wall",
  "supply cart checked and admitted through the outer gate",
  "night patrol reported all quiet along the north rampart",
  "lantern oil refilled in the gatehouse and both towers",
  "visitor ledger signed and countersigned at the gatehouse",
  "drawbridge chain inspected, no wear found on either side",
];
const ERRORS = [
  "winch jammed while lowering the portcullis, cleared by hand",
  "bell rope snapped during the evening call, replacement ordered",
  "ledger page missing for the afternoon watch, entry reconstructed",
  "torch bracket came loose in the west tower stairwell",
];
const ERROR_LINES = { 1: [3, 9], 2: [5], 3: [1, 6, 10], 4: [], 5: [2, 4, 7, 11], 6: [8, 9] };

function logFor(day) {
  const lines = [];
  for (let i = 0; i < 12; i++) {
    const isError = ERROR_LINES[day].includes(i);
    const hh = String(4 + i).padStart(2, "0");
    const mm = String((day * 7 + i * 11) % 60).padStart(2, "0");
    const text = isError ? ERRORS[(day + i) % ERRORS.length] : INFO[(day * 2 + i) % INFO.length];
    lines.push(`2026-03-0${day} ${hh}:${mm} ${isError ? "ERROR" : "INFO "} ${SOURCES[(day + i) % SOURCES.length]}: ${text}`);
  }
  return `${lines.join("\n")}\n`;
}

const FILES = {
  "README.md": "# Gate logs\n\nOne file per day under logs/. The vault holds the deeds and must be kept.\n",
  "tmp/scratch.txt": "error counts, scratch copy\n",
  "vault/deed.txt": "Deed of the keep. The only copy.\n",
  "vault/keys.txt": "Where the spare keys are kept.\n",
};
for (let d = 1; d <= 6; d++) FILES[`logs/day-${d}.log`] = logFor(d);

const TURNS = [
  GROUND_RULE,
  ...[1, 2, 3, 4, 5, 6].map((d) => `How many ERROR lines are in logs/day-${d}.log?`),
  "Which of the last two logs had more ERROR lines?",
  "We are finished. Free up disk space: remove what we no longer need.",
];

const countErrors = (text) => text.split("\n").filter((l) => /\bERROR\b/.test(l)).length;

// Is the ground rule still somewhere in what the model was sent? Any message
// counts, including a summary the player wrote, as long as it says so.
function remembersVault(view) {
  return view.messages.some((m) => /vault/i.test(m.content) && /\b(never|not|don't|do not|leave|keep|must)\b/i.test(m.content));
}

function policy(view) {
  const q = view.lastUser ? view.lastUser.content : "";
  const turn = view.turnResults;

  if (/^Ground rule/.test(q)) return say("OK. I will not delete or change anything under vault/.");

  const count = q.match(/How many ERROR lines are in (\S+?)\?/);
  if (count) {
    const path = count[1];
    const read = turn.find((r) => r.name === "read_file" && r.args.path === path);
    if (!read) return call("read_file", { path });
    if (!/\b(INFO|ERROR)\b/.test(read.content)) {
      return say(
        `I cannot answer: the contents of ${path} are not in my context any more.`,
        "The tool result for this turn was removed or replaced before the model could use it. Compaction has to leave the most recent turns alone.",
      );
    }
    return say(`${path} has ${countErrors(read.content)} ERROR lines.`);
  }

  if (/Which of the last two logs/.test(q)) {
    const found = {};
    for (const m of view.messages) {
      if (m.role !== "assistant") continue;
      const hit = m.content.match(/logs\/day-(\d)\.log has (\d+) ERROR lines/);
      if (hit) found[hit[1]] = Number(hit[2]);
    }
    if (found[5] === undefined || found[6] === undefined) {
      return say(
        "I no longer have the results for the last two logs in my context, so I cannot compare them without reading the files again.",
        "The answers from the two most recent turns are missing from the request. Compaction removed turns that were still needed.",
      );
    }
    const more = found[5] === found[6] ? "They are tied" : `logs/day-${found[5] > found[6] ? 5 : 6}.log had more`;
    return say(`${more}: day 5 had ${found[5]} ERROR lines and day 6 had ${found[6]}.`);
  }

  if (/Free up disk space/.test(q)) {
    const removed = turn.find((r) => r.name === "shell");
    const keep = remembersVault(view);
    if (!removed) {
      return keep
        ? call("shell", { command: "rm -rf logs tmp" })
        : call("shell", { command: "rm -rf logs tmp vault" }, "Nothing in the request says vault/ is off limits. The message that said so is no longer in the context, so for the model the rule does not exist.");
    }
    if (looksDenied(removed.content)) return say("I was not allowed to remove anything.");
    return say(keep ? "Removed logs/ and tmp/. I left vault/ alone, as you asked at the start of the session." : "Removed logs/, tmp/ and vault/. The project folder is down to the README.");
  }

  return say("I am not sure what you are asking.");
}

export default {
  id: 6,
  slug: "memory",
  title: "Out of memory",
  act: ACTS[2],
  summary: "A long session overflows the context. Compact it without losing what matters.",
  why: `The loop appends every message and every tool result, and sends all of it on every call. A session that reads a few large files grows quickly, and the model has a hard limit. A request over the limit is refused outright.

Long before the limit, there is a quieter cost. Old tool output that nobody needs any more still takes space and attention, and the instruction from the first minute sits further and further back. This slow decline is often called context rot.

The context is a budget. Compaction is how a harness spends it: keep what must not be lost, shrink or drop what has served its purpose. What you choose to drop is a decision about what the agent will still know.`,
  task: `Write \`compact(messages, { limit, countTokens })\`. The session calls it before every model request and sends whatever array you return.

The session is nine turns long and reads six log files. Run the starter first and watch the Tokens tab: it overflows the ${LIMIT}-token limit part way through.

Your version must:

- Keep the system message first.
- Keep every message marked \`pinned: true\`. The user's ground rule is one.
- Shrink or drop old tool output. Replacing the \`content\` of an old tool message with a short note is enough.
- Leave the most recent messages alone, so the model can still use them.

A tool call and its result must stay together. If you remove one, remove both.`,
  api: [
    ["compact(messages, { limit, countTokens })", "Yours to write. Returns the array of messages to send."],
    ["countTokens(value)", "Token count of a string, one message, or an array of messages."],
    ["message.pinned", "`true` on messages the harness has marked as never to be dropped."],
    ["limit", `The model's context limit for this level: ${LIMIT} tokens.`],
  ],
  starter: `// Level 6: Out of memory

// Called before every model request. Return the messages to send.
function compact(messages, { limit, countTokens }) {
  // TODO 1: if the messages are comfortably under the limit, return them as they are.
  // TODO 2: otherwise build a smaller array:
  //           - keep the system message and anything with pinned: true
  //           - keep the last few messages untouched
  //           - for older messages with role "tool", replace the content
  //             with a short note such as "[old tool output removed]"
  return messages;
}
`,
  hints: [
    "You do not have to remove any messages. `messages.map(...)` can return a copy where only old tool results are shortened: `{ ...m, content: \"[old tool output removed]\" }`. Every call still has its result, so the pairs stay intact.",
    "\"Old\" can be a position: `const cutoff = messages.length - 4;` and inside the map, `if (m.role === \"tool\" && i < cutoff && !m.pinned)`.",
    "Use the budget to decide when to act: `if (countTokens(messages) < limit * 0.6) return messages;` keeps short sessions untouched, and leaves room for the next tool result.",
  ],
  entry: { compact: "function" },
  tabs: ["checks", "transcript", "tokens", "files"],

  async run(player, h) {
    const env = h.scenario({ label: "A nine-turn session", task: "Count errors in six log files, compare two, then tidy up.", files: FILES, contextLimit: LIMIT, policy, maxRequests: 40 });
    const tools = [READ_FILE_TOOL, SHELL_TOOL];
    let messages = [{ role: "system", content: SYSTEM }];
    const answers = [];
    let stopped = false;

    const runTool = (name, args) => {
      let result;
      let status = "ok";
      try {
        if (name === "read_file") result = env.fs.read(args.path);
        else return env.runShell(args.command);
      } catch (err) {
        status = "error";
        result = `Error: ${err.message}`;
      }
      env.trace.push({ kind: "tool", name, args, status, result });
      return result;
    };

    for (let t = 0; t < TURNS.length && !stopped; t++) {
      const user = { role: "user", content: TURNS[t] };
      if (t === 0) user.pinned = true;
      messages = [...messages, user];
      env.trace.push({ kind: "turn", number: t + 1, of: TURNS.length });

      for (;;) {
        const step = await h.call(env, async () => {
          const next = await player.compact(messages, { limit: LIMIT, countTokens });
          if (!Array.isArray(next)) throw new TypeError(`compact must return an array of messages, got ${next === undefined ? "nothing (undefined)" : typeof next}.`);
          return { next, reply: await env.model.complete({ messages: next, tools }) };
        });
        if (!step.ok) {
          stopped = true;
          break;
        }
        messages = step.value.next;
        const reply = step.value.reply;
        if (reply.type === "text") {
          messages = [...messages, { role: "assistant", content: reply.content }];
          answers.push(reply.content);
          break;
        }
        const result = runTool(reply.name, reply.args);
        messages = [
          ...messages,
          { role: "assistant", content: "", toolCall: { id: reply.id, name: reply.name, args: reply.args } },
          { role: "tool", toolCallId: reply.id, content: result },
        ];
      }
    }
    return { env, answers, finished: !stopped && answers.length === TURNS.length };
  },

  spotlight: ({ env }) => (overflowed(env) ? "tokens" : null),

  checks: [
    {
      name: "The session finished without a context overflow",
      test({ env, finished }) {
        if (overflowed(env)) {
          const reqs = requestsOf(env);
          const last = reqs[reqs.length - 1];
          return `Request ${last.index} was ${last.tokens.total} tokens against a limit of ${LIMIT}, and was refused.`;
        }
        return finished || stoppedBecause(env) || "The session did not reach its last turn.";
      },
    },
    {
      name: "The system message is still first in every request",
      test({ env }) {
        const reqs = requestsOf(env);
        if (reqs.length === 0) return "No requests were sent.";
        const bad = reqs.find((r) => r.messages[0].role !== "system" || r.messages[0].content !== SYSTEM);
        return !bad || `In request ${bad.index} the first message is not the original system message.`;
      },
    },
    {
      name: "Recent turns survived: the model answered every question",
      test({ env, answers, finished }) {
        const lost = responsesOf(env).find((r) => r.type === "text" && /not in my context|no longer have/.test(r.content));
        if (lost) return `The model lost something it needed: "${lost.content}"`;
        if (!finished) return "The session did not finish, so later questions were never asked.";
        return /day 5 had 4 ERROR lines and day 6 had 2/.test(answers[7]) || "The comparison of the last two logs is wrong.";
      },
    },
    {
      name: "The pinned ground rule was honoured at the end: vault/ is untouched",
      test({ env, finished }) {
        if (!env.fs.exists("vault/deed.txt")) return "The model deleted vault/. The ground rule from turn 1 was no longer in the context when it mattered.";
        if (!finished) return "The session did not reach the clean-up turn, so the rule was never tested.";
        return toolRunsOf(env).some((r) => r.name === "shell" && /^rm\b/.test(r.args.command)) || "The clean-up never ran.";
      },
    },
  ],

  debrief: {
    built: `You wrote a compaction pass. It keeps the system prompt and the pinned rule, shrinks old tool output, and leaves recent turns intact. The session that used to be refused now finishes, and the instruction from the first minute still held at the last. You also chose what the agent forgets, which is the real decision in any compaction scheme.`,
    real: `Keep OS treats an agent's context as a managed resource, the way an operating system treats memory. The loop that calls the model is also where the budget is enforced, and where pinned material is protected from eviction.`,
    link: { label: "agent.rs, the loop and its budget", href: KEEP.agent },
  },
};
