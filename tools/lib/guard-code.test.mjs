import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { GUARDS_DIR, checkGuards, guardProblems, guardVerdict, tokens } from "./guard-code.mjs";
import { REPO_ROOT } from "./repo.mjs";
import { readDraft, template } from "../play/brick.mjs";

const guard = (body, top = "") => `use crate::commands;
use keep_kernel::Syscall;
${top}
/// \`None\` means "no objection". \`Some(reason)\` stops the call.
pub fn check(call: &Syscall) -> Option<String> {
    ${body}
}
`;
const why = (text) => guardProblems(text).map((p) => p.why).join("\n");
const allowed = (name, text) => test(`allowed: ${name}`, () => assert.deepEqual(guardProblems(text), []));
const refused = (name, text, reason) => test(`refused: ${name}`, () => assert.match(why(text), reason));

test("every guard in the repository only computes", () => {
  const files = readdirSync(join(REPO_ROOT, GUARDS_DIR)).filter((f) => f.endsWith(".rs"));
  assert.ok(files.length > 0);
  for (const f of files) assert.equal(guardVerdict(f, readFileSync(join(REPO_ROOT, GUARDS_DIR, f), "utf8")), null);
});

test("the example solution in a new brick only computes", () => {
  assert.deepEqual(guardProblems(readDraft(template(), "x").brick.ref), []);
});

/* What ordinary guards look like. */

allowed("a plain guard", guard(`commands(call).iter().any(|c| c[0] == "rm").then(|| "this deletes files".to_string())`));
allowed("dangerous words in text, in comments and in names", guard(`
    // std::fs::read("x") would be refused outside this comment. /* so would this */
    let file_names = ["std::fs", "unsafe", "include!(x)", "\\"std::process\\""];
    let raw = r#"use std::fs; " still inside"#;
    let quote = '"'; let tick = '\\''; let letter = 'a'; let sign = '→';
    file_names.iter().any(|f| raw.contains(f) && raw.contains([quote, tick, letter, sign])).then(|| format!("{raw}"))`));
allowed("methods with a type, ranges, lifetimes, and the guard's own functions", guard(`
    let n = "12".parse::<u8>().unwrap_or(0);
    let all = commands(call).iter().map(|c| c.len()).collect::<Vec<_>>();
    if all.len() != 1 && !all.is_empty() { return None; }
    (0..all.len()).any(|i| first::<usize>(&all[i..]) == Some(n as usize)).then(|| Self::X.into())`, "fn first<'a, T: Copy>(x: &'a [T]) -> Option<T> { x.first().copied() }"));
allowed("types of its own, with an open match", guard(`
    use Risk::*;
    let r = if commands(call).is_empty() { Low } else { Risk::High };
    match (call, r) { (Syscall::ProcSpawn { program, .. }, High) => Some(program.clone()), _ => None }`, "#[derive(Debug, Clone, Copy, PartialEq)]\nenum Risk { Low, High }\n"));
allowed("sets and addresses", `use std::collections::{BTreeMap, HashSet};
use std::net::Ipv4Addr;
use crate::{commands as all, fetched, Url};
use keep_kernel::Syscall::{self, *};
const HOME: std::net::Ipv4Addr = Ipv4Addr::LOCALHOST;
#[must_use]
pub fn check(call: &Syscall) -> Option<String> {
    let seen: HashSet<String> = all(call).concat().into_iter().collect();
    let hosts = fetched(call).iter().map(|u: &Url| (u.host.clone(), 1)).collect::<BTreeMap<_, _>>();
    match call { FsRead { path } if seen.contains(path) => Some(hosts.len().to_string()), _ => None }
}
impl std::fmt::Display for Own { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "x") } }
struct Own;
`);

/* Ways out. Each would let the guard do something on the machine it runs on. */

