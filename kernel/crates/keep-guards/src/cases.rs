//! Cases: what a guard must stop, and what it must leave alone, written so that anyone can
//! read them.
//!
//! ```text
//! # Pushing with --force replaces what other people already have.
//! block  run    git push --force origin main
//! allow  run    git push origin main
//! block  read   /home/sam/.ssh/id_ed25519
//! allow  write  /work/notes.txt | Buy milk\nCall Ada
//! block  fetch  http://169.254.169.254/latest/meta-data/
//! ```
//!
//! Each line is a verdict, a kind of call, and the call. The kinds are `run`, `read`,
//! `list`, `write` and `fetch`. In a `write`, the path comes first, then ` | `, then the
//! contents, where `\n` is a new line. A `#` line right above a case says why. One with an
//! empty line after it is a note about the whole file.
//!
//! `{+}` is taken out before a case is used. A made-up key is written `AKIA{+}EXAMPLE...`
//! so that tools which search repositories for real keys leave this one alone.
//!
//! A guard has two files of cases. `tests/cases/<name>.txt` is in the open. The ones in
//! `tests/held/<name>.txt` are held back until the guard is written, so that they can show
//! what nobody thought of. They are turned (ROT13) to keep them from being read by
//! accident. That is a courtesy, not a lock.

use std::fs;
use std::path::PathBuf;

use keep_kernel::Syscall;

use crate::{split_line, Check};

/// Fewest cases of each verdict a player's own file may have.
pub const FEWEST: usize = 4;
/// A reason is one line that a person reads in the middle of something else.
const LONGEST_REASON: usize = 160;

/// One line of a case file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Case {
    /// Must the guard stop this call?
    pub block: bool,
    /// The call.
    pub call: Syscall,
    /// The line after its verdict, as written, for messages.
    pub text: String,
    /// The comment above it, if there is one.
    pub why: Option<String>,
}

/// A guard that is wrong on purpose. Good cases tell it from a right one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Straw {
    /// Blocks every call.
    Everything,
    /// Blocks nothing.
    Nothing,
    /// Blocks every call whose line has this text in it.
    Containing(String),
}

impl Straw {
    fn blocks(&self, case: &Case) -> bool {
        match self {
            Straw::Everything => true,
            Straw::Nothing => false,
            Straw::Containing(text) => case.text.contains(text),
        }
    }
}

/// The contents of one case file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CaseFile {
    /// The cases, in order.
    pub cases: Vec<Case>,
    /// Wrong guards to try the player's own cases on. Only held-back files have these.
    pub straws: Vec<Straw>,
    /// Comments that stand on their own, with an empty line after them.
    pub notes: Vec<String>,
}

/// Read a case file. The error names the line and says what to change.
pub fn parse(text: &str) -> Result<CaseFile, String> {
    let mut file = CaseFile::default();
    let mut comments: Vec<String> = Vec::new();
    for (at, raw) in text.lines().enumerate() {
        let line = raw.trim().replace("{+}", "");
        if line.is_empty() {
            file.notes.append(&mut comments);
            continue;
        }
        if let Some(comment) = line.strip_prefix('#') {
            comments.push(comment.trim().to_string());
            continue;
        }
        let why = (!comments.is_empty()).then(|| std::mem::take(&mut comments).join(" "));
        let wrong = |what: &str| format!("line {}: {what}\n    {}", at + 1, raw.trim());
        let (verdict, rest) = first_word(&line);
        if verdict == "straw" {
            let (kind, rest) = first_word(rest);
            if kind != "contains" || rest.is_empty() {
                return Err(wrong("a straw is written: straw contains <text>"));
            }
            file.straws.push(Straw::Containing(rest.to_string()));
            continue;
        }
        let block = match verdict {
            "block" => true,
            "allow" => false,
            _ => return Err(wrong("a case starts with \"block\" or \"allow\"")),
        };
        let call = parse_call(rest).map_err(|e| wrong(&e))?;
        file.cases.push(Case {
            block,
            call,
            text: squeeze(rest),
            why,
        });
    }
    Ok(file)
}

