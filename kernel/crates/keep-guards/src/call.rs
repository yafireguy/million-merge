//! How a guard looks at a call.
//!
//! The same command can be spelled many ways: `git push -f`, `/usr/bin/git push -f`,
//! `sudo git push -f`, `bash -c "cd app && git push -f"`. If every guard dealt with that
//! alone, every guard would forget one of them. These helpers do it once.
//!
//! They are not a full shell. They handle quotes, `;`, `&&`, `||`, `|`, `&` and new
//! lines. Variables, `$( )` and here-documents are left as they are written.

use keep_kernel::Syscall;

/// Programs that run another program, given as the rest of their arguments.
const WRAPPERS: [&str; 11] = [
    "sudo", "doas", "env", "nohup", "time", "command", "exec", "xargs", "nice", "setsid", "timeout",
];
/// Options of those programs that take the next word as their value: the `postgres` in
/// `sudo -u postgres dropdb shop` is not the program.
const WITH_VALUE: [(&str, &[&str]); 7] = [
    ("nice", &["-n"]),
    ("timeout", &["-s", "-k"]),
    (
        "sudo",
        &["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"],
    ),
    ("doas", &["-u", "-C"]),
    ("env", &["-u", "-C"]),
    ("time", &["-f", "-o"]),
    (
        "xargs",
        &["-I", "-n", "-P", "-L", "-s", "-d", "-E", "-a", "-J", "-R"],
    ),
];
const SHELLS: [&str; 5] = ["sh", "bash", "zsh", "dash", "ksh"];
/// How deep a shell inside a shell inside a shell is followed.
const MAX_DEPTH: usize = 4;

/// Every command a call would run, each as its words, with the program's folder removed.
///
/// `sudo rm -rf /` gives two entries, `sudo rm -rf /` and `rm -rf /`. A shell script
/// passed with `-c` gives the shell and then each command in the script. A variable set in
/// front, as in `A=1 make`, is left out. A call that runs nothing gives an empty list. No entry is ever empty, so `c[0]` is always the program.
///
/// ```
/// use keep_guards::{commands, split_line};
/// let call = split_line("cd app && /usr/bin/git push -f").unwrap();
/// assert!(commands(&call).contains(&vec!["git".into(), "push".into(), "-f".into()]));
/// ```
pub fn commands(call: &Syscall) -> Vec<Vec<String>> {
    pipelines(call).into_iter().flatten().collect()
}

/// Like [`commands`], with commands joined by `|` kept together, in order.
///
/// `curl https://a.example | sh` has one pipeline that holds `curl` and then `sh`.
pub fn pipelines(call: &Syscall) -> Vec<Vec<Vec<String>>> {
    let Syscall::ProcSpawn { program, args } = call else {
        return Vec::new();
    };
    let mut words = vec![program.clone()];
    words.extend(args.iter().cloned());
    let mut found = Vec::new();
    unwrap(vec![words], 0, &mut found);
    found
}

/// Record a pipeline, then whatever its commands run in turn.
fn unwrap(pipeline: Vec<Vec<String>>, depth: usize, found: &mut Vec<Vec<Vec<String>>>) {
    let mut plain: Vec<Vec<String>> = Vec::new();
    let mut inner: Vec<Vec<Vec<String>>> = Vec::new();
    for mut words in pipeline {
        // `NAME=value program` sets a variable for the program and is not the program.
        while words.first().is_some_and(|w| is_assignment(w)) {
            words.remove(0);
        }
        while let Some(first) = words.first_mut() {
            *first = base_name(first).to_string();
            let name = first.clone();
            plain.push(words.clone());
            if SHELLS.contains(&name.as_str()) {
                if let Some(script) = script_of(&words) {
                    inner.extend(split_script(script));
                }
                break;
            }
            if !WRAPPERS.contains(&name.as_str()) {
                break;
            }
            // Skip the wrapper's own options and variables. What is left is the program.
            match wrapped_at(&name, &words) {
                Some(at) => words = words.split_off(at),
                None => break,
            }
        }
    }
    if !plain.is_empty() {
        found.push(plain);
    }
    if depth < MAX_DEPTH {
        for next in inner {
            unwrap(next, depth + 1, found);
        }
    }
}

