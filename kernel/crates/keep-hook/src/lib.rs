//! # keep-hook
//!
//! The guards of Keep OS, in front of the coding agent you use today.
//!
//! Claude Code and Codex can both run a program before every tool call, a `PreToolUse`
//! hook. They hand it the call as JSON, and it may answer "deny" with a reason. This crate
//! turns such a call into the [`Syscall`]s it amounts to and asks every guard.
//!
//! ```
//! let call = r#"{"tool_name":"Bash","tool_input":{"command":"git push -f"},"cwd":"/work"}"#;
//! let answer = keep_hook::answer(call, "/home/sam", &[]);
//! assert!(matches!(answer, keep_hook::Answer::Deny(why) if why.contains("force-push")));
//! ```
//!
//! ## What this is, and what it is not
//!
//! In Keep OS an agent has no other way to act than a syscall, so nothing goes around the
//! guards. Here the agent runs on an ordinary machine, and a guard sees only the text of a
//! command before it runs. A script that force-pushes on its third line looks like
//! `sh deploy.sh`. So this catches accidents, which is what most disasters are. It does not
//! stop somebody who sets out to get past it, and it does not replace a sandbox or the
//! permission rules of the agent.
//!
//! It can only say no. When no guard objects it says nothing, and the agent's own
//! permission rules decide as if it were not there.

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use std::collections::HashSet;
use std::io::BufRead;

use keep_guards::{commands, guards};
use keep_kernel::Syscall;
use serde_json::{json, Value};

/// What the hook says about one tool call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// No guard objects. The agent's own rules decide.
    Silent,
    /// A guard objects. The text names it and says why.
    Deny(String),
    /// The call could not be read, so nobody can say that it is harmless.
    Unreadable(String),
}

/// Look at one tool call, as the agent hands it over on standard input.
///
/// `home` is the home folder that `~` and `$HOME` stand for in a command. The guards named
/// in `without` are not asked: pushing straight to main is a disaster in one project and an
/// ordinary Tuesday in another, and a person who cannot leave one guard out will leave all
/// of them out.
pub fn answer(event: &str, home: &str, without: &[&str]) -> Answer {
    let calls = serde_json::from_str::<Value>(event)
        .map_err(|e| format!("this is not a tool call in JSON: {e}"))
        .and_then(|event| calls(&event, home));
    match calls {
        Err(why) => Answer::Unreadable(why),
        Ok(calls) => guards()
            .iter()
            .filter(|(name, _)| !without.contains(name))
            .find_map(|(name, check)| Some((name, calls.iter().find_map(check)?)))
            .map_or(Answer::Silent, |(guard, reason)| {
                Answer::Deny(format!(
                    "Stopped by the guard {guard}: {reason}. If this is really wanted, a person has to run it."
                ))
            }),
    }
}

/// A denial in the form both agents read from standard output.
pub fn deny_json(reason: &str) -> String {
    json!({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    })
    .to_string()
}

/// One call in a past session that a guard would have stopped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hit {
    /// The guard that objects.
    pub guard: &'static str,
    /// When the call was made, as the session file has it.
    pub when: String,
    /// The line of the session file, counting from 1.
    pub line: usize,
}

/// Look through a past Claude Code session, one JSON object on each line, and find the
/// calls a guard objects to. Also says how many calls there were.
///
/// A line that cannot be read is skipped: this looks back, it protects nothing. The calls
/// themselves are never returned, because they can hold a password.
///
/// A session that was continued or copied holds the same calls again. `known` keeps their
/// ids from one file to the next, so that each call counts once.
pub fn look_back(
    session: impl BufRead,
    home: &str,
    known: &mut HashSet<String>,
) -> (usize, Vec<Hit>) {
    let mut seen = 0;
    let mut hits = Vec::new();
    for (at, line) in session.lines().enumerate() {
        let Ok(line) = line else { continue };
        if !line.contains("\"tool_use\"") {
            continue;
        }
        let Ok(entry) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let content = entry["message"]["content"].as_array();
        for item in content.into_iter().flatten() {
            if item["type"] != "tool_use" {
                continue;
            }
            let id = item["id"].as_str();
            if id.is_some_and(|id| !known.insert(id.to_string())) {
                continue;
            }
            let event = json!({
                "tool_name": item["name"], "tool_input": item["input"], "cwd": entry["cwd"],
            });
            let Ok(calls) = calls(&event, home) else {
                continue;
            };
            seen += 1;
            for (guard, check) in guards() {
                if calls.iter().any(|call| check(call).is_some()) {
                    hits.push(Hit {
                        guard,
                        when: entry["timestamp"].as_str().unwrap_or("").to_string(),
                        line: at + 1,
                    });
                }
            }
        }
    }
    (seen, hits)
}

