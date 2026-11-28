// Turns a drill's briefing (Markdown) into a small tree of blocks, so the site can show it
// without a Markdown reader in the browser and without ever writing HTML from text.
//
// Briefings use a small part of Markdown, and only that part is understood here:
// "#" to "###" headings, paragraphs, ">" quotes, numbered and bulleted lists (which may hold
// paragraphs, code and other lists), code as lines indented by four spaces or inside ``` fences,
// and inside a line: `code`, **bold**, *italic* and [text](https://link).
//
// A block is one of:
//   { t: "h", level, text }        text is a list of inline pieces
//   { t: "p", text }
//   { t: "code", text }            text is a plain string
//   { t: "quote", blocks }
//   { t: "ol" | "ul", items }      each item is a list of blocks
// An inline piece is { t: "text" | "code", v } or { t: "b" | "i", text } or { t: "a", href, text }.

const HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/;
const ITEM = /^(\d+[.)]|[-*])\s+/;
const FENCE = /^```/;

const indentOf = (line) => /^ */.exec(line)[0].length;
const blank = (line) => line.trim() === "";
const dropTrailingBlank = (lines) => { while (lines.length && blank(lines[lines.length - 1])) lines.pop(); return lines; };

/** Only links that leave the site over https, or stay inside it, become links. Anything else stays text. */
const safeHref = (href) => /^https:\/\/[^\s"'<>]+$/.test(href) || /^(\.\.?\/)[\w./#-]*$/.test(href);

/** The pieces of one line of text. */
export function parseInline(text) {
  const out = [];
  const push = (v) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.t === "text") last.v += v;
    else out.push({ t: "text", v });
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    let m;
    if ((m = /^`([^`]+)`/.exec(rest))) out.push({ t: "code", v: m[1] });
    else if ((m = /^\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/.exec(rest))) out.push({ t: "b", text: parseInline(m[1]) });
    else if ((m = /^\*(?=[^\s*])([^*]+?)(?<=\S)\*(?!\*)/.exec(rest))) out.push({ t: "i", text: parseInline(m[1]) });
    else if ((m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest))) {
      if (safeHref(m[2])) out.push({ t: "a", href: m[2], text: parseInline(m[1]) });
      else push(m[1]);
    } else { push(rest[0]); i += 1; continue; }
    i += m[0].length;
  }
  return out;
}

/** The blocks of a run of lines that share a left edge. */
function parseBlocks(lines) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) { i += 1; continue; }

    if (FENCE.test(line)) {
      const body = [];
      i += 1;
      while (i < lines.length && !FENCE.test(lines[i])) body.push(lines[i++]);
      i += 1;
      blocks.push({ t: "code", text: body.join("\n") });
      continue;
    }

    if (indentOf(line) >= 4) {
      const body = [];
      while (i < lines.length && (blank(lines[i]) || indentOf(lines[i]) >= 4)) body.push(lines[i++].slice(4));
      blocks.push({ t: "code", text: dropTrailingBlank(body).join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: "h", level: heading[1].length, text: parseInline(heading[2]) });
      i += 1;
      continue;
    }

    if (line.startsWith(">")) {
      const body = [];
      while (i < lines.length && lines[i].startsWith(">")) body.push(lines[i++].replace(/^> ?/, ""));
      blocks.push({ t: "quote", blocks: parseBlocks(body) });
      continue;
    }

    const first = ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[1]);
      const items = [];
      while (i < lines.length) {
        const marker = ITEM.exec(lines[i]);
        if (!marker || /\d/.test(marker[1]) !== ordered) break;
        const width = marker[0].length;
        const body = [lines[i].slice(width)];
        i += 1;
        // The item goes on while lines are indented under it. A blank line stays in the item
        // only if what follows it is still indented.
        while (i < lines.length) {
          if (blank(lines[i])) {
            let next = i + 1;
            while (next < lines.length && blank(lines[next])) next += 1;
            if (next < lines.length && indentOf(lines[next]) >= 2) { body.push(""); i += 1; continue; }
            break;
          }
          if (indentOf(lines[i]) < 2) break;
          body.push(lines[i].slice(Math.min(width, indentOf(lines[i]))));
          i += 1;
        }
        items.push(parseBlocks(body));
        while (i < lines.length && blank(lines[i])) i += 1; // blank lines between items
      }
      blocks.push({ t: ordered ? "ol" : "ul", items });
      continue;
    }

    // A paragraph: everything up to a blank line or the start of another kind of block.
    const body = [];
    while (i < lines.length && !blank(lines[i]) && !(body.length && (HEADING.test(lines[i]) || lines[i].startsWith(">") || ITEM.test(lines[i]) || FENCE.test(lines[i])))) {
      body.push(lines[i++].trim());
    }
    blocks.push({ t: "p", text: parseInline(body.join(" ")) });
  }
  return blocks;
}

/** A briefing as blocks. Tabs count as four spaces. */
export function parseBriefing(markdown) {
  return parseBlocks(String(markdown ?? "").replace(/\r\n?/g, "\n").replaceAll("\t", "    ").split("\n"));
}

/** Every piece of plain text in a list of blocks, for checking that no markup was left unread. */
export function plainTexts(blocks) {
  const out = [];
  const inline = (pieces) => { for (const p of pieces) { if (p.t === "text") out.push(p.v); else if (p.text) inline(p.text); } };
  const walk = (list) => {
    for (const b of list) {
      if (b.t === "h" || b.t === "p") inline(b.text);
      else if (b.t === "quote") walk(b.blocks);
      else if (b.t === "ol" || b.t === "ul") b.items.forEach(walk);
    }
  };
  walk(blocks);
  return out;
}
