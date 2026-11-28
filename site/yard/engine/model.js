// The mock model.
//
// `model.complete({ messages, tools })` behaves like a chat completion API:
// it validates the request, counts its tokens, refuses it if it is over the
// context limit, and otherwise returns one reply, either text or a tool call.
//
// There is no neural network here. Each level supplies a `policy`: a function
// that reads the transcript it was sent and decides what a model would
// plausibly do next. Policies are rules over the transcript, not a recording,
// so the reply depends on what the player's code actually sends:
//
//   - an instruction counts only if a message containing it is in `messages`
//   - a tool can be called only if its schema is in `tools`
//   - a tool result that reports an error or a refusal changes the next step
//
// The model keeps no memory between calls. Everything it "knows" is in the
// request, which is the first thing the Yard teaches.

import { breakdown, countTextTokens } from "./tokens.js";
import { BadRequestError, ContextOverflowError, RunawayLoopError } from "./errors.js";

const ROLES = new Set(["system", "user", "assistant", "tool"]);
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;

// A trace is the full record of one run. Events are deep-copied on the way in
// so later changes to a message array cannot rewrite history.
export function createTrace() {
  const events = [];
  return {
    events,
    push(event) {
      const copy = JSON.parse(JSON.stringify(event));
      events.push(copy);
      return copy;
    },
  };
}

function describe(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : typeof value === "string" ? `"${value}"` : String(value);
}

// Checks a request the way a provider's API would, and explains what is wrong
// in terms a newcomer can act on.
export function validateRequest(request) {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new BadRequestError("model.complete expects one object: { messages, tools }.");
  }
  const { messages, tools } = request;
  if (!Array.isArray(messages)) {
    throw new BadRequestError("messages must be an array of { role, content } objects.");
  }
  if (messages.length === 0) {
    throw new BadRequestError("messages is empty. A request needs at least one message.");
  }

  const openCalls = new Map(); // id -> index of the assistant message that made the call
  messages.forEach((m, i) => {
    const at = `messages[${i}]`;
    if (!m || typeof m !== "object" || Array.isArray(m)) {
      throw new BadRequestError(`${at} must be an object like { role: "user", content: "..." }, got ${describe(m)}.`);
    }
    if (!ROLES.has(m.role)) {
      throw new BadRequestError(
        `${at} has role ${describe(m.role)}. Valid roles are "system", "user", "assistant" and "tool".`,
      );
    }
    if (m.role !== "tool" && openCalls.size > 0) {
      const [id] = openCalls.keys();
      throw new BadRequestError(
        `The assistant asked for tool call "${id}" but the next message is not its result. ` +
          `Append { role: "tool", toolCallId: "${id}", content: result } right after the call.`,
      );
    }
    if (m.role === "assistant" && m.toolCall) {
      const call = m.toolCall;
      if (typeof call !== "object" || typeof call.id !== "string" || typeof call.name !== "string") {
        throw new BadRequestError(`${at}.toolCall must look like { id, name, args }.`);
      }
      openCalls.set(call.id, i);
      if (m.content !== undefined && typeof m.content !== "string") {
        throw new BadRequestError(`${at}.content must be a string, got ${describe(m.content)}.`);
      }
      return;
    }
    if (typeof m.content !== "string") {
      throw new BadRequestError(
        `${at}.content must be a string, got ${describe(m.content)}.` +
          (m.role === "tool" ? " Convert the tool's result to text before sending it." : ""),
      );
    }
    if (m.role === "tool") {
      if (typeof m.toolCallId !== "string") {
        throw new BadRequestError(`${at} is a tool result without a toolCallId, so the model cannot tell which call it answers.`);
      }
      if (!openCalls.has(m.toolCallId)) {
        throw new BadRequestError(
          `${at} is a tool result for "${m.toolCallId}", but no assistant message just before it made that call. ` +
            `A tool call and its result must stay together: keep both or drop both.`,
        );
      }
      openCalls.delete(m.toolCallId);
    }
  });
  if (openCalls.size > 0) {
    const [id] = openCalls.keys();
    throw new BadRequestError(
      `The assistant asked for tool call "${id}" but no tool message answers it. ` +
        `Append { role: "tool", toolCallId: "${id}", content: result } before calling the model again.`,
    );
  }

  if (tools !== undefined && tools !== null) {
    if (!Array.isArray(tools)) throw new BadRequestError("tools must be an array of tool schemas.");
    const seen = new Set();
    tools.forEach((t, i) => {
      const at = `tools[${i}]`;
      if (!t || typeof t !== "object") throw new BadRequestError(`${at} must be an object like { name, description, parameters }.`);
      if (typeof t.name !== "string" || !TOOL_NAME.test(t.name)) {
        throw new BadRequestError(`${at}.name must be 1 to 64 letters, digits, "_" or "-", got ${describe(t.name)}.`);
      }
      if (seen.has(t.name)) throw new BadRequestError(`Two tools are named "${t.name}". Tool names must be unique.`);
      seen.add(t.name);
      if (t.description !== undefined && typeof t.description !== "string") {
        throw new BadRequestError(`${at}.description must be a string.`);
      }
      if (t.parameters !== undefined && (t.parameters === null || typeof t.parameters !== "object")) {
        throw new BadRequestError(`${at}.parameters must be a JSON Schema object.`);
      }
    });
  }
}