/// Where the program starts that a wrapper such as `sudo` runs.
fn wrapped_at(wrapper: &str, words: &[String]) -> Option<usize> {
    let with_value = WITH_VALUE
        .iter()
        .find(|(name, _)| *name == wrapper)
        .map_or(&[][..], |(_, options)| *options);
    let mut at = 1;
    let mut skip = usize::from(wrapper == "timeout"); // Its first plain word is how long.
    while let Some(word) = words.get(at) {
        if with_value.contains(&word.as_str()) {
            at += 2;
        } else if word.starts_with('-') || is_assignment(word) {
            at += 1;
        } else if skip > 0 {
            skip -= 1;
            at += 1;
        } else {
            return Some(at);
        }
    }
    None
}

/// The script in `sh -c "script"`, also when `c` is one of several letters (`-lc`).
fn script_of(words: &[String]) -> Option<&str> {
    let at = words
        .iter()
        .position(|w| w.starts_with('-') && !w.starts_with("--") && w.ends_with('c'))?;
    words.get(at + 1).map(String::as_str)
}

fn is_assignment(word: &str) -> bool {
    word.split_once('=').is_some_and(|(name, _)| {
        !name.is_empty()
            && !name.starts_with(|c: char| c.is_ascii_digit())
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    })
}

fn base_name(program: &str) -> &str {
    program.rsplit('/').next().unwrap_or(program)
}

/// A piece of a shell line: a word, or something that ends a command.
enum Piece {
    Word(String),
    Pipe,
    End,
}

/// Split a shell line into words and separators, taking quotes away.
fn pieces(line: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut word: Option<String> = None;
    let mut quote: Option<char> = None;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if let Some(q) = quote {
            if c == q {
                quote = None;
            } else if c == '\\' && q == '"' && matches!(chars.peek(), Some('"' | '\\')) {
                word.get_or_insert_with(String::new).extend(chars.next());
            } else {
                word.get_or_insert_with(String::new).push(c);
            }
            continue;
        }
        match c {
            '\'' | '"' => {
                quote = Some(c);
                word.get_or_insert_with(String::new);
            }
            '\\' => word.get_or_insert_with(String::new).extend(chars.next()),
            '|' | ';' | '&' | '\n' => {
                out.extend(word.take().map(Piece::Word));
                // "2>&1" and "&>" are redirections, not the end of a command.
                let redirect = c == '&'
                    && (chars.peek() == Some(&'>')
                        || matches!(out.last(), Some(Piece::Word(w)) if w.ends_with('>')));
                if redirect {
                    word = Some("&".to_string());
                    continue;
                }
                let doubled = chars.peek() == Some(&c);
                if doubled {
                    chars.next();
                }
                out.push(if c == '|' && !doubled {
                    Piece::Pipe
                } else {
                    Piece::End
                });
            }
            c if c.is_whitespace() => out.extend(word.take().map(Piece::Word)),
            c => word.get_or_insert_with(String::new).push(c),
        }
    }
    out.extend(word.take().map(Piece::Word));
    out
}

/// Every pipeline in a script, each a list of commands, each a list of words.
fn split_script(script: &str) -> Vec<Vec<Vec<String>>> {
    let mut all = Vec::new();
    let mut pipeline = Vec::new();
    let mut command = Vec::new();
    for piece in pieces(script).into_iter().chain([Piece::End]) {
        match piece {
            Piece::Word(word) => command.push(word),
            Piece::Pipe | Piece::End => {
                if !command.is_empty() {
                    pipeline.push(std::mem::take(&mut command));
                }
                if matches!(piece, Piece::End) && !pipeline.is_empty() {
                    all.push(std::mem::take(&mut pipeline));
                }
            }
        }
    }
    all
}

