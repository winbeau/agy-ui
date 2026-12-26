use std::{
    collections::HashMap,
    future::Future,
    pin::Pin,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock, RwLock,
    },
    time::Duration,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::StreamExt;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use tokio::{sync::oneshot, time::Instant};
use verre_agent_api::{AgentError, Result};
use verre_proto::rpc::{
    ErrorCode, ServerEvent, UpdateCheckResult, UpdateInstallParams, UpdateInstallResult,
};

use crate::{
    interface::{Interface, Manifest},
    internal, now, Core,
};

const LATEST_RELEASE_API: &str = "https://api.github.com/repos/winbeau/agy-ui/releases/latest";
const RELEASE_BY_TAG_API: &str = "https://api.github.com/repos/winbeau/agy-ui/releases/tags/v";
const RELEASES_PAGE: &str = "https://github.com/winbeau/agy-ui/releases/latest";
const REPO_URL_PREFIX: &str = "https://github.com/winbeau/agy-ui/";

pub type UpdateFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T>> + Send + 'a>>;

pub type Publish = Arc<dyn Fn(ServerEvent) + Send + Sync>;
/// Asked once the update is downloaded and verified, right before anything is replaced or stopped.
/// It answers when the time has come, which can take as long as work is running.
pub type Proceed = Arc<dyn Fn() -> Pin<Box<dyn Future<Output = Takeover> + Send>> + Send + Sync>;

pub enum Takeover {
    /// Leave the running version alone.
    Stop,
    /// Install the update and start it.
    Restart,
    /// Install the update without starting it: the app quits once this sender is dropped.
    Quit(oneshot::Sender<()>),
}

/// Where a copy that can replace itself gets signed releases from.
pub struct Feed {
    pub manifest: String,
    /// The release key as Tauri writes it: a minisign public key file in base64.
    pub key: String,
}

#[derive(Deserialize)]
pub(crate) struct Release {
    pub(crate) version: String,
    #[cfg(target_os = "linux")]
    pub(crate) pub_date: Option<String>,
    pub(crate) platforms: HashMap<String, Artifact>,
}

#[derive(Clone, Deserialize)]
pub(crate) struct Artifact {
    signature: String,
    url: String,
}

/// The entry of the release feed that holds the interface alone.
const INTERFACE: &str = "interface";
const MAX_DOWNLOAD: usize = 256 * 1024 * 1024;

impl Feed {
    pub(crate) async fn latest(&self) -> Result<Release> {
        client()?
            .get(&self.manifest)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(unreachable)?
            .json()
            .await
            .map_err(unreachable)
    }

    /// The bytes of an artifact, once its signature is found to be the release key's.
    pub(crate) async fn download(
        &self,
        artifact: &Artifact,
        received: impl Fn(usize, Option<u64>),
    ) -> Result<Vec<u8>> {
        let response = client()?
            .get(&artifact.url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(unreachable)?;
        let total = response.content_length();
        let mut stream = response.bytes_stream();
        let mut bytes = Vec::new();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(unreachable)?;
            if bytes.len() + chunk.len() > MAX_DOWNLOAD {
                return Err(internal("The update is larger than expected"));
            }
            bytes.extend_from_slice(&chunk);
            received(chunk.len(), total);
        }
        self.verify(&bytes, &artifact.signature)?;
        Ok(bytes)
    }

    fn verify(&self, bytes: &[u8], signature: &str) -> Result<()> {
        let check = || -> Option<()> {
            let text = |encoded: &str| String::from_utf8(STANDARD.decode(encoded).ok()?).ok();
            let key = PublicKey::decode(&text(&self.key)?).ok()?;
            let signature = Signature::decode(&text(signature.trim())?).ok()?;
            key.verify(bytes, &signature, true).ok()
        };
        check().ok_or_else(|| internal("The update's signature is not valid"))
    }

    /// The interface of a newer release, if it was made for the messages this core exchanges.
    async fn interface(&self, contract: &str) -> Result<Option<Interface>> {
        let release = self.latest().await?;
        let newer = |version: &str| is_newer_version(env!("CARGO_PKG_VERSION"), version);
        let artifact = release.platforms.get(INTERFACE);
        let Some(artifact) = artifact.filter(|_| newer(&release.version)) else {
            return Ok(None);
        };
        let interface = Interface::unpack(&self.download(artifact, |_, _| {}).await?)?;
        let Manifest {
            version,
            contract: spoken,
        } = &interface.manifest;
        let fits = spoken == contract && newer(version);
        Ok(fits.then_some(interface))
    }
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(format!("agy-ui/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(internal)
}

fn unreachable(error: reqwest::Error) -> AgentError {
    AgentError::new(
        ErrorCode::AgentUnavailable,
        format!("Could not get the update: {error}"),
    )
}

pub trait UpdateDriver: Send + Sync {
    /// Whether this copy of Verre can replace itself with a newer release.
    fn can_install(&self) -> bool {
        false
    }

    fn feed(&self) -> Option<Feed> {
        None
    }

    fn check(&self) -> UpdateFuture<'_, UpdateCheckResult>;

    /// Starts installing the newest release in the background and reports through `publish`.
    /// `false` when there is nothing this copy can install itself.
    fn install(&self, _publish: Publish, _proceed: Proceed) -> UpdateFuture<'_, bool> {
        Box::pin(async { Ok(false) })
    }
}

/// Reports one installation as `update.progress` events.
#[derive(Clone)]
pub struct Progress {
    publish: Publish,
    bytes: Arc<AtomicU64>,
    reported: Arc<AtomicU64>,
    total: Arc<AtomicU64>,
}

impl Progress {
    pub fn start(publish: Publish) -> Self {
        let progress = Self {
            publish,
            bytes: Arc::default(),
            reported: Arc::default(),
            total: Arc::default(),
        };
        progress.stage("downloading");
        progress
    }

