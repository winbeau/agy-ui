//! Side questions. Each is answered on a native branch of the conversation, so it sees the whole
//! context without entering the main thread. The branch of a side chat stays open for a while: the
//! agent has read the conversation there already, and a follow-up does not make it read it again.

use std::{sync::Arc, time::Duration};

use serde_json::json;
use tokio::{sync::mpsc, time::Instant};
use verre_agent_api::{
    AgentError, CompactionLookup, Compactions, Result, SessionEvent, SideChat, SideProgress,
    SIDE_QUESTION_MARK,
};
use verre_proto::{rpc::ErrorCode, ItemKind, RequestResolution, SideAnswer, ToolCall, ToolStatus};

use super::AcpSession;
use crate::{
    mapping::string,
    wire::{agent_error, Connection},
};

/// How long a branch may answer follow-ups. It shows the conversation as it was when it was made.
const BRANCH_LIFE: Duration = Duration::from_secs(10 * 60);
/// How long the agent may go without a word of its answer, whatever else it does.
const WORDLESS_LIMIT: Duration = Duration::from_secs(5 * 60);
/// How often to look whether the branch compacts its context. The agent needs a few seconds for its
/// next step after a compaction, and must not get to take it.
const LOOK_INTERVAL: Duration = Duration::from_secs(1);
/// How long the agent may take to stop.
const STOP_LIMIT: Duration = Duration::from_secs(20);

pub(super) struct Branch {
    session: Arc<AcpSession>,
    events: mpsc::UnboundedReceiver<SessionEvent>,
    made: Instant,
    context: String,
}

impl AcpSession {
    pub(super) async fn answer_aside(
        &self,
        chat: Option<&SideChat>,
        question: &str,
        earlier: &[SideAnswer],
    ) -> Result<String> {
        self.state.lock().unwrap().ensure_open()?;
        if !self.can_fork {
            return Err(AgentError::new(
                ErrorCode::BadRequest,
                "This ACP agent does not support session forking for side questions (/btw)",
            ));
        }
        let kept = chat.and_then(|chat| {
            let branch = self.branches.lock().unwrap().remove(&chat.id)?;
            let follows = branch.context == chat.context && branch.is_fresh();
            if follows {
                return Some(branch);
            }
            tokio::spawn(self.branch_cleaner().discard(branch));
            None
        });
        let (mut branch, prompt) = match kept {
            Some(branch) => (branch, follow_up_prompt(question)),
            None => (
                self.open_branch(chat).await?,
                side_question_prompt(question, earlier),
            ),
        };
        let mut answer = branch.ask(&prompt, chat).await;
        if matches!(answer, Ok(None)) {
            // The question is the newest message again, and there is plenty of room now.
            let prompt = side_question_prompt(question, earlier);
            answer = branch.ask(&prompt, chat).await;
        }
        let answer = answer.and_then(|answer| {
            answer.ok_or_else(|| {
                AgentError::new(
                    ErrorCode::Internal,
                    "The agent lost the side question while it compacted the context",
                )
            })
        });
        let unwanted = match chat.filter(|_| answer.is_ok()) {
            Some(chat) => self.keep_branch(chat, branch),
            None => Some(branch),
        };
        if let Some(branch) = unwanted {
            tokio::spawn(self.branch_cleaner().discard(branch));
        }
        answer
    }

    async fn open_branch(&self, chat: Option<&SideChat>) -> Result<Branch> {
        let _lifecycle = self.connection.lifecycle.lock().await;
        let _capture = self.connection.capture_new();
        let opening = self.own.open();
        let made = Instant::now();
        let result = self
            .connection
            .call_with_timeout(
                "session/fork",
                json!({ "sessionId": self.id, "cwd": self.cwd, "mcpServers": [] }),
                Duration::from_secs(60),
            )
            .await
            .map_err(agent_error)?;
        let id = string(&result, "sessionId").ok_or_else(|| {
            AgentError::new(ErrorCode::Internal, "ACP session/fork omitted sessionId")
        })?;
        opening.done(&id);
        // Deleted when the agent shuts down, if nothing does it earlier.
        if let Some(cleanup) = &self.delete_cleanup {
            cleanup.unused.push(id.clone());
        }
        let (sink, events) = mpsc::unbounded_channel();
        let capabilities = crate::Capabilities {
            image: self.image,
            close: self.can_close,
            delete: self.can_delete,
            own: Arc::clone(&self.own),
            ..crate::Capabilities::default()
        };
        let session = AcpSession::new(
            Arc::clone(&self.connection),
            id.clone(),
            self.cwd.clone(),
            &capabilities,
            Some(sink),
            false,
        );
        session.initialize(&result);
        let branch = Branch {
            session,
            events,
            made,
            context: chat.map(|chat| chat.context.clone()).unwrap_or_default(),
        };
        if let Err(error) = self.connection.register(&id, &branch.session) {
            tokio::spawn(self.branch_cleaner().discard(branch));
            return Err(error);
        }
        if let (Some(chat), Some(parent)) = (chat, self.connection.session(&self.id)) {
            let parent = Arc::downgrade(&parent);
            let chat = chat.id.clone();
            tokio::spawn(async move {
                tokio::time::sleep(BRANCH_LIFE).await;
                let Some(parent) = parent.upgrade() else {
                    return;
                };
                let expired = {
                    let mut branches = parent.branches.lock().unwrap();
                    let ours = branches
                        .get(&chat)
                        .is_some_and(|branch| branch.session.id == id);
                    ours.then(|| branches.remove(&chat)).flatten()
                };
                if let Some(branch) = expired {
                    parent.branch_cleaner().discard(branch).await;
                }
            });
        }
        Ok(branch)
    }

