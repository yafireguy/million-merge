//! Syscalls: the complete list of things an agent can ask the kernel to do.
//!
//! An operating system process cannot touch a disk or a network card; it can
//! only *ask* the kernel, through a system call. Keep OS gives agents the same
//! deal. A [`Syscall`] is a plain value describing a request. It does nothing
//! by itself: only [`Kernel::syscall`](crate::Kernel::syscall) can turn it
//! into an effect, and it checks and records the request first.
//!
//! Because the list is a closed `enum`, "what can an agent possibly do?" has
//! a short, reviewable answer: exactly the variants below.

use thiserror::Error;

use crate::capability::url_host;

/// A request from an agent to affect, or observe, the outside world.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Syscall {
    /// Read a whole file.
    FsRead {
        /// Clean absolute path of the file.
        path: String,
    },
    /// Create a file, or replace its contents.
    FsWrite {
        /// Clean absolute path of the file.
        path: String,
        /// The new contents. Never copied into the audit log.
        data: Vec<u8>,
    },
    /// List the entries directly inside a directory.
    FsList {
        /// Clean absolute path of the directory.
        path: String,
    },
    /// Fetch a URL over the network.
    NetFetch {
        /// An `http://` or `https://` URL.
        url: String,
    },
    /// Run a program and wait for it to finish.
    ProcSpawn {
        /// The program to run.
        program: String,
        /// Its arguments, not including the program name.
        args: Vec<String>,
    },
    /// Ask what time it is.
    ClockNow,
}

impl Syscall {
    /// A short, stable name for this kind of call, e.g. `"fs.read"`.
    ///
    /// The name is written into the audit log, so treat it as a public
    /// format: renaming one changes the meaning of old logs.
    pub fn name(&self) -> &'static str {
        match self {
            Syscall::FsRead { .. } => "fs.read",
            Syscall::FsWrite { .. } => "fs.write",
            Syscall::FsList { .. } => "fs.list",
            Syscall::NetFetch { .. } => "net.fetch",
            Syscall::ProcSpawn { .. } => "proc.spawn",
            Syscall::ClockNow => "clock.now",
        }
    }

    /// One line describing the call for the audit log, with secrets left out.
    ///
    /// An audit log is read by more people, and kept for longer, than the
    /// data it describes. So the summary records *that* something happened,
    /// not the payload:
    ///
    /// * a write logs the path and the byte count, never the contents;
    /// * a fetch logs only the host, because URLs carry tokens in their
    ///   query strings more often than anyone would like;
    /// * a spawn logs the program and how many arguments, not the arguments.
    ///
    /// Strings that came from the agent are written with `{:?}`, which
    /// escapes newlines and other control characters, so a hostile path
    /// cannot make one entry look like two.
    pub fn summary(&self) -> String {
        match self {
            Syscall::FsRead { path } => format!("fs.read path={path:?}"),
            Syscall::FsWrite { path, data } => {
                format!("fs.write path={path:?} bytes={}", data.len())
            }
            Syscall::FsList { path } => format!("fs.list path={path:?}"),
            Syscall::NetFetch { url } => match url_host(url) {
                Some(host) => format!("net.fetch host={host:?}"),
                None => "net.fetch host=<unrecognised url>".to_string(),
            },
            Syscall::ProcSpawn { program, args } => {
                format!("proc.spawn program={program:?} argc={}", args.len())
            }
            Syscall::ClockNow => "clock.now".to_string(),
        }
    }
}

/// What a successful syscall returns. One variant per [`Syscall`] variant.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyscallOutput {
    /// Result of [`Syscall::FsRead`].
    FsRead {
        /// The file's contents.
        data: Vec<u8>,
    },
    /// Result of [`Syscall::FsWrite`].
    FsWrite {
        /// How many bytes were stored.
        bytes_written: usize,
    },
    /// Result of [`Syscall::FsList`].
    FsList {
        /// Entry names, sorted. A sub-directory ends with `/`.
        entries: Vec<String>,
    },
    /// Result of [`Syscall::NetFetch`].
    NetFetch {
        /// HTTP status code.
        status: u16,
        /// Response body.
        body: Vec<u8>,
    },
    /// Result of [`Syscall::ProcSpawn`].
    ProcSpawn {
        /// The program's exit code.
        exit_code: i32,
        /// Everything it wrote to standard output.
        stdout: Vec<u8>,
        /// Everything it wrote to standard error.
        stderr: Vec<u8>,
    },
    /// Result of [`Syscall::ClockNow`].
    ClockNow {
        /// Milliseconds since 1970-01-01 00:00:00 UTC.
        unix_millis: u64,
    },
}

