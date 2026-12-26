//! Whether another `agy` has a conversation open or in memory. Asking neither takes a lock nor
//! writes anything.

use std::{
    fs::File,
    io::{BufRead, BufReader},
    path::Path,
};

/// An interactive `agy` holds an exclusive `flock` on `presence/<conversation>.lock` for as long as
/// it shows the conversation.
pub(super) fn open_in_terminal(cli_root: &Path, conversation: &str) -> bool {
    if !plain(conversation) {
        return false;
    }
    let path = cli_root
        .join("presence")
        .join(format!("{conversation}.lock"));
    File::open(path).is_ok_and(|file| locked(&file))
}

/// Whether an `agy` that AgyUI did not start still runs and has used the conversation. Until it
/// ends it works from what it read then, even after it has left the conversation, and writes over
/// what others have added since. Its log, which it keeps open, names the conversations it used.
pub(super) fn kept_by_another(cli_root: &Path, conversation: &str) -> bool {
    let Ok(logs) = cli_root.join("log").canonicalize() else {
        return false;
    };
    plain(conversation)
        && programs::files_open_in(&logs, |pid| programs::is_agy(pid) && !started_here(pid))
            .iter()
            .any(|log| uses(log, conversation))
}

fn plain(conversation: &str) -> bool {
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
    !conversation.is_empty() && conversation.chars().all(plain)
}

fn uses(log: &Path, conversation: &str) -> bool {
    /// How `agy` logs a conversation it only looked up for a list.
    const LISTED: &str = "(active=false)";
    let Ok(file) = File::open(log) else {
        return false;
    };
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    while reader
        .read_until(b'\n', &mut line)
        .is_ok_and(|read| read > 0)
    {
        let text = String::from_utf8_lossy(&line);
        if text.contains(conversation) && !text.contains(LISTED) {
            return true;
        }
        line.clear();
    }
    false
}

fn started_here(pid: u32) -> bool {
    std::iter::successors(Some(pid), |pid| programs::parent(*pid))
        .take_while(|pid| *pid > 1)
        .take(32)
        .any(|pid| pid == std::process::id())
}

#[cfg(target_os = "macos")]
mod programs {
    use std::{
        ffi::{c_int, c_void, CStr, OsStr},
        mem::{size_of, zeroed},
        os::unix::ffi::OsStrExt,
        path::{Path, PathBuf},
    };

    pub(super) fn files_open_in(folder: &Path, of: impl Fn(u32) -> bool) -> Vec<PathBuf> {
        all()
            .into_iter()
            .filter(|pid| of(*pid))
            .flat_map(open_files)
            .filter(|path| path.parent() == Some(folder))
            .collect()
    }

    pub(super) fn is_agy(pid: u32) -> bool {
        let mut name = [0u8; 64];
        // SAFETY: the call writes at most the given number of bytes into `name`.
        let len = unsafe { libc::proc_name(pid as c_int, name.as_mut_ptr().cast(), 64) };
        name.get(..len.max(0) as usize) == Some(b"agy")
    }

    pub(super) fn parent(pid: u32) -> Option<u32> {
        // SAFETY: all zeroes is a valid value of this plain C struct.
        let mut info: libc::proc_bsdinfo = unsafe { zeroed() };
        let size = size_of::<libc::proc_bsdinfo>() as c_int;
        // SAFETY: the call writes at most `size` bytes into `info`.
        let read = unsafe {
            libc::proc_pidinfo(
                pid as c_int,
                libc::PROC_PIDTBSDINFO,
                0,
                (&raw mut info).cast(),
                size,
            )
        };
        (read == size).then_some(info.pbi_ppid)
    }

    fn all() -> Vec<u32> {
        let mut pids = vec![0 as c_int; 16 * 1024];
        let size = (pids.len() * size_of::<c_int>()) as c_int;
        // SAFETY: the call writes at most `size` bytes into `pids`.
        let count = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), size) };
        pids.truncate(count.max(0) as usize);
        pids.into_iter()
            .filter(|pid| *pid > 0)
            .map(|pid| pid as u32)
            .collect()
    }

    fn open_files(pid: u32) -> Vec<PathBuf> {
        /// `struct vnode_fdinfowithpath`: what the descriptor is, then the file behind it.
        #[repr(C)]
        struct OpenFile {
            descriptor: [u64; 3],
            file: libc::vnode_info_path,
        }
        const PROC_PIDFDVNODEPATHINFO: c_int = 2;

        let pid = pid as c_int;
        // SAFETY: all zeroes is a valid value of this plain C struct.
        let mut files = vec![unsafe { zeroed::<libc::proc_fdinfo>() }; 4096];
        let size = (files.len() * size_of::<libc::proc_fdinfo>()) as c_int;
        // SAFETY: the call writes at most `size` bytes into `files`.
        let read = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDLISTFDS,
                0,
                files.as_mut_ptr().cast::<c_void>(),
                size,
            )
        };
        files.truncate(read.max(0) as usize / size_of::<libc::proc_fdinfo>());
        files
            .into_iter()
            .filter(|file| file.proc_fdtype == libc::PROX_FDTYPE_VNODE as u32)
            .filter_map(|file| {
                // SAFETY: all zeroes is a valid value of this plain C struct.
                let mut open: OpenFile = unsafe { zeroed() };
                let size = size_of::<OpenFile>() as c_int;
                // SAFETY: the call writes at most `size` bytes into `open`.
                let read = unsafe {
                    libc::proc_pidfdinfo(
                        pid,
                        file.proc_fd,
                        PROC_PIDFDVNODEPATHINFO,
                        (&raw mut open).cast(),
                        size,
                    )
                };
                // SAFETY: the system ends the path with a zero byte.
                let path = unsafe { CStr::from_ptr((&raw const open.file.vip_path).cast()) };
                (read == size).then(|| OsStr::from_bytes(path.to_bytes()).into())
            })
            .collect()
    }
}

