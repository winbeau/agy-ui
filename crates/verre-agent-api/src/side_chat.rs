use tokio::sync::watch;
use verre_proto::{rpc::ErrorCode, ToolCall};

use crate::AgentError;

/// How far the answer to a side question has come.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SideProgress {
    pub answer: String,
    /// The tool call under way, without what went into it and came out of it.
    pub step: Option<ToolCall>,
}

/// A question in a run of side questions that follow up on each other.
pub struct SideChat {
    pub id: String,
    /// Changes when the conversation has moved on so far that an earlier view of it no longer
    /// answers a follow-up.
    pub context: String,
    pub progress: watch::Sender<SideProgress>,
    pub stop: watch::Receiver<bool>,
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