    /// Keeps the branch for a follow-up. Returns one that is not wanted any more.
    fn keep_branch(&self, chat: &SideChat, branch: Branch) -> Option<Branch> {
        let mut branches = self.branches.lock().unwrap();
        if chat.is_stopped() || !branch.is_fresh() || self.state.lock().unwrap().detaches() {
            return Some(branch);
        }
        branches.insert(chat.id.clone(), branch)
    }

    pub(super) fn take_branches(&self) -> Vec<Branch> {
        self.branches
            .lock()
            .unwrap()
            .drain()
            .map(|(_, branch)| branch)
            .collect()
    }

    pub(super) fn branch_cleaner(&self) -> BranchCleaner {
        BranchCleaner {
            connection: Arc::clone(&self.connection),
            can_close: self.can_close,
            can_delete: self.can_delete,
            cleanup: self.delete_cleanup.clone(),
        }
    }
}

impl super::State {
    fn detaches(&self) -> bool {
        self.closed || self.detaching
    }
}

/// Closes a branch and deletes what the agent stored for it, so it never clutters the history.
pub(super) struct BranchCleaner {
    connection: Arc<Connection>,
    can_close: bool,
    can_delete: bool,
    cleanup: Option<crate::DeleteCleanup>,
}

impl BranchCleaner {
    pub(super) async fn discard(self, branch: Branch) {
        let id = branch.session.id.clone();
        let params = json!({ "sessionId": id });
        if self.can_close {
            let _ = self.connection.call("session/close", params.clone()).await;
        }
        self.connection.unregister(&id);
        branch.session.closed(None);
        if let Some(cleanup) = self.cleanup {
            tokio::spawn(async move {
                cleanup
                    .unused
                    .delete(cleanup.command, &cleanup.spec, &id)
                    .await;
            });
        } else if self.can_delete {
            let _ = self.connection.call("session/delete", params).await;
        }
    }
}

impl Branch {
    fn is_fresh(&self) -> bool {
        self.made.elapsed() < BRANCH_LIFE
    }

    /// The answer, or nothing when the agent compacted the context first. It takes the question for
    /// a part of the work it sums up then, forgets that it may only read, and goes on with the work
    /// of the main conversation instead of answering. So it is stopped before it does.
    async fn ask(&mut self, prompt: &str, chat: Option<&SideChat>) -> Result<Option<String>> {
        while self.events.try_recv().is_ok() {}
        let session = Arc::clone(&self.session);
        let compactions = chat.and_then(|chat| chat.compactions.clone());
        let asked_at = unix_ms();
        let mut answer = Answer::default();
        let mut worded_at = Instant::now();
        let mut look_at = worded_at + LOOK_INTERVAL;
        let report = |answer: &Answer| {
            if let Some(chat) = chat {
                chat.progress.send_replace(SideProgress {
                    answer: answer.text(),
                    step: answer.step.clone(),
                    compacting_since: answer.compacting_since,
                });
            }
        };
        let stopped = async {
            match chat {
                Some(chat) => chat.stopped().await,
                None => std::future::pending().await,
            }
        };
        let reply = session.connection.call_with_timeout(
            "session/prompt",
            json!({
                "sessionId": session.id,
                "prompt": [{ "type": "text", "text": prompt }],
            }),
            Duration::MAX,
        );
        tokio::pin!(stopped, reply);
        report(&answer);
        let interrupted = loop {
            tokio::select! {
                biased;
                Some(event) = self.events.recv() => {
                    let words = answer.length();
                    if answer.take(event, &session) {
                        report(&answer);
                    }
                    if answer.length() != words {
                        worded_at = Instant::now();
                    }
                }
                reply = &mut reply => {
                    reply.map_err(agent_error)?;
                    break None;
                }
                () = &mut stopped => break Some(Err(SideChat::cancelled())),
                () = tokio::time::sleep_until(worded_at + WORDLESS_LIMIT) => {
                    break Some(Err(AgentError::new(
                        ErrorCode::Internal,
                        "The agent did not answer the side question in time",
                    )));
                }
                () = tokio::time::sleep_until(look_at), if compactions.is_some() => {
                    let found = look_up(compactions.clone(), &session.id).await;
                    if found.newest.is_some_and(|began| began >= asked_at) {
                        break Some(Ok(None));
                    }
                    if answer.compacting_since != found.running_since {
                        answer.compacting_since = found.running_since;
                        report(&answer);
                    }
                    look_at = Instant::now() + LOOK_INTERVAL;
                }
            }
        };
        if let Some(outcome) = interrupted {
            let _ = session
                .connection
                .notify("session/cancel", json!({ "sessionId": session.id }))
                .await;
            if outcome.is_ok() {
                // The next prompt has to wait for the end of this one.
                let ended = tokio::time::timeout(STOP_LIMIT, &mut reply).await;
                if ended.is_err() {
                    return Err(AgentError::new(
                        ErrorCode::Internal,
                        "The agent did not stop after it compacted the context",
                    ));
                }
                session.state.lock().unwrap().end_message();
                report(&Answer::default());
            }
            return outcome;
        }
        // Otherwise the end of this answer would be reported during the next one.
        session.state.lock().unwrap().end_message();
        while let Ok(event) = self.events.try_recv() {
            answer.take(event, &session);
        }
        let text = answer.text();
        if text.is_empty() {
            return Err(AgentError::new(
                ErrorCode::Internal,
                "Antigravity gave no text answer to the side question",
            ));
        }
        Ok(Some(text))
    }
}

