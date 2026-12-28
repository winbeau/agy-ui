use std::sync::Arc;

use tokio::sync::watch;
use verre_proto::{rpc::ErrorCode, ToolCall};

use crate::AgentError;

/// How far the answer to a side question has come.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SideProgress {
    pub answer: String,
    /// The tool call under way, without what went into it and came out of it.
    pub step: Option<ToolCall>,
    /// Since when the agent has been compacting what it knows of the conversation, while it does.
    pub compacting_since: Option<i64>,
}

/// What the agent's own record says about compactions of a session, in Unix milliseconds.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Compactions {
    /// When the one under way began.
    pub running_since: Option<i64>,
    /// When the newest finished one began.
    pub newest: Option<i64>,
}

/// Looks up the compactions of a session by its native ID. Reads files, so it must not run on an
/// async thread.
pub type CompactionLookup = Arc<dyn Fn(&str) -> Compactions + Send + Sync>;

/// A question in a run of side questions that follow up on each other.
pub struct SideChat {
    pub id: String,
    /// Changes when the conversation has moved on so far that an earlier view of it no longer
    /// answers a follow-up.
    pub context: String,
    pub progress: watch::Sender<SideProgress>,
    pub stop: watch::Receiver<bool>,
    /// For agents that do not report compactions but record them.
    pub compactions: Option<CompactionLookup>,
}

impl SideChat {
    pub fn is_stopped(&self) -> bool {
        *self.stop.borrow()
    }

    /// Resolves once the user stops the question, and never otherwise.
    pub async fn stopped(&self) {
        if self
            .stop
            .clone()
            .wait_for(|stopped| *stopped)
            .await
            .is_err()
        {
            std::future::pending::<()>().await;
        }
    }

    pub fn cancelled() -> AgentError {
        AgentError::new(ErrorCode::Cancelled, "The side question was stopped")
    }
}
