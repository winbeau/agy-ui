//! Shells on pseudo terminals for the windows on this computer. Paired devices never reach them:
//! `server::rpc` refuses their calls and `server` never subscribes them to these events. What is
//! typed and printed is not logged or kept.

use std::{
    collections::HashMap,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use tokio::{
    sync::{broadcast, mpsc, oneshot, watch, OwnedSemaphorePermit, Semaphore},
    time::Instant,
};
use verre_agent_api::{process::ProcessGuard, AgentError, Result};
use verre_proto::rpc::{
    ErrorCode, ServerEvent, TerminalInfo, TerminalOpenParams, TerminalResizeParams,
    TerminalWriteParams,
};

use crate::{bad_request, files, home::secret, internal, not_found, Core};

const MAX_TERMINALS: usize = 8;
const BATCH_INTERVAL: Duration = Duration::from_millis(8);
const BATCH_BYTES: usize = 32 * 1024;
const EVENT_BUFFER: usize = 256;
/// Events a window may still have to receive before its terminals wait for it.
const MAX_UNSENT: usize = 64;
const MAX_UNREAD_INPUT: usize = 4 * 1024 * 1024;
/// Time a shell gets to save its history before it is killed.
const HANG_UP_GRACE: Duration = Duration::from_millis(300);
/// Time the last output gets to arrive after the shell ended.
const DRAIN: Duration = Duration::from_millis(500);
const SHUTDOWN: Duration = Duration::from_secs(2);

type Events = broadcast::Sender<Arc<ServerEvent>>;

pub(crate) struct Terminals {
    open: Mutex<HashMap<String, Arc<Terminal>>>,
    slots: Arc<Semaphore>,
    /// Apart from the core's other events, so a flood here never costs a window those.
    events: Events,
}

impl Default for Terminals {
    fn default() -> Self {
        Self {
            open: Mutex::default(),
            slots: Arc::new(Semaphore::new(MAX_TERMINALS)),
            events: broadcast::channel(EVENT_BUFFER).0,
        }
    }
}

struct Terminal {
    master: Mutex<Box<dyn MasterPty + Send>>,
    input: mpsc::UnboundedSender<Vec<u8>>,
    unread: Arc<AtomicUsize>,
    /// The connection that last used it.
    client: Mutex<u64>,
    opened_at: Instant,
    closing: watch::Sender<bool>,
    ended: watch::Receiver<bool>,
}

impl Terminal {
    async fn close(&self) {
        self.closing.send_replace(true);
        let _ = self.ended.clone().wait_for(|ended| *ended).await;
    }
}

/// For an app that no shell started: agents get what they have in a terminal. Call it before
/// `Core::new`, and it does not hold anything else up.
pub fn read_shell_environment() {
    #[cfg(unix)]
    verre_agent_api::shell_environment::read(&Shell::of_user().program);
}

impl Core {
    /// Notes in the log when `read_shell_environment` came to nothing.
    pub async fn check_shell_environment(&self) {
        #[cfg(unix)]
        if let Err(error) = verre_agent_api::shell_environment::settled().await {
            self.home.log(&format!(
                "Agents start without the shell's environment: {error}"
            ));
        }
    }
}

struct Shell {
    program: PathBuf,
    args: Vec<&'static str>,
}

impl Shell {
    fn of_user() -> Self {
        #[cfg(unix)]
        {
            let default = if cfg!(target_os = "macos") {
                "/bin/zsh"
            } else {
                "/bin/bash"
            };
            let program = std::env::var_os("SHELL")
                .map(PathBuf::from)
                .into_iter()
                .chain([default.into()])
                .find(|path| path.is_absolute() && runs(path))
                .unwrap_or_else(|| "/bin/sh".into());
            // Terminals on macOS start login shells; that is where Homebrew and others set PATH.
            let args = if cfg!(target_os = "macos") {
                vec!["-l"]
            } else {
                Vec::new()
            };
            Self { program, args }
        }
        #[cfg(windows)]
        {
            let system = std::env::var_os("SystemRoot").map(PathBuf::from);
            let program = system
                .map(|root| root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
                .filter(|path| path.is_file())
                .or_else(|| std::env::var_os("ComSpec").map(PathBuf::from))
                .unwrap_or_else(|| "cmd.exe".into());
            Self {
                program,
                args: Vec::new(),
            }
        }
    }

    fn name(&self) -> String {
        self.program
            .file_stem()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    /// Blocks; call it off the runtime's threads.
    fn start(&self, cwd: &Path, size: PtySize) -> Result<Started> {
        let mut command = CommandBuilder::new(&self.program);
        command.args(&self.args);
        command.cwd(cwd);
        #[cfg(target_os = "linux")]
        for (key, value) in {
            let mut changes = std::process::Command::new(&self.program);
            verre_agent_api::process::remove_appimage_environment(&mut changes);
            changes
                .get_envs()
                .map(|(key, value)| (key.to_owned(), value.map(ToOwned::to_owned)))
                .collect::<Vec<_>>()
        } {
            match value {
                Some(value) => command.env(key, value),
                None => command.env_remove(key),
            }
        }
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        // An app started from the Finder has no locale, and shells then garble what is not ASCII.
        if cfg!(target_os = "macos")
            && ["LC_ALL", "LC_CTYPE", "LANG"]
                .iter()
                .all(|key| std::env::var_os(key).is_none())
        {
            command.env("LANG", "en_US.UTF-8");
        }

        let pair = native_pty_system().openpty(size).map_err(failed)?;
        let reader = pair.master.try_clone_reader().map_err(failed)?;
        let writer = pair.master.take_writer().map_err(failed)?;
        let mut child = pair.slave.spawn_command(command).map_err(failed)?;
        drop(pair.slave);
        let guard = child
            .process_id()
            .ok_or_else(|| internal("The shell ended at once"))
            .and_then(|pid| ProcessGuard::adopt(pid).map_err(failed));
        let guard = match guard {
            Ok(guard) => guard,
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error);
            }
        };

        let (chunks, output) = mpsc::channel(32);
        spawn("terminal-output", move || read(reader, &chunks))?;
        let (input, typed) = mpsc::unbounded_channel();
        let unread = Arc::new(AtomicUsize::new(0));
        let counted = unread.clone();
        spawn("terminal-input", move || write(writer, typed, &counted))?;
        let (exit, exited) = oneshot::channel();
        spawn("terminal-wait", move || {
            let code = child
                .wait()
                .ok()
                .filter(|status| status.signal().is_none())
                .and_then(|status| i32::try_from(status.exit_code()).ok());
            let _ = exit.send(code);
        })?;
        Ok(Started {
            master: pair.master,
            input,
            unread,
            output,
            exited,
            guard,
        })
    }
}

fn failed(error: impl std::fmt::Display) -> AgentError {
    internal(format!("Could not start a terminal: {error}"))
}

#[cfg(unix)]
fn runs(program: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    program
        .metadata()
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

struct Started {
    master: Box<dyn MasterPty + Send>,
    input: mpsc::UnboundedSender<Vec<u8>>,
    unread: Arc<AtomicUsize>,
    output: mpsc::Receiver<Vec<u8>>,
    exited: oneshot::Receiver<Option<i32>>,
    guard: ProcessGuard,
}

fn spawn(name: &str, run: impl FnOnce() + Send + 'static) -> Result<()> {
    thread::Builder::new()
        .name(name.into())
        .spawn(run)
        .map(drop)
        .map_err(internal)
}

fn read(mut terminal: impl Read, chunks: &mpsc::Sender<Vec<u8>>) {
    let mut buffer = vec![0; BATCH_BYTES];
    loop {
        match terminal.read(&mut buffer) {
            Ok(0) => return,
            Ok(count) => {
                // Waits while the window catches up, which in turn makes the program wait.
                if chunks.blocking_send(buffer[..count].to_vec()).is_err() {
                    return;
                }
            }
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(_) => return,
        }
    }
}

fn write(
    mut terminal: impl Write,
    mut typed: mpsc::UnboundedReceiver<Vec<u8>>,
    unread: &AtomicUsize,
) {
    while let Some(data) = typed.blocking_recv() {
        let written = terminal.write_all(&data).and_then(|()| terminal.flush());
        unread.fetch_sub(data.len(), Ordering::AcqRel);
        if written.is_err() {
            return;
        }
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.clamp(1, 1000),
        rows: rows.clamp(1, 1000),
        pixel_width: 0,
        pixel_height: 0,
    }
}

impl Terminals {
    /// Output and exits of every terminal. Only for clients on this computer.
    pub(crate) fn subscribe(&self) -> broadcast::Receiver<Arc<ServerEvent>> {
        self.events.subscribe()
    }

    pub(crate) async fn open(
        self: &Arc<Self>,
        params: TerminalOpenParams,
        client: u64,
        connected: impl Fn(u64) -> bool,
    ) -> Result<TerminalInfo> {
        self.start(Shell::of_user(), params, client, connected)
            .await
    }

    async fn start(
        self: &Arc<Self>,
        shell: Shell,
        params: TerminalOpenParams,
        client: u64,
        connected: impl Fn(u64) -> bool,
    ) -> Result<TerminalInfo> {
        let cwd = files::directory(Path::new(&params.cwd))?;
        let slot = self.slot(connected).await?;
        let size = size(params.cols, params.rows);
        let terminals = self.clone();
        // Runs to its end even if the window goes away, so that no shell is left unaccounted for.
        tokio::spawn(async move {
            let name = shell.name();
            let started = tokio::task::spawn_blocking(move || shell.start(&cwd, size))
                .await
                .map_err(internal)??;
            let id = terminals.keep(started, slot, client)?;
            Ok(TerminalInfo { id, shell: name })
        })
        .await
        .map_err(internal)?
    }

    /// A free place. When all are taken, one whose window has gone gives its place up.
    async fn slot(&self, connected: impl Fn(u64) -> bool) -> Result<OwnedSemaphorePermit> {
        if let Ok(slot) = self.slots.clone().try_acquire_owned() {
            return Ok(slot);
        }
        let left_behind = self
            .open
            .lock()
            .unwrap()
            .values()
            .filter(|terminal| !connected(*terminal.client.lock().unwrap()))
            .min_by_key(|terminal| terminal.opened_at)
            .cloned();
        if let Some(terminal) = left_behind {
            terminal.close().await;
        }
        self.slots.clone().try_acquire_owned().map_err(|_| {
            AgentError::new(
                ErrorCode::Busy,
                format!("{MAX_TERMINALS} terminals are open. Close one first."),
            )
        })
    }

    fn keep(
        self: &Arc<Self>,
        started: Started,
        slot: OwnedSemaphorePermit,
        client: u64,
    ) -> Result<String> {
        let id = secret(8)?;
        let (closing, close) = watch::channel(false);
        let (end, ended) = watch::channel(false);
        self.open.lock().unwrap().insert(
            id.clone(),
            Arc::new(Terminal {
                master: Mutex::new(started.master),
                input: started.input,
                unread: started.unread,
                client: Mutex::new(client),
                opened_at: Instant::now(),
                closing,
                ended,
            }),
        );
        let output = Output {
            id: id.clone(),
            chunks: started.output,
            batch: Vec::new(),
            sent_at: Instant::now(),
        };
        let (terminals, own) = (self.clone(), id.clone());
        tokio::spawn(async move {
            let code = follow(
                output,
                started.exited,
                close,
                started.guard,
                &terminals.events,
            )
            .await;
            terminals.open.lock().unwrap().remove(&own);
            // Before the news, or a window that opens the next one at once may find no place.
            drop(slot);
            let _ = terminals
                .events
                .send(Arc::new(ServerEvent::TerminalExit { id: own, code }));
            end.send_replace(true);
        });
        Ok(id)
    }

    fn get(&self, id: &str, client: u64) -> Result<Arc<Terminal>> {
        let terminal = self
            .open
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| not_found("The terminal has ended"))?;
        *terminal.client.lock().unwrap() = client;
        Ok(terminal)
    }

    /// Queues input without waiting for the program to read it.
    pub(crate) fn write(&self, params: TerminalWriteParams, client: u64) -> Result<()> {
        let terminal = self.get(&params.id, client)?;
        let data = params.data.into_bytes();
        let size = data.len();
        if size > MAX_UNREAD_INPUT {
            return Err(bad_request("That is too much input for a terminal at once"));
        }
        if terminal.unread.fetch_add(size, Ordering::AcqRel) + size > MAX_UNREAD_INPUT {
            terminal.unread.fetch_sub(size, Ordering::AcqRel);
            return Err(AgentError::new(
                ErrorCode::Busy,
                "The program in the terminal is not reading its input",
            ));
        }
        terminal
            .input
            .send(data)
            .map_err(|_| not_found("The terminal has ended"))
    }

    pub(crate) fn resize(&self, params: TerminalResizeParams, client: u64) -> Result<()> {
        let terminal = self.get(&params.id, client)?;
        let master = terminal.master.lock().unwrap();
        master
            .resize(size(params.cols, params.rows))
            .map_err(internal)
    }

    /// Ends a terminal and everything it runs.
    pub(crate) async fn close(&self, id: &str, client: u64) -> Result<()> {
        self.get(id, client)?.close().await;
        Ok(())
    }

    pub(crate) async fn close_all(&self) {
        let terminals: Vec<_> = self.open.lock().unwrap().values().cloned().collect();
        let closing = terminals.iter().map(|terminal| terminal.close());
        let _ = tokio::time::timeout(SHUTDOWN, futures_util::future::join_all(closing)).await;
    }
}

impl Core {
    pub(crate) async fn open_terminal(
        &self,
        params: TerminalOpenParams,
        client: u64,
    ) -> Result<TerminalInfo> {
        let stopping = || AgentError::new(ErrorCode::Busy, "AgyUI is shutting down");
        if self.is_shutting_down() {
            return Err(stopping());
        }
        let terminal = self
            .terminals
            .open(params, client, |id| self.presence.connected(id))
            .await?;
        if self.is_shutting_down() {
            let _ = self.terminals.close(&terminal.id, client).await;
            return Err(stopping());
        }
        Ok(terminal)
    }
}

/// Passes on what the shell prints until it ends or is closed. Whatever it left running dies with
/// `guard`.
async fn follow(
    mut output: Output,
    mut exited: oneshot::Receiver<Option<i32>>,
    mut close: watch::Receiver<bool>,
    guard: ProcessGuard,
    events: &Events,
) -> Option<i32> {
    let code = tokio::select! {
        _ = close.wait_for(|close| *close) => None,
        code = &mut exited => Some(code.ok().flatten()),
        _ = output.forward(events) => unreachable!("forwarding never ends by itself"),
    };
    let Some(code) = code else {
        guard.hang_up();
        let exited = tokio::time::timeout(HANG_UP_GRACE, exited);
        return tokio::select! {
            code = exited => code.ok().and_then(|code| code.ok().flatten()),
            _ = output.discard() => None,
        };
    };
    drop(guard);
    let _ = tokio::time::timeout(DRAIN, output.finish(events)).await;
    code
}

struct Output {
    id: String,
    chunks: mpsc::Receiver<Vec<u8>>,
    /// Read but not sent yet. Kept here so that nothing is lost when a send is cut short.
    batch: Vec<u8>,
    sent_at: Instant,
}

impl Output {
    async fn forward(&mut self, events: &Events) {
        self.finish(events).await;
        std::future::pending().await
    }

    /// Sends output in batches, one per interval at most, until there is no more.
    async fn finish(&mut self, events: &Events) {
        loop {
            if self.batch.is_empty() {
                match self.chunks.recv().await {
                    Some(chunk) => self.batch = chunk,
                    None => return,
                }
            }
            // After a pause this is in the past, so an echoed key goes out at once.
            let due = self.sent_at + BATCH_INTERVAL;
            while self.batch.len() < BATCH_BYTES {
                match tokio::time::timeout_at(due, self.chunks.recv()).await {
                    Ok(Some(chunk)) => self.batch.extend(chunk),
                    Ok(None) | Err(_) => break,
                }
            }
            tokio::time::sleep_until(due).await;
            while events.len() >= MAX_UNSENT {
                tokio::time::sleep(BATCH_INTERVAL).await;
            }
            let _ = events.send(Arc::new(ServerEvent::TerminalOutput {
                id: self.id.clone(),
                data: STANDARD.encode(&self.batch),
            }));
            self.batch.clear();
            self.sent_at = Instant::now();
        }
    }

    async fn discard(&mut self) {
        while self.chunks.recv().await.is_some() {}
        std::future::pending().await
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn sh() -> Shell {
        Shell {
            program: "/bin/sh".into(),
            args: Vec::new(),
        }
    }

    struct Window {
        terminals: Arc<Terminals>,
        events: broadcast::Receiver<Arc<ServerEvent>>,
        folder: tempfile::TempDir,
    }

    impl Window {
        fn new() -> Self {
            let terminals = Arc::new(Terminals::default());
            Self {
                events: terminals.subscribe(),
                terminals,
                folder: tempfile::tempdir().unwrap(),
            }
        }

        async fn open(&self, client: u64, connected: &[u64]) -> Result<String> {
            let params = TerminalOpenParams {
                cwd: self.folder.path().to_string_lossy().into_owned(),
                cols: 80,
                rows: 24,
            };
            self.terminals
                .start(sh(), params, client, |id| connected.contains(&id))
                .await
                .map(|info| {
                    assert_eq!(info.shell, "sh");
                    info.id
                })
        }

        fn run(&self, id: &str, line: &str) {
            let params = TerminalWriteParams {
                id: id.into(),
                data: format!("{line}\n"),
            };
            self.terminals.write(params, 1).unwrap();
        }

        /// Output of `id` up to its end or to the text `until` returns something for.
        async fn read<T>(&mut self, id: &str, until: impl Fn(&str) -> Option<T>) -> T {
            let mut output = Vec::new();
            tokio::time::timeout(Duration::from_secs(20), async {
                loop {
                    match &*self.events.recv().await.unwrap() {
                        ServerEvent::TerminalOutput { id: own, data } if own == id => {
                            output.extend(STANDARD.decode(data).unwrap());
                            if let Some(found) = until(&String::from_utf8_lossy(&output)) {
                                return found;
                            }
                        }
                        ServerEvent::TerminalExit { id: own, .. } if own == id => {
                            panic!("ended early: {}", String::from_utf8_lossy(&output))
                        }
                        _ => {}
                    }
                }
            })
            .await
            .expect("the terminal did not print what was expected")
        }

        async fn exit(&mut self, id: &str) -> Option<i32> {
            tokio::time::timeout(Duration::from_secs(20), async {
                loop {
                    if let ServerEvent::TerminalExit { id: own, code } =
                        &*self.events.recv().await.unwrap()
                    {
                        if own == id {
                            return *code;
                        }
                    }
                }
            })
            .await
            .expect("the terminal did not end")
        }

        /// Starts a job that ignores the hangup and returns its process ID.
        async fn stubborn_job(&mut self, id: &str) -> libc::pid_t {
            self.run(id, "nohup sleep 300 >/dev/null 2>&1 & echo job=$!=");
            self.read(id, |text| {
                text.split("job=")
                    .skip(1)
                    .find_map(|rest| rest.split_once('=')?.0.parse().ok())
            })
            .await
        }
    }

    async fn assert_gone(pid: libc::pid_t) {
        for _ in 0..300 {
            if unsafe { libc::kill(pid, 0) } == -1 {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("process {pid} survived its terminal");
    }

    #[test]
    fn the_shell_is_a_program_that_runs() {
        assert!(runs(Path::new("/bin/sh")));
        assert!(!runs(Path::new("/bin")));
        assert!(!runs(Path::new("/etc/passwd")));
        let shell = Shell::of_user();
        assert!(runs(&shell.program));
        if let Some(own) = std::env::var_os("SHELL").map(PathBuf::from) {
            if own.is_absolute() && runs(&own) {
                assert_eq!(shell.program, own);
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn runs_a_shell_in_the_folder_until_it_exits() {
        let mut window = Window::new();
        let id = window.open(1, &[1]).await.unwrap();
        window.run(&id, "echo \"in=$(basename \"$PWD\") term=$TERM.\"");
        let folder = window.folder.path().file_name().unwrap();
        let expected = format!("in={} term=xterm-256color.", folder.to_string_lossy());
        window
            .read(&id, |text| text.contains(&expected).then_some(()))
            .await;

        let resized = TerminalResizeParams {
            id: id.clone(),
            cols: 101,
            rows: 33,
        };
        window.terminals.resize(resized, 1).unwrap();
        window.run(&id, "stty size");
        window
            .read(&id, |text| text.contains("33 101").then_some(()))
            .await;

        let job = window.stubborn_job(&id).await;
        window.run(&id, "exit 3");
        assert_eq!(window.exit(&id).await, Some(3));
        assert_gone(job).await;
        let late = TerminalWriteParams {
            id: id.clone(),
            data: "x".into(),
        };
        assert_eq!(
            window.terminals.write(late, 1).unwrap_err().code,
            ErrorCode::NotFound
        );
        let closed = window.terminals.close(&id, 1).await;
        assert_eq!(closed.unwrap_err().code, ErrorCode::NotFound);
        assert_eq!(window.terminals.slots.available_permits(), MAX_TERMINALS);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn closing_kills_everything_the_shell_started() {
        let mut window = Window::new();
        let first = window.open(1, &[1]).await.unwrap();
        let second = window.open(1, &[1]).await.unwrap();
        let jobs = [
            window.stubborn_job(&first).await,
            window.stubborn_job(&second).await,
        ];
        window.terminals.close(&first, 1).await.unwrap();
        assert_gone(jobs[0]).await;
        assert_eq!(unsafe { libc::kill(jobs[1], 0) }, 0);
        window.terminals.close_all().await;
        assert_gone(jobs[1]).await;
        assert!(window.terminals.open.lock().unwrap().is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_flood_waits_for_the_window_and_stays_usable() {
        let mut window = Window::new();
        let id = window.open(1, &[1]).await.unwrap();
        window.run(&id, "yes flood");
        tokio::time::sleep(Duration::from_millis(1200)).await;
        assert!(window.terminals.events.len() <= MAX_UNSENT + 1);
        let interrupt = TerminalWriteParams {
            id: id.clone(),
            data: "\u{3}".into(),
        };
        window.terminals.write(interrupt, 1).unwrap();
        window.run(&id, "echo still-$((40 + 2))");
        window
            .read(&id, |text| text.contains("still-42").then_some(()))
            .await;
        // Nobody reads any more, and closing still works.
        window.run(&id, "yes flood");
        tokio::time::sleep(Duration::from_millis(1200)).await;
        tokio::time::timeout(Duration::from_secs(3), window.terminals.close(&id, 1))
            .await
            .unwrap()
            .unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn terminals_are_limited_and_abandoned_ones_make_room() {
        let window = Window::new();
        let mut ids = Vec::new();
        for _ in 0..MAX_TERMINALS {
            ids.push(window.open(1, &[1]).await.unwrap());
        }
        assert_eq!(
            window.open(1, &[1]).await.unwrap_err().code,
            ErrorCode::Busy
        );
        // The window reloaded: its old connection is gone and only one terminal was taken along.
        let kept = TerminalResizeParams {
            id: ids[0].clone(),
            cols: 80,
            rows: 24,
        };
        window.terminals.resize(kept, 2).unwrap();
        window.open(2, &[2]).await.unwrap();
        {
            let open = window.terminals.open.lock().unwrap();
            assert_eq!(open.len(), MAX_TERMINALS);
            assert!(open.contains_key(&ids[0]) && !open.contains_key(&ids[1]));
        }
        window.terminals.close_all().await;

        let missing = TerminalOpenParams {
            cwd: window.folder.path().join("missing").display().to_string(),
            cols: 80,
            rows: 24,
        };
        let error = window
            .terminals
            .start(sh(), missing, 1, |_| true)
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::BadRequest);
    }
}