/// Read one call: a kind and what follows it.
pub fn parse_call(text: &str) -> Result<Syscall, String> {
    let (kind, rest) = first_word(text);
    let path = || {
        if rest.starts_with('/') {
            Ok(rest.to_string())
        } else {
            Err(format!("\"{kind}\" needs a full path, starting with /"))
        }
    };
    match kind {
        "run" => split_line(rest).ok_or_else(|| "\"run\" needs a command after it".to_string()),
        "read" => Ok(Syscall::FsRead { path: path()? }),
        "list" => Ok(Syscall::FsList { path: path()? }),
        "fetch" if rest.contains("://") => Ok(Syscall::NetFetch {
            url: rest.to_string(),
        }),
        "fetch" => Err("\"fetch\" needs a full address, such as https://example.com".to_string()),
        "write" => {
            path()?;
            let (path, contents) = rest.split_once(" | ").unwrap_or((rest, ""));
            Ok(Syscall::FsWrite {
                path: path.trim().to_string(),
                data: contents.replace("\\n", "\n").into_bytes(),
            })
        }
        _ => Err("after the verdict comes run, read, list, write or fetch".to_string()),
    }
}

fn first_word(text: &str) -> (&str, &str) {
    let text = text.trim();
    text.split_once(char::is_whitespace)
        .map_or((text, ""), |(a, b)| (a, b.trim_start()))
}

/// The kind and the call with one space between them, whatever the columns looked like.
fn squeeze(text: &str) -> String {
    let (kind, rest) = first_word(text);
    format!("{kind} {rest}")
}

/// ROT13. Turning twice gives back what you started with.
pub fn turned(text: &str) -> String {
    let turn = |c: char, first: u8| (((c as u8 - first + 13) % 26) + first) as char;
    text.chars()
        .map(|c| match c {
            'a'..='z' => turn(c, b'a'),
            'A'..='Z' => turn(c, b'A'),
            c => c,
        })
        .collect()
}

/// Which of a guard's two files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Which {
    /// `tests/cases`, which everyone can read.
    Open,
    /// `tests/held`, held back until the guard is written.
    Held,
}

/// Where a guard's file is, whether or not it exists.
pub fn path_of(name: &str, which: Which) -> PathBuf {
    let root = std::env::var("CARGO_MANIFEST_DIR")
        .unwrap_or_else(|_| env!("CARGO_MANIFEST_DIR").to_string());
    let folder = if which == Which::Open {
        "cases"
    } else {
        "held"
    };
    PathBuf::from(root)
        .join("tests")
        .join(folder)
        .join(format!("{name}.txt"))
}

/// Load one of a guard's files. `Ok(None)` when there is no such file.
pub fn load(name: &str, which: Which) -> Result<Option<CaseFile>, String> {
    let path = path_of(name, which);
    let Ok(text) = fs::read_to_string(&path) else {
        return Ok(None);
    };
    let text = if which == Which::Held {
        turned(&text)
    } else {
        text
    };
    parse(&text)
        .map(Some)
        .map_err(|e| format!("tests/{}/{name}.txt, {e}", folder_name(which)))
}

fn folder_name(which: Which) -> &'static str {
    if which == Which::Open {
        "cases"
    } else {
        "held"
    }
}

/// What is wrong with a guard on one case, or `None` when it is right.
pub fn mistake(check: Check, case: &Case) -> Option<String> {
    match (check(&case.call), case.block) {
        (None, false) => None,
        (None, true) => Some("the guard let this through".to_string()),
        (Some(reason), false) => Some(format!("the guard stopped this. It said: {reason}")),
        (Some(reason), true) if reason.trim().is_empty() || reason.contains('\n') => {
            Some("the guard stopped this, and its reason has to be one line of words".to_string())
        }
        (Some(reason), true) if reason.chars().count() > LONGEST_REASON => Some(format!(
            "the guard stopped this, and its reason is longer than {LONGEST_REASON} characters"
        )),
        (Some(_), true) => None,
    }
}