/// Why a syscall did not produce an output.
///
/// The variants separate "you may not" ([`Denied`](Self::Denied)) from "you
/// may, but it did not work" ([`NoDriver`](Self::NoDriver),
/// [`Driver`](Self::Driver)). The difference matters to an agent deciding
/// what to try next, and to a person reading the audit log.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum SyscallError {
    /// A hook, the policy, or the approver said no.
    #[error("denied: {reason}")]
    Denied {
        /// Who refused and why, in plain words.
        reason: String,
    },
    /// The call was permitted, but nothing is installed that can carry it out.
    #[error("no driver is registered for {call}")]
    NoDriver {
        /// The syscall name, e.g. `"net.fetch"`.
        call: &'static str,
    },
    /// The call was permitted and attempted, and the driver reported failure.
    #[error("driver {driver} failed: {reason}")]
    Driver {
        /// [`Driver::name`](crate::Driver::name) of the driver that failed.
        driver: String,
        /// What went wrong, e.g. "no such file".
        reason: String,
    },
    /// The token was not issued by this kernel, or its agent no longer exists.
    #[error("invalid token")]
    InvalidToken,
    /// The agent has used up an allowance.
    ///
    /// Reserved: the kernel does not enforce budgets yet, so nothing returns
    /// this today. It is here so that adding budgets later does not change
    /// the shape of the error type.
    #[error("budget exhausted: {budget}")]
    BudgetExhausted {
        /// Which allowance ran out, e.g. "syscalls".
        budget: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_stable() {
        let calls = [
            (Syscall::FsRead { path: "/a".into() }, "fs.read"),
            (
                Syscall::FsWrite {
                    path: "/a".into(),
                    data: vec![],
                },
                "fs.write",
            ),
            (Syscall::FsList { path: "/a".into() }, "fs.list"),
            (
                Syscall::NetFetch {
                    url: "https://example.com".into(),
                },
                "net.fetch",
            ),
            (
                Syscall::ProcSpawn {
                    program: "git".into(),
                    args: vec![],
                },
                "proc.spawn",
            ),
            (Syscall::ClockNow, "clock.now"),
        ];
        for (call, name) in calls {
            assert_eq!(call.name(), name);
            assert!(call.summary().starts_with(name));
        }
    }

    #[test]
    fn write_summary_has_the_size_but_not_the_contents() {
        let call = Syscall::FsWrite {
            path: "/work/out.txt".into(),
            data: b"hunter2-very-secret".to_vec(),
        };
        let summary = call.summary();
        assert_eq!(summary, r#"fs.write path="/work/out.txt" bytes=19"#);
        assert!(!summary.contains("hunter2"));
    }

    #[test]
    fn fetch_summary_keeps_only_the_host() {
        let call = Syscall::NetFetch {
            url: "https://example.com/v1/items?api_key=sk-12345".into(),
        };
        assert_eq!(call.summary(), r#"net.fetch host="example.com""#);

        let odd = Syscall::NetFetch {
            url: "https://user:pass@example.com/".into(),
        };
        assert!(!odd.summary().contains("pass"));
    }

    #[test]
    fn spawn_summary_leaves_out_the_arguments() {
        let call = Syscall::ProcSpawn {
            program: "curl".into(),
            args: vec!["-H".into(), "Authorization: Bearer abc".into()],
        };
        assert_eq!(call.summary(), r#"proc.spawn program="curl" argc=2"#);
    }

    #[test]
    fn summary_is_always_one_line() {
        let call = Syscall::FsRead {
            path: "/work/a\nfs.read path=\"/forged\"".into(),
        };
        assert!(!call.summary().contains('\n'));
    }
}
