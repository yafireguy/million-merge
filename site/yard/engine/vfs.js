// A small in-memory filesystem and a shell that really changes it.
//
// Files live in a Map keyed by a path relative to the project root, for
// example "src/index.js". Directories are implied by the paths; an empty
// directory can be created with mkdir and is tracked separately.

const ROOT = "/project";

function normalise(path, cwd, root) {
  if (typeof path !== "string" || path === "") {
    throw new Error("path must be a non-empty string");
  }
  const absolute = path.startsWith("/") ? path : `${cwd}/${path}`;
  const out = [];
  for (const part of absolute.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  const full = `/${out.join("/")}`;
  if (full !== root && !full.startsWith(`${root}/`)) return null; // outside the sandbox
  return full === root ? "" : full.slice(root.length + 1);
}

export function createFS(files = {}, { root = ROOT } = {}) {
  const store = new Map();
  const dirs = new Set();
  const reads = [];
  const writes = [];
  for (const [path, content] of Object.entries(files)) store.set(path, String(content));

  const rel = (path, cwd = root) => {
    const key = normalise(path, cwd, root);
    if (key === null) throw new Error(`${path}: outside the project folder`);
    return key;
  };

  const isDir = (key) => {
    if (key === "") return true;
    if (dirs.has(key)) return true;
    const prefix = `${key}/`;
    for (const k of store.keys()) if (k.startsWith(prefix)) return true;
    for (const d of dirs) if (d.startsWith(prefix)) return true;
    return false;
  };

  const fs = {
    root,

    read(path) {
      const key = rel(path);
      reads.push(key);
      if (!store.has(key)) throw new Error(`No such file: ${path}`);
      return store.get(key);
    },

    write(path, content) {
      const key = rel(path);
      if (key === "" || isDir(key)) throw new Error(`${path} is a directory`);
      store.set(key, String(content));
      writes.push(key);
    },

    exists(path) {
      const key = normalise(path, root, root);
      return key !== null && (store.has(key) || isDir(key));
    },

    isDirectory(path) {
      const key = normalise(path, root, root);
      return key !== null && isDir(key);
    },

    // Names directly inside a directory, sorted. Directories end with "/".
    list(dir = ".") {
      const key = rel(dir);
      if (!isDir(key)) throw new Error(`No such directory: ${dir}`);
      const prefix = key === "" ? "" : `${key}/`;
      const names = new Set();
      const add = (k) => {
        if (!k.startsWith(prefix) || k === key) return;
        const rest = k.slice(prefix.length);
        if (rest === "") return;
        const slash = rest.indexOf("/");
        names.add(slash === -1 ? rest : `${rest.slice(0, slash)}/`);
      };
      for (const k of store.keys()) add(k);
      for (const d of dirs) add(`${d}/`);
      return [...names].sort();
    },

    // Removes a file, or a directory and everything under it.
    remove(path) {
      const key = rel(path);
      if (store.delete(key)) return 1;
      const prefix = key === "" ? "" : `${key}/`;
      let n = 0;
      for (const k of [...store.keys()]) {
        if (k.startsWith(prefix)) {
          store.delete(k);
          n++;
        }
      }
      for (const d of [...dirs]) if (d === key || d.startsWith(prefix)) dirs.delete(d);
      return n;
    },

    mkdir(path) {
      const key = rel(path);
      if (store.has(key)) throw new Error(`${path} is a file`);
      if (key !== "") dirs.add(key);
    },

    // Every file path, sorted.
    paths() {
      return [...store.keys()].sort();
    },

    // A plain { path: content } copy, safe to keep and compare later.
    snapshot() {
      const out = {};
      for (const k of fs.paths()) out[k] = store.get(k);
      return out;
    },

    // Internal bookkeeping for the grader.
    _reads: reads,
    _writes: writes,
    _resolve: (path, cwd) => normalise(path, cwd, root),
    _has: (key) => store.has(key),
    _isDir: isDir,
    _get: (key) => store.get(key),
    _set: (key, content) => {
      store.set(key, content);
      writes.push(key);
    },
  };
  return fs;
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

// Splits a command line into words and operators. Quotes group words; a
// backslash escapes the next character. Operators: && ; > >>
function tokenise(line) {
  const tokens = [];
  let word = "";
  let has = false;
  let quote = null;
  const push = () => {
    if (has) tokens.push({ type: "word", value: word, quoted: wasQuoted });
    word = "";
    has = false;
    wasQuoted = false;
  };
  let wasQuoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < line.length) word += line[++i];
      else word += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      has = true;
      wasQuoted = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[++i];
      has = true;
    } else if (c === " " || c === "\t" || c === "\n") {
      push();
    } else if (c === "&" && line[i + 1] === "&") {
      push();
      tokens.push({ type: "op", value: "&&" });
      i++;
    } else if (c === ";") {
      push();
      tokens.push({ type: "op", value: ";" });
    } else if (c === ">") {
      push();
      if (line[i + 1] === ">") {
        tokens.push({ type: "op", value: ">>" });
        i++;
      } else tokens.push({ type: "op", value: ">" });
    } else {
      word += c;
      has = true;
    }
  }
  if (quote) throw new Error("unterminated quote");
  push();
  return tokens;
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  return new RegExp(`^${escaped}$`);
}