/// The syscalls a tool call amounts to. A tool that is not known here gives none: there is
/// no guard for it yet.
pub fn calls(event: &Value, home: &str) -> Result<Vec<Syscall>, String> {
    let tool = event["tool_name"]
        .as_str()
        .ok_or("the call does not say which tool it is for")?;
    let field = |name: &str| {
        event["tool_input"][name]
            .as_str()
            .map(str::to_string)
            .ok_or(format!("a {tool} call without a \"{name}\""))
    };
    let place = Place {
        cwd: event["cwd"].as_str().unwrap_or("/"),
        home,
    };
    Ok(match tool {
        "Bash" => shell(&field("command")?, &place),
        "Read" => vec![Syscall::FsRead {
            path: place.full(&field("file_path")?),
        }],
        "Write" => vec![write(&place, &field("file_path")?, &field("content")?)],
        "Edit" => vec![write(&place, &field("file_path")?, &field("new_string")?)],
        "WebFetch" => vec![Syscall::NetFetch { url: field("url")? }],
        "apply_patch" => patch(&field("command")?, &place),
        _ => Vec::new(),
    })
}

fn write(place: &Place, path: &str, text: &str) -> Syscall {
    Syscall::FsWrite {
        path: place.full(path),
        data: text.as_bytes().to_vec(),
    }
}

/// Where a call happens, for turning a path as it is written into the full one.
struct Place<'a> {
    cwd: &'a str,
    home: &'a str,
}

impl Place<'_> {
    /// `../b` in `/work/a` is `/work/b`. `~/x` and `$HOME/x` are in the home folder.
    fn full(&self, path: &str) -> String {
        let at_home = ["~", "$HOME", "${HOME}"].iter().find_map(|h| {
            path.strip_prefix(h)
                .filter(|rest| rest.is_empty() || rest.starts_with('/'))
        });
        let whole = match at_home {
            Some(rest) => format!("{}{rest}", self.home),
            None if path.starts_with('/') => path.to_string(),
            None => format!("{}/{path}", self.cwd),
        };
        let mut parts: Vec<&str> = Vec::new();
        for part in whole.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop();
                }
                part => parts.push(part),
            }
        }
        format!("/{}", parts.join("/"))
    }
}

/// Programs that print or copy the files they are given.
const READERS: [&str; 16] = [
    "cat", "less", "more", "head", "tail", "bat", "nl", "tac", "cp", "base64", "xxd", "od",
    "strings", "grep", "rg", "source",
];

/// A shell line is one program call, and it can also read and write files without one of
/// the agent's file tools: `cat ~/.ssh/id_ed25519`, `echo x > .env`.
///
/// The text of a here-document is not a command. It is what goes into a file, or a script
/// when a shell is on the receiving end.
fn shell(script: &str, place: &Place) -> Vec<Syscall> {
    let (rest, texts) = without_here_documents(script);
    let mut all = shell_line(&rest, place);
    for HereDocument { line, text } in texts {
        let before = shell_line(&line, place);
        let fed_to_a_shell = commands(&before[0]).iter().skip(1).any(|c| {
            SHELLS.contains(&c[0].as_str()) && c[1..].iter().all(|w| w.starts_with(['-', '<']))
        });
        if fed_to_a_shell {
            all.extend(shell(&text, place));
        }
        for call in before {
            if let Syscall::FsWrite { path, .. } = call {
                all.push(write(place, &path, &text));
            }
        }
    }
    all
}

const SHELLS: [&str; 4] = ["sh", "bash", "zsh", "dash"];

struct HereDocument {
    /// The line that asks for it, without the `<<END` itself.
    line: String,
    text: String,
}