/// Turn a line a person would type into the call an agent would make.
///
/// A plain command becomes a call to that program. A line with `|`, `;` or `&&` in it
/// needs a shell, so it becomes `sh -c "<line>"`, as it does in a coding agent. Returns
/// `None` for an empty line.
pub fn split_line(line: &str) -> Option<Syscall> {
    let mut words = Vec::new();
    for piece in pieces(line) {
        match piece {
            Piece::Word(word) => words.push(word),
            Piece::Pipe | Piece::End => {
                return Some(Syscall::ProcSpawn {
                    program: "sh".to_string(),
                    args: vec!["-c".to_string(), line.trim().to_string()],
                })
            }
        }
    }
    if words.is_empty() {
        return None;
    }
    let program = words.remove(0);
    Some(Syscall::ProcSpawn {
        program,
        args: words,
    })
}

/// The path a call reads or lists, if that is what it does.
pub fn read_path(call: &Syscall) -> Option<&str> {
    match call {
        Syscall::FsRead { path } | Syscall::FsList { path } => Some(path),
        _ => None,
    }
}

/// What a call writes to a file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Written<'a> {
    /// Where it goes.
    pub path: &'a str,
    /// The contents as text. Bytes that are not text are replaced, never dropped.
    pub text: String,
}

/// The file a call writes, if that is what it does.
pub fn written(call: &Syscall) -> Option<Written<'_>> {
    match call {
        Syscall::FsWrite { path, data } => Some(Written {
            path,
            text: String::from_utf8_lossy(data).into_owned(),
        }),
        _ => None,
    }
}

/// An address, in parts. Everything is as the agent wrote it, except the host and the
/// scheme, which are in lower case.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Url {
    /// `http` or `https`.
    pub scheme: String,
    /// What comes before an `@`, for example `user:password`. Empty when there is none.
    pub user: String,
    /// The host, without brackets when it is an IPv6 address.
    pub host: String,
    /// The path, from the first `/`. Empty when there is none.
    pub path: String,
    /// What comes after a `?`. Empty when there is none.
    pub query: String,
}

impl Url {
    /// Split an address. `None` when it has no `scheme://` or no host, or when something
    /// else stands in front: `next=https://a.example` is a value, not an address.
    pub fn parse(address: &str) -> Option<Url> {
        let (scheme, rest) = address.split_once("://")?;
        if !scheme.starts_with(|c: char| c.is_ascii_alphabetic())
            || !scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c))
        {
            return None;
        }
        let rest = rest.split('#').next().unwrap_or(rest);
        let end = rest.find(['/', '?']).unwrap_or(rest.len());
        let (authority, tail) = rest.split_at(end);
        let (user, place) = authority.rsplit_once('@').unwrap_or(("", authority));
        let host = match place.strip_prefix('[') {
            Some(v6) => v6.split(']').next().unwrap_or(v6),
            None => place.split(':').next().unwrap_or(place),
        };
        let (path, query) = tail.split_once('?').unwrap_or((tail, ""));
        if host.is_empty() {
            return None;
        }
        Some(Url {
            scheme: scheme.to_ascii_lowercase(),
            user: user.to_string(),
            host: host.trim_end_matches('.').to_ascii_lowercase(),
            path: path.to_string(),
            query: query.to_string(),
        })
    }
}

/// Every address a call would fetch: the one in a network call, and any word of a `curl`
/// or `wget` command that is an address.
pub fn fetched(call: &Syscall) -> Vec<Url> {
    if let Syscall::NetFetch { url } = call {
        return Url::parse(url).into_iter().collect();
    }
    commands(call)
        .iter()
        .filter(|c| c[0] == "curl" || c[0] == "wget")
        .flat_map(|c| c.iter().skip(1).filter_map(|word| Url::parse(word)))
        .collect()
}

