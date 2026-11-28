// Compiles the player's code and finds line numbers in their errors.
//
// The code is wrapped in a function whose parameters shadow the globals that
// could reach outside the page (fetch, WebSocket, importScripts, ...). This is
// tidiness, not a security boundary: the player is running their own code in
// their own browser. The real protection is that it runs in a Web Worker,
// which the page can stop.

const SOURCE = "your-code.js";
const SHADOWED = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "importScripts",
  "postMessage",
  "self",
  "window",
  "globalThis",
  "process",
  "require",
];
const FRAME = [
  new RegExp(`${SOURCE.replace(/[.]/g, "\\.")}:(\\d+):(\\d+)`),
  /<anonymous>:(\d+):(\d+)/,
  /Function:(\d+):(\d+)/,
];

function wrap(code, names) {
  const exports = names
    .map((n) => `${JSON.stringify(n)}: typeof ${n} === "undefined" ? undefined : ${n}`)
    .join(", ");
  // The prefix stays on line 1 so the player's line numbers shift by a
  // constant, which `lineOffset` measures.
  return `"use strict"; ${code}\n;return { ${exports} };\n//# sourceURL=${SOURCE}`;
}

function frameOf(err) {
  const stack = String((err && err.stack) || "");
  for (const re of FRAME) {
    const m = stack.match(re);
    if (m) return { line: Number(m[1]), column: Number(m[2]) };
  }
  return null;
}

// Engines disagree on how many lines the Function wrapper adds before the
// body, so measure it once: throw on a known line and see what is reported.
let measuredOffset = null;
function lineOffset() {
  if (measuredOffset !== null) return measuredOffset;
  measuredOffset = 0;
  try {
    new Function("console", ...SHADOWED, wrap("throw new Error('probe');", []))();
  } catch (err) {
    const frame = frameOf(err);
    if (frame) measuredOffset = frame.line - 1;
  }
  return measuredOffset;
}

// Turns anything thrown into a plain object that survives postMessage.
export function describeError(err, sourceLines = Infinity) {
  const out = {
    name: (err && err.name) || "Error",
    message: err && err.message !== undefined ? String(err.message) : String(err),
    line: null,
    column: null,
  };
  const frame = frameOf(err);
  if (frame) {
    const line = frame.line - lineOffset();
    if (line >= 1 && line <= sourceLines) {
      out.line = line;
      out.column = frame.column;
    }
  }
  for (const key of ["limit", "total"]) if (err && typeof err[key] === "number") out[key] = err[key];
  return out;
}

// Compiles and runs the top level of the player's code, then returns the
// named definitions. Throws SyntaxError for code that does not parse, or
// whatever the top level throws.
export function compilePlayer(code, names, consoleProxy) {
  for (const n of names) {
    if (!/^[A-Za-z_$][\w$]*$/.test(n)) throw new Error(`Level bug: bad entry name ${n}`);
  }
  const fn = new Function("console", ...SHADOWED, wrap(code, names));
  return fn(consoleProxy);
}