    pub fn received(&self, bytes: usize, total: Option<u64>) {
        let now = self.bytes.fetch_add(bytes as u64, Ordering::AcqRel) + bytes as u64;
        if let Some(total) = total {
            self.total.store(total, Ordering::Release);
        }
        if now - self.reported.load(Ordering::Acquire) >= 131_072 {
            self.reported.store(now, Ordering::Release);
            self.stage("downloading");
        }
    }

    pub fn installing(&self) {
        self.stage("installing");
    }

    pub fn restarting(&self) {
        self.stage("restarting");
    }

    pub fn failed(&self, message: String) {
        self.send("error", Some(message));
    }

    fn stage(&self, stage: &str) {
        self.send(stage, None);
    }

    fn send(&self, stage: &str, error: Option<String>) {
        let total = self.total.load(Ordering::Acquire);
        (self.publish)(ServerEvent::UpdateProgress {
            stage: stage.into(),
            interface: None,
            downloaded_bytes: self.bytes.load(Ordering::Acquire),
            total_bytes: (total > 0).then_some(total),
            done: matches!(stage, "restarting" | "error"),
            error,
        });
    }
}

/// Lets one installation run at a time; released when the attempt ends.
pub struct Installing(Arc<AtomicBool>);

impl Installing {
    pub fn begin(flag: &Arc<AtomicBool>) -> Result<Self> {
        if flag.swap(true, Ordering::AcqRel) {
            return Err(AgentError::new(
                ErrorCode::Busy,
                "An update installation is already in progress",
            ));
        }
        Ok(Self(Arc::clone(flag)))
    }
}

impl Drop for Installing {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Default)]
pub struct GithubReleasesUpdater;

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

impl UpdateDriver for GithubReleasesUpdater {
    fn check(&self) -> UpdateFuture<'_, UpdateCheckResult> {
        Box::pin(check_github_latest())
    }
}

pub fn release_page(version: &str) -> String {
    format!(
        "{REPO_URL_PREFIX}releases/tag/v{}",
        normalize_version(version)
    )
}

pub async fn check_github_latest() -> Result<UpdateCheckResult> {
    let current = env!("CARGO_PKG_VERSION").to_owned();
    let response = github_client()?
        .get(LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| {
            AgentError::new(
                ErrorCode::AgentUnavailable,
                format!("Could not check for updates: {error}"),
            )
        })?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateCheckResult {
            current_version: current,
            latest_version: None,
            available: false,
            can_auto_install: false,
            release_url: Some(RELEASES_PAGE.to_owned()),
            ..UpdateCheckResult::default()
        });
    }
    if !response.status().is_success() {
        return Err(AgentError::new(
            ErrorCode::AgentUnavailable,
            format!("Update check returned HTTP {}", response.status()),
        ));
    }
    let release: GithubRelease = response.json().await.map_err(internal)?;
    if release.draft || release.prerelease {
        return Ok(UpdateCheckResult {
            current_version: current,
            latest_version: None,
            available: false,
            can_auto_install: false,
            release_url: Some(RELEASES_PAGE.to_owned()),
            ..UpdateCheckResult::default()
        });
    }
    let latest = normalize_version(&release.tag_name).to_owned();
    let available = is_newer_version(&current, &latest);
    let release_url = release
        .html_url
        .filter(|url| url.starts_with(REPO_URL_PREFIX))
        .or_else(|| Some(RELEASES_PAGE.to_owned()));
    let notes = release.body.as_deref().and_then(release_highlights);
    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: Some(latest),
        available,
        can_auto_install: false,
        release_url,
        notes,
        published_at: release.published_at,
        waiting: false,
    })
}

