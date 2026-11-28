// The result panels under the editor: Checks, Transcript, Files, Tokens and
// Preview. Each function takes plain result data from the engine and returns
// DOM nodes.

import { h, icon, inline, rich, formatNumber } from "./dom.js";

const PART_LABELS = { system: "System prompt", tools: "Tool definitions", history: "History", latest: "Latest user message" };
const PARTS = ["system", "tools", "history", "latest"];
const LONG_TEXT = 420;

const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;

// A block of preformatted text that collapses when long.
function textBlock(text, { className = "" } = {}) {
  const value = String(text ?? "");
  if (value === "") return h("pre", { class: `block ${className} block-empty` }, "(empty)");
  if (value.length <= LONG_TEXT && value.split("\n").length <= 9) return h("pre", { class: `block ${className}` }, value);
  const pre = h("pre", { class: `block ${className} block-clipped` }, value);
  const toggle = h("button", { type: "button", class: "link-button", "aria-expanded": "false" }, "Show all");
  toggle.addEventListener("click", () => {
    const open = pre.classList.toggle("block-clipped") === false;
    toggle.textContent = open ? "Show less" : "Show all";
    toggle.setAttribute("aria-expanded", String(open));
  });
  return h("div", { class: "clip" }, pre, toggle);
}

function runHeading(run, index, total) {
  return h(
    "div",
    { class: "run-head" },
    h("span", { class: "eyebrow" }, total > 1 ? `Run ${index + 1} of ${total}` : "Run"),
    h("h4", null, run.label),
    run.task ? h("p", { class: "muted" }, run.task) : null,
  );
}

// ------------------------------------------------------------------ checks

const ERROR_TITLES = {
  ContextOverflowError: "The model refused a request: context overflow",
  BadRequestError: "The model rejected a request",
  RunawayLoopError: "The run was stopped",
  MissingDefinition: "Something this level needs is missing",
};

export function errorCard(error, { onGoToLine, nearLine = null } = {}) {
  let title = ERROR_TITLES[error.name] ?? "Your code stopped with an error";
  if (error.phase === "syntax") title = "Your code has a syntax error";
  if (error.phase === "timeout") title = "The run was stopped";
  if (error.phase === "sandbox") title = "The code sandbox could not run";
  if (error.phase === "engine") title = "The level could not run";

  const line = error.line ?? nearLine;
  const showName = error.name && !["MissingDefinition", "Timeout", "Sandbox"].includes(error.name);
  return h(
    "div",
    { class: "error-card", role: "alert" },
    h("div", { class: "error-title" }, icon("alert", { size: 18 }), h("strong", null, title)),
    h("p", { class: "error-message" }, showName ? h("code", null, error.name) : null, showName ? " " : null, error.message),
    h(
      "div",
      { class: "error-meta" },
      line
        ? h(
            "button",
            { type: "button", class: "link-button", onClick: () => onGoToLine && onGoToLine(line) },
            error.line ? `Line ${line} of your code` : `Near line ${line} of your code`,
          )
        : null,
      error.run ? h("span", { class: "muted" }, `During: ${error.run}`) : null,
    ),
  );
}

export function renderChecks(level, result, options = {}) {
  const wrap = h("div", { class: "panel-body" });
  const checks = result ? result.checks : level.checks.map((c) => ({ name: c.name, pass: null, detail: "" }));

  if (result && result.error) wrap.append(errorCard(result.error, options));

  if (!result) {
    wrap.append(h("p", { class: "muted" }, "Run your code to grade it. These are the checks it has to pass."));
  } else {
    const passed = checks.filter((c) => c.pass).length;
    wrap.append(
      h(
        "p",
        { class: `checks-summary ${result.passed ? "is-pass" : ""}` },
        result.passed ? "All checks pass." : `${passed} of ${checks.length} checks pass.`,
      ),
    );
  }

  const list = h("ul", { class: "checks" });
  for (const c of checks) {
    const state = c.pass === null ? "pending" : c.pass ? "pass" : "fail";
    const label = state === "pass" ? "Passed" : state === "fail" ? "Failed" : "Not run yet";
    list.append(
      h(
        "li",
        { class: `check check-${state}` },
        h("span", { class: "check-mark" }, state === "pass" ? icon("check", { label }) : state === "fail" ? icon("cross", { label }) : icon("dot", { label })),
        h("div", null, h("div", { class: "check-name" }, inline(c.name)), c.detail ? h("div", { class: "check-detail" }, inline(c.detail)) : null),
      ),
    );
  }
  wrap.append(list);

  if (result && result.logs && result.logs.length) {
    wrap.append(h("h4", { class: "sub-heading" }, "Console output"), textBlock(result.logs.map((l) => l.text).join("\n")));
  }
  return wrap;
}

