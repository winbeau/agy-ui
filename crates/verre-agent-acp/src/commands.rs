//! Session management an agent offers only through its own command line, not over ACP. A
//! preset declares the official command, and Verre runs it exactly as the user would.

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use tokio::sync::Mutex as AsyncMutex;
use verre_agent_api::{
    process::{Process, SpawnSpec},
    AgentError, Result, WireLog,
};
use verre_proto::rpc::ErrorCode;

/// A native command that permanently deletes the sessions whose IDs follow its arguments.
#[derive(Clone, Copy)]
pub struct DeleteCommand {
    args: &'static [&'static str],
    #[cfg(windows)]
    windows_env: &'static [(&'static str, &'static str)],
}

impl DeleteCommand {
    /// `agy conversations clean --yes <id>...`. A running `agy acp` keeps the files of the
    /// conversations it opened locked on Windows, so those go only once it has stopped.
    pub const ANTIGRAVITY: Self = Self {
        args: &["conversations", "clean", "--yes"],
        #[cfg(windows)]
        windows_env: &[("AGY_CLI_DISABLE_AUTO_UPDATE", "true")],
    };

    pub(crate) async fn run(&self, spec: &SpawnSpec, ids: &[String]) -> Result<()> {
        if ids.is_empty() {
            return Ok(());
        }
        let mut spec = spec.clone();
        spec.args = self.args.iter().map(Into::into).collect();
        spec.args.extend(ids.iter().map(Into::into));
        #[cfg(windows)]
        spec.env.extend(
            self.windows_env
                .iter()
                .map(|&(key, value)| (key.into(), value.into())),
        );
        #[cfg(unix)]
        let _ = verre_agent_api::shell_environment::settled().await;
        let (process, mut stdout) = Process::spawn(spec, Arc::new(WireLog::new(0)))
            .map_err(|error| unavailable(format!("Could not start the agent: {error}")))?;
        let finished = tokio::time::timeout(Duration::from_secs(60), async {
            let mut output = String::new();
            while let Some(line) = stdout.recv().await {
                if let Ok(line) = line {
                    if output.len() < 4096 {
                        output.push_str(&line);
                        output.push('\n');
                    }
                }
            }
            (process.wait().await, output)
        })
        .await;
        let Ok((status, output)) = finished else {
            let _ = process.kill().await;
            return Err(unavailable("The agent did not finish deleting the session"));
        };
        if status.is_ok_and(|status| status.success()) {
            return Ok(());
        }
        let detail = process.exit_detail().await;
        let reason = output
            .lines()
            .chain(detail.lines())
            .map(str::trim)
            .filter(|line| line.starts_with("Warning:") || line.starts_with("Error:"))
            .collect::<Vec<_>>()
            .join(" ");
        if reason.contains("being used by another process") {
            return Err(AgentError::new(
                ErrorCode::Busy,
                "Another running copy of the agent has this session open. Close it and try again.",
            ));
        }
        Err(unavailable(if reason.is_empty() {
            "The agent could not delete the session".to_owned()
        } else {
            format!("The agent could not delete the session: {reason}")
        }))
    }
}

/// Sessions Verre opened for its own use, until they are deleted. All that is left goes when the
/// agent shuts down.
#[derive(Default)]
pub(crate) struct Unused {
    ids: Mutex<Vec<String>>,
    deleting: AsyncMutex<()>,
}

impl Unused {
    pub fn push(&self, id: String) {
        self.ids.lock().unwrap().push(id);
    }

    /// Deletes one of them now, unless that has already happened.
    pub async fn delete(&self, command: DeleteCommand, spec: &SpawnSpec, id: &str) {
        let _deleting = self.deleting.lock().await;
        let taken = {
            let mut ids = self.ids.lock().unwrap();
            let at = ids.iter().position(|unused| unused == id);
            at.map(|at| ids.swap_remove(at))
        };
        if let Some(id) = taken {
            if command.run(spec, std::slice::from_ref(&id)).await.is_err() {
                self.push(id);
            }
        }
    }

    pub async fn delete_all(&self, command: DeleteCommand, spec: &SpawnSpec) {
        let _deleting = self.deleting.lock().await;
        let ids = std::mem::take(&mut *self.ids.lock().unwrap());
        if command.run(spec, &ids).await.is_ok() {
            return;
        }
        // One session the agent does not know makes it refuse all of them.
        for id in ids {
            if command.run(spec, std::slice::from_ref(&id)).await.is_err() {
                self.push(id);
            }
        }
    }
}

/// How one agent process gets rid of the sessions it opened for Verre.
#[derive(Clone)]
pub(crate) struct DeleteCleanup {
    pub command: DeleteCommand,
    pub spec: SpawnSpec,
    pub unused: Arc<Unused>,
}

fn unavailable(message: impl Into<String>) -> AgentError {
    AgentError::new(ErrorCode::AgentUnavailable, message)
}