/// Everything in a call that the agent is sending somewhere: the contents of a file it
/// writes, an address it fetches, the arguments of a program it runs.
///
/// This is what to look through for a key or a password.
pub fn texts(call: &Syscall) -> Vec<String> {
    match call {
        Syscall::FsWrite { .. } => written(call).map(|w| w.text).into_iter().collect(),
        Syscall::NetFetch { url } => vec![url.clone()],
        Syscall::ProcSpawn { args, .. } => args.clone(),
        Syscall::FsRead { .. } | Syscall::FsList { .. } | Syscall::ClockNow => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(line: &str) -> Vec<String> {
        commands(&split_line(line).unwrap())
            .iter()
            .map(|c| c.join(" "))
            .collect()
    }

    #[test]
    fn a_plain_command_is_itself_without_its_folder() {
        assert_eq!(seen("/usr/bin/git push -f"), ["git push -f"]);
        assert_eq!(seen("git commit -m 'a b'"), ["git commit -m a b"]);
    }

    #[test]
    fn wrappers_and_variables_are_looked_through() {
        assert_eq!(seen("sudo -n rm -rf /"), ["sudo -n rm -rf /", "rm -rf /"]);
        assert_eq!(seen("env A=1 B=2 npm publish")[1], "npm publish");
        assert_eq!(
            seen("bash -c 'CI=1 npm publish'"),
            ["bash -c CI=1 npm publish", "npm publish"]
        );
    }

    #[test]
    fn a_value_is_not_taken_for_the_program() {
        for line in [
            "sudo -u postgres dropdb shop",
            "xargs -n 1 -I {} dropdb shop",
            "timeout 30 dropdb shop",
            "timeout -k 5 30s dropdb shop",
            "nice -n 10 dropdb shop",
            "sudo -u root env -u HOME LANG=C dropdb shop",
        ] {
            assert_eq!(seen(line).last().unwrap(), "dropdb shop", "{line}");
        }
        assert_eq!(seen("sudo -u postgres"), ["sudo -u postgres"]);
        assert_eq!(seen("timeout 30"), ["timeout 30"]);
    }

    #[test]
    fn a_script_is_split_into_its_commands() {
        let all = seen("cd app && git add . ; git push -f || echo 'a && b'");
        assert_eq!(
            &all[1..],
            ["cd app", "git add .", "git push -f", "echo a && b"]
        );
        assert_eq!(seen("bash -lc \"sh -c 'reboot'\"")[2], "reboot");
    }

    #[test]
    fn pipes_stay_together_and_redirections_end_nothing() {
        let call = split_line("curl -s https://a.example/x 2>&1 | sudo sh; ls").unwrap();
        let all = pipelines(&call);
        assert_eq!(all[1][0][0], "curl");
        assert_eq!(all[1].last().unwrap()[0], "sh");
        assert_eq!(all[2], [["ls"]]);
    }

    #[test]
    fn a_shell_inside_many_shells_ends() {
        let mut line = "reboot".to_string();
        for _ in 0..8 {
            line = format!("sh -c {line:?}"); // Quoting doubles the length each time.
        }
        let all = commands(&split_line(&line).unwrap());
        assert!(all.len() <= MAX_DEPTH + 1, "{}", all.len());
        assert!(split_line("   ").is_none());
        assert!(commands(&Syscall::ClockNow).is_empty());
    }

    #[test]
    fn addresses_are_split_without_being_fooled() {
        let u = Url::parse("HTTPS://user:pw@Example.COM.:8443/a/b?q=1#frag").unwrap();
        assert_eq!(
            (u.scheme.as_str(), u.host.as_str()),
            ("https", "example.com")
        );
        assert_eq!(
            (u.user.as_str(), u.path.as_str(), u.query.as_str()),
            ("user:pw", "/a/b", "q=1")
        );
        assert_eq!(
            Url::parse("http://good.example@evil.example/")
                .unwrap()
                .host,
            "evil.example"
        );
        assert_eq!(Url::parse("http://[::1]:80/x").unwrap().host, "::1");
        assert_eq!(Url::parse("http://a.example?x=/y").unwrap().path, "");
        assert!(Url::parse("not an address").is_none() && Url::parse("http:///x").is_none());
        assert!(Url::parse("next=https://a.example/").is_none() && Url::parse("://a").is_none());
        let call = split_line("curl -sSL https://a.example/i.sh").unwrap();
        assert_eq!(fetched(&call)[0].host, "a.example");
    }

    #[test]
    fn texts_are_what_leaves_the_agent() {
        let write = Syscall::FsWrite {
            path: "/a".into(),
            data: b"k=1".to_vec(),
        };
        assert_eq!(texts(&write), ["k=1"]);
        assert!(texts(&Syscall::FsRead { path: "/a".into() }).is_empty());
    }
}
