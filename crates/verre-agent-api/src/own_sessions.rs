use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::Duration,
};

use tokio::sync::watch;
use verre_proto::rpc::ErrorCode;

use crate::{AgentError, Result, SessionPage};

/// How the message that asks a side question starts. The branch it goes to is Verre's own, and
/// this tells it from the user's conversations after a restart.
pub const SIDE_QUESTION_MARK: &str = "[Side Question (/btw)]";

/// How long a listing waits to learn the id of a session that is just being opened.
const SETTLE: Duration = Duration::from_secs(20);

/// Native sessions an adapter opened for its own use: the branch that answers a side question, or
/// a session that only reads options. They are never listed as conversations.
pub struct OwnSessions {
    ids: Mutex<HashSet<String>>,
    opening: watch::Sender<usize>,
}

impl Default for OwnSessions {
    fn default() -> Self {
        Self {
            ids: Mutex::default(),
            opening: watch::channel(0).0,
        }
    }
}

/// An own session whose id the agent has not told yet. It may already be on disk.
pub struct Opening(Arc<OwnSessions>);

impl Opening {
    pub fn done(self, id: &str) {
        self.0.add(id);
    }
}

impl Drop for Opening {
    fn drop(&mut self) {
        self.0.opening.send_modify(|count| *count -= 1);
    }
}

impl OwnSessions {
    /// Call before asking the agent for the session, so that no listing shows it meanwhile.
    pub fn open(self: &Arc<Self>) -> Opening {
        self.opening.send_modify(|count| *count += 1);
        Opening(Arc::clone(self))
    }

    pub fn add(&self, id: &str) {
        self.ids.lock().unwrap().insert(id.to_owned());
    }

    /// The session has become a conversation of the user's.
    pub fn release(&self, id: &str) {
        self.ids.lock().unwrap().remove(id);
    }

    /// Moves own sessions from the listed ones to the hidden ones of a complete `page`.
    pub async fn hide(&self, page: &mut SessionPage) -> Result<()> {
        let mut opening = self.opening.subscribe();
        tokio::time::timeout(SETTLE, opening.wait_for(|count| *count == 0))
            .await
            .map_err(|_| AgentError::new(ErrorCode::Busy, "The agent is still opening a session"))?
            .map_err(|error| AgentError::new(ErrorCode::Internal, error.to_string()))?;
        let ids = self.ids.lock().unwrap();
        page.hidden.extend(ids.iter().cloned());
        page.sessions
            .retain(|record| !page.hidden.contains(&record.native_id));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SessionRecord;

    fn page(ids: &[&str]) -> SessionPage {
        SessionPage {
            sessions: ids
                .iter()
                .map(|id| SessionRecord {
                    native_id: (*id).to_owned(),
                    title: "Same as its parent".into(),
                    preview: None,
                    cwd: None,
                    created_at: None,
                    updated_at: 0,
                    source: verre_proto::ThreadSource::Cli,
                    origin: None,
                    model: None,
                    resumable: true,
                    parent_native_id: None,
                    internal: false,
                })
                .collect(),
            ..Default::default()
        }
    }

    #[tokio::test(start_paused = true)]
    async fn a_listing_waits_for_the_id_of_a_session_being_opened() {
        let own = Arc::new(OwnSessions::default());
        let opening = own.open();
        let listing = tokio::spawn({
            let own = Arc::clone(&own);
            async move {
                // Read from disk while the agent had written the branch but not answered yet.
                let mut page = page(&["parent", "branch"]);
                own.hide(&mut page).await.map(|()| page)
            }
        });
        tokio::time::sleep(Duration::from_secs(3)).await;
        assert!(!listing.is_finished());
        opening.done("branch");
        let listed = listing.await.unwrap().unwrap();
        assert_eq!(listed.sessions.len(), 1);
        assert_eq!(listed.sessions[0].native_id, "parent");
        assert_eq!(listed.hidden, ["branch"]);

        own.release("branch");
        let mut adopted = page(&["branch"]);
        own.hide(&mut adopted).await.unwrap();
        assert_eq!(adopted.sessions.len(), 1);
    }

    #[tokio::test(start_paused = true)]
    async fn a_session_that_never_opens_does_not_hold_listings_up_for_good() {
        let own = Arc::new(OwnSessions::default());
        let opening = own.open();
        assert_eq!(
            own.hide(&mut page(&["a"])).await.unwrap_err().code,
            ErrorCode::Busy
        );
        drop(opening);
        own.hide(&mut page(&["a"])).await.unwrap();
    }
}
