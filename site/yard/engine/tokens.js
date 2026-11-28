// Token counting for the Yard's mock model.
//
// Real models split text into tokens with a learned vocabulary. That needs a
// large table, so the Yard uses the common rule of thumb instead:
//
//   one token is about four characters
//
// The rules, all of them:
//   - text:     ceil(characters / 4)
//   - message:  text tokens of its content, plus 4 tokens of framing
//               (role markers and separators), plus the name and JSON
//               arguments of a tool call if it carries one
//   - tool:     text tokens of its JSON schema (name, description, parameters)
//
// The numbers are not what a real provider would bill, but they grow and
// shrink the same way, which is what the levels teach.

export const CHARS_PER_TOKEN = 4;
export const MESSAGE_OVERHEAD = 4;

export function countTextTokens(text) {
  if (text === null || text === undefined) return 0;
  const s = typeof text === "string" ? text : JSON.stringify(text) ?? "";
  return Math.ceil(s.length / CHARS_PER_TOKEN);
}

export function countMessageTokens(message) {
  if (!message || typeof message !== "object") return 0;
  let n = MESSAGE_OVERHEAD + countTextTokens(message.content ?? "");
  if (message.toolCall) {
    n += countTextTokens(message.toolCall.name ?? "");
    n += countTextTokens(JSON.stringify(message.toolCall.args ?? {}));
  }
  return n;
}

export function countToolTokens(tool) {
  if (!tool || typeof tool !== "object") return 0;
  return countTextTokens(
    JSON.stringify({
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.parameters ?? {},
    }),
  );
}

// The counter handed to players. It accepts a string, one message, or a list
// of messages, so `countTokens(messages)` reads naturally.
export function countTokens(value) {
  if (Array.isArray(value)) return value.reduce((sum, m) => sum + countTokens(m), 0);
  if (value && typeof value === "object" && typeof value.role === "string") {
    return countMessageTokens(value);
  }
  return countTextTokens(value);
}

// Splits one request into the four parts the Tokens tab draws:
//   system   every system message
//   tools    every tool schema sent with the request
//   latest   the most recent user message
//   history  everything else (earlier turns, tool calls, tool results)
export function breakdown({ messages = [], tools = [] } = {}) {
  let latestIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === "user") {
      latestIndex = i;
      break;
    }
  }
  const parts = { system: 0, tools: 0, history: 0, latest: 0 };
  messages.forEach((m, i) => {
    const n = countMessageTokens(m);
    if (m && m.role === "system") parts.system += n;
    else if (i === latestIndex) parts.latest += n;
    else parts.history += n;
  });
  for (const t of tools) parts.tools += countToolTokens(t);
  parts.total = parts.system + parts.tools + parts.history + parts.latest;
  return parts;
}