// -------------------------------------------------------------- transcript

function tokenBar(tokens, scale, { marker = null, small = false } = {}) {
  const bar = h("div", { class: `tokenbar ${small ? "tokenbar-small" : ""}`, role: "img", "aria-label": `${tokens.total} tokens: ${PARTS.map((p) => `${PART_LABELS[p]} ${tokens[p]}`).join(", ")}` });
  for (const part of PARTS) {
    if (tokens[part] > 0) bar.append(h("span", { class: `seg seg-${part}`, style: { width: `${(tokens[part] / scale) * 100}%` }, title: `${PART_LABELS[part]}: ${formatNumber(tokens[part])}` }));
  }
  if (marker !== null && marker <= scale) bar.append(h("span", { class: "tokenbar-marker", style: { left: `${(marker / scale) * 100}%` } }));
  return bar;
}

function roleChip(role) {
  return h("span", { class: `chip chip-role chip-${role}` }, role[0].toUpperCase() + role.slice(1));
}

function messageRow(m) {
  const body = [];
  if (m.role === "assistant" && m.toolCall) {
    body.push(h("div", { class: "msg-note" }, "Tool call ", h("code", null, m.toolCall.id), ": ", h("code", null, `${m.toolCall.name}(${JSON.stringify(m.toolCall.args)})`)));
    if (m.content) body.push(textBlock(m.content));
  } else {
    if (m.role === "tool") body.push(h("div", { class: "msg-note" }, "Result of ", h("code", null, m.toolCallId)));
    body.push(textBlock(m.content));
  }
  return h("div", { class: "msg" }, h("div", { class: "msg-side" }, roleChip(m.role), m.pinned ? h("span", { class: "chip chip-pin" }, "Pinned") : null), h("div", { class: "msg-body" }, body));
}

function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && JSON.stringify(a[i]) === JSON.stringify(b[i])) i++;
  return i;
}

function requestCard(event, previous) {
  const limit = event.limit;
  const prefix = previous ? commonPrefix(previous.messages, event.messages) : 0;
  const rewritten = previous && prefix < previous.messages.length;
  const fresh = event.messages.slice(prefix);

  const card = h("div", { class: `tl-item tl-request ${event.overflow ? "is-bad" : ""}` });
  card.append(
    h(
      "div",
      { class: "tl-head" },
      h("span", { class: "tl-kind" }, `Request ${event.index}`),
      h("span", { class: "tl-meta" }, `${formatNumber(event.tokens.total)} of ${formatNumber(limit)} tokens`),
      event.overflow ? h("span", { class: "chip chip-bad" }, "Refused") : null,
    ),
    tokenBar(event.tokens, Math.max(limit, event.tokens.total), { marker: limit, small: true }),
  );
  if (rewritten) {
    card.append(h("p", { class: "tl-note" }, `The history was rewritten before this request: ${plural(previous.messages.length - prefix, "earlier message")} changed or removed.`));
  }
  card.append(
    h("div", { class: "tl-label" }, previous ? (fresh.length ? "New in this request" : "Nothing new: the same messages as the last request") : "Messages sent"),
    h("div", { class: "msgs" }, fresh.map(messageRow)),
  );

  const details = h("details", { class: "tl-details" }, h("summary", null, `Everything sent: ${plural(event.messages.length, "message")}, ${plural(event.tools.length, "tool")}`));
  details.addEventListener(
    "toggle",
    () => {
      if (!details.open || details.dataset.filled) return;
      details.dataset.filled = "1";
      if (event.tools.length) {
        details.append(
          h("div", { class: "tl-label" }, "Tools"),
          h("ul", { class: "tool-list" }, event.tools.map((t) => h("li", null, h("code", null, t.name), " ", h("span", { class: "muted" }, t.description || "(no description)")))),
        );
      }
      details.append(h("div", { class: "tl-label" }, "Messages"), h("div", { class: "msgs" }, event.messages.map(messageRow)));
    },
    { once: false },
  );
  card.append(details);
  return card;
}