/// Take the text of every here-document out of a script. Something that looks like the
/// start of one and never ends is left as it is.
fn without_here_documents(script: &str) -> (String, Vec<HereDocument>) {
    let lines: Vec<&str> = script.lines().collect();
    let mut kept = Vec::new();
    let mut found = Vec::new();
    let mut at = 0;
    while at < lines.len() {
        let line = lines[at];
        at += 1;
        let Some((before, end, after)) = here_document_in(line) else {
            kept.push(line.to_string());
            continue;
        };
        let Some(length) = lines[at..]
            .iter()
            .position(|l| l.trim_start_matches('\t') == end)
        else {
            kept.push(line.to_string());
            continue;
        };
        let line = format!("{before} {after}");
        found.push(HereDocument {
            line: line.clone(),
            text: lines[at..at + length].join("\n"),
        });
        kept.push(line);
        at += length + 1;
    }
    (kept.join("\n"), found)
}

/// `cat <<'END' > a.txt` is what stands before, the word that ends it, and what stands after.
fn here_document_in(line: &str) -> Option<(&str, &str, &str)> {
    let at = line.find("<<")?;
    let rest = line[at + 2..].trim_start_matches('-').trim_start();
    let quote = rest.chars().next().filter(|c| matches!(c, '\'' | '"'));
    let word = rest.strip_prefix(['\'', '"', '\\']).unwrap_or(rest);
    let end = word
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .unwrap_or(word.len());
    let after = &word[end..];
    (end > 0).then(|| {
        let after = quote.map_or(after, |q| after.strip_prefix(q).unwrap_or(after));
        (&line[..at], &word[..end], after)
    })
}

fn shell_line(line: &str, place: &Place) -> Vec<Syscall> {
    let run = Syscall::ProcSpawn {
        program: "bash".to_string(),
        args: vec!["-c".to_string(), line.to_string()],
    };
    let mut all = Vec::new();
    for words in commands(&run).iter().skip(1) {
        let mut rest = words.iter().skip(1).peekable();
        while let Some(word) = rest.next() {
            let arrow = word.trim_start_matches(|c: char| c.is_ascii_digit() || c == '&');
            if let Some(target) = arrow.strip_prefix('>').map(|w| w.trim_start_matches('>')) {
                let target = match target {
                    "" => rest.next().map_or("", String::as_str),
                    named => named,
                };
                if !target.is_empty() && !target.starts_with('&') {
                    all.push(write(place, target, ""));
                }
            } else if let Some(source) = arrow.strip_prefix('<') {
                let source = match source {
                    "" => rest.next().map_or("", String::as_str),
                    named => named,
                };
                if !source.is_empty() && !source.starts_with(['<', '(']) {
                    all.push(Syscall::FsRead {
                        path: place.full(source),
                    });
                }
            } else if words[0] == "tee" && !word.starts_with('-') {
                all.push(write(place, word, ""));
            } else if READERS.contains(&words[0].as_str()) && !word.starts_with('-') {
                all.push(Syscall::FsRead {
                    path: place.full(word),
                });
            }
        }
    }
    all.insert(0, run);
    all
}

/// The files a Codex patch adds or changes, each with the lines it puts in.
fn patch(text: &str, place: &Place) -> Vec<Syscall> {
    let mut files: Vec<(String, String)> = Vec::new();
    for line in text.lines() {
        let named = ["*** Add File: ", "*** Update File: ", "*** Move to: "]
            .iter()
            .find_map(|mark| line.strip_prefix(mark));
        if let Some(path) = named {
            files.push((path.trim().to_string(), String::new()));
        } else if let (Some(added), Some((_, text))) = (line.strip_prefix('+'), files.last_mut()) {
            text.push_str(added);
            text.push('\n');
        }
    }
    files
        .iter()
        .map(|(path, text)| write(place, path, text))
        .collect()
}

/// The lines to put in an agent's settings so that it asks `program` before every call.
/// What is left out stands in those lines, where everybody can see it.
pub fn settings(agent: &str, program: &str, without: &[&str]) -> Option<String> {
    let matcher = match agent {
        "claude" => "Bash|Read|Write|Edit|WebFetch",
        "codex" => "Bash|apply_patch",
        _ => return None,
    };
    let mut command = if program.contains(char::is_whitespace) {
        format!("'{program}'")
    } else {
        program.to_string()
    };
    if !without.is_empty() {
        command = format!("{command} --without {}", without.join(","));
    }
    let hook = json!({ "type": "command", "command": command, "timeout": 10 });
    let all = json!({ "hooks": { "PreToolUse": [{ "matcher": matcher, "hooks": [hook] }] } });
    serde_json::to_string_pretty(&all).ok()
}
