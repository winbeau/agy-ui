//! When the index of a conversation that keeps growing is refreshed. Reading a whole transcript
//! and indexing it again on every step an agent takes costs more than the agent itself, so its
//! text and links wait until it pauses. What the list shows never waits.

use std::{collections::HashMap, time::Duration};

use tokio::time::Instant;
use verre_proto::ThreadSummary;

/// How long a conversation has to be quiet before it is indexed again.
pub(super) const SETTLED: Duration = Duration::from_secs(30);
/// How far the index of one that never pauses may fall behind.
pub(super) const OVERDUE: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
pub(super) struct Growth(HashMap<String, Growing>);

struct Growing {
    /// The content mark seen last, and when it was new.
    content: String,
    changed: Instant,
    /// The first change the index lacks.
    behind: Option<Instant>,
    /// The content an open view was refreshed to while the index waits.
    shown: Option<String>,
}

impl Growth {
    /// Takes note of what a thread's transcript is now. Returns whether to index it already.
    pub fn due(&mut self, thread: &ThreadSummary, content: &str, now: Instant) -> bool {
        if let Some(known) = self.0.get_mut(&thread.id) {
            if known.content != content {
                known.content = content.to_owned();
                known.changed = now;
                known.behind.get_or_insert(now);
            }
        } else {
            // It may have grown, and stopped, while Verre was not running.
            let quiet = crate::now().saturating_sub(thread.updated_at).max(0);
            let quiet = Duration::from_millis(quiet.unsigned_abs()).min(SETTLED);
            self.0.insert(
                thread.id.clone(),
                Growing {
                    content: content.to_owned(),
                    changed: now.checked_sub(quiet).unwrap_or(now),
                    behind: Some(now),
                    shown: None,
                },
            );
        }
        self.ready(&thread.id, now)
    }

    pub fn ready(&self, id: &str, now: Instant) -> bool {
        self.0.get(id).is_none_or(|growing| {
            now - growing.changed >= SETTLED
                || growing.behind.is_none_or(|since| now - since >= OVERDUE)
        })
    }

    pub fn indexed(&mut self, id: String, content: String, now: Instant) {
        let growing = self.0.entry(id).or_insert_with(|| Growing {
            content: content.clone(),
            changed: now,
            behind: None,
            shown: None,
        });
        if growing.content == content {
            growing.behind = None;
        } else {
            growing.behind = Some(growing.changed);
        }
    }

    /// Whether a view of the thread still has to be brought to `content`.
    pub fn show(&mut self, id: &str, content: &str) -> bool {
        self.0.get_mut(id).is_some_and(|growing| {
            let stale = growing.shown.as_deref() != Some(content);
            if stale {
                growing.shown = Some(content.to_owned());
            }
            stale
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn thread(updated_at: i64) -> ThreadSummary {
        crate::service::summary(
            "antigravity",
            verre_agent_api::SessionRecord {
                native_id: "a".into(),
                title: "a".into(),
                preview: None,
                cwd: None,
                created_at: None,
                updated_at,
                source: verre_proto::ThreadSource::Cli,
                origin: None,
                model: None,
                resumable: true,
                parent_native_id: None,
                internal: false,
            },
        )
    }

    #[test]
    fn a_growing_thread_waits_for_a_pause_or_five_minutes() {
        let mut growth = Growth::default();
        let start = Instant::now() + Duration::from_secs(3600);
        let at = |seconds| start + Duration::from_secs(seconds);
        let active = thread(crate::now());
        growth.indexed(active.id.clone(), "0".into(), start);

        // It grows every ten seconds: nothing until it is five minutes behind.
        for step in 1..=30 {
            let content = step.to_string();
            assert!(!growth.due(&active, &content, at(step * 10)), "step {step}");
            assert!(!growth.due(&active, &content, at(step * 10 + 5)));
        }
        assert!(growth.due(&active, "31", at(310)));
        growth.indexed(active.id.clone(), "31".into(), at(311));

        // The next change starts over, and then it pauses.
        assert!(!growth.due(&active, "32", at(320)));
        assert!(!growth.ready(&active.id, at(349)));
        assert!(growth.ready(&active.id, at(350)));
        // It went on while it was being indexed, so it is behind again.
        assert!(!growth.due(&active, "33", at(351)));
        growth.indexed(active.id.clone(), "32".into(), at(352));
        assert!(!growth.ready(&active.id, at(360)));
        assert!(growth.ready(&active.id, at(381)));
    }

    #[test]
    fn a_thread_that_stopped_before_this_run_is_indexed_at_once() {
        let mut growth = Growth::default();
        let now = Instant::now() + Duration::from_secs(3600);
        assert!(growth.due(&thread(crate::now() - 60_000), "1", now));
        assert!(!Growth::default().due(&thread(crate::now()), "1", now));
    }

    #[test]
    fn an_open_view_is_refreshed_once_per_change() {
        let mut growth = Growth::default();
        let active = thread(crate::now());
        assert!(!growth.due(&active, "1", Instant::now()));
        assert!(growth.show(&active.id, "1"));
        assert!(!growth.show(&active.id, "1"));
        assert!(growth.show(&active.id, "2"));
    }
}