// Creates a shell bound to a filesystem. `exec(line)` returns
// { output, exitCode } and never throws for ordinary command failures.
//
// Built in: pwd, cd, ls, cat, echo, rm, mkdir, touch. Output redirection with
// > and >>. Commands chain with && and ;. `*` and `?` expand against file
// names in one directory level, and do not match names starting with a dot.
//
// `commands` adds project-specific programs (a test runner, git, ...):
//   { name: (args, { cwd, fs, line }) => ({ output, exitCode }) }
export function createShell(fs, { commands = {}, cwd: startCwd } = {}) {
  let cwd = startCwd ?? fs.root;

  const display = (key) => (key === "" ? "." : key);
  const resolve = (path) => fs._resolve(path, cwd);

  function expand(word) {
    if (word.quoted || !/[*?]/.test(word.value)) return [word.value];
    const slash = word.value.lastIndexOf("/");
    const dirPart = slash === -1 ? "." : word.value.slice(0, slash) || "/";
    const pattern = slash === -1 ? word.value : word.value.slice(slash + 1);
    const dirKey = resolve(dirPart);
    if (dirKey === null || !fs._isDir(dirKey)) return [word.value];
    const re = globToRegExp(pattern);
    const names = fs
      .list(`${fs.root}/${dirKey}`)
      .map((n) => n.replace(/\/$/, ""))
      .filter((n) => !n.startsWith(".") && re.test(n));
    if (names.length === 0) return [word.value];
    return names.map((n) => (slash === -1 ? n : `${word.value.slice(0, slash)}/${n}`));
  }

  const builtins = {
    pwd() {
      return { output: cwd, exitCode: 0 };
    },

    cd(args) {
      const target = args[0] ?? fs.root;
      const key = resolve(target);
      if (key === null || !fs._isDir(key)) {
        return { output: `cd: ${target}: No such file or directory`, exitCode: 1 };
      }
      cwd = key === "" ? fs.root : `${fs.root}/${key}`;
      return { output: "", exitCode: 0 };
    },

    ls(args) {
      const flags = args.filter((a) => a.startsWith("-")).join("");
      const all = flags.includes("a");
      const targets = args.filter((a) => !a.startsWith("-"));
      if (targets.length === 0) targets.push(".");
      const blocks = [];
      let exitCode = 0;
      for (const t of targets) {
        const key = resolve(t);
        if (key !== null && fs._has(key)) {
          blocks.push(t);
        } else if (key !== null && fs._isDir(key)) {
          const names = fs.list(`${fs.root}/${key}`).filter((n) => all || !n.startsWith("."));
          const body = names.join("\n");
          blocks.push(targets.length > 1 ? `${t}:\n${body}` : body);
        } else {
          blocks.push(`ls: ${t}: No such file or directory`);
          exitCode = 1;
        }
      }
      return { output: blocks.join(targets.length > 1 ? "\n\n" : "\n"), exitCode };
    },

    cat(args) {
      if (args.length === 0) return { output: "cat: missing file operand", exitCode: 1 };
      const parts = [];
      let exitCode = 0;
      for (const a of args) {
        const key = resolve(a);
        if (key !== null && fs._has(key)) {
          fs._reads.push(key);
          parts.push(fs._get(key).replace(/\n$/, ""));
        } else if (key !== null && fs._isDir(key)) {
          parts.push(`cat: ${a}: Is a directory`);
          exitCode = 1;
        } else {
          parts.push(`cat: ${a}: No such file or directory`);
          exitCode = 1;
        }
      }
      return { output: parts.join("\n"), exitCode };
    },

    echo(args) {
      return { output: args.join(" "), exitCode: 0 };
    },

    rm(args) {
      const flags = args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join("");
      const recursive = /[rR]/.test(flags);
      const force = flags.includes("f");
      const targets = args.filter((a) => !/^-[a-zA-Z]+$/.test(a));
      if (targets.length === 0) {
        return force ? { output: "", exitCode: 0 } : { output: "rm: missing operand", exitCode: 1 };
      }
      const errors = [];
      for (const t of targets) {
        const key = resolve(t);
        if (key === null) {
          errors.push(`rm: ${t}: outside the project folder, nothing removed`);
        } else if (fs._has(key)) {
          fs.remove(`${fs.root}/${key}`);
        } else if (fs._isDir(key)) {
          if (!recursive) errors.push(`rm: ${t}: is a directory`);
          else if (key === "") {
            for (const name of fs.list(fs.root)) fs.remove(`${fs.root}/${name.replace(/\/$/, "")}`);
          } else fs.remove(`${fs.root}/${key}`);
        } else if (!force) {
          errors.push(`rm: ${t}: No such file or directory`);
        }
      }
      return { output: errors.join("\n"), exitCode: errors.length ? 1 : 0 };
    },

    mkdir(args) {
      const targets = args.filter((a) => !a.startsWith("-"));
      if (targets.length === 0) return { output: "mkdir: missing operand", exitCode: 1 };
      for (const t of targets) {
        const key = resolve(t);
        if (key === null) return { output: `mkdir: ${t}: outside the project folder`, exitCode: 1 };
        if (fs._has(key)) return { output: `mkdir: ${t}: File exists`, exitCode: 1 };
        fs.mkdir(`${fs.root}/${key}`);
      }
      return { output: "", exitCode: 0 };
    },

    touch(args) {
      for (const t of args) {
        const key = resolve(t);
        if (key === null) return { output: `touch: ${t}: outside the project folder`, exitCode: 1 };
        if (!fs._has(key) && !fs._isDir(key)) fs._set(key, "");
      }
      return { output: "", exitCode: 0 };
    },
  };

  function runOne(tokens, line) {
    // Split off a redirection: words > file
    let redirect = null;
    const words = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === "op") {
        const target = tokens[i + 1];
        if (!target || target.type !== "word") {
          return { output: "sh: syntax error near redirection", exitCode: 2 };
        }
        redirect = { append: t.value === ">>", path: target.value };
        i++;
      } else words.push(t);
    }
    if (words.length === 0) return { output: "", exitCode: 0 };

    const name = words[0].value;
    const args = words.slice(1).flatMap(expand);
    const impl = Object.prototype.hasOwnProperty.call(commands, name)
      ? commands[name]
      : Object.prototype.hasOwnProperty.call(builtins, name)
        ? builtins[name]
        : null;
    if (!impl) return { output: `sh: ${name}: command not found`, exitCode: 127 };

    const result = impl(args, { cwd, fs, line, display });
    if (!redirect || result.exitCode !== 0) return result;

    const key = resolve(redirect.path);
    if (key === null) {
      return { output: `sh: ${redirect.path}: outside the project folder`, exitCode: 1 };
    }
    if (key === "" || fs._isDir(key)) {
      return { output: `sh: ${redirect.path}: Is a directory`, exitCode: 1 };
    }
    const text = `${result.output}\n`;
    fs._set(key, redirect.append && fs._has(key) ? fs._get(key) + text : text);
    return { output: "", exitCode: 0 };
  }

  function exec(line) {
    if (typeof line !== "string" || line.trim() === "") {
      return { output: "sh: empty command", exitCode: 2 };
    }
    let tokens;
    try {
      tokens = tokenise(line);
    } catch (err) {
      return { output: `sh: ${err.message}`, exitCode: 2 };
    }
    // Split into simple commands on && and ;
    const segments = [];
    let current = [];
    for (const t of tokens) {
      if (t.type === "op" && (t.value === "&&" || t.value === ";")) {
        segments.push({ tokens: current, then: t.value });
        current = [];
      } else current.push(t);
    }
    segments.push({ tokens: current, then: null });

    const outputs = [];
    let exitCode = 0;
    for (const seg of segments) {
      const r = runOne(seg.tokens, line);
      if (r.output !== "") outputs.push(r.output);
      exitCode = r.exitCode;
      if (exitCode !== 0 && seg.then === "&&") break;
    }
    return { output: outputs.join("\n"), exitCode };
  }

  return {
    exec,
    get cwd() {
      return cwd;
    },
  };
}

// What a harness hands back to the model after a shell command: the output,
// with the exit code appended when the command failed.
export function shellResultText({ output, exitCode }) {
  if (exitCode === 0) return output === "" ? "(no output)" : output;
  return `${output === "" ? "(no output)" : output}\n[exit code ${exitCode}]`;
}

// Compares two snapshots for the Files tab.
export function diffSnapshots(before, after) {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return paths.map((path) => {
    const inBefore = Object.prototype.hasOwnProperty.call(before, path);
    const inAfter = Object.prototype.hasOwnProperty.call(after, path);
    let status = "unchanged";
    if (inBefore && !inAfter) status = "deleted";
    else if (!inBefore && inAfter) status = "created";
    else if (before[path] !== after[path]) status = "changed";
    return { path, status, before: inBefore ? before[path] : null, after: inAfter ? after[path] : null };
  });
}