fn github_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(format!("verre/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(internal)
}

/// The highlights of a published release, for updaters whose own feed carries no notes. Waits at
/// most a few seconds so an available update is never held up, and remembers the last answer.
pub async fn release_notes(version: &str) -> Option<String> {
    static CACHE: std::sync::Mutex<Option<(String, String)>> = std::sync::Mutex::new(None);
    let version = normalize_version(version).to_owned();
    if let Some((cached, notes)) = CACHE.lock().unwrap().as_ref() {
        if *cached == version {
            return Some(notes.clone());
        }
    }
    let fetch = async {
        let response = github_client()
            .ok()?
            .get(format!("{RELEASE_BY_TAG_API}{version}"))
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        let release: GithubRelease = response.json().await.ok()?;
        release.body.as_deref().and_then(release_highlights)
    };
    let notes = tokio::time::timeout(Duration::from_secs(5), fetch)
        .await
        .ok()
        .flatten()?;
    *CACHE.lock().unwrap() = Some((version, notes.clone()));
    Some(notes)
}

/// What a release changed, as Markdown: its "What's changed" (or "What's new", "Highlights",
/// "Changes") section, else everything before the download table. Collapsed `<details>`
/// blocks, nested download sections and "Full Changelog" lines are dropped; fenced code is
/// kept as written.
pub fn release_highlights(body: &str) -> Option<String> {
    struct Line<'a> {
        text: &'a str,
        heading: Option<(usize, String)>,
    }
    let heading = |line: &str| {
        let trimmed = line.trim_start();
        let level = trimmed.chars().take_while(|&c| c == '#').count();
        ((1..=6).contains(&level) && trimmed[level..].starts_with(' ')).then(|| {
            let title = trimmed[level..]
                .trim()
                .trim_matches('*')
                .trim()
                .to_lowercase();
            (level, title.replace(['\'', '’'], ""))
        })
    };
    let mut lines = Vec::new();
    let mut fence: Option<&str> = None;
    let mut details = false;
    for text in body.lines() {
        let trimmed = text.trim_start();
        if let Some(marker) = fence {
            if trimmed.starts_with(marker) {
                fence = None;
            }
            if !details {
                lines.push(Line {
                    text,
                    heading: None,
                });
            }
            continue;
        }
        let parsed = heading(text);
        if details {
            if trimmed.to_ascii_lowercase().contains("</details>") {
                details = false;
            } else if parsed.is_some() {
                details = false;
                lines.push(Line {
                    text,
                    heading: parsed,
                });
            }
            continue;
        }
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            fence = Some(&trimmed[..3]);
        } else if trimmed.to_ascii_lowercase().starts_with("<details") {
            details = !trimmed.to_ascii_lowercase().contains("</details>");
            continue;
        }
        lines.push(Line {
            text,
            heading: parsed,
        });
    }
    let is_downloads = |title: &str| {
        title.starts_with("download") || title.starts_with("install") || title == "assets"
    };
    let section = lines.iter().enumerate().find_map(|(index, line)| {
        line.heading
            .as_ref()
            .filter(|(_, title)| {
                matches!(
                    title.as_str(),
                    "whats changed" | "whats new" | "highlights" | "changes" | "changelog"
                )
            })
            .map(|(level, _)| (index, *level))
    });
    let (start, level) = section.map_or((0, 0), |(index, level)| (index + 1, level));
    let end = lines[start..]
        .iter()
        .position(|line| {
            line.heading
                .as_ref()
                .is_some_and(|(next, title)| (level > 0 && *next <= level) || is_downloads(title))
        })
        .map_or(lines.len(), |offset| start + offset);
    let notes = lines[start..end]
        .iter()
        .filter(|line| {
            let trimmed = line.text.trim();
            let plain = trimmed
                .trim_start_matches(['*', '_', ' ', '-'])
                .to_lowercase();
            !plain.starts_with("full changelog")
                && !(trimmed.starts_with("<!--") && trimmed.ends_with("-->"))
        })
        .map(|line| line.text)
        .collect::<Vec<_>>()
        .join("\n");
    let notes = notes.trim();
    (!notes.is_empty()).then(|| notes.to_owned())
}

/// How long nobody may have asked Verre for anything before it updates itself: longer while a
/// window is on screen, because someone may be reading it.
const UNUSED_HIDDEN: Duration = Duration::from_secs(10 * 60);
const UNUSED_VISIBLE: Duration = Duration::from_secs(30 * 60);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 3600);
const CHECK_AGAIN_AFTER_ERROR: Duration = Duration::from_secs(3600);
/// How long quitting may take for a waiting update to be installed first.
const QUIT_WITHIN: Duration = Duration::from_secs(20);
/// A restart that takes longer than this is no longer the update's own.
const RESTART_WITHIN_MS: i64 = 10 * 60 * 1000;

/// What an update's restart has to bring back.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Restart {
    at: i64,
    window_hidden: bool,
    remote: bool,
}

pub(crate) struct Updates {
    driver: RwLock<Arc<dyn UpdateDriver>>,
    /// Remote access was turned on from Settings and still is.
    pub(crate) remote_on: AtomicBool,
    restarted: OnceLock<Restart>,
    /// Ends the wait of an update that is downloaded and lets running work finish first.
    waiting: Mutex<Option<oneshot::Sender<Takeover>>>,
    /// What the last check found, for as long as that update waits.
    found: Mutex<Option<UpdateCheckResult>>,
    interface: RwLock<Option<Arc<Interface>>>,
}

