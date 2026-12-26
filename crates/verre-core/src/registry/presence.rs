//! Whether an interactive `agy` has a conversation open. It holds an exclusive `flock` on
//! `presence/<conversation>.lock` for as long as it does. Asking neither takes that lock nor
//! writes anything.

use std::{fs::File, path::Path};

pub(super) fn open_in_terminal(cli_root: &Path, conversation: &str) -> bool {
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
    if conversation.is_empty() || !conversation.chars().all(plain) {
        return false;
    }
    let path = cli_root
        .join("presence")
        .join(format!("{conversation}.lock"));
    File::open(path).is_ok_and(|file| locked(&file))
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
}
