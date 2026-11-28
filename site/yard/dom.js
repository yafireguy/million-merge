// Small DOM helpers. Text always goes in through textContent or text nodes,
// never through innerHTML, so nothing a player writes can become markup.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "style" && typeof value === "object") {
        for (const [prop, v] of Object.entries(value)) el.style.setProperty(prop, v);
      } else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// Inline icons. Paths only: fixed strings from this file, drawn with
// currentColor so they follow the text colour.
const ICONS = {
  check: '<path d="M4 10.5l4 4 8-9" />',
  cross: '<path d="M5 5l10 10M15 5L5 15" />',
  lock: '<rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 016 0V9" />',
  play: '<path d="M6.5 4.5v11l9-5.5z" fill="currentColor" stroke="none" />',
  arrowRight: '<path d="M4 10h12M11 5l5 5-5 5" />',
  arrowLeft: '<path d="M16 10H4M9 5l-5 5 5 5" />',
  external: '<path d="M8 4H4.5v11.5H16V12M11 4h5v5M16 4l-7 7" />',
  dot: '<circle cx="10" cy="10" r="3" fill="currentColor" stroke="none" />',
  alert: '<path d="M10 3l7.5 13.5h-15z" /><path d="M10 8.5v3.5M10 14.2v.3" />',
  reset: '<path d="M4.5 10a5.5 5.5 0 105.5-5.5H6M8.5 2L6 4.5 8.5 7" />',
  hint: '<path d="M7.5 14.5h5M8 17h4M10 3a4.5 4.5 0 00-2.5 8.2c.3.3.5.8.5 1.3h4c0-.5.2-1 .5-1.3A4.5 4.5 0 0010 3z" />',
  file: '<path d="M5.5 3h6l3 3v11h-9zM11.5 3v3h3" />',
};

export function icon(name, { size = 16, label = null } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", `icon icon-${name}`);
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] ?? "";
  return svg;
}

// Inline formatting for the teaching copy: `code` becomes <code>.
export function inline(text) {
  const out = [];
  String(text)
    .split(/(``[^`]+(?:`[^`]+)*``|`[^`]+`)/g)
    .forEach((part) => {
      if (part.startsWith("``") && part.endsWith("``") && part.length > 4) out.push(h("code", null, part.slice(2, -2).trim()));
      else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) out.push(h("code", null, part.slice(1, -1)));
      else if (part) out.push(document.createTextNode(part));
    });
  return out;
}

// Block formatting: blank lines separate paragraphs, lines starting with
// "- " form a list, "#" lines are headings (used by the ADR preview).
export function rich(text, { headings = false } = {}) {
  const frag = document.createDocumentFragment();
  for (const block of String(text).trim().split(/\n\s*\n/)) {
    const lines = block.split("\n");
    let para = [];
    let list = null;
    const flushPara = () => {
      if (para.length) frag.append(h("p", null, inline(para.join(" "))));
      para = [];
    };
    const flushList = () => {
      if (list) frag.append(list);
      list = null;
    };
    for (const raw of lines) {
      const line = raw.trim();
      const heading = headings ? line.match(/^(#{1,6})\s+(.*)$/) : null;
      if (heading) {
        flushPara();
        flushList();
        frag.append(h(heading[1].length === 1 ? "h3" : "h4", null, inline(heading[2])));
      } else if (/^[-*]\s+/.test(line)) {
        flushPara();
        if (!list) list = h("ul");
        list.append(h("li", null, inline(line.replace(/^[-*]\s+/, ""))));
      } else if (line) {
        flushList();
        para.push(line);
      }
    }
    flushPara();
    flushList();
  }
  return frag;
}

export const formatNumber = (n) => Number(n).toLocaleString("en-US");

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}