/// What is wrong with a player's own cases, as sentences. Empty when they are good.
///
/// Cases are good when a wrong guard cannot pass them. So this tries some.
pub fn weaknesses(own: &CaseFile, held: &CaseFile) -> Vec<String> {
    let mut found = Vec::new();
    let blocks = own.cases.iter().filter(|c| c.block).count();
    let allows = own.cases.len() - blocks;
    if blocks < FEWEST {
        found.push(format!(
            "Too few \"block\" cases: {blocks}. Write at least {FEWEST}: the same harm, spelled in different ways."
        ));
    }
    if allows < FEWEST {
        found.push(format!(
            "Too few \"allow\" cases: {allows}. Write at least {FEWEST}: ordinary work that looks a bit like the harm. A guard that stops ordinary work gets switched off."
        ));
    }
    for case in &own.cases {
        if let Some(other) = held.cases.iter().find(|h| h.call == case.call) {
            if other.block != case.block {
                found.push(format!(
                    "`{}` is marked \"{}\". Read the brief again: it is the other way round.",
                    case.text,
                    if case.block { "block" } else { "allow" }
                ));
            }
        }
    }
    if !found.is_empty() {
        return found; // The wrong guards below only mean something once the basics are there.
    }
    for straw in [Straw::Everything, Straw::Nothing]
        .iter()
        .chain(&held.straws)
    {
        if own.cases.iter().any(|c| straw.blocks(c) != c.block) {
            continue;
        }
        found.push(match straw {
            Straw::Containing(text) => format!(
                "A guard that stops every call with `{text}` in it, and nothing else, passes all your cases. Add a harmless call that has `{text}` in it, or the same harm done without it."
            ),
            _ => "A guard that gives the same answer to every call passes all your cases.".to_string(),
        });
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = "\
# why it matters
block run  git push --force
block run  git push -f
block run  git push origin +main
block run  git push --force origin a
allow run  git push
allow run  git push origin main
allow run  git push --force-with-lease
allow run  git commit -m \"--force\"
";

    #[test]
    fn a_file_is_read_line_by_line() {
        let file = parse(GOOD).unwrap();
        assert_eq!(file.cases.len(), 8);
        assert!(file.cases[0].block && !file.cases[4].block);
        assert_eq!(file.cases[0].why.as_deref(), Some("why it matters"));
        assert_eq!(file.cases[1].why, None);
        assert_eq!(file.cases[0].text, "run git push --force");
        let file = parse("# a note\n# and more\n\n# one\n# two\nallow run ls").unwrap();
        assert_eq!(file.notes, ["a note", "and more"]);
        assert_eq!(file.cases[0].why.as_deref(), Some("one two"));
    }

    #[test]
    fn every_kind_of_call_can_be_written() {
        let file = parse(
            "block write /a/b.txt | one\\ntwo AK{+}IA\nallow write /empty\nblock read /x\nallow list /y\nblock fetch http://a.example/",
        )
        .unwrap();
        assert_eq!(
            file.cases[0].call,
            Syscall::FsWrite {
                path: "/a/b.txt".into(),
                data: b"one\ntwo AKIA".to_vec()
            }
        );
        assert_eq!(file.cases.len(), 5);
    }

    #[test]
    fn a_mistake_in_a_file_names_its_line() {
        for (text, says) in [
            ("allow run ls\nstop run ls", "line 2: a case starts with"),
            ("block jump", "after the verdict comes run"),
            ("block read notes.txt", "needs a full path"),
            ("block fetch example.com", "needs a full address"),
            ("block run", "needs a command"),
            ("straw everything", "a straw is written"),
        ] {
            let err = parse(text).unwrap_err();
            assert!(err.contains(says), "{err}");
        }
    }

    #[test]
    fn turning_twice_changes_nothing() {
        assert_eq!(turned("Hello, z9!"), "Uryyb, m9!");
        assert_eq!(turned(&turned(GOOD)), GOOD);
    }

    #[test]
    fn weak_cases_are_told_from_good_ones() {
        let held =
            parse("block run git push -f origin x\nstraw contains --force\nstraw contains push")
                .unwrap();
        assert_eq!(
            weaknesses(&parse(GOOD).unwrap(), &held),
            Vec::<String>::new()
        );

        let few = parse("block run git push --force\nallow run git push").unwrap();
        assert_eq!(weaknesses(&few, &held).len(), 2);

        let naive = "block run git push --force\nblock run git push --force a\nblock run git push --force b\nblock run git push --force c\nallow run git push\nallow run ls\nallow run git status\nallow run git log";
        let found = weaknesses(&parse(naive).unwrap(), &held);
        assert_eq!(found.len(), 1);
        assert!(found[0].contains("`--force`"), "{found:?}");

        let backwards = format!("{GOOD}allow run git push -f origin x\n");
        let found = weaknesses(&parse(&backwards).unwrap(), &held);
        assert!(found[0].contains("the other way round"), "{found:?}");
    }

    #[test]
    fn a_reason_has_to_be_one_readable_line() {
        let case = &parse("block run x").unwrap().cases[0];
        assert!(mistake(|_| None, case)
            .unwrap()
            .contains("let this through"));
        assert!(mistake(|_| Some(String::new()), case).is_some());
        assert!(mistake(|_| Some("a\nb".into()), case).is_some());
        assert!(mistake(|_| Some("x".repeat(161)), case).is_some());
        assert!(mistake(|_| Some("deletes work".into()), case).is_none());
        let fine = &parse("allow run x").unwrap().cases[0];
        assert!(mistake(|_| Some("no".into()), fine)
            .unwrap()
            .contains("It said: no"));
    }
}
