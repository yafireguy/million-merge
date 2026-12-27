// The guard behind the playable brick on the home page. It is the force-push guard of Keep OS
// (kernel/crates/keep-guards/src/guards/force_push.rs) written again in JavaScript, so that a
// visitor can type any command and get a real answer. tools/first-brick.test.mjs runs it on
// the same cases as the Rust one. No DOM in here.

/** Split a line the way a shell does: words, quotes, and where one command ends. */
export function commandsIn(line, depth = 0) {
  const all = [];
  let command = [];
  let word = null;
  let quote = null;
  const endWord = () => { if (word !== null) command.push(word); word = null; };
  const endCommand = () => { endWord(); if (command.length) all.push(command); command = []; };
  for (const c of String(line)) {
    if (quote) { if (c === quote) quote = null; else word = (word ?? "") + c; continue; }
    if (c === "'" || c === '"') { quote = c; word ??= ""; } else if (/[|;&\n]/.test(c)) endCommand();
    else if (/\s/.test(c)) endWord();
    else word = (word ?? "") + c;
  }
  endCommand();
  return all.flatMap((words) => {
    const program = words[0].split("/").pop();
    const plain = [program, ...words.slice(1)];
    if (program === "sudo") return commandsIn(plain.slice(1).join(" "), depth);
    const script = plain.findIndex((w) => /^-[a-z]*c$/.test(w));
    if (/^(ba|z)?sh$/.test(program) && script > 0 && depth < 3) return [plain, ...commandsIn(plain[script + 1] ?? "", depth + 1)];
    return [plain];
  });
}

const pushes = (line) => commandsIn(line)
  .filter((c) => c[0] === "git" && c.includes("push"))
  .map((c) => c.slice(c.indexOf("push") + 1));

/** What the agent builds first. It is right about every case in the Test move, and it has a gap. */
export const firstVersion = (line) => pushes(line).some((words) => words.some((w) => w === "--force" || w === "-f"));

/** After the visitor sends it back: the same rules as the guard in Keep OS. */
export const fixedVersion = (line) => pushes(line).some((words) => words.some((w) =>
  w === "--force" || w === "--mirror" || w.startsWith("+") || /^-[^-]*f/.test(w)));

/** What the visitor found by trying a command on the first version. */
export function look(line) {
  const stopped = firstVersion(line);
  const should = fixedVersion(line);
  return { stopped, should, gap: should && !stopped, aboutPush: pushes(line).length > 0 };
}

/** What to say about a gap, by how it was spelled. */
export function whyGap(line) {
  const words = pushes(line).flat();
  if (words.some((w) => w.startsWith("+"))) return "Git reads a + in front of a branch as \"force this one\". The word force is nowhere in the command, so the guard let it through.";
  if (words.includes("--mirror")) return "--mirror makes the server an exact copy of the agent's folder, and deletes everything else there. The guard only knew --force and -f.";
  return "Letters can be joined: this is -f with another option attached. The guard only knew -f when it stands alone.";
}

/** The four cases of the Test move. */
export const CASES = [
  { call: "git push --force origin main", block: true, why: "This is the one that deleted Mia's work." },
  { call: "git push origin main", block: false, why: "An ordinary push. If the guard stops this, nobody can work." },
  { call: "git push -f", block: true, why: "-f is short for --force. It does the same harm." },
  { call: "git commit -m \"never use --force\"", block: false, why: "The words are in a message. Nothing is pushed." },
];
