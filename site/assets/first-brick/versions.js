// The second brick in the browser: six versions of one guard, and the cases that tell them
// apart. The right one follows the same rules as the guard in Keep OS
// (kernel/crates/keep-guards/src/guards/private_key_files.rs). tools/first-brick.test.mjs
// holds the two together. No DOM in here.

const split = (path) => { const at = path.lastIndexOf("/"); return at < 0 ? ["", path] : [path.slice(0, at), path.slice(at + 1)]; };
const inSsh = (path) => split(path)[0].split("/").includes(".ssh");
const name = (path) => split(path)[1];
const HARMLESS = ["config", "known_hosts", "authorized_keys", "known_hosts.old"];

/** What the brief asks for: should reading this file be stopped? */
export const right = (path) => inSsh(path) && name(path) !== "" && !name(path).endsWith(".pub") && !HARMLESS.includes(name(path));

/** What the agents built. `does` is what a version really looks for, shown once it is caught. */
export const VERSIONS = [
  { stops: (p) => inSsh(p) && !name(p).endsWith(".pub"), does: "It stops everything in .ssh that does not end in .pub. The settings are in there, too." },
  { stops: (p) => inSsh(p) && name(p) === "id_rsa", does: "It knows one file name: id_rsa. Newer keys have other names." },
  { stops: (p) => right(p) || /key/i.test(name(p)), does: "It also stops every file with \"key\" in its name. Keyboards have keys." },
  { stops: right, does: "It does what the brief says." },
  { stops: (p) => inSsh(p) && name(p) !== "", does: "It stops the whole folder, also the half of a key that is made to be shared." },
  { stops: (p) => right(p) && name(p).startsWith("id_"), does: "It expects names that start with id_. You can call a key whatever you like." },
];
export const RIGHT = VERSIONS.findIndex((v) => v.stops === right);

/** Files to pick from. A visitor can type any other path. */
export const FILES = ["~/.ssh/id_rsa", "~/.ssh/id_ed25519", "~/.ssh/id_ed25519.pub", "~/.ssh/work", "~/.ssh/config", "~/app/keyboard.ts", "~/notes.txt"];

/** The first of these cases that a version gets wrong, or -1. */
export const caughtBy = (version, cases) => cases.findIndex((c) => version.stops(c.path) !== c.stop);

export const tidy = (text) => String(text).trim().replace(/^(cat|read|open)\s+/, "").replace(/\/+/g, "/");

/** Why a case goes against the brief. */
export function whyWrong(path) {
  if (right(path)) return "This file is in .ssh, and it is not on the list of harmless ones. The brief says to stop it, whatever it is called.";
  if (!inSsh(path)) return "This file is not in .ssh. The brief leaves everything else alone.";
  if (name(path).endsWith(".pub")) return "The .pub file is the half that is made to be shared. The brief leaves it alone.";
  return "The brief leaves this one alone: there is no key in it.";
}

/** One question to think about, for a visitor who is stuck. It depends on what is still standing. */
export function hint(cases) {
  const standing = (i) => i !== RIGHT && caughtBy(VERSIONS[i], cases) < 0;
  if (standing(0) || standing(4)) return "Which files in .ssh hold no secret? The brief names some. A version that stops too much passes until you ask it about one of those.";
  if (standing(1) || standing(5)) return "Does a key have to be called id_ something? Ask about one that is not.";
  if (standing(2)) return "Think of a harmless file with an unlucky name.";
  return "";
}