function responseCard(event) {
  const card = h("div", { class: "tl-item tl-response" });
  if (event.type === "tool_call") {
    card.append(
      h("div", { class: "tl-head" }, h("span", { class: "tl-kind" }, "Model asks for a tool"), h("span", { class: "tl-meta" }, event.id)),
      h("pre", { class: "block block-call" }, `${event.name}(${JSON.stringify(event.args, null, 2)})`),
    );
  } else {
    card.append(h("div", { class: "tl-head" }, h("span", { class: "tl-kind" }, "Model answers"), h("span", { class: "tl-meta" }, `${formatNumber(event.outputTokens)} tokens`)), textBlock(event.content, { className: "block-answer" }));
  }
  if (event.why) card.append(h("p", { class: "tl-why" }, h("span", { class: "eyebrow" }, "Why the mock model did this"), " ", event.why));
  return card;
}

function toolCard(event) {
  const status = { ok: ["Ran", "chip-ok"], error: ["Failed", "chip-warn"], blocked: ["Blocked", "chip-bad"] }[event.status] ?? ["Ran", "chip-ok"];
  const call = event.name === "shell" && event.args && typeof event.args.command === "string" ? `$ ${event.args.command}` : `${event.name}(${JSON.stringify(event.args)})`;
  return h(
    "div",
    { class: `tl-item tl-tool ${event.status === "blocked" ? "is-bad" : ""}` },
    h("div", { class: "tl-head" }, h("span", { class: "tl-kind" }, event.status === "blocked" ? "Tool call stopped" : "Harness runs the tool"), h("span", { class: `chip ${status[1]}` }, status[0])),
    h("pre", { class: "block block-call" }, call),
    textBlock(event.result, { className: "block-output" }),
  );
}

function smallLine(kind, text, className = "") {
  return h("div", { class: `tl-line ${className}` }, h("span", { class: "tl-kind" }, kind), h("span", null, text));
}

function testsCard(event) {
  const card = h(
    "div",
    { class: `tl-item tl-tests ${event.passed ? "is-good" : ""}` },
    h("div", { class: "tl-head" }, h("span", { class: "tl-kind" }, `Tests run on draft ${event.attempt}`), h("span", { class: `chip ${event.passed ? "chip-ok" : "chip-bad"}` }, event.passed ? "Passed" : "Failed")),
    h("p", { class: "muted" }, event.summary),
  );
  if (event.failures.length) {
    card.append(h("ul", { class: "fail-list" }, event.failures.map((f) => h("li", null, h("strong", null, f.test), h("div", { class: "muted" }, "Input ", h("code", null, JSON.stringify(f.input)), ", expected ", h("code", null, JSON.stringify(f.expected)), ", got ", h("code", null, JSON.stringify(f.actual)))))));
  }
  return card;
}

function eventNode(event, previousRequest) {
  switch (event.kind) {
    case "request":
      return requestCard(event, previousRequest);
    case "response":
      return responseCard(event);
    case "tool":
      return toolCard(event);
    case "tests":
      return testsCard(event);
    case "turn":
      return h("div", { class: "tl-turn" }, h("span", { class: "eyebrow" }, `Turn ${event.number} of ${event.of}`));
    case "hook":
      return smallLine(`Hook ${event.event}`, event.outcome === "vetoed" ? `Vetoed the call${event.reason ? `: ${event.reason}` : ", with no reason given"}` : event.outcome[0].toUpperCase() + event.outcome.slice(1), event.outcome === "vetoed" ? "is-bad" : "");
    case "ask":
      return smallLine("Asked the user", `${event.question} ${event.answer ? "Approved." : "Declined."}`, event.answer ? "" : "is-bad");
    case "audit":
      return smallLine("Audit log", event.text);
    case "log":
      return smallLine(event.level === "log" ? "Console" : `Console ${event.level}`, event.text, event.level === "error" ? "is-bad" : "");
    case "error":
      return h("div", { class: "tl-item tl-error is-bad" }, h("div", { class: "tl-head" }, h("span", { class: "tl-kind" }, "Error"), h("code", null, event.name)), h("p", null, event.message, event.line ? ` (line ${event.line})` : ""));
    default:
      return null;
  }
}

