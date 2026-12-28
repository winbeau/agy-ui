use std::{
    collections::{BTreeMap, HashSet},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use verre_agent_acp::AcpAgent;
use verre_agent_api::{
    async_trait, Agent, AgentOptions, EventSink, ItemDraft, Result, Session, SessionPage,
    SessionRecord, StartRequest, Transcript,
};
use verre_proto::{rpc::AuthenticateResult, AgentInfo, ThreadSource, ToolCall};
use verre_store_antigravity::{ListCache, Store};

use crate::{bad_request, internal};

pub(crate) fn include_desktop_store() -> bool {
    std::env::var("AGY_UI_INCLUDE_ANTIGRAVITY_DESKTOP")
        .ok()
        .is_some_and(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
}

pub(crate) fn configured_roots(home: &Path) -> Vec<PathBuf> {
    let gemini = home.join(".gemini");
    if include_desktop_store() {
        vec![gemini.join("antigravity"), gemini.join("antigravity-cli")]
    } else {
        vec![gemini.join("antigravity-cli")]
    }
}

/// Our own `agy` reports each step as it adds it; this many milliseconds allow for a slow report.
const REPORTED_WITHIN: i64 = 5_000;

pub(crate) struct Antigravity {
    acp: AcpAgent,
    roots: Vec<PathBuf>,
    acp_records: Mutex<Vec<SessionRecord>>,
    caches: Arc<Vec<Mutex<ListCache>>>,
}

impl Antigravity {
    pub(crate) fn new(acp: AcpAgent, home: PathBuf) -> Self {
        let roots = configured_roots(&home);
        let caches = Arc::new((0..roots.len()).map(|_| Mutex::default()).collect());
        Self {
            acp,
            roots,
            acp_records: Mutex::default(),
            caches,
        }
    }

    async fn acp_list(&self) -> Result<Option<Vec<SessionRecord>>> {
        let mut sessions = Vec::new();
        let mut cursor = None;
        let mut seen = HashSet::new();
        loop {
            let page = self.acp.list(cursor).await?;
            if page.incomplete {
                return Ok(None);
            }
            sessions.extend(page.sessions);
            let Some(next) = page.next_cursor else {
                return Ok(Some(sessions));
            };
            if !seen.insert(next.clone()) {
                return Err(internal("ACP returned a repeated history cursor"));
            }
            cursor = Some(next);
        }
    }

    async fn list_combined(&self, use_acp: bool) -> Result<SessionPage> {
        let roots = self.roots.clone();
        let caches = self.caches.clone();
        let disk = tokio::task::spawn_blocking(move || {
            (0..roots.len())
                .map(|index| {
                    let mut cache = caches[index].lock().unwrap();
                    let has_store = roots[index].join("conversations").is_dir();
                    Store::open(&roots[index])
                        .list_cached(&mut cache)
                        .map(|records| (records, cache.side_branches().to_vec(), has_store))
                })
                .collect::<Vec<_>>()
        });
        let acp = if use_acp {
            self.acp_list().await
        } else {
            Ok(None)
        };
        if let Ok(Some(records)) = &acp {
            self.acp_records.lock().unwrap().clone_from(records);
        }
        let mut sessions: BTreeMap<_, _> = self
            .acp_records
            .lock()
            .unwrap()
            .iter()
            .cloned()
            .map(|record| (record.native_id.clone(), record))
            .collect();
        let fresh = matches!(&acp, Ok(Some(_)));
        let mut disk_error = None;
        let mut hidden = Vec::new();
        let mut on_disk = HashSet::new();
        let mut has_store = false;
        let cli_resumable = self.disk_resumable();
        for result in disk.await.map_err(internal)? {
            match result {
                Ok((records, side_branches, found)) => {
                    has_store |= found;
                    hidden.extend(side_branches);
                    for (mut record, native_activity) in records {
                        on_disk.insert(record.native_id.clone());
                        if let Some(acp) = sessions.get(&record.native_id) {
                            merge_acp_record(&mut record, native_activity, acp);
                        } else if record.source != ThreadSource::Desktop {
                            record.resumable = cli_resumable;
                        }
                        sessions.insert(record.native_id.clone(), record);
                    }
                }
                Err(error) => disk_error = Some(error),
            }
        }
        if !fresh && has_store && disk_error.is_none() {
            // What the agent listed earlier and has no file any more was deleted since.
            sessions.retain(|id, _| on_disk.contains(id));
            self.acp_records
                .lock()
                .unwrap()
                .retain(|record| on_disk.contains(&record.native_id));
        }
        let incomplete = disk_error.is_some() || (use_acp && !fresh);
        if let Err(error) = acp {
            if sessions.is_empty() {
                return Err(disk_error.unwrap_or(error));
            }
        }
        let mut sessions: Vec<_> = sessions.into_values().collect();
        for record in &mut sessions {
            record.resumable &= !self.acp.refused(&record.native_id);
        }
        sessions.sort_by(|left, right| {
            right
                .updated_at
                .cmp(&left.updated_at)
                .then_with(|| left.native_id.cmp(&right.native_id))
        });
        let mut page = SessionPage {
            sessions,
            hidden,
            next_cursor: None,
            incomplete,
        };
        self.acp.own_sessions().hide(&mut page).await?;
        Ok(page)
    }

    fn forget_cached(&self, native_id: &str) {
        self.acp_records
            .lock()
            .unwrap()
            .retain(|record| record.native_id != native_id);
        for cache in self.caches.iter() {
            *cache.lock().unwrap() = ListCache::default();
        }
    }

    fn complete(&self, mut info: AgentInfo) -> AgentInfo {
        info.capabilities.list_sessions |= self.roots.iter().any(|path| path.is_dir());
        info.default_mode = self.roots.last().and_then(|root| tool_permission(root));
        info
    }

    /// Whether CLI sessions the agent did not list can be continued. Before the agent has started
    /// in this process, being installed is the best guess, so a scan that never asked it (or a
    /// listing that came back empty) does not turn every session read-only; `attach` corrects a
    /// wrong guess.
    fn disk_resumable(&self) -> bool {
        self.acp
            .can_resume()
            .unwrap_or_else(|| self.acp.snapshot().is_some_and(|info| info.installed))
    }
}

/// The agent's `default` mode asks whatever `toolPermission` in its settings says; without that
/// entry it asks for review. Settings that cannot be read say nothing.
fn tool_permission(root: &Path) -> Option<String> {
    let text = match std::fs::read(root.join("settings.json")) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => b"{}".to_vec(),
        Err(_) => return None,
    };
    let settings: serde_json::Value = serde_json::from_slice(&text).ok()?;
    match settings.get("toolPermission") {
        None => Some("request-review".into()),
        Some(value) => value.as_str().map(str::to_owned),
    }
}

fn merge_acp_record(record: &mut SessionRecord, native_activity: Option<i64>, acp: &SessionRecord) {
    if record.source != ThreadSource::Desktop {
        record.resumable = acp.resumable;
    }
    record.model = record.model.take().or_else(|| acp.model.clone());
    let acp_activity = (acp.updated_at != 0)
        .then_some(acp.updated_at)
        .or(acp.created_at);
    record.updated_at = native_activity
        .max(acp_activity)
        .unwrap_or(record.updated_at);
}

#[async_trait]
impl Agent for Antigravity {
    fn id(&self) -> &str {
        self.acp.id()
    }

    fn snapshot(&self) -> Option<AgentInfo> {
        self.acp.snapshot().map(|info| self.complete(info))
    }

    async fn version(&self) -> Option<String> {
        self.acp.version().await
    }

    async fn rate_limits(&self, max_age: Duration) -> Option<(Vec<verre_proto::RateLimit>, i64)> {
        self.acp.rate_limits(max_age).await
    }

    fn lists_model_efforts(&self) -> bool {
        self.acp.lists_model_efforts()
    }

    async fn model_efforts(&self) -> Option<BTreeMap<String, Vec<String>>> {
        self.acp.model_efforts().await
    }

    async fn info(&self) -> AgentInfo {
        self.complete(self.acp.info().await)
    }

    async fn authenticate(&self, method_id: &str) -> Result<AuthenticateResult> {
        self.acp.authenticate(method_id).await
    }

    fn options_need_session(&self) -> bool {
        true
    }

    async fn options(
        &self,
        cwd: Option<&Path>,
        selected: &BTreeMap<String, String>,
    ) -> Result<AgentOptions> {
        self.acp.options(cwd, selected).await
    }

    async fn prepare_options(
        &self,
        cwd: Option<&Path>,
        selected: &BTreeMap<String, String>,
    ) -> Result<AgentOptions> {
        self.acp.prepare_options(cwd, selected).await
    }

    async fn list(&self, cursor: Option<String>) -> Result<SessionPage> {
        if cursor.is_some() {
            return Err(bad_request("Antigravity does not return a list cursor"));
        }
        self.list_combined(true).await
    }

    async fn list_without_runtime(&self) -> Result<Option<SessionPage>> {
        self.list_combined(false).await.map(Some)
    }

    async fn read(&self, native_id: &str, cwd: Option<&Path>) -> Result<Transcript> {
        match self.read_without_runtime(native_id).await? {
            Some(transcript) => Ok(transcript),
            None => self.acp.read(native_id, cwd).await,
        }
    }

    async fn read_without_runtime(&self, native_id: &str) -> Result<Option<Transcript>> {
        let roots = self.roots.clone();
        let id = native_id.to_owned();
        tokio::task::spawn_blocking(move || {
            roots.into_iter().find_map(|root| {
                Store::open(root)
                    .read(&id)
                    .ok()
                    .filter(|transcript| !transcript.items.is_empty())
            })
        })
        .await
        .map_err(internal)
    }

    async fn start(&self, req: StartRequest, sink: EventSink) -> Result<Arc<dyn Session>> {
        self.acp.start(req, sink).await
    }

    async fn attach(
        &self,
        native_id: &str,
        cwd: Option<&Path>,
        sink: EventSink,
    ) -> Result<Arc<dyn Session>> {
        self.acp.attach(native_id, cwd, sink).await
    }

    async fn attach_with_options(
        &self,
        native_id: &str,
        cwd: Option<&Path>,
        options: BTreeMap<String, String>,
        sink: EventSink,
    ) -> Result<Arc<dyn Session>> {
        self.acp
            .attach_with_options(native_id, cwd, options, sink)
            .await
    }

    async fn fork(
        &self,
        native_id: &str,
        cwd: Option<&Path>,
        turn_id: Option<&str>,
        sink: EventSink,
    ) -> Result<Arc<dyn Session>> {
        self.acp.fork(native_id, cwd, turn_id, sink).await
    }

    fn records_steps(&self) -> bool {
        true
    }

    fn recorded_step(&self, native_id: &str, call_id: &str) -> Option<ToolCall> {
        Store::open(self.roots.last()?).tool_call(native_id, call_id)
    }

    fn compacting_since(&self, native_id: &str, now: i64) -> Option<i64> {
        Store::open(self.roots.last()?).compacting_since(native_id, now)
    }

    fn recorded_compaction(&self, native_id: &str) -> Option<ItemDraft> {
        Store::open(self.roots.last()?).compaction(native_id)
    }

    fn open_elsewhere(&self, native_id: &str) -> bool {
        self.roots.last().is_some_and(|root| {
            super::presence::open_in_terminal(root, native_id)
                || super::presence::kept_by_another(root, native_id)
        })
    }

    async fn outdated(&self, native_id: &str) -> bool {
        let (Some(heard), Some(root)) = (self.acp.last_heard(native_id), self.roots.last()) else {
            return false;
        };
        let (store, id) = (Store::open(root), native_id.to_owned());
        tokio::task::spawn_blocking(move || store.last_step_at(&id))
            .await
            .ok()
            .flatten()
            .is_some_and(|added| added > heard + REPORTED_WITHIN)
    }

    async fn renew(&self, native_id: &str) {
        self.acp.renew(native_id).await;
    }

    async fn delete(&self, native_id: &str, cwd: Option<&Path>) -> Result<()> {
        self.acp.delete(native_id, cwd).await?;
        self.forget_cached(native_id);
        Ok(())
    }

    async fn shutdown(&self) {
        self.acp.shutdown().await;
    }

    async fn maintain(&self) {
        self.acp.maintain().await;
    }

    fn runtime_running(&self) -> bool {
        self.acp.runtime_running()
    }
}

#[cfg(test)]
mod tests {
    use verre_agent_acp::SpawnSpec;

    use super::*;

    #[test]
    fn disk_sessions_stay_resumable_until_the_agent_says_otherwise() {
        let home = tempfile::tempdir().unwrap();
        let adapter = |program: PathBuf| {
            Antigravity::new(
                AcpAgent::new("antigravity", "Antigravity", SpawnSpec::new(program)),
                home.path().into(),
            )
        };
        let missing = adapter(home.path().join("missing-agy"));
        assert!(!missing.disk_resumable());
        let installed = adapter(std::env::current_exe().unwrap());
        assert_eq!(installed.acp.can_resume(), None);
        assert!(installed.disk_resumable());
    }

    #[test]
    fn the_default_mode_is_what_the_settings_say() {
        let root = tempfile::tempdir().unwrap();
        let mode = |settings: &str| {
            std::fs::write(root.path().join("settings.json"), settings).unwrap();
            tool_permission(root.path())
        };
        assert_eq!(
            tool_permission(root.path()).as_deref(),
            Some("request-review")
        );
        assert_eq!(
            mode(r#"{"toolPermission":"always-proceed"}"#).as_deref(),
            Some("always-proceed")
        );
        assert_eq!(mode("{}").as_deref(), Some("request-review"));
        assert_eq!(mode("{ broken"), None);
    }

    #[test]
    fn only_cli_records_inherit_protocol_resumability() {
        let acp = SessionRecord {
            native_id: "conversation".into(),
            title: "Conversation".into(),
            preview: None,
            cwd: None,
            created_at: None,
            updated_at: 2,
            source: ThreadSource::Unknown,
            origin: None,
            model: Some("model".into()),
            resumable: true,
            parent_native_id: None,
            internal: false,
        };
        for (source, resumable) in [(ThreadSource::Desktop, false), (ThreadSource::Cli, true)] {
            let mut disk = SessionRecord {
                source,
                resumable: false,
                model: None,
                updated_at: 1,
                ..acp.clone()
            };
            merge_acp_record(&mut disk, Some(1), &acp);
            assert_eq!(disk.resumable, resumable);
            assert_eq!(disk.model, acp.model);
            assert_eq!(disk.updated_at, 2);
            disk.updated_at = 3;
            merge_acp_record(&mut disk, None, &acp);
            assert_eq!(disk.updated_at, 2);
        }
    }

    #[tokio::test]
    async fn forgetting_a_deleted_session_removes_it_from_offline_listings() {
        let home = tempfile::tempdir().unwrap();
        let adapter = Antigravity::new(
            AcpAgent::new(
                "antigravity",
                "Antigravity",
                SpawnSpec::new(std::env::current_exe().unwrap()),
            ),
            home.path().into(),
        );
        adapter.acp_records.lock().unwrap().push(SessionRecord {
            native_id: "gone".into(),
            title: "Deleted".into(),
            preview: None,
            cwd: None,
            created_at: None,
            updated_at: 10,
            source: ThreadSource::Cli,
            origin: None,
            model: None,
            resumable: true,
            parent_native_id: None,
            internal: false,
        });
        assert!(adapter
            .list_without_runtime()
            .await
            .unwrap()
            .unwrap()
            .sessions
            .iter()
            .any(|record| record.native_id == "gone"));
        adapter.forget_cached("gone");
        assert!(adapter
            .list_without_runtime()
            .await
            .unwrap()
            .unwrap()
            .sessions
            .is_empty());
    }

    #[tokio::test]
    async fn a_session_deleted_in_the_agent_leaves_with_its_file() {
        let home = tempfile::tempdir().unwrap();
        let adapter = Antigravity::new(
            AcpAgent::new(
                "antigravity",
                "Antigravity",
                SpawnSpec::new(home.path().join("missing-agy")),
            ),
            home.path().into(),
        );
        let conversations = home.path().join(".gemini/antigravity-cli/conversations");
        std::fs::create_dir_all(&conversations).unwrap();
        let file = conversations.join("0a0a-1.db");
        std::fs::write(&file, "").unwrap();
        let listed = || async {
            let page = adapter.list_without_runtime().await.unwrap().unwrap();
            assert!(!page.incomplete);
            page.sessions
                .into_iter()
                .map(|record| record.native_id)
                .collect::<Vec<_>>()
        };
        // The agent listed it while it existed.
        let page = adapter.list_without_runtime().await.unwrap().unwrap();
        *adapter.acp_records.lock().unwrap() = page.sessions;
        assert_eq!(listed().await, ["0a0a-1"]);
        std::fs::remove_file(&file).unwrap();
        assert!(listed().await.is_empty());
        assert!(adapter.acp_records.lock().unwrap().is_empty());
    }
}