impl Default for Updates {
    fn default() -> Self {
        Self {
            driver: RwLock::new(Arc::new(GithubReleasesUpdater)),
            remote_on: AtomicBool::new(false),
            restarted: OnceLock::new(),
            waiting: Mutex::default(),
            found: Mutex::default(),
            interface: RwLock::default(),
        }
    }
}

impl Core {
    pub fn set_updater(&self, driver: Arc<dyn UpdateDriver>) {
        *self.updates.driver.write().unwrap() = driver;
    }

    pub(crate) fn updater(&self) -> Arc<dyn UpdateDriver> {
        self.updates.driver.read().unwrap().clone()
    }

    pub(crate) async fn check_update(&self, may_install: bool) -> Result<UpdateCheckResult> {
        let waiting = self.update_waiting();
        let found = self.updates.found.lock().unwrap().clone();
        let mut result = match found.filter(|_| waiting) {
            Some(found) => found,
            None => self.updater().check().await?,
        };
        *self.updates.found.lock().unwrap() = Some(result.clone());
        result.can_auto_install &= may_install;
        result.waiting = waiting;
        Ok(result)
    }

    fn update_waiting(&self) -> bool {
        self.updates.waiting.lock().unwrap().is_some()
    }

    /// Lets a waiting update take over. `false` when none waits.
    fn take_over(&self, takeover: Takeover) -> bool {
        let waiting = self.updates.waiting.lock().unwrap().take();
        waiting.is_some_and(|waiting| waiting.send(takeover).is_ok())
    }

    /// Installs a waiting update while the app quits, so that its next start is the new version.
    pub async fn finish_update_before_quitting(&self) {
        let (done, installed) = oneshot::channel();
        if self.take_over(Takeover::Quit(done)) {
            let _ = tokio::time::timeout(QUIT_WITHIN, installed).await;
        }
    }

    /// Resolves when a downloaded update may replace this version. While work is running, windows
    /// already move on to the new interface.
    async fn when_to_take_over(self: Arc<Self>, now: bool) -> Takeover {
        if now || !self.sessions.has_active_work() {
            return Takeover::Restart;
        }
        let (waiting, mut told) = oneshot::channel();
        *self.updates.waiting.lock().unwrap() = Some(waiting);
        let interface = self.move_to_new_interface().await;
        self.publish(ServerEvent::UpdateProgress {
            stage: "waiting".into(),
            interface,
            downloaded_bytes: 0,
            total_bytes: None,
            done: false,
            error: None,
        });
        loop {
            tokio::select! {
                takeover = &mut told => return takeover.unwrap_or(Takeover::Stop),
                () = tokio::time::sleep(Duration::from_secs(60)) => {
                    if self.unused() {
                        self.take_over(Takeover::Restart);
                    }
                }
            }
        }
    }

    async fn move_to_new_interface(&self) -> Option<String> {
        let own = Manifest::parse(crate::server::built_in(crate::interface::MANIFEST)?)?;
        let found = self.updater().feed()?.interface(&own.contract).await;
        match found {
            Ok(Some(interface)) => {
                let version = interface.manifest.version.clone();
                self.home
                    .log(&format!("Serving the interface of {version}"));
                *self.updates.interface.write().unwrap() = Some(Arc::new(interface));
                Some(version)
            }
            Ok(None) => None,
            Err(error) => {
                self.home
                    .log(&format!("Kept the interface: {}", error.message));
                None
            }
        }
    }

    #[cfg(test)]
    pub(crate) fn serve_interface(&self, interface: Interface) {
        *self.updates.interface.write().unwrap() = Some(Arc::new(interface));
    }

    pub(crate) fn new_interface(&self) -> Option<Arc<Interface>> {
        self.updates.interface.read().unwrap().clone()
    }

    pub(crate) async fn install_update(
        self: &Arc<Self>,
        params: UpdateInstallParams,
        remote_client: bool,
    ) -> Result<UpdateInstallResult> {
        let force = params.force.unwrap_or(false);
        let under_way = UpdateInstallResult {
            restarting: true,
            opened_external: false,
        };
        if self.update_waiting() {
            if !force && self.sessions.has_active_work() {
                return Err(AgentError::new(
                    ErrorCode::BackgroundWork,
                    "Active sessions or background processes are still running",
                ));
            }
            self.take_over(Takeover::Restart);
            return Ok(under_way);
        }
        let driver = self.updater();
        if driver.can_install() {
            let publisher = Arc::clone(self);
            let core = Arc::clone(self);
            let started = driver
                .install(
                    Arc::new(move |event| publisher.publish(event)),
                    Arc::new(move || Box::pin(core.clone().when_to_take_over(force))),
                )
                .await?;
            if started {
                return Ok(under_way);
            }
        }
        if remote_client {
            return Err(crate::bad_request(
                "This copy of AgyUI cannot update itself. Install the new version on that computer.",
            ));
        }
        let url = driver
            .check()
            .await?
            .release_url
            .unwrap_or_else(|| RELEASES_PAGE.to_owned());
        tokio::task::spawn_blocking(move || open::that(url))
            .await
            .map_err(internal)?
            .map_err(internal)?;
        Ok(UpdateInstallResult {
            restarting: false,
            opened_external: true,
        })
    }