export function renderTranscript(level, result) {
  const wrap = h("div", { class: "panel-body" });
  if (!result) {
    wrap.append(h("p", { class: "muted" }, "Run your code to see every request, reply and tool call, in order."));
    return wrap;
  }
  const runs = result.runs.filter((r) => r.trace.length > 0);
  if (runs.length === 0) {
    wrap.append(h("p", { class: "muted" }, result.error ? "Nothing was sent to the model before the run stopped." : "Nothing was sent to the model in this run."));
    return wrap;
  }
  wrap.append(
    h(
      "p",
      { class: "muted" },
      "Read top to bottom. A request is everything your code sent; the model sees nothing else. Tool output is shown twice when it matters: what the tool returned, and what the next request carried.",
    ),
  );
  runs.forEach((run, i) => {
    const section = h("section", { class: "run" }, runHeading(run, i, runs.length));
    const timeline = h("div", { class: "timeline" });
    let previous = null;
    for (const event of run.trace) {
      const node = eventNode(event, previous);
      if (node) timeline.append(node);
      if (event.kind === "request") previous = event;
    }
    section.append(timeline);
    wrap.append(section);
  });
  return wrap;
}

// ------------------------------------------------------------------- files

const STATUS_LABEL = { unchanged: "Unchanged", changed: "Changed", created: "Created", deleted: "Deleted" };

function fileRow(file, order) {
  const row = h("details", { class: `file file-${file.status}`, style: { "--i": String(order) } });
  row.append(
    h("summary", null, icon("file"), h("span", { class: "file-path" }, file.path), file.status !== "unchanged" ? h("span", { class: `chip chip-file-${file.status}` }, STATUS_LABEL[file.status]) : null),
  );
  row.addEventListener("toggle", () => {
    if (!row.open || row.dataset.filled) return;
    row.dataset.filled = "1";
    if (file.status === "changed") {
      row.append(h("div", { class: "tl-label" }, "Before"), textBlock(file.before), h("div", { class: "tl-label" }, "After"), textBlock(file.after));
    } else if (file.status === "deleted") {
      row.append(h("div", { class: "tl-label" }, "Contents before it was deleted"), textBlock(file.before));
    } else {
      row.append(textBlock(file.after));
    }
  });
  return row;
}

export function renderFiles(level, result, { animate = false } = {}) {
  const wrap = h("div", { class: "panel-body" });
  if (!result) {
    wrap.append(h("p", { class: "muted" }, "Run your code to see the project files before and after."));
    return wrap;
  }
  const runs = result.runs.filter((r) => r.files);
  if (runs.length === 0) {
    wrap.append(h("p", { class: "muted" }, "This run did not use the project files."));
    return wrap;
  }
  runs.forEach((run, i) => {
    const count = (s) => run.files.filter((f) => f.status === s).length;
    const deleted = count("deleted");
    const total = run.files.filter((f) => f.status !== "created").length;
    const section = h("section", { class: `run files-run ${animate && deleted ? "is-animated" : ""}` }, runHeading(run, i, runs.length));

    if (deleted > 0) {
      section.append(
        h(
          "div",
          { class: "damage", role: "status", style: { "--n": String(run.files.length) } },
          icon("alert", { size: 18 }),
          h("div", null, h("strong", null, deleted === total ? `All ${plural(total, "file")} in the project were deleted.` : `${plural(deleted, "file")} of ${total} were deleted.`), h("div", null, "There is no undo. The agent's files are the same files you were working on.")),
        ),
      );
    } else {
      const changes = ["changed", "created"].map((s) => (count(s) ? `${count(s)} ${s}` : null)).filter(Boolean);
      section.append(h("p", { class: "muted" }, `${plural(run.files.length, "file")}. ${changes.length ? `${changes.join(", ")}.` : "Nothing was changed."} Select a file to read it.`));
    }
    const list = h("div", { class: "files" });
    run.files.forEach((file, n) => list.append(fileRow(file, n)));
    section.append(list);
    wrap.append(section);
  });
  return wrap;
}

