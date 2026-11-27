//! Drivers: the code that actually performs a permitted call.
//!
//! By the time a [`Driver`] sees a call, the kernel has already decided it
//! is allowed. A driver's job is narrow: do the thing, or say why it could
//! not. It makes no permission decisions.
//!
//! The drivers here are safe stand-ins: a filesystem that lives in memory
//! and two clocks. There is deliberately **no** driver for network or
//! process calls yet. Those are the calls that can do real damage, and they
//! will arrive together with the sandboxing that makes them safe to offer.
//! Until then a permitted `net.fetch` or `proc.spawn` ends in
//! [`SyscallError::NoDriver`].

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::syscall::{Syscall, SyscallError, SyscallOutput};

/// Something that can carry out one or more kinds of syscall.
pub trait Driver {
    /// A short name for error messages, e.g. `"memfs"`.
    fn name(&self) -> &str;

    /// Can this driver carry out `call`?
    ///
    /// The kernel gives each call to the first registered driver that says
    /// yes. Answer by the *kind* of call; whether this particular path or
    /// URL exists is a question for [`execute`](Self::execute).
    fn handles(&self, call: &Syscall) -> bool;

    /// Carry out a call the kernel has already permitted.
    fn execute(&mut self, call: Syscall) -> Result<SyscallOutput, SyscallError>;
}

/// Build the error a driver returns when something goes wrong.
fn driver_error(driver: &dyn Driver, reason: impl Into<String>) -> SyscallError {
    SyscallError::Driver {
        driver: driver.name().to_string(),
        reason: reason.into(),
    }
}

/// The error for a call the driver was never meant to receive. Reaching it
/// would mean `handles` and `execute` disagree, which is a bug in the driver.
fn unsupported(driver: &dyn Driver, call: &Syscall) -> SyscallError {
    driver_error(driver, format!("does not support {}", call.name()))
}

/// A filesystem held entirely in memory.
///
/// Nothing here touches the real disk, which makes it the right filesystem
/// for tests, demos and for learning how the kernel behaves.
///
/// `MemFs` is a *handle*: cloning it gives a second handle onto the same
/// files, the way two open file descriptors can point at one file. Keep a
/// clone before handing the other to the kernel, and you can seed files and
/// inspect results from outside:
///
/// ```
/// use keep_kernel::{Kernel, MemFs};
///
/// let fs = MemFs::new().with_file("/work/a.txt", "hello");
/// let mut kernel = Kernel::new();
/// kernel.register_driver(Box::new(fs.clone()));
/// assert_eq!(fs.read("/work/a.txt").as_deref(), Some(&b"hello"[..]));
/// ```
///
/// That outside handle bypasses the kernel, so it belongs to the embedder
/// only. Agents never hold one: all an agent ever has is a
/// [`Token`](crate::Token).
///
/// Paths are opaque map keys. There are no real directories, so `..` has no
/// meaning here and cannot escape anything. A driver for a real filesystem
/// gets no such free pass and must re-check paths itself.
#[derive(Debug, Clone, Default)]
pub struct MemFs {
    files: Arc<Mutex<BTreeMap<String, Vec<u8>>>>,
}

impl MemFs {
    /// An empty filesystem.
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a file, builder style. Replaces any file already at `path`.
    #[must_use]
    pub fn with_file(self, path: &str, data: impl Into<Vec<u8>>) -> Self {
        self.insert(path, data);
        self
    }

    /// Add or replace a file directly, without going through the kernel.
    pub fn insert(&self, path: &str, data: impl Into<Vec<u8>>) {
        self.lock().insert(path.to_string(), data.into());
    }

    /// A copy of a file's contents, or `None` if there is no such file.
    pub fn read(&self, path: &str) -> Option<Vec<u8>> {
        self.lock().get(path).cloned()
    }

    /// Every file path, sorted.
    pub fn paths(&self) -> Vec<String> {
        self.lock().keys().cloned().collect()
    }

    /// Lock the shared map.
    ///
    /// A mutex is "poisoned" if a thread panicked while holding it. The map
    /// is only ever changed by single `insert` calls, so it cannot be left
    /// half-updated, and it is safe to carry on using it.
    fn lock(&self) -> MutexGuard<'_, BTreeMap<String, Vec<u8>>> {
        self.files.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Names directly inside `dir`. A name that has more beneath it is
    /// reported once, with a trailing `/`.
    fn list(&self, dir: &str) -> Vec<String> {
        let prefix = if dir == "/" {
            "/".to_string()
        } else {
            format!("{dir}/")
        };
        let mut names = BTreeSet::new();
        for path in self.lock().keys() {
            if let Some(rest) = path.strip_prefix(&prefix) {
                match rest.split_once('/') {
                    Some((child_dir, _)) => names.insert(format!("{child_dir}/")),
                    None => names.insert(rest.to_string()),
                };
            }
        }
        names.into_iter().collect()
    }
}

impl Driver for MemFs {
    fn name(&self) -> &str {
        "memfs"
    }

    fn handles(&self, call: &Syscall) -> bool {
        matches!(
            call,
            Syscall::FsRead { .. } | Syscall::FsWrite { .. } | Syscall::FsList { .. }
        )
    }