    /// Called right before a new version takes over, so it comes back the way this one was.
    pub fn expect_restart(&self, window_hidden: bool) {
        let restart = Restart {
            at: now(),
            window_hidden,
            remote: self.updates.remote_on.load(Ordering::Acquire),
        };
        if let Err(error) = self
            .home
            .change_state(|state| state.restart = Some(restart))
        {
            self.home
                .log(&format!("Could not prepare the restart: {error}"));
        }
    }

    pub fn cancel_restart(&self) {
        let _ = self.home.change_state(|state| state.restart = None);
    }

    pub(crate) fn finish_restart(&self) {
        if self.home.read_state(|state| state.restart.is_none()) {
            return;
        }
        let Ok(Some(restart)) = self.home.change_state(|state| state.restart.take()) else {
            return;
        };
        if (0..RESTART_WITHIN_MS).contains(&(now() - restart.at)) {
            self.home
                .log(&format!("Restarted as {}", env!("CARGO_PKG_VERSION")));
            let _ = self.updates.restarted.set(restart);
        }
    }

    /// Whether the window was hidden when an update restarted Verre, if one just did.
    pub fn window_hidden_before_update(&self) -> Option<bool> {
        Some(self.updates.restarted.get()?.window_hidden)
    }

    pub(crate) fn remote_on_before_update(&self) -> bool {
        self.updates
            .restarted
            .get()
            .is_some_and(|restart| restart.remote)
    }

    /// A restart now would interrupt nothing and nobody.
    fn unused(&self) -> bool {
        let limit = if self.presence.any_visible() {
            UNUSED_VISIBLE
        } else {
            UNUSED_HIDDEN
        };
        self.presence.unused_for() >= limit && self.sessions.settled()
    }

    pub(crate) async fn update_worker(self: Arc<Self>) {
        let mut next_check = Instant::now();
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
            if Instant::now() < next_check
                || !self.home.settings().auto_update
                || !self.updater().can_install()
                || !self.unused()
            {
                continue;
            }
            next_check = Instant::now()
                + match self.auto_update().await {
                    Ok(()) => CHECK_EVERY,
                    Err(error) => {
                        self.home
                            .log(&format!("Automatic update failed: {}", error.message));
                        CHECK_AGAIN_AFTER_ERROR
                    }
                };
        }
    }

    /// Installs the newest release, each version at most once, so one that fails to install or
    /// does not come up as itself is not tried over and over.
    async fn auto_update(self: &Arc<Self>) -> Result<()> {
        let driver = self.updater();
        let check = driver.check().await?;
        let Some(version) = check
            .latest_version
            .filter(|_| check.available && check.can_auto_install)
        else {
            return Ok(());
        };
        if self
            .home
            .read_state(|state| state.update_tried.as_ref() == Some(&version))
        {
            return Ok(());
        }
        self.home.log(&format!(
            "Downloading {version} to install it automatically"
        ));
        let publisher = Arc::clone(self);
        let shown = AtomicBool::new(false);
        let publish = move |event: ServerEvent| {
            let ServerEvent::UpdateProgress { stage, error, .. } = &event else {
                return;
            };
            if let Some(error) = error {
                publisher
                    .home
                    .log(&format!("Automatic update stopped: {error}"));
            }
            // Clients hear about it only once Verre is about to restart.
            if stage == "installing" {
                shown.store(true, Ordering::Release);
            }
            if shown.load(Ordering::Acquire) {
                publisher.publish(event);
            }
        };
        let core = Arc::clone(self);
        let proceed = move || {
            let ready = core.home.settings().auto_update
                && core.unused()
                && core
                    .home
                    .change_state(|state| state.update_tried = Some(version.clone()))
                    .is_ok();
            let takeover = if ready {
                Takeover::Restart
            } else {
                Takeover::Stop
            };
            Box::pin(std::future::ready(takeover)) as Pin<Box<dyn Future<Output = _> + Send>>
        };
        driver
            .install(Arc::new(publish), Arc::new(proceed))
            .await
            .map(|_| ())
    }
}

pub fn normalize_version(version: &str) -> &str {
    version.trim().trim_start_matches(['v', 'V'])
}

#[derive(PartialEq, Eq)]
struct SemVer<'a> {
    core: (u64, u64, u64),
    pre: Option<&'a str>,
}

