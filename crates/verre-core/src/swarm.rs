//! Antigravity CLI Swarm board RPCs and live file watcher, and the background tasks of its
//! conversations.

use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use base64::Engine;
use tokio::task::JoinHandle;
use verre_agent_api::Result;
use verre_proto::rpc::{
    BackgroundTasksResult, ServerEvent, SwarmArtifactParams, SwarmArtifactResult, SwarmGetParams,
    SwarmListResult, SwarmSnapshot, SwarmWatchParams, ThreadIdParams,
};

use crate::{internal, service::Core};

#[derive(Default)]
pub(crate) struct SwarmWatcher {
    active: Mutex<Option<(String, JoinHandle<()>)>>,
}

impl SwarmWatcher {
    pub(crate) fn stop(&self) {
        if let Some((_, handle)) = self.active.lock().unwrap().take() {
            handle.abort();
        }
    }
}

impl Drop for SwarmWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

fn cli_root(core: &Core) -> PathBuf {
    core.home
        .user_home()
        .join(".gemini")
        .join("antigravity-cli")
}

impl Core {
    pub(crate) async fn swarm_list(&self) -> Result<SwarmListResult> {
        #[cfg(feature = "antigravity-store")]
        {
            let root = cli_root(self);
            let swarms = tokio::task::spawn_blocking(move || {
                verre_store_antigravity::swarm::list_swarms(&root)
            })
            .await
            .map_err(internal)??;
            Ok(SwarmListResult { swarms })
        }
        #[cfg(not(feature = "antigravity-store"))]
        {
            Ok(SwarmListResult { swarms: Vec::new() })
        }
    }

    pub(crate) async fn swarm_get(&self, params: SwarmGetParams) -> Result<SwarmSnapshot> {
        #[cfg(feature = "antigravity-store")]
        {
            let root = cli_root(self);
            tokio::task::spawn_blocking(move || {
                verre_store_antigravity::swarm::get_swarm(
                    &root,
                    &params.session_id,
                    params.after_seq,
                    params.limit,
                )
            })
            .await
            .map_err(internal)?
        }
        #[cfg(not(feature = "antigravity-store"))]
        {
            let _ = params;
            Err(crate::bad_request(
                "Antigravity store feature is not enabled in this build",
            ))
        }
    }

    pub(crate) async fn swarm_read_artifact(
        &self,
        params: SwarmArtifactParams,
    ) -> Result<SwarmArtifactResult> {
        #[cfg(feature = "antigravity-store")]
        {
            let root = cli_root(self);
            let (rel_path, bytes) = tokio::task::spawn_blocking(move || {
                verre_store_antigravity::swarm::read_artifact_bytes(
                    &root,
                    &params.session_id,
                    &params.rel_path,
                )
            })
            .await
            .map_err(internal)??;
            let size_bytes = bytes.len() as u64;
            let mime = mime_guess::from_path(&rel_path)
                .first_or_octet_stream()
                .essence_str()
                .to_owned();
            let is_text = mime.starts_with("text/")
                || matches!(
                    mime.as_str(),
                    "application/json" | "application/javascript" | "image/svg+xml"
                );
            let (text, base64) = if is_text {
                match String::from_utf8(bytes) {
                    Ok(s) => (Some(s), None),
                    Err(err) => (
                        None,
                        Some(base64::engine::general_purpose::STANDARD.encode(err.into_bytes())),
                    ),
                }
            } else {
                (
                    None,
                    Some(base64::engine::general_purpose::STANDARD.encode(bytes)),
                )
            };
            Ok(SwarmArtifactResult {
                rel_path,
                mime,
                text,
                base64,
                size_bytes,
            })
        }
        #[cfg(not(feature = "antigravity-store"))]
        {
            let _ = params;
            Err(crate::bad_request(
                "Antigravity store feature is not enabled in this build",
            ))
        }
    }

    /// Commands and timers an Antigravity conversation left in the background, and which of its
    /// subagents still work. Other agents have no such list.
    pub(crate) async fn background_tasks(
        &self,
        params: ThreadIdParams,
    ) -> Result<BackgroundTasksResult> {
        #[cfg(feature = "antigravity-store")]
        if let Some(id) = params.thread_id.strip_prefix("antigravity:") {
            let roots = crate::registry::antigravity::configured_roots(self.home.user_home());
            let id = id.to_owned();
            let children: Vec<String> = self
                .store
                .children(&params.thread_id)?
                .iter()
                .filter_map(|(child, _)| child.strip_prefix("antigravity:").map(str::to_owned))
                .collect();
            return tokio::task::spawn_blocking(move || {
                use verre_store_antigravity::tasks::{background_tasks, working};
                BackgroundTasksResult {
                    tasks: background_tasks(&roots, &id),
                    working_children: working(&roots, &children)
                        .iter()
                        .map(|child| format!("antigravity:{child}"))
                        .collect(),
                }
            })
            .await
            .map_err(internal);
        }
        let _ = params;
        Ok(BackgroundTasksResult::default())
    }

    pub(crate) fn swarm_watch(self: &Arc<Self>, params: SwarmWatchParams) -> Result<()> {
        let Some(raw_id) = params.session_id.filter(|s| !s.trim().is_empty()) else {
            self.swarm_watcher.stop();
            return Ok(());
        };

        #[cfg(feature = "antigravity-store")]
        {
            let session_id =
                verre_store_antigravity::swarm::normalize_session_id(&raw_id)?.to_owned();
            let mut active = self.swarm_watcher.active.lock().unwrap();
            if active
                .as_ref()
                .is_some_and(|(current, handle)| current == &session_id && !handle.is_finished())
            {
                return Ok(());
            }
            if let Some((_, previous)) = active.take() {
                previous.abort();
            }

            let root = cli_root(self);
            let core = Arc::downgrade(self);
            let watched_id = session_id.clone();
            let handle = tokio::spawn(async move {
                let mut last_state = verre_store_antigravity::swarm::swarm_head(&root, &watched_id);
                let mut tick = tokio::time::interval(Duration::from_millis(800));
                tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    tick.tick().await;
                    let Some(core) = core.upgrade() else {
                        break;
                    };
                    if core.is_shutting_down() {
                        break;
                    }
                    let root_clone = root.clone();
                    let id_clone = watched_id.clone();
                    let next_state = tokio::task::spawn_blocking(move || {
                        verre_store_antigravity::swarm::swarm_head(&root_clone, &id_clone)
                    })
                    .await
                    .ok()
                    .flatten();
                    if next_state.is_some() && next_state != last_state {
                        if let Some(head) = &next_state {
                            core.publish(ServerEvent::SwarmUpdated {
                                session_id: watched_id.clone(),
                                last_seq: head.last_seq,
                                updated_at: head.updated_at,
                            });
                        }
                        last_state = next_state;
                    }
                }
            });
            *active = Some((session_id, handle));
            Ok(())
        }
        #[cfg(not(feature = "antigravity-store"))]
        {
            let _ = raw_id;
            Ok(())
        }
    }
}