async fn look_up(lookup: Option<CompactionLookup>, id: &str) -> Compactions {
    let id = id.to_owned();
    let look = tokio::task::spawn_blocking(move || lookup.map(|look| look(&id)));
    look.await.ok().flatten().unwrap_or_default()
}

fn unix_ms() -> i64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    now.map_or(0, |since| {
        i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
    })
}

#[derive(Default)]
struct Answer {
    messages: Vec<(String, String)>,
    step: Option<ToolCall>,
    compacting_since: Option<i64>,
}

impl Answer {
    /// Returns whether there is something new to show.
    fn take(&mut self, event: SessionEvent, session: &Arc<AcpSession>) -> bool {
        let draft = match event {
            SessionEvent::Item(draft) => draft,
            SessionEvent::TextDelta { item_id, delta } => {
                let message = self.messages.iter_mut().find(|(id, _)| *id == item_id);
                return message.map(|(_, text)| text.push_str(&delta)).is_some();
            }
            _ => return false,
        };
        match draft.kind {
            ItemKind::AgentMessage { text, .. } => {
                self.step = None;
                match self.messages.iter_mut().find(|(id, _)| *id == draft.id) {
                    Some((_, known)) if *known == text => return false,
                    Some((_, known)) => *known = text,
                    None => self.messages.push((draft.id, text)),
                }
                true
            }
            ItemKind::ToolCall(call) => {
                let running = matches!(call.status, ToolStatus::Pending | ToolStatus::InProgress);
                let shown = self
                    .step
                    .as_ref()
                    .is_some_and(|step| step.call_id == call.call_id);
                if !running && !shown {
                    return false;
                }
                let step = running.then(|| ToolCall {
                    input: None,
                    output: None,
                    content: Vec::new(),
                    ..call
                });
                let news = self.step != step;
                self.step = step;
                news
            }
            ItemKind::Reasoning { .. } => self.step.take().is_some(),
            // A side question only reads, so whatever needs a permission is refused.
            ItemKind::Request(request) if request.resolution.is_none() => {
                let session = Arc::clone(session);
                tokio::spawn(async move {
                    let _ = session
                        .respond_pending(&request.request_id, RequestResolution::Cancelled)
                        .await;
                });
                false
            }
            _ => false,
        }
    }

    fn length(&self) -> usize {
        self.messages.iter().map(|(_, text)| text.len()).sum()
    }

    fn text(&self) -> String {
        self.messages
            .iter()
            .map(|(_, text)| text.trim())
            .filter(|text| !text.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n")
    }
}

fn side_question_prompt(question: &str, earlier: &[SideAnswer]) -> String {
    let mut prompt = format!(
        "{SIDE_QUESTION_MARK}\n\
         Answer the user's side question directly and concisely based on the conversation so far \
         (and read-only workspace inspection if needed). \
         Do NOT edit files, modify external state, spawn subagents, or start background tasks. \
         This reply appears in a side panel and is not added to the main conversation.\n",
    );
    if !earlier.is_empty() {
        prompt.push_str("\nPrevious side questions in this panel:\n");
        for item in earlier {
            prompt.push_str("\nQ: ");
            prompt.push_str(item.question.trim());
            prompt.push_str("\nA: ");
            prompt.push_str(item.answer.trim());
            prompt.push('\n');
        }
    }
    prompt.push_str("\nSide Question: ");
    prompt.push_str(question.trim());
    prompt
}

/// The branch knows the rest. The mark stays, because the last message is what tells the branch
/// from a conversation of the user's after a restart.
fn follow_up_prompt(question: &str) -> String {
    format!("{SIDE_QUESTION_MARK}\n\nSide Question: {}", question.trim())
}