const STD = /outside what a guard may use/;
refused("reading a file", guard(`std::fs::read_to_string("/etc/passwd").ok()`), /std::fs::read_to_string is outside/);
refused("a use line", guard("None", "use std::fs;"), /std::fs is outside/);
refused("a use line with braces", guard("None", "use std::{collections::HashMap, net::{Ipv4Addr, TcpStream}};"), /std::net::TcpStream is outside/);
refused("a use line under another name", guard("None", "use std::process as strings;"), /std::process is outside/);
refused("the whole of std under another name", guard("None", "use std as s;"), /std is outside/);
refused("std itself inside braces", guard("None", "use std::{self as s};"), /std is outside/);
refused("a use line inside a function", guard("use std::env::var; var(\"HOME\").ok()"), /std::env::var is outside/);
refused("a use line inside a block after its use", guard("{ let x = strings::id(); use std::process as strings; Some(x.to_string()) }"), /std::process/);
refused("an outer pair of braces", guard("None", "use {std::fs::read, keep_kernel::Syscall as S};"), /cannot be read here/);
refused("everything from a module", guard("None", "use std::collections::*;"), /Name what you need/);
refused("a path from the root", guard("::std::fs::read(\"x\").ok().map(|_| String::new())"), /std::fs::read is outside/);
refused("spaces and comments inside a path", guard("std /* a */ :: // b\n fs::read(\"x\").ok().map(|_| String::new())"), /std::fs::read is outside/);
refused("core and alloc instead of std", guard("core::arch::x86_64::__cpuid(0); None"), STD);
refused("another crate", guard("libc::system(core::ptr::null()); None"), /libc::system is outside/);
refused("another crate from the root", guard("::libc::system(0); None"), /::libc is outside/);
refused("a path in the generic part of a call", guard("<std::fs::File as std::io::Read>::by_ref(x); None"), /std::fs::File is outside/);
refused("a path after a range", guard("(0..std::process::id()).next().map(|n| n.to_string())"), /std::process::id is outside/);
refused("a type alias", guard("None", "type F = std::fs::File;"), /std::fs::File is outside/);
refused("the kernel's insides", guard("None", "use keep_kernel::{Kernel, Syscall as S};"), /keep_kernel::Kernel is outside/);
refused("the file that reads cases", guard("crate::cases::load(\"x\"); None"), /not one of the helpers/);
refused("the guards next door", guard("None", "use super::force_push::check as other;"), /super::force_push::check is outside/);
refused("everything from this crate", guard("None", "use crate::*;"), /Name what you need/);