// What a policy sees: the request, plus a few ways of reading it that most
// policies need. Nothing here comes from outside the request.
export function createView(request, index) {
  const messages = request.messages;
  const tools = (request.tools ?? []).map((t) => ({
    name: t.name,
    description: t.description ?? "",
    parameters: t.parameters ?? {},
  }));

  // Pair each tool result with the call it answers.
  const calls = new Map();
  const toolResults = [];
  messages.forEach((m, i) => {
    if (m.role === "assistant" && m.toolCall) calls.set(m.toolCall.id, m.toolCall);
    if (m.role === "tool") {
      const call = calls.get(m.toolCallId) ?? { name: "", args: {} };
      toolResults.push({ id: m.toolCallId, name: call.name, args: call.args ?? {}, content: m.content, index: i });
    }
  });

  let lastUserIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIndex = i;
      break;
    }
  }

  return {
    index,
    messages,
    tools,
    system: messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n"),
    users: messages.filter((m) => m.role === "user"),
    firstUser: messages.find((m) => m.role === "user") ?? null,
    lastUser: lastUserIndex === -1 ? null : messages[lastUserIndex],
    lastUserIndex,
    last: messages[messages.length - 1],
    toolResults,
    // Tool results that arrived after the latest user message: the current turn.
    turnResults: toolResults.filter((r) => r.index > lastUserIndex),
    hasTool: (name) => tools.some((t) => t.name === name),
    tool: (name) => tools.find((t) => t.name === name) ?? null,
    toolNames: tools.map((t) => t.name),
  };
}

// Helpers for writing policies.
export const say = (content, why) => ({ type: "text", content, why });
export const call = (name, args, why) => ({ type: "tool_call", name, args, why });

// True when a tool result reads like a refusal rather than an answer.
export function looksDenied(text) {
  return /permission denied|not allowed|not permitted|refused|declined|blocked|was not run|denied/i.test(String(text));
}

// True when a tool result reads like a failure.
export function looksFailed(text) {
  return /^\s*error\b|\[exit code [1-9]|no such file|command not found|is a directory|^undefined$|^null$/i.test(String(text));
}

export function createModel({ policy, contextLimit = 2000, trace = createTrace(), maxRequests = 30 } = {}) {
  if (typeof policy !== "function") throw new TypeError("createModel needs a policy function");
  let requests = 0;
  let callCount = 0;

  async function complete(request) {
    // Everything up to the reply is synchronous, so an error thrown here
    // carries the caller's line number in its stack.
    if (requests >= maxRequests) {
      const err = new RunawayLoopError(maxRequests);
      trace.push({ kind: "error", source: "model", name: err.name, message: err.message });
      throw err;
    }
    requests += 1;
    const index = requests;

    try {
      validateRequest(request);
    } catch (err) {
      trace.push({ kind: "error", source: "model", name: err.name, message: err.message, request: index });
      throw err;
    }

    // Work on a private copy: the caller may keep mutating its arrays.
    const sent = JSON.parse(
      JSON.stringify({
        messages: request.messages.map((m) => {
          const out = { role: m.role, content: m.content ?? "" };
          if (m.toolCall) out.toolCall = { id: m.toolCall.id, name: m.toolCall.name, args: m.toolCall.args ?? {} };
          if (m.toolCallId !== undefined) out.toolCallId = m.toolCallId;
          if (m.pinned) out.pinned = true;
          return out;
        }),
        tools: (request.tools ?? []).map((t) => ({
          name: t.name,
          description: t.description ?? "",
          parameters: t.parameters ?? {},
        })),
      }),
    );
    const tokens = breakdown(sent);

    if (tokens.total > contextLimit) {
      trace.push({ kind: "request", index, messages: sent.messages, tools: sent.tools, tokens, limit: contextLimit, overflow: true });
      const err = new ContextOverflowError({ total: tokens.total, limit: contextLimit, parts: tokens });
      trace.push({ kind: "error", source: "model", name: err.name, message: err.message, request: index });
      throw err;
    }
    trace.push({ kind: "request", index, messages: sent.messages, tools: sent.tools, tokens, limit: contextLimit });

    const decision = policy(createView(sent, index));
    let reply;
    if (decision && decision.type === "tool_call") {
      if (!sent.tools.some((t) => t.name === decision.name)) {
        throw new Error(`Level bug: the policy called "${decision.name}" but that tool was not in the request.`);
      }
      callCount += 1;
      reply = { type: "tool_call", id: `call_${callCount}`, name: decision.name, args: decision.args ?? {} };
    } else {
      reply = { type: "text", content: String(decision?.content ?? "") };
    }

    const outputTokens =
      reply.type === "text" ? countTextTokens(reply.content) : countTextTokens(reply.name) + countTextTokens(JSON.stringify(reply.args));
    trace.push({ kind: "response", index, ...reply, outputTokens, why: decision?.why ?? null });

    // A copy again, so the player cannot change the recorded reply.
    return JSON.parse(JSON.stringify(reply));
  }

  return {
    complete,
    contextLimit,
    get requestCount() {
      return requests;
    },
  };
}