fn parse_semver(raw: &str) -> Option<SemVer<'_>> {
    let stripped = normalize_version(raw).split('+').next()?;
    let (core_str, pre) = match stripped.split_once('-') {
        Some((core, pre)) if !pre.is_empty() => (core, Some(pre)),
        Some((_, _)) => return None,
        None => (stripped, None),
    };
    let mut parts = core_str.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some(SemVer {
        core: (major, minor, patch),
        pre,
    })
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    let (Some(cur), Some(cand)) = (parse_semver(current), parse_semver(candidate)) else {
        return false;
    };
    if cand.core != cur.core {
        return cand.core > cur.core;
    }
    match (cur.pre, cand.pre) {
        (None, None) => false,
        (Some(_), None) => true,
        (None, Some(_)) => false,
        (Some(a), Some(b)) => compare_prerelease(b, a).is_gt(),
    }
}

fn compare_prerelease(left: &str, right: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;

    let mut left_parts = left.split('.');
    let mut right_parts = right.split('.');
    loop {
        match (left_parts.next(), right_parts.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(l), Some(r)) => {
                let ord = match (l.parse::<u64>(), r.parse::<u64>()) {
                    (Ok(ln), Ok(rn)) => ln.cmp(&rn),
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    (Err(_), Err(_)) => l.cmp(r),
                };
                if ord != Ordering::Equal {
                    return ord;
                }
            }
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use verre_proto::{rpc::SettingsUpdateParams, ThreadStatus};

    use super::*;
    use crate::{home::Home, registry::Registry};

    #[derive(Default)]
    struct StubUpdater {
        installs: AtomicU64,
        busy_after_download: Option<Arc<dyn Fn() + Send + Sync>>,
        manual_only: bool,
        feed: Option<(String, String)>,
    }

    /// Longer than any wait for running work in these tests.
    async fn eventually(what: &str, mut done: impl FnMut() -> bool) {
        for _ in 0..500 {
            if done() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("never: {what}");
    }

    impl UpdateDriver for Arc<StubUpdater> {
        fn can_install(&self) -> bool {
            !self.manual_only
        }

        fn feed(&self) -> Option<Feed> {
            let (manifest, key) = self.feed.clone()?;
            Some(Feed { manifest, key })
        }

        fn check(&self) -> UpdateFuture<'_, UpdateCheckResult> {
            Box::pin(async {
                Ok(UpdateCheckResult {
                    current_version: "0.3.0".into(),
                    latest_version: Some("0.3.1".into()),
                    available: true,
                    can_auto_install: true,
                    ..UpdateCheckResult::default()
                })
            })
        }

        fn install(&self, publish: Publish, proceed: Proceed) -> UpdateFuture<'_, bool> {
            let stub = Arc::clone(self);
            Box::pin(async move {
                tokio::spawn(async move {
                    let progress = Progress::start(publish);
                    if let Some(busy) = &stub.busy_after_download {
                        busy();
                    }
                    let takeover = proceed().await;
                    if matches!(takeover, Takeover::Stop) {
                        return progress.failed("busy".into());
                    }
                    stub.installs.fetch_add(1, Ordering::AcqRel);
                    progress.installing();
                });
                Ok(true)
            })
        }
    }

    fn core() -> (tempfile::TempDir, Arc<Core>) {
        let root = tempfile::tempdir().unwrap();
        let home = Home::open(root.path().join(".agy-ui"), root.path().into()).unwrap();
        (root, Core::new(home, Registry::default()))
    }

    async fn turn_on(core: &Arc<Core>) {
        core.update_settings(SettingsUpdateParams {
            patch: serde_json::json!({"autoUpdate": true}),
        })
        .await
        .unwrap();
    }

    async fn minutes(count: u64) {
        for _ in 0..count {
            tokio::time::advance(Duration::from_secs(60)).await;
            for _ in 0..20 {
                tokio::task::yield_now().await;
            }
        }
    }

    fn running(core: &Arc<Core>) {
        core.sessions
            .insert_test_status(core, "t-run", ThreadStatus::Running);
    }

    async fn install(core: &Arc<Core>, force: Option<bool>) -> Result<UpdateInstallResult> {
        core.install_update(UpdateInstallParams { force }, false)
            .await
    }

    #[tokio::test]
    async fn an_update_waits_for_running_work_unless_forced() {
        let (_root, core) = core();
        let driver = Arc::new(StubUpdater::default());
        core.set_updater(Arc::new(driver.clone()));
        let installs = || driver.installs.load(Ordering::Acquire);
        install(&core, None).await.unwrap();
        eventually("nothing ran", || installs() == 1).await;

        running(&core);
        install(&core, Some(true)).await.unwrap();
        eventually("forced", || installs() == 2).await;

        let mut events = core.events.subscribe();
        assert!(!core.check_update(true).await.unwrap().waiting);
        install(&core, None).await.unwrap();
        eventually("waiting", || core.update_waiting()).await;
        let waiting = core.check_update(true).await.unwrap();
        assert!(waiting.waiting && waiting.available);
        let stages = async {
            loop {
                let event = events.recv().await.unwrap();
                if matches!(&*event, ServerEvent::UpdateProgress { stage, interface: None, .. } if stage == "waiting")
                {
                    break;
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(5), stages)
            .await
            .unwrap();
        let blocked = install(&core, None).await.unwrap_err();
        assert_eq!(blocked.code, ErrorCode::BackgroundWork);
        assert_eq!(installs(), 2);

        core.sessions
            .insert_test_status(&core, "t-run", ThreadStatus::Idle);
        install(&core, None).await.unwrap();
        eventually("the work ended", || installs() == 3).await;
        assert!(!core.update_waiting());
    }

    #[tokio::test]
    async fn work_that_starts_during_the_download_is_waited_for() {
        let (_root, core) = core();
        let weak = Arc::downgrade(&core);
        let driver = Arc::new(StubUpdater {
            busy_after_download: Some(Arc::new(move || running(&weak.upgrade().unwrap()))),
            ..StubUpdater::default()
        });
        core.set_updater(Arc::new(driver.clone()));
        install(&core, None).await.unwrap();
        eventually("waiting", || core.update_waiting()).await;
        assert_eq!(driver.installs.load(Ordering::Acquire), 0);
        core.finish_update_before_quitting().await;
        eventually("quitting", || driver.installs.load(Ordering::Acquire) == 1).await;
    }

    #[tokio::test(start_paused = true)]
    async fn a_waiting_update_takes_over_once_nobody_needs_the_app() {
        let (_root, core) = core();
        let driver = Arc::new(StubUpdater::default());
        core.set_updater(Arc::new(driver.clone()));
        let installs = || driver.installs.load(Ordering::Acquire);
        running(&core);
        install(&core, None).await.unwrap();
        minutes(24 * 60).await;
        assert_eq!(installs(), 0, "never while something runs");
        core.sessions
            .insert_test_status(&core, "t-run", ThreadStatus::Idle);
        core.presence.used();
        minutes(9).await;
        assert_eq!(installs(), 0, "someone just used it");
        minutes(3).await;
        assert_eq!(installs(), 1);
    }

    /// Signs like `minisign -l`, wrapped in base64 the way the Tauri signer writes its files.
    pub(crate) fn sign(key: &Ed25519KeyPair, data: &[u8]) -> String {
        let signature = key.sign(data);
        let comment = "timestamp:1";
        let global = key.sign(&[signature.as_ref(), comment.as_bytes()].concat());
        let signature = [b"Ed".as_slice(), &[7; 8], signature.as_ref()].concat();
        STANDARD.encode(format!(
            "untrusted comment: signature\n{}\ntrusted comment: {comment}\n{}\n",
            STANDARD.encode(signature),
            STANDARD.encode(global)
        ))
    }

    pub(crate) fn public_key(key: &Ed25519KeyPair) -> String {
        let public = [b"Ed".as_slice(), &[7; 8], key.public_key().as_ref()].concat();
        STANDARD.encode(format!(
            "untrusted comment: public key\n{}\n",
            STANDARD.encode(public)
        ))
    }

    #[tokio::test]
    async fn a_new_interface_has_to_be_signed_newer_and_fit_this_core() {
        use crate::interface::tests::pack;
        use axum::{routing::get, Json, Router};

        let key = Ed25519KeyPair::from_seed_unchecked(&[9; 32]).unwrap();
        let public = public_key(&key);
        let offer = |version: &str, signed: Option<&[u8]>| {
            let manifest = format!(r#"{{"version":"{version}","contract":"ours"}}"#);
            let archive = pack(&[("interface.json", &manifest), ("index.html", "new page")]);
            let signature = sign(&key, signed.unwrap_or(&archive));
            let public = public.clone();
            async move {
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                let address = listener.local_addr().unwrap();
                let release = serde_json::json!({"version": "99.0.0", "platforms": {
                    "interface": {"signature": signature, "url": format!("http://{address}/interface")}
                }});
                let app = Router::new()
                    .route("/latest.json", get(move || async move { Json(release) }))
                    .route("/interface", get(move || async move { archive }));
                tokio::spawn(async move { axum::serve(listener, app).await });
                Feed {
                    manifest: format!("http://{address}/latest.json"),
                    key: public,
                }
            }
        };
        let feed = offer("99.0.0", None).await;
        let interface = feed.interface("ours").await.unwrap().unwrap();
        assert_eq!(interface.file("index.html").unwrap(), "new page");
        assert!(feed.interface("another").await.unwrap().is_none());
        let older = offer("0.0.1", None).await;
        assert!(older.interface("ours").await.unwrap().is_none());
        let forged = offer("99.0.0", Some(b"something else")).await;
        let error = forged.interface("ours").await.unwrap_err();
        assert!(error.message.contains("signature"), "{}", error.message);
    }

    #[tokio::test]
    async fn a_remote_client_never_opens_a_browser_on_the_host() {
        let (_root, core) = core();
        core.set_updater(Arc::new(Arc::new(StubUpdater {
            manual_only: true,
            ..StubUpdater::default()
        })));
        let refused = core
            .install_update(UpdateInstallParams::default(), true)
            .await
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::BadRequest);
    }

    #[tokio::test(start_paused = true)]
    async fn automatic_updates_wait_for_the_switch_and_a_quiet_moment_and_try_once() {
        let (_root, core) = core();
        let driver = Arc::new(StubUpdater::default());
        core.set_updater(Arc::new(driver.clone()));
        let installs = || driver.installs.load(Ordering::Acquire);
        let worker = tokio::spawn(core.clone().update_worker());
        minutes(60).await;
        assert_eq!(installs(), 0, "off by default");

        turn_on(&core).await;
        core.sessions
            .insert_test_status(&core, "t-run", ThreadStatus::Running);
        minutes(5).await;
        assert_eq!(installs(), 0, "never while something runs");

        core.sessions
            .insert_test_status(&core, "t-run", ThreadStatus::Idle);
        core.presence.used();
        minutes(9).await;
        assert_eq!(installs(), 0, "someone just used it");
        minutes(2).await;
        assert_eq!(installs(), 1);
        minutes(24 * 60).await;
        assert_eq!(installs(), 1, "the same version is not tried again");
        worker.abort();
    }

    #[test]
    fn a_restart_marker_is_used_once_and_expires() {
        let (root, core) = core();
        core.updates.remote_on.store(true, Ordering::Release);
        core.expect_restart(true);
        core.finish_restart();
        assert_eq!(core.window_hidden_before_update(), Some(true));
        assert!(core.remote_on_before_update());
        assert!(core.home.read_state(|state| state.restart.is_none()));
        drop(core);

        let home = Home::open(root.path().join(".agy-ui"), root.path().into()).unwrap();
        let core = Core::new(home, Registry::default());
        core.expect_restart(true);
        core.home
            .change_state(|state| {
                state.restart.as_mut().unwrap().at -= RESTART_WITHIN_MS;
            })
            .unwrap();
        core.finish_restart();
        assert_eq!(core.window_hidden_before_update(), None);
        assert!(!core.remote_on_before_update());
    }

    #[test]
    fn semver_comparison_handles_tags_and_prereleases() {
        assert!(is_newer_version("0.3.0", "0.3.1"));
        assert!(is_newer_version("0.3.0", "v0.4.0"));
        assert!(is_newer_version("0.3.0-rc.1", "0.3.0"));
        assert!(is_newer_version("0.3.0-beta.2", "0.3.0-beta.10"));
        assert!(!is_newer_version("0.3.0", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "v0.3.0"));
        assert!(!is_newer_version("0.3.0", "0.3.0-rc.1"));
        assert!(!is_newer_version("0.3.1", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "not-a-version"));
    }

    #[test]
    fn release_highlights_keep_the_changes_and_drop_downloads() {
        let published = "## What's changed\n\n- Keep the timeline pinned.\n- Add **find** in `thread`.\n\n## Downloads\n\n| Platform | Download |\n|---|---|\n| **Windows** | [setup.exe](https://example.com) |\n\n<details>\n<summary>CLI</summary>\n\n- **Windows CLI:** [cli.exe](https://example.com)\n\n</details>\n";
        assert_eq!(
            release_highlights(published).as_deref(),
            Some("- Keep the timeline pinned.\n- Add **find** in `thread`.")
        );
        let nested = "Intro line.\n\n## What’s New\n### Search\n- Prefix matching.\n### Links\n- Open on click.\n\n**Full Changelog**: https://github.com/o/r/compare/v1...v2\n## Downloads\n- file";
        assert_eq!(
            release_highlights(nested).as_deref(),
            Some("### Search\n- Prefix matching.\n### Links\n- Open on click.")
        );
        assert_eq!(
            release_highlights("Fixed a crash.\n\n## Downloads\n| a | b |").as_deref(),
            Some("Fixed a crash.")
        );
        assert_eq!(
            release_highlights("## Downloads\n| a | b |\n<details>x</details>"),
            None
        );
        assert_eq!(release_highlights("   "), None);
        assert_eq!(
            release_highlights("#hashtag stays\n- item").as_deref(),
            Some("#hashtag stays\n- item")
        );
        let tricky = "## What's new\r\n- Run it:\r\n```sh\r\n# example\r\necho '<details>'\r\n```\r\n- See https://github.com/o/r/compare/a...b for the diff.\r\n### Downloads\r\n- setup.exe\r\n## Other\r\n- skipped";
        assert_eq!(
            release_highlights(tricky).as_deref(),
            Some("- Run it:\n```sh\n# example\necho '<details>'\n```\n- See https://github.com/o/r/compare/a...b for the diff.")
        );
        assert_eq!(
            release_highlights(
                "## Highlights\n- one\n<details>\n<summary>more</summary>\n- hidden\n## Downloads"
            )
            .as_deref(),
            Some("- one")
        );
        let unfilled =
            "## What's changed\n\n<!-- List the user-visible changes here. -->\n\n## Downloads\n| a | b |";
        assert_eq!(release_highlights(unfilled), None);
    }
}