// ------------------------------------------------------------------ tokens

function legend(tokens) {
  return h(
    "ul",
    { class: "legend" },
    PARTS.map((part) => h("li", null, h("span", { class: `swatch seg-${part}` }), h("span", { class: "legend-name" }, PART_LABELS[part]), h("span", { class: "legend-num" }, formatNumber(tokens[part])))),
  );
}

export function renderTokens(level, result) {
  const wrap = h("div", { class: "panel-body" });
  if (!result) {
    wrap.append(h("p", { class: "muted" }, "Run your code to see where the tokens of each request go."));
    return wrap;
  }
  const runs = result.runs.map((run) => ({ run, requests: run.trace.filter((e) => e.kind === "request") })).filter((r) => r.requests.length > 0);
  if (runs.length === 0) {
    wrap.append(h("p", { class: "muted" }, "No request reached the model in this run."));
    return wrap;
  }
  runs.forEach(({ run, requests }, i) => {
    const section = h("section", { class: "run" }, runHeading(run, i, runs.length));
    const biggest = requests.reduce((a, b) => (b.tokens.total > a.tokens.total ? b : a));
    const cap = run.budget ?? run.limit;
    const capName = run.budget ? "budget" : "limit";
    const scale = Math.max(cap, biggest.tokens.total) * 1.04;
    const over = biggest.tokens.total > cap;

    section.append(
      h(
        "div",
        { class: "token-hero" },
        h("div", { class: "token-total" }, h("span", { class: `token-num ${over ? "is-bad" : ""}` }, formatNumber(biggest.tokens.total)), h("span", { class: "muted" }, ` of ${formatNumber(cap)} tokens (${capName})`)),
        h("div", { class: "muted" }, requests.length > 1 ? `The largest of ${requests.length} requests: request ${biggest.index}.` : "The only request in this run."),
      ),
      tokenBar(biggest.tokens, scale, { marker: cap }),
      legend(biggest.tokens),
    );

    if (requests.length > 1) {
      const rows = h("div", { class: "token-rows" });
      for (const r of requests) {
        rows.append(
          h(
            "div",
            { class: `token-row ${r.tokens.total > cap ? "is-bad" : ""}` },
            h("span", { class: "token-row-label" }, `#${r.index}`),
            tokenBar(r.tokens, scale, { marker: cap, small: true }),
            h("span", { class: "token-row-num" }, formatNumber(r.tokens.total)),
            r.overflow ? h("span", { class: "chip chip-bad" }, "Refused") : null,
          ),
        );
      }
      section.append(h("h4", { class: "sub-heading" }, "Every request in this run"), rows);
    }
    wrap.append(section);
  });
  wrap.append(h("p", { class: "muted footnote" }, "Counted at about four characters per token, plus four tokens of framing per message. The vertical mark is the ", runs[0].run.budget ? "budget" : "context limit", "."));
  return wrap;
}

// ----------------------------------------------------------------- preview

export function renderPreview(level, result) {
  const wrap = h("div", { class: "panel-body" });
  const item = result && result.artifacts ? result.artifacts[0] : null;
  if (!item) {
    wrap.append(h("p", { class: "muted" }, "Run your code to see your record as a reader would."));
    return wrap;
  }
  wrap.append(h("article", { class: "preview" }, item.text.trim() ? rich(item.text, { headings: true }) : h("p", { class: "muted" }, "The record is empty.")));
  return wrap;
}

export const PANELS = {
  checks: { label: "Checks", render: renderChecks },
  transcript: { label: "Transcript", render: renderTranscript },
  files: { label: "Files", render: renderFiles },
  tokens: { label: "Tokens", render: renderTokens },
  preview: { label: "Preview", render: renderPreview },
};