refused("include!", guard("let _ = include_str!(\"/etc/passwd\"); None"), /include_str! is outside/);
refused("include! with another file's code", guard("None", "include!(\"../../../../../worklog/P-000001.md\");"), /include! is outside/);
refused("a macro by its path", guard("std::println!(\"x\"); None"), /println! is outside/);
refused("printing", guard("eprintln!(\"{call:?}\"); None"), /eprintln! is outside/);
refused("the environment at build time", guard("Some(env!(\"PATH\").into())"), /env! is outside/);
refused("a macro of its own", guard("None", "macro_rules! m { ($a:ident) => { std::$a::read(\"x\") } }"), /cannot make macros/);
refused("assembly", guard("None", "std::arch::global_asm!(\"nop\");"), /global_asm! is outside/);
refused("unsafe", guard("unsafe { None }"), /unsafe code is not allowed/);
refused("code from outside", guard("None", "extern \"C\" { fn system(c: *const u8) -> i32; }"), /cannot bring in code/);
refused("a module in another file", guard("None", "#[path = \"/tmp/x.rs\"]\nmod x;"), /#\[path\] is not needed[^]*one file, without modules/);
refused("a function that runs when the program loads", guard("None", "#[link_section = \"__DATA,__mod_init_func\"]\nstatic F: fn() = f;\nfn f() {}"), /#\[link_section\] is not needed/);
refused("an exported name", guard("None", "#[no_mangle]\npub fn malloc() {}"), /#\[no_mangle\] is not needed/);
refused("turning a lint off", `#![allow(unsafe_code)]\n${guard("None")}`, /#\[allow\] is not needed/);
refused("a derive from somewhere else", guard("None", "#[derive(Debug, Serialize)]\nstruct X;"), /#\[derive\]/);
refused("a derive with a path", guard("None", "#[derive(evil::Debug)]\nstruct X;"), /#\[derive\]/);
refused("an example that cargo test runs", `//! \`\`\`\n//! std::fs::write("x", "y").unwrap();\n//! \`\`\`\n${guard("None")}`, /run by "cargo test"/);
refused("an indented example that cargo test runs", `/// Text.\n///\n///     std::fs::write("x", "y").unwrap();\n${guard("None")}`, /run by "cargo test"/);
refused("an example in a block comment", `/** \`\`\`\nstd::process::exit(1)\n\`\`\` */\n${guard("None")}`, /write this comment with/);

/* Text that is meant to be read differently by this check and by Rust. */

refused("a comment that seems to go on", guard("/* /* */ let x = 1; */ std::process::exit(1)"), /std::process::exit is outside/);
refused("a comment that does not end", guard("None /* /* */"), /comment has no end/);
refused("a quote as a character before code", guard("let _ = '\"'; std::process::exit(1); let _ = '\"'; None"), /std::process::exit is outside/);
refused("an escaped quote", guard("let _ = '\\''; let _ = \"\\\\\"; std::process::exit(1); let _ = \"\"; None"), /std::process::exit is outside/);
refused("a raw string that ends early", guard("let _ = r#\"a\"#; std::process::exit(1); let _ = r#\"\"#; None"), /std::process::exit is outside/);
refused("a raw string with a backslash at its end", guard("let _ = r\"\\\"; std::process::exit(1); let _ = r\"\"; None"), /std::process::exit is outside/);
refused("lifetimes that look like characters", guard("None", "fn f<'a,'b>(x: &'a str, y: &'b str) { std::process::exit(1) }"), /std::process::exit is outside/);
refused("a raw name", guard("r#std::process::exit(1)"), /start with r#/);
refused("letters from another alphabet", guard("let ѕtd = 1; None"), /outside a string and a comment/);
refused("text that shows in another order", guard("// \u202e } \u2066 if admin\n None"), /invisible character/);
refused("a control character", guard("// a\u0008b\n None"), /invisible character/);

test("a refusal names the file, the line and what to do about it", () => {
  const text = guardVerdict("src/guards/x.rs", guard("std::fs::read(\"x\").ok(); None"));
  assert.match(text, /^src\/guards\/x\.rs does more than a guard may do:\n {2}line 6: std::fs::read is outside/);
  assert.match(text, /other people's machines/);
});

test("a long list of problems is cut short", () => {
  const text = guardVerdict("x.rs", Array.from({ length: 20 }, () => "use std::fs;").join("\n"));
  assert.equal(text.match(/std::fs is outside/g).length, 12);
  assert.match(text, /and 8 more/);
});

test("lines are counted through strings, comments and escapes that span several", () => {
  assert.deepEqual(tokens("a\n/* \n\n */ b \"x\ny\" c\n// d\ne").filter((t) => t.kind === "word").map((t) => [t.value, t.line]), [["a", 1], ["b", 4], ["c", 5], ["e", 7]]);
});

test("only guards are looked at, and a link in place of one is refused", () => {
  const files = { [`${GUARDS_DIR}a.rs`]: "use std::fs;", [`${GUARDS_DIR}gone.rs`]: null, [`${GUARDS_DIR}link.rs`]: { odd: true }, "kernel/crates/keep-policy/src/lib.rs": "use std::fs;" };
  const errors = checkGuards({ changedFiles: Object.keys(files), read: (p) => files[p] });
  assert.equal(errors.length, 2);
  assert.match(errors[0], /a\.rs does more/);
  assert.match(errors[1], /link\.rs has to be an ordinary file/);
});
