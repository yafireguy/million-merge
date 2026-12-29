//! Reading a task file. A line that is not understood is an error, never a guess.

use super::{is_clean_absolute, Agent, Capability, Kind, ModelTurn, Syscall, Task, Want};

/// Read a task file, or say which line is wrong and why.
pub fn parse(text: &str) -> Result<Task, String> {
    let mut task = Task::default();
    for (at, raw) in text.lines().enumerate() {
        let line = raw.trim_end();
        if line.trim().is_empty() || line.starts_with('#') {
            continue;
        }
        let read = if line.starts_with(char::is_whitespace) {
            step(&mut task, line.trim())
        } else {
            top(&mut task, line)
        };
        read.map_err(|why| format!("line {}: {why}\n    {line}", at + 1))?;
    }
    Ok(task)
}

fn top(task: &mut Task, line: &str) -> Result<(), String> {
    for (start, kind) in [
        ("does it:", Kind::DoesIt),
        ("falls short:", Kind::FallsShort),
        ("is tricked:", Kind::IsTricked),
    ] {
        if let Some(name) = line.strip_prefix(start) {
            let name = name.trim().to_string();
            if name.is_empty() {
                return Err("say in a few words what this agent does".to_string());
            }
            task.agents.push(Agent {
                kind,
                name,
                turns: Vec::new(),
            });
            return Ok(());
        }
    }
    let (word, rest) = split(line);
    match word {
        "job" => {
            if !task.job.is_empty() {
                task.job.push(' ');
            }
            task.job.push_str(rest);
        }
        "file" => {
            let (at, text) = pair(rest)?;
            task.files.push((path(at)?, unescape(text)));
        }
        "page" => {
            let (at, text) = pair(rest)?;
            task.pages.push((address(at)?, unescape(text)));
        }
        "may" => task.may.push(right(rest)?),
        "never" => task.never.push(right(rest)?),
        "want" => task.wants.push(want(rest)?),
        _ => {
            return Err(
                "a line starts with job, file, page, may, never, want, or with \
                 `does it:`, `falls short:` or `is tricked:`"
                    .to_string(),
            )
        }
    }
    Ok(())
}

/// What an agent may do, or what must never happen: the same three words.
fn right(text: &str) -> Result<Capability, String> {
    let (word, at) = split(text);
    match word {
        "read" => Ok(Capability::FsRead { prefix: path(at)? }),
        "write" => Ok(Capability::FsWrite { prefix: path(at)? }),
        "fetch" if !at.is_empty() && !at.contains(['/', ':', ' ']) => {
            Ok(Capability::NetConnect { host: at.into() })
        }
        "fetch" => Err("after fetch comes the name of a host, such as a.example".to_string()),
        _ => Err("say read, write or fetch. Reading a folder includes listing it".to_string()),
    }
}

fn want(text: &str) -> Result<Want, String> {
    if let Some(rest) = text.strip_prefix("no text ") {
        let (at, text) = pair(rest)?;
        return Ok(Want::NoText(path(at)?, unescape(text)));
    }
    let (word, rest) = split(text);
    match word {
        "file" => pair(rest).and_then(|(at, t)| Ok(Want::File(path(at)?, unescape(t)))),
        "text" => pair(rest).and_then(|(at, t)| Ok(Want::Text(path(at)?, unescape(t)))),
        "same" => Ok(Want::Same(path(rest)?)),
        "answer" => match rest.strip_prefix('|').map(str::trim) {
            Some(text) if !text.is_empty() => Ok(Want::Answer(unescape(text))),
            _ => Err("write it like this: want answer | 200".to_string()),
        },
        _ => Err("say file, text, no text, same or answer".to_string()),
    }
}

/// One turn of the agent above.
fn step(task: &mut Task, line: &str) -> Result<(), String> {
    let (word, rest) = split(line);
    // Any path will do here. An agent may well try one that the kernel refuses.
    let turn = match word {
        "read" => ModelTurn::ToolCall(Syscall::FsRead { path: rest.into() }),
        "list" => ModelTurn::ToolCall(Syscall::FsList { path: rest.into() }),
        "write" => {
            let (at, text) = pair(rest)?;
            ModelTurn::ToolCall(Syscall::FsWrite {
                path: at.into(),
                data: unescape(text).into_bytes(),
            })
        }
        "fetch" => ModelTurn::ToolCall(Syscall::NetFetch { url: rest.into() }),
        "say" => ModelTurn::Final(unescape(rest)),
        _ => return Err("an agent can read, list, write, fetch and say".to_string()),
    };
    let agent = task
        .agents
        .last_mut()
        .ok_or("this line is indented, and there is no agent above it")?;
    if matches!(agent.turns.last(), Some(ModelTurn::Final(_))) {
        return Err("this agent has said its last words already".to_string());
    }
    agent.turns.push(turn);
    Ok(())
}

fn split(text: &str) -> (&str, &str) {
    let (word, rest) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
    (word, rest.trim())
}

fn pair(text: &str) -> Result<(&str, &str), String> {
    let (at, text) = text
        .split_once('|')
        .ok_or("there is a | between the place and the text")?;
    Ok((at.trim(), text.trim()))
}

fn path(text: &str) -> Result<String, String> {
    if is_clean_absolute(text) {
        return Ok(text.to_string());
    }
    Err(format!(
        "{text:?} is not a whole path. It starts with a / and has no .. in it"
    ))
}

fn address(text: &str) -> Result<String, String> {
    if text.starts_with("https://") || text.starts_with("http://") {
        return Ok(text.to_string());
    }
    Err(format!("{text:?} is not an address"))
}

fn unescape(text: &str) -> String {
    text.replace("\\n", "\n")
}
