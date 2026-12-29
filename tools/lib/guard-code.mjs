// A guard may only compute. It is handed a call and answers with a reason or with
// nothing. This reads the text of a guard and names everything in it that could do more:
// read a file, reach the network, start a program, print, or pull in other code.
//
// It is an allow list. What is not known here is refused, because guards written by strangers
// run on players' own machines, before every call their agent makes. The text is only read,
// never built or run, so the Gate can use this on a pull request from the base branch.

export const GUARDS_DIR = "kernel/crates/keep-guards/src/guards/";

/** What a guard may name from outside its own file. A name also allows what is inside it. */
const ALLOWED = [
  "keep_kernel::Syscall",
  ...["commands", "pipelines", "read_path", "split_line", "written", "fetched", "texts", "Url", "Written"].map((n) => `crate::${n}`),
  ...[
    "collections::BTreeMap", "collections::BTreeSet", "collections::HashMap", "collections::HashSet", "collections::VecDeque",
    "net::Ipv4Addr", "net::Ipv6Addr", "net::IpAddr", // Only addresses as numbers. Nothing in them connects.
    "borrow::Cow", "fmt", "iter", "ops", "cmp", "str", "string", "char", "num", "slice", "vec", "array", "option", "result", "convert", "ascii",
  ].map((n) => `std::${n}`),
];
const MACROS = ["matches", "format", "vec", "concat", "write", "writeln"];
const DERIVES = ["Debug", "Clone", "Copy", "PartialEq", "Eq", "PartialOrd", "Ord", "Hash", "Default"];
const PLAIN_ATTRIBUTES = ["inline", "must_use"];

const CRATES = ["std", "core", "alloc", "keep_kernel", "crate", "super", "self"];
const PRIMITIVES = ["str", "char", "bool", "u8", "u16", "u32", "u64", "u128", "usize", "i8", "i16", "i32", "i64", "i128", "isize", "f32", "f64"];
const KEYWORDS = ["as", "async", "await", "break", "const", "continue", "dyn", "else", "enum", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "move", "mut", "pub", "ref", "return", "struct", "trait", "true", "type", "use", "where", "while"];
/** Words that have no business in a guard, and why. */
const REFUSED_WORDS = {
  unsafe: "unsafe code is not allowed anywhere in Keep OS",
  extern: "a guard cannot bring in code from outside",
  mod: "a guard is one file, without modules. Its cases are its tests",
  macro_rules: "a guard cannot make macros of its own: what they turn into cannot be read here",
};

class Unreadable extends Error {
  constructor(line, why) { super(why); this.line = line; }
}

/**
 * The words and signs of Rust text, each with its line. Comments and the insides of strings
 * are left out, so nothing in them can look like code, and no code can look like them.
 * What this cannot read for certain it does not guess at: it throws.
 */
