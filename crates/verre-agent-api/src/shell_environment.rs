//! What the user's shell sets up. An app opened from the Dock, a launcher or at login starts
//! without it, and an agent then misses what it has in a terminal: which account to use, where
//! `node` is.

use std::{
    ffi::{OsStr, OsString},
    io::{self, Read},
    os::unix::{ffi::OsStrExt, process::CommandExt},
    path::Path,
    process::{Command, Stdio},
    sync::{mpsc, Arc, OnceLock},
    thread,
    time::{Duration, Instant},
};

use tokio::sync::watch;

type Variables = Arc<[(OsString, OsString)]>;

/// Shells that load version managers take seconds on a busy machine.
const PATIENCE: Duration = Duration::from_secs(15);
const MARK: &[u8] = b"agy-ui-environment\0";
const SCRIPT: &str =
    r"printf 'agy-ui-environment\0'; /usr/bin/env -0; printf 'agy-ui-environment\0'";
/// Describe the shell itself rather than what it sets up.
const OWN: [&str; 4] = ["_", "SHLVL", "PWD", "OLDPWD"];

type Answer = Option<std::result::Result<Variables, String>>;

static READING: OnceLock<watch::Receiver<Answer>> = OnceLock::new();

/// Asks `shell` in the background. Nothing to ask if a shell started this process: it has passed
/// everything on.
pub fn read(shell: &Path) {
    if std::env::var_os("SHLVL").is_some() {
        return;
    }
    let (answer, reading) = watch::channel(None);
    if READING.set(reading).is_err() {
        return;
    }
    let mut command = Command::new(shell);
    thread::spawn(move || {
        let variables = ask(&mut command, PATIENCE).map(Into::into);
        answer.send_replace(Some(variables.map_err(|error| error.to_string())));
    });
}

/// Returns once the shell has answered, or with the reason why agents have to do without. They
/// wait for it before they start.
pub async fn settled() -> std::result::Result<(), String> {
    let Some(mut reading) = READING.get().cloned() else {
        return Ok(());
    };
    let answer = reading.wait_for(Option::is_some).await;
    match answer.as_deref() {
        Ok(Some(Err(error))) => Err(error.clone()),
        Ok(_) => Ok(()),
        Err(_) => Err("it ended without an answer".into()),
    }
}

pub(crate) fn known() -> Option<Variables> {
    READING.get()?.borrow().clone()?.ok()
}

fn ask(shell: &mut Command, patience: Duration) -> io::Result<Vec<(OsString, OsString)>> {
    let mut child = shell
        .args(["-i", "-l", "-c", SCRIPT])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()?;
    let mut stdout = child.stdout.take().unwrap();
    let (chunks, output) = mpsc::channel();
    thread::spawn(move || {
        let mut buffer = [0; 8192];
        while let Ok(count @ 1..) = stdout.read(&mut buffer) {
            if chunks.send(buffer[..count].to_vec()).is_err() {
                return;
            }
        }
    });
    let until = Instant::now() + patience;
    let mut text = Vec::new();
    let answer = loop {
        // Not until the end of the output: something the shell started may keep it open.
        if let Some(variables) = parse(&text) {
            break Ok(variables);
        }
        match output.recv_timeout(until.saturating_duration_since(Instant::now())) {
            Ok(chunk) => text.extend(chunk),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                break Err(io::Error::new(io::ErrorKind::TimedOut, "it took too long"))
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                break Err(io::Error::other("it ended without an answer"))
            }
        }
    };
    if answer.is_err() {
        // The group is the shell's own, and the shell has not been waited for.
        unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
    }
    // It may take its time to leave, and nobody has to wait for that.
    thread::spawn(move || child.wait());
    answer
}

/// The variables between the two marks, once both are there. Startup files may print before them.
fn parse(text: &[u8]) -> Option<Vec<(OsString, OsString)>> {
    let mut marks = text
        .windows(MARK.len())
        .enumerate()
        .filter(|(_, window)| *window == MARK)
        .map(|(at, _)| at);
    let (start, end) = (marks.next()? + MARK.len(), marks.next()?);
    let variables = text[start..end]
        .split(|byte| *byte == 0)
        .filter_map(|line| {
            let equals = line.iter().position(|byte| *byte == b'=')?;
            let (key, value) = (&line[..equals], &line[equals + 1..]);
            let own = OWN.iter().any(|own| own.as_bytes() == key);
            (!key.is_empty() && !own).then(|| {
                (
                    OsStr::from_bytes(key).into(),
                    OsStr::from_bytes(value).into(),
                )
            })
        });
    Some(variables.collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shell(startup: &str) -> (tempfile::TempDir, Command) {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(home.path().join(".profile"), startup).unwrap();
        let mut command = Command::new("/bin/sh");
        command.env("HOME", home.path()).env_remove("ENV");
        (home, command)
    }

    fn value<'a>(variables: &'a [(OsString, OsString)], key: &str) -> Option<&'a OsStr> {
        let found = variables.iter().find(|(name, _)| name == key);
        found.map(|(_, value)| value.as_os_str())
    }

    #[test]
    fn takes_what_startup_files_set_and_not_what_they_print() {
        let (_home, mut command) = shell(
            "echo 'NOISE=1 welcome'\nexport ACCOUNT=cli\nexport LINES_OF='one\ntwo=2'\nsleep 30 &\n",
        );
        let started = Instant::now();
        let variables = ask(&mut command, Duration::from_secs(10)).unwrap();
        assert!(started.elapsed() < Duration::from_secs(8));
        assert_eq!(value(&variables, "ACCOUNT"), Some(OsStr::new("cli")));
        assert_eq!(
            value(&variables, "LINES_OF"),
            Some(OsStr::new("one\ntwo=2"))
        );
        assert!(value(&variables, "PATH").is_some());
        for absent in ["NOISE", "SHLVL", "PWD", "_"] {
            assert_eq!(value(&variables, absent), None);
        }
    }

    #[test]
    fn gives_up_on_a_shell_that_hangs_or_leaves() {
        let (_home, mut command) = shell("sleep 30\n");
        let error = ask(&mut command, Duration::from_millis(300)).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::TimedOut);
        let (_home, mut command) = shell("exit 0\n");
        assert!(ask(&mut command, Duration::from_secs(10)).is_err());
        assert!(ask(&mut Command::new("/missing/shell"), PATIENCE).is_err());
    }
}