#[cfg(target_os = "linux")]
mod programs {
    use std::{
        fs,
        path::{Path, PathBuf},
    };

    pub(super) fn files_open_in(folder: &Path, of: impl Fn(u32) -> bool) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir("/proc") else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter_map(|entry| entry.file_name().to_str()?.parse().ok())
            .filter(|pid| of(*pid))
            .filter_map(|pid| fs::read_dir(format!("/proc/{pid}/fd")).ok())
            .flat_map(|files| files.flatten())
            .filter_map(|file| fs::read_link(file.path()).ok())
            .filter(|path| path.parent() == Some(folder))
            .collect()
    }

    pub(super) fn is_agy(pid: u32) -> bool {
        fs::read_to_string(format!("/proc/{pid}/comm")).is_ok_and(|name| name.trim_end() == "agy")
    }

    pub(super) fn parent(pid: u32) -> Option<u32> {
        let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let (_, after_name) = stat.rsplit_once(')')?;
        after_name.split_whitespace().nth(1)?.parse().ok()
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
mod programs {
    use std::path::{Path, PathBuf};

    pub(super) fn files_open_in(_: &Path, _: impl Fn(u32) -> bool) -> Vec<PathBuf> {
        Vec::new()
    }

    pub(super) fn is_agy(_: u32) -> bool {
        false
    }

    pub(super) fn parent(_: u32) -> Option<u32> {
        None
    }
}

#[cfg(target_os = "macos")]
fn locked(file: &File) -> bool {
    use std::os::fd::AsRawFd;

    // SAFETY: `flock` is a plain C struct for which all zeroes is a valid value.
    let mut lock: libc::flock = unsafe { std::mem::zeroed() };
    lock.l_type = libc::F_WRLCK;
    lock.l_whence = libc::SEEK_SET as _;
    // SAFETY: the descriptor is open for the whole call, and F_GETLK writes only into `lock`.
    let asked = unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETLK, &mut lock) };
    asked == 0 && lock.l_type != libc::F_UNLCK
}

/// Linux keeps `flock` and `fcntl` locks apart, but lists both by inode.
#[cfg(target_os = "linux")]
fn locked(file: &File) -> bool {
    use std::os::unix::fs::MetadataExt;

    let Ok(inode) = file.metadata().map(|metadata| metadata.ino().to_string()) else {
        return false;
    };
    std::fs::read_to_string("/proc/locks").is_ok_and(|locks| {
        locks.lines().any(|line| {
            let mut fields = line.split_whitespace().skip(1);
            fields.next() == Some("FLOCK")
                && fields
                    .any(|field| field.rsplit(':').next() == Some(&inode) && field.contains(':'))
        })
    })
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn locked(_: &File) -> bool {
    false
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use std::os::fd::AsRawFd;

    use super::*;

    #[test]
    fn a_conversation_is_open_while_its_lock_is_held() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir(root.path().join("presence")).unwrap();
        let path = root.path().join("presence/one.lock");
        assert!(!open_in_terminal(root.path(), "one"));
        let holder = File::create(&path).unwrap();
        assert!(!open_in_terminal(root.path(), "one"));
        // SAFETY: the descriptor belongs to `holder`, which outlives the call.
        assert_eq!(
            unsafe { libc::flock(holder.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) },
            0
        );
        assert!(open_in_terminal(root.path(), "one"));
        assert!(!open_in_terminal(root.path(), "../presence/one"));
        drop(holder);
        assert!(!open_in_terminal(root.path(), "one"));
    }

    #[test]
    fn a_log_tells_which_conversations_a_running_program_used() {
        let root = tempfile::tempdir().unwrap();
        let logs = root.path().canonicalize().unwrap().join("log");
        std::fs::create_dir(&logs).unwrap();
        let path = logs.join("cli.log");
        std::fs::write(
            &path,
            "I found conversation listed (active=false)\nI Streaming conversation used\n",
        )
        .unwrap();
        let me = std::process::id();
        let held = || programs::files_open_in(&logs, |pid| pid == me);
        assert!(held().is_empty());
        let open = File::open(&path).unwrap();
        assert_eq!(held(), std::slice::from_ref(&path));
        drop(open);
        assert!(uses(&path, "used"));
        assert!(!uses(&path, "listed"));
        assert!(!uses(&path, "other"));
    }

    #[test]
    fn what_agyui_starts_is_not_another_program() {
        let mut child = std::process::Command::new("sleep")
            .arg("5")
            .spawn()
            .unwrap();
        assert!(started_here(child.id()));
        assert!(!started_here(std::os::unix::process::parent_id()));
        child.kill().unwrap();
        child.wait().unwrap();
    }
}
