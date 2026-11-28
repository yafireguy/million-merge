// A mini-harness: the agent loop from Level 2 with three places to hook in.
//
//   onRequest(request)          before each model call
//       request = { messages, tools, tokens }
//       may return { tools } and/or { messages } to change what is sent
//
//   preToolUse(call)            after the model asks for a tool, before it runs
//       call = { id, name, args }
//       may return { decision: "deny", reason } to veto the call
//       may return { args } to rewrite the arguments
//
//   postToolUse(call, result)   after the tool ran, before the model sees the result
//       may return { result } to replace the text the model will see
//
// Hooks run in the order they were registered. A veto is final: later hooks
// cannot turn a denial back into an allow, and a vetoed call never reaches
// postToolUse because nothing ran.
//
// Levels 3 and 5 use the same loop without hooks.

import { breakdown } from "./tokens.js";

const EVENTS = ["onRequest", "preToolUse", "postToolUse"];
const clone = (v) => JSON.parse(JSON.stringify(v));

export function createHarness({ model, system, tools = [], trace, maxTurns = 20 }) {
  const hooks = { onRequest: [], preToolUse: [], postToolUse: [] };
  const byName = new Map(tools.map((t) => [t.schema.name, t]));

  function on(event, fn) {
    if (!EVENTS.includes(event)) {
      throw new Error(`Unknown hook "${event}". The harness has: ${EVENTS.join(", ")}.`);
    }
    if (typeof fn !== "function") throw new Error(`harness.on("${event}", fn) needs a function.`);
    hooks[event].push(fn);
  }

  async function run(task) {
    const messages = [];
    if (system) messages.push({ role: "system", content: system });
    messages.push({ role: "user", content: task });

    for (let turn = 0; turn < maxTurns; turn++) {
      let request = { messages, tools: tools.map((t) => t.schema) };

      for (const hook of hooks.onRequest) {
        const view = { messages: clone(request.messages), tools: clone(request.tools) };
        view.tokens = breakdown(view);
        const out = await hook(view);
        const changed = [];
        if (out && Array.isArray(out.tools)) {
          request = { ...request, tools: out.tools };
          changed.push("tools");
        }
        if (out && Array.isArray(out.messages)) {
          request = { ...request, messages: out.messages };
          changed.push("messages");
        }
        trace?.push({ kind: "hook", event: "onRequest", outcome: changed.length ? `changed ${changed.join(" and ")}` : "observed" });
      }

      const reply = await model.complete(request);
      if (reply.type === "text") return reply.content;

      const toolCall = { id: reply.id, name: reply.name, args: reply.args };
      messages.push({ role: "assistant", content: "", toolCall });

      let denied = null;
      for (const hook of hooks.preToolUse) {
        const out = await hook(clone(toolCall));
        if (out && out.decision === "deny") {
          denied = typeof out.reason === "string" ? out.reason : "";
          trace?.push({ kind: "hook", event: "preToolUse", outcome: "vetoed", reason: denied, call: toolCall });
          break;
        }
        if (out && out.args && typeof out.args === "object") {
          toolCall.args = out.args;
          trace?.push({ kind: "hook", event: "preToolUse", outcome: "changed the arguments", call: toolCall });
        } else {
          trace?.push({ kind: "hook", event: "preToolUse", outcome: "observed", call: toolCall });
        }
      }

      let result;
      if (denied !== null) {
        result = `Blocked by a preToolUse hook${denied ? `: ${denied}` : "."} The command was not run.`;
        trace?.push({ kind: "tool", id: toolCall.id, name: toolCall.name, args: toolCall.args, status: "blocked", result });
      } else {
        const tool = byName.get(toolCall.name);
        let status = "ok";
        try {
          if (!tool) throw new Error(`no tool named "${toolCall.name}"`);
          const raw = await tool.run(toolCall.args);
          result = typeof raw === "string" ? raw : String(raw);
        } catch (err) {
          status = "error";
          result = `Error: ${err && err.message ? err.message : String(err)}`;
        }
        trace?.push({ kind: "tool", id: toolCall.id, name: toolCall.name, args: toolCall.args, status, result });

        for (const hook of hooks.postToolUse) {
          const out = await hook(clone(toolCall), result);
          if (out && typeof out.result === "string" && out.result !== result) {
            result = out.result;
            trace?.push({ kind: "hook", event: "postToolUse", outcome: "changed the result", call: toolCall });
          } else {
            trace?.push({ kind: "hook", event: "postToolUse", outcome: "observed", call: toolCall });
          }
        }
      }

      messages.push({ role: "tool", toolCallId: toolCall.id, content: result });
    }
    throw new Error(`The harness stopped after ${maxTurns} turns without a final answer.`);
  }

  return { on, run };
}