export function tokens(text) {
  const out = [];
  let at = 0;
  let line = 1;
  const stop = (why) => { throw new Unreadable(line, why); };
  const take = (length) => {
    for (let i = at; i < at + length; i++) if (text[i] === "\n") line++;
    at += length;
  };
  const match = (re) => { re.lastIndex = at; return re.exec(text); };
  const add = (kind, value) => out.push({ kind, value, line });
  /** A string or a character may not run into a word: Rust would read that word as a part of it. */
  const literal = (length) => {
    add("literal", "");
    take(length);
    if (/[A-Za-z0-9_]/.test(text[at] ?? "")) stop("a word follows a string without a space");
  };

  while (at < text.length) {
    let m;
    if ((m = match(/[ \t\r\n]+/y))) take(m[0].length);
    else if (text.startsWith("//", at)) {
      const end = text.indexOf("\n", at);
      const comment = text.slice(at, end < 0 ? text.length : end);
      // Rust builds and runs the examples in these when somebody runs the tests.
      if (/^\/\/(\/(?!\/)|!)/.test(comment) && /```|~~~|\t| {4}/.test(comment)) stop("an example in a /// or //! comment is run by \"cargo test\". Say it in words, or use //");
      take(comment.length);
    } else if (text.startsWith("/*", at)) {
      if (/^\/\*(\*(?![*/])|!)/.test(text.slice(at, at + 4))) stop("write this comment with /// or //");
      let depth = 0;
      let i = at;
      do {
        if (text.startsWith("/*", i)) { depth++; i += 2; }
        else if (text.startsWith("*/", i)) { depth--; i += 2; }
        else if (i >= text.length) stop("a comment has no end");
        else i++;
      } while (depth);
      take(i - at);
    } else if ((m = match(/(?:b|c)?r(#*)"/y))) {
      const end = text.indexOf(`"${m[1]}`, at + m[0].length);
      if (end < 0) stop("a string has no end");
      literal(end + 1 + m[1].length - at);
    } else if ((m = match(/(?:b|c)?"/y))) {
      const whole = match(/(?:b|c)?"(?:[^"\\]|\\[^])*"/y);
      if (!whole) stop("a string has no end");
      literal(whole[0].length);
    } else if ((m = match(/b?'(?:\\(?:u\{[0-9a-fA-F_]+\}|x[0-9a-fA-F]{2}|[^ux])|[^\\'\n])'/yu))) literal(m[0].length);
    else if ((m = match(/'[A-Za-z_][A-Za-z0-9_]*/y))) { add("lifetime", m[0]); take(m[0].length); }
    else if (match(/r#/y)) stop("names that start with r# are not used in guards");
    else if ((m = match(/[A-Za-z_][A-Za-z0-9_]*/y))) { add("word", m[0]); take(m[0].length); }
    else if ((m = match(/[0-9][A-Za-z0-9_]*/y))) { add("number", m[0]); take(m[0].length); }
    else if (text.startsWith("::", at)) { add("sign", "::"); take(2); }
    else if (/[!-~]/.test(text[at]) && !/['"\\`]/.test(text[at])) { add("sign", text[at]); take(1); }
    else stop(`the character ${JSON.stringify(String.fromCodePoint(text.codePointAt(at)))} is outside a string and a comment`);
  }
  return out;
}

const isAllowed = (path) => ALLOWED.some((a) => path === a || path.startsWith(`${a}::`));
const named = (segments) => segments.join("::").replace(/^(core|alloc)::/, "std::");

function outside(path) {
  const root = path.split("::")[0];
  if (root === "crate") return `${path} is not one of the helpers a guard is given: ${ALLOWED.filter((a) => a.startsWith("crate::")).map((a) => a.slice(7)).join(", ")}`;
  return `${path} is outside what a guard may use`;
}

/**
 * Everything in a guard's text that a guard may not do, as [{ line, why }]. An empty list
 * means that it can only compute. It does not mean that the guard is right, or that it ends.
 */
export function guardProblems(text) {
  const problems = [];
  const say = (line, why) => { if (!problems.some((p) => p.line === line && p.why === why)) problems.push({ line, why }); };
  // Signs that turn the reading direction around can make a person see other code than Rust does.
  text.split("\n").forEach((l, i) => { if (/[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]|[^\P{Cc}\t\r]/u.test(l)) say(i + 1, "there is an invisible character in this line"); });

  let all;
  try {
    all = tokens(text);
  } catch (err) {
    if (!(err instanceof Unreadable)) throw err;
    say(err.line, err.message);
    return problems;
  }
  const is = (i, value) => all[i]?.value === value && all[i].kind !== "literal";
  const isWord = (i) => all[i]?.kind === "word";
  /** Names that a `use` line brought in, with the full path behind each. */
  const known = new Map();

  /** Read one branch of a `use` line, and answer with where it ends. */
  const useTree = (from, prefix) => {
    let i = from;
    const path = [...prefix];
    if (is(i, "::")) i++;
    while (isWord(i)) {
      if (all[i].value !== "self" || !path.length) path.push(all[i].value);
      i++;
      if (!is(i, "::")) break;
      i++;
      if (is(i, "{")) {
        i++;
        while (i < all.length && !is(i, "}")) {
          const next = useTree(i, path);
          if (!is(next, ",") && !is(next, "}")) return next;
          i = is(next, ",") ? next + 1 : next;
        }
        return i + 1;
      }
    }
    const base = named(known.has(path[0]) ? [...known.get(path[0]).split("::"), ...path.slice(1)] : path);
    const line = all[Math.min(i, all.length - 1)]?.line ?? 1;
    if (is(i, "*")) {
      if (base !== "keep_kernel::Syscall" && !(/^[A-Z]/.test(path[0] ?? "") && !known.has(path[0]))) say(line, `"use ${base}::*" brings in names that cannot be read here. Name what you need`);
      return i + 1;
    }
    let name = path.at(-1);
    if (is(i, "as")) { name = all[i + 1]?.value; i += 2; }
    const own = /^[A-Z]/.test(path[0] ?? "") && !known.has(path[0]);
    if (!own && !isAllowed(base)) say(line, outside(base));
    if (name && !own) known.set(name, base);
    return i;
  };

  // First the `use` lines, wherever they are: a name may be used above the line that brings it in.
  const inUse = new Set();
  for (let i = 0; i < all.length; i++) {
    if (!isWord(i) || !is(i, "use")) continue;
    const end = useTree(i + 1, []);
    let stop = i;
    while (stop < all.length && !is(stop, ";")) inUse.add(stop++);
    if (end !== stop) say(all[i].line, "this \"use\" line cannot be read here. Write it in a simpler way");
    i = stop;
  }

  for (let i = 0; i < all.length; i++) {
    const { value, line, kind } = all[i];
    if (kind === "sign" && value === "#") {
      const open = is(i + 1, "!") ? i + 2 : i + 1;
      if (!is(open, "[")) { say(line, "a # that starts nothing this can read"); continue; }
      let end = open;
      for (let depth = 0; end < all.length; end++) {
        if (is(end, "[")) depth++;
        if (is(end, "]") && --depth === 0) break;
      }
      const inner = all.slice(open + 1, end);
      const words = inner.filter((t) => t.kind === "word").map((t) => t.value);
      const derive = words[0] === "derive" && words.slice(1).every((w) => DERIVES.includes(w)) && inner.every((t) => t.kind === "word" || ["(", ")", ","].includes(t.value));
      const plain = open === i + 1 && inner.length === 1 && PLAIN_ATTRIBUTES.includes(words[0]);
      if (!(open === i + 1 && derive) && !plain) say(line, `#[${words[0] ?? ""}] is not needed in a guard. It may use: derive with ${DERIVES.join(", ")}`);
      i = end;
      continue;
    }
    if (kind !== "word") continue;
    if (Object.hasOwn(REFUSED_WORDS, value)) { say(line, REFUSED_WORDS[value]); continue; }
    if (is(i + 1, "!") && !is(i + 2, "=") && !KEYWORDS.includes(value) && !MACROS.includes(value)) {
      say(line, `${value}! is outside what a guard may use. It may use: ${MACROS.map((m) => `${m}!`).join(", ")}`);
    }
    if (inUse.has(i)) continue;
    // A method, as in "x.parse::<u8>()". Two dots are a range, and a path may follow those.
    if (is(i - 1, ".") && !is(i - 2, ".")) continue;
    // A path starts at a word that is followed by :: and is not itself the end of a longer path.
    const after = is(i - 1, "::");
    const crate = CRATES.includes(value);
    if (after && !crate) {
      // "::name" with nothing in front of it starts at the crates.
      if (!isWord(i - 2) && !is(i - 2, ">")) say(line, outside(`::${value}`));
      continue;
    }
    if (!is(i + 1, "::") && !(after && crate)) continue;
    // A function of the guard's own, told its type: "pick::<u8>(x)".
    if (!crate && !known.has(value) && is(i + 2, "<")) continue;
    const segments = [value];
    for (let j = i + 1; is(j, "::") && isWord(j + 1); j += 2) segments.push(all[j + 1].value);
    if (crate) {
      if (!isAllowed(named(segments))) say(line, outside(named(segments)));
    } else if (known.has(value)) {
      const full = [known.get(value), ...segments.slice(1)].join("::");
      if (!isAllowed(full)) say(line, outside(full));
    } else if (!/^[A-Z]/.test(value) && !PRIMITIVES.includes(value)) {
      say(line, outside(named(segments)));
    }
  }
  return problems.sort((a, b) => a.line - b.line);
}

/** The Gate's check: every guard among the changed files. `read(path)` gives the text, null for a file that is gone, and { odd: true } for a link. */
export function checkGuards({ changedFiles, read }) {
  return changedFiles
    .filter((path) => path.startsWith(GUARDS_DIR))
    .map((path) => ({ path, text: read(path) }))
    .filter(({ text }) => text !== null)
    .map(({ path, text }) => (typeof text === "string" ? guardVerdict(path, text) : `${path} has to be an ordinary file, not a link or a program.`))
    .filter(Boolean);
}

/** The problems of one guard as text for a person, or null when there are none. */
export function guardVerdict(path, text) {
  const problems = guardProblems(text);
  if (!problems.length) return null;
  const lines = problems.slice(0, 12).map((p) => `  line ${p.line}: ${p.why}`);
  if (problems.length > 12) lines.push(`  and ${problems.length - 12} more`);
  return `${path} does more than a guard may do:\n${lines.join("\n")}\nA guard is handed the call and answers. It cannot open files, use the network, start programs or print, because it runs on other people's machines. What it may use: docs/playing.md, "What a guard may use".`;
}