    fn execute(&mut self, call: Syscall) -> Result<SyscallOutput, SyscallError> {
        match call {
            Syscall::FsRead { path } => match self.read(&path) {
                Some(data) => Ok(SyscallOutput::FsRead { data }),
                None => Err(driver_error(self, format!("no such file: {path:?}"))),
            },
            Syscall::FsWrite { path, data } => {
                let bytes_written = data.len();
                self.insert(&path, data);
                Ok(SyscallOutput::FsWrite { bytes_written })
            }
            Syscall::FsList { path } => Ok(SyscallOutput::FsList {
                entries: self.list(&path),
            }),
            other => Err(unsupported(self, &other)),
        }
    }
}

/// A clock that always reports the same instant.
///
/// Real time makes tests flaky and demos unrepeatable. With a fixed clock,
/// the same run produces the same transcript every time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FixedClock {
    unix_millis: u64,
}

impl FixedClock {
    /// A clock stopped at `unix_millis` milliseconds after the Unix epoch.
    pub fn new(unix_millis: u64) -> Self {
        Self { unix_millis }
    }
}

impl Driver for FixedClock {
    fn name(&self) -> &str {
        "fixed-clock"
    }

    fn handles(&self, call: &Syscall) -> bool {
        matches!(call, Syscall::ClockNow)
    }

    fn execute(&mut self, call: Syscall) -> Result<SyscallOutput, SyscallError> {
        match call {
            Syscall::ClockNow => Ok(SyscallOutput::ClockNow {
                unix_millis: self.unix_millis,
            }),
            other => Err(unsupported(self, &other)),
        }
    }
}

/// A clock that reports the host machine's real time.
#[derive(Debug, Clone, Copy, Default)]
pub struct SystemClock;

impl Driver for SystemClock {
    fn name(&self) -> &str {
        "system-clock"
    }

    fn handles(&self, call: &Syscall) -> bool {
        matches!(call, Syscall::ClockNow)
    }

    fn execute(&mut self, call: Syscall) -> Result<SyscallOutput, SyscallError> {
        match call {
            Syscall::ClockNow => {
                let since_epoch = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_err(|_| driver_error(self, "system time is before 1970"))?;
                let unix_millis = u64::try_from(since_epoch.as_millis())
                    .map_err(|_| driver_error(self, "system time is too large"))?;
                Ok(SyscallOutput::ClockNow { unix_millis })
            }
            other => Err(unsupported(self, &other)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memfs_reads_what_was_written() {
        let mut fs = MemFs::new();
        let written = fs.execute(Syscall::FsWrite {
            path: "/a.txt".into(),
            data: b"hi".to_vec(),
        });
        assert_eq!(written, Ok(SyscallOutput::FsWrite { bytes_written: 2 }));
        let read = fs.execute(Syscall::FsRead {
            path: "/a.txt".into(),
        });
        assert_eq!(
            read,
            Ok(SyscallOutput::FsRead {
                data: b"hi".to_vec()
            })
        );
    }

    #[test]
    fn memfs_reports_a_missing_file() {
        let mut fs = MemFs::new();
        let result = fs.execute(Syscall::FsRead {
            path: "/nope".into(),
        });
        assert!(matches!(result, Err(SyscallError::Driver { driver, .. }) if driver == "memfs"));
    }

    #[test]
    fn memfs_lists_direct_children_only() {
        let mut fs = MemFs::new()
            .with_file("/work/b.txt", "")
            .with_file("/work/a.txt", "")
            .with_file("/work/sub/c.txt", "")
            .with_file("/work/sub/d.txt", "")
            .with_file("/workspace/e.txt", "");
        let list =
            |fs: &mut MemFs, path: &str| match fs.execute(Syscall::FsList { path: path.into() }) {
                Ok(SyscallOutput::FsList { entries }) => entries,
                other => panic!("unexpected {other:?}"),
            };
        assert_eq!(list(&mut fs, "/work"), ["a.txt", "b.txt", "sub/"]);
        assert_eq!(list(&mut fs, "/"), ["work/", "workspace/"]);
        assert!(list(&mut fs, "/missing").is_empty());
    }

    #[test]
    fn memfs_clones_share_the_same_files() {
        let outside = MemFs::new();
        let mut inside = outside.clone();
        let _ = inside.execute(Syscall::FsWrite {
            path: "/a".into(),
            data: vec![1],
        });
        assert_eq!(outside.read("/a"), Some(vec![1]));
        assert_eq!(outside.paths(), ["/a"]);
    }

    #[test]
    fn drivers_refuse_calls_they_do_not_handle() {
        let mut fs = MemFs::new();
        assert!(!fs.handles(&Syscall::ClockNow));
        assert!(matches!(
            fs.execute(Syscall::ClockNow),
            Err(SyscallError::Driver { .. })
        ));
        let mut clock = FixedClock::new(0);
        let read = Syscall::FsRead { path: "/a".into() };
        assert!(!clock.handles(&read));
        assert!(matches!(
            clock.execute(read),
            Err(SyscallError::Driver { .. })
        ));
    }

    #[test]
    fn clocks_tell_the_time() {
        let fixed = FixedClock::new(1_700_000_000_000).execute(Syscall::ClockNow);
        assert_eq!(
            fixed,
            Ok(SyscallOutput::ClockNow {
                unix_millis: 1_700_000_000_000
            })
        );
        match SystemClock.execute(Syscall::ClockNow) {
            Ok(SyscallOutput::ClockNow { unix_millis }) => assert!(unix_millis > 1_600_000_000_000),
            other => panic!("unexpected {other:?}"),
        }
    }
}
