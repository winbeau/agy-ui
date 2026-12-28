//! Read-only reader for Antigravity CLI Swarm boards under
//! `~/.gemini/antigravity-cli/brain/<session_id>/.system_generated/swarm/`.
//!
//! Strictly read-only: never writes, creates, or mutates any file in Antigravity's store.

use std::{
    fs,
    io::{BufRead, BufReader},
    path::{Component, Path, PathBuf},
};

use serde_json::Value;
use verre_agent_api::{AgentError, Result};
use verre_proto::rpc::{
    ErrorCode, SwarmArtifact, SwarmMember, SwarmMessage, SwarmPlanGroup, SwarmSnapshot,
    SwarmSummary,
};

use crate::{
    activity::{self, plain_line},
    internal, mtime_ms,
    transcript::{cut, now_ms, transcript_path, FileCache},
    valid_id,
};

const MAX_ARTIFACT_BYTES: u64 = 10 * 1024 * 1024;
const BRIEF_CHARS: usize = 160;
const LAST_POST_CHARS: usize = 400;

static BOARD_STATS: FileCache<(u64, u32)> = FileCache::new(64);
static ROSTERS: FileCache<Vec<SwarmMember>> = FileCache::new(64);

/// What the live watcher compares to notice that a swarm changed.
#[derive(Debug, Clone, PartialEq)]
pub struct SwarmHead {
    pub last_seq: u64,
    /// Newest activity in ms, the members' transcripts included.
    pub updated_at: i64,
    /// Members whose transcript has been quiet long enough for a failed step, or for silence, to
    /// count. No transcript changes when that happens, nor when a member compacts its context.
    quiet: (usize, usize),
    compacting: usize,
}

/// Normalize either `antigravity:<uuid>` or `<uuid>` into a validated raw session id.
pub fn normalize_session_id(raw: &str) -> Result<&str> {
    let trimmed = raw.trim();
    let id = trimmed.strip_prefix("antigravity:").unwrap_or(trimmed);
    if !valid_id(id) {
        return Err(AgentError::new(
            ErrorCode::BadRequest,
            "Invalid Antigravity session id",
        ));
    }
    Ok(id)
}

pub fn brain_dir(cli_root: &Path, session_id: &str) -> Result<PathBuf> {
    let id = normalize_session_id(session_id)?;
    Ok(cli_root.join("brain").join(id))
}

pub fn swarm_dir(cli_root: &Path, session_id: &str) -> Result<PathBuf> {
    Ok(brain_dir(cli_root, session_id)?
        .join(".system_generated")
        .join("swarm"))
}

/// State of a swarm for change detection. Unchanged files are only looked up, never read.
pub fn swarm_head(cli_root: &Path, session_id: &str) -> Option<SwarmHead> {
    let dir = swarm_dir(cli_root, session_id).ok()?;
    if !dir.is_dir() {
        return None;
    }
    let now = now_ms();
    let mut updated_at = latest_swarm_mtime(&dir);
    let mut quiet = (0, 0);
    let mut compacting = 0;
    for member in roster(&dir) {
        let Some(at) = transcript_mtime(cli_root, &member) else {
            continue;
        };
        updated_at = updated_at.max(at);
        if !member.killed {
            quiet.0 += usize::from(now - at >= activity::SETTLED_MS);
            quiet.1 += usize::from(now - at > activity::STUCK_MS);
            compacting += member.conversation_id.as_deref().map_or(0, |id| {
                usize::from(activity::compacting(cli_root, id, now - at, now))
            });
        }
    }
    Some(SwarmHead {
        last_seq: board_stats(&dir).0,
        updated_at,
        quiet,
        compacting,
    })
}

fn board_stats(dir: &Path) -> (u64, u32) {
    BOARD_STATS
        .get(&dir.join("board.jsonl"), |path| Ok(scan_board_stats(path)))
        .map_or((0, 0), |(_, stats)| *stats)
}

/// The members as `members.json` lists them, without their activity.
fn roster(dir: &Path) -> Vec<SwarmMember> {
    ROSTERS
        .get(&dir.join("members.json"), |path| {
            Ok(parse_members(read_json(path).as_ref()))
        })
        .map(|(_, members)| members.to_vec())
        .unwrap_or_default()
}

fn transcript_mtime(cli_root: &Path, member: &SwarmMember) -> Option<i64> {
    mtime_ms(&transcript_path(
        cli_root,
        member.conversation_id.as_deref()?,
    )?)
}

/// Fills in what the members' transcripts say. Returns how many are at work and their newest
/// activity.
fn observe(cli_root: &Path, members: &mut [SwarmMember]) -> (u32, i64) {
    let now = now_ms();
    let mut active = 0;
    let mut newest = 0;
    for member in members {
        let observed = member
            .conversation_id
            .as_deref()
            .and_then(|id| activity::of_member(cli_root, id, member.killed, now));
        active += u32::from(match &observed {
            Some(observed) => observed.working,
            None => !member.killed && is_member_active(member),
        });
        member.activity = observed.map(|observed| observed.activity);
        if let Some(activity) = &member.activity {
            newest = newest.max(activity.updated_at);
        }
    }
    (active, newest)
}

/// Lists all Antigravity CLI sessions that contain a Swarm board directory, newest first.
pub fn list_swarms(cli_root: &Path) -> Result<Vec<SwarmSummary>> {
    let brain_root = cli_root.join("brain");
    let entries = match fs::read_dir(&brain_root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(internal(error)),
    };

    let mut swarms = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(session_id) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !valid_id(session_id) {
            continue;
        }
        let dir = path.join(".system_generated").join("swarm");
        if !dir.is_dir() {
            continue;
        }
        if let Some(summary) = read_summary(cli_root, session_id, &dir) {
            swarms.push(summary);
        }
    }

    swarms.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.session_id.cmp(&b.session_id))
    });
    Ok(swarms)
}

/// Loads a structured snapshot of a single Swarm board, optionally returning only messages
/// with `seq > after_seq` or capped to the last `limit` messages.
pub fn get_swarm(
    cli_root: &Path,
    raw_session_id: &str,
    after_seq: Option<u64>,
    limit: Option<u32>,
) -> Result<SwarmSnapshot> {
    let session_id = normalize_session_id(raw_session_id)?.to_owned();
    let bdir = cli_root.join("brain").join(&session_id);
    let dir = bdir.join(".system_generated").join("swarm");
    if !dir.is_dir() {
        return Ok(SwarmSnapshot {
            exists: false,
            session_id,
            swarm_id: None,
            title: None,
            backend: None,
            created_at: None,
            updated_at: 0,
            goal: None,
            groups: Vec::new(),
            raw_plan: None,
            members: Vec::new(),
            messages: Vec::new(),
            last_seq: 0,
            total_messages: 0,
            artifacts: list_artifacts(&bdir),
        });
    }

    let swarm_meta = read_json(&dir.join("swarm.json"));
    let members_json = read_json(&dir.join("members.json"));
    let plan_json = read_json(&dir.join("plan.json"));

    let swarm_id = swarm_meta
        .as_ref()
        .and_then(|v| str_field(v, "swarm_id"))
        .or_else(|| Some(session_id.clone()));
    let backend = swarm_meta.as_ref().and_then(|v| str_field(v, "backend"));
    let created_at = swarm_meta.as_ref().and_then(|v| str_field(v, "created_at"));

    let title = members_json.as_ref().and_then(|v| str_field(v, "title"));
    let mut members = parse_members(members_json.as_ref());
    let (_, newest_activity) = observe(cli_root, &mut members);
    let (goal, groups) = parse_plan(plan_json.as_ref());

    let all_messages = parse_board(&dir.join("board.jsonl"));
    for member in &mut members {
        member.brief = all_messages
            .iter()
            .filter(|message| message.kind.as_deref() == Some("brief"))
            .find_map(|message| {
                let (names, text) = addressed_to(&message.text);
                names
                    .contains(&&*member.name)
                    .then(|| plain_line(text, BRIEF_CHARS))?
            });
        member.last_post = all_messages
            .iter()
            .rev()
            .find(|message| message.agent == member.name)
            .map(|message| SwarmMessage {
                text: cut(&message.text, LAST_POST_CHARS),
                ..message.clone()
            });
    }
    let total_messages = all_messages.len() as u32;
    let last_seq = all_messages.last().map(|m| m.seq).unwrap_or(0);

    let mut messages: Vec<SwarmMessage> = match after_seq {
        Some(after) => all_messages.into_iter().filter(|m| m.seq > after).collect(),
        None => all_messages,
    };
    if let Some(limit) = limit {
        let cap = limit.clamp(1, 5000) as usize;
        if messages.len() > cap {
            let drop = messages.len() - cap;
            messages.drain(..drop);
        }
    }

    Ok(SwarmSnapshot {
        exists: true,
        session_id,
        swarm_id,
        title,
        backend,
        created_at,
        updated_at: latest_swarm_mtime(&dir).max(newest_activity),
        goal,
        groups,
        raw_plan: plan_json,
        members,
        messages,
        last_seq,
        total_messages,
        artifacts: list_artifacts(&bdir),
    })
}

/// Safely reads an artifact or screenshot file inside `brain/<session_id>/`.
pub fn read_artifact_bytes(
    cli_root: &Path,
    raw_session_id: &str,
    rel_path: &str,
) -> Result<(String, Vec<u8>)> {
    let session_id = normalize_session_id(raw_session_id)?;
    let rel = Path::new(rel_path);
    if rel.is_absolute()
        || rel.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        })
    {
        return Err(AgentError::new(
            ErrorCode::BadRequest,
            "Artifact path must stay inside the session brain directory",
        ));
    }
    let root = cli_root.join("brain").join(session_id);
    let target = root.join(rel);
    let canon_root = fs::canonicalize(&root)
        .map_err(|_| AgentError::new(ErrorCode::NotFound, "Session brain directory not found"))?;
    let canon_target = fs::canonicalize(&target)
        .map_err(|_| AgentError::new(ErrorCode::NotFound, "Artifact not found"))?;
    if !canon_target.starts_with(&canon_root) || !canon_target.is_file() {
        return Err(AgentError::new(
            ErrorCode::BadRequest,
            "Artifact path resolves outside the session brain directory",
        ));
    }
    let meta = fs::metadata(&canon_target).map_err(internal)?;
    if meta.len() > MAX_ARTIFACT_BYTES {
        return Err(AgentError::new(
            ErrorCode::BadRequest,
            "Artifact exceeds 10 MiB read limit",
        ));
    }
    let bytes = fs::read(&canon_target).map_err(internal)?;
    let normalized = canon_target
        .strip_prefix(&canon_root)
        .unwrap_or(rel)
        .to_string_lossy()
        .replace('\\', "/");
    Ok((normalized, bytes))
}

fn read_summary(cli_root: &Path, session_id: &str, dir: &Path) -> Option<SwarmSummary> {
    let swarm_meta = read_json(&dir.join("swarm.json"));
    let members_json = read_json(&dir.join("members.json"));
    let plan_json = read_json(&dir.join("plan.json"));

    let mut members = parse_members(members_json.as_ref());
    let (active_count, newest_activity) = observe(cli_root, &mut members);
    let member_count = members.len() as u32;

    let (last_seq, message_count) = board_stats(dir);
    let title = members_json
        .as_ref()
        .and_then(|v| str_field(v, "title"))
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("Swarm {}", &session_id[..session_id.len().min(8)]));
    let (goal, _) = parse_plan(plan_json.as_ref());

    Some(SwarmSummary {
        session_id: session_id.to_owned(),
        swarm_id: swarm_meta
            .as_ref()
            .and_then(|v| str_field(v, "swarm_id"))
            .unwrap_or_else(|| session_id.to_owned()),
        title,
        goal,
        backend: swarm_meta.as_ref().and_then(|v| str_field(v, "backend")),
        created_at: swarm_meta.as_ref().and_then(|v| str_field(v, "created_at")),
        updated_at: latest_swarm_mtime(dir).max(newest_activity),
        member_count,
        active_count,
        message_count,
        last_seq,
    })
}

fn is_member_active(member: &SwarmMember) -> bool {
    let phase = member.phase.as_deref().unwrap_or("").to_ascii_lowercase();
    let desired = member
        .desired_state
        .as_deref()
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(phase.as_str(), "working" | "running" | "active")
        || matches!(desired.as_str(), "working" | "running" | "active")
}

fn read_json(path: &Path) -> Option<Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn parse_members(value: Option<&Value>) -> Vec<SwarmMember> {
    let Some(map) = value
        .and_then(|v| v.get("members"))
        .and_then(Value::as_object)
    else {
        return Vec::new();
    };
    let mut out = Vec::with_capacity(map.len());
    for (name, info) in map {
        out.push(SwarmMember {
            name: name.clone(),
            conversation_id: str_field(info, "conversation_id"),
            role: str_field(info, "role").unwrap_or_else(|| "worker".into()),
            phase: str_field(info, "phase"),
            desired_state: str_field(info, "desired_state"),
            model: str_field(info, "model"),
            desired_model: str_field(info, "desired_model"),
            applied_model: str_field(info, "applied_model"),
            workspace_mode: str_field(info, "workspace_mode"),
            wake_mode: str_field(info, "wake_mode"),
            wait_since: info.get("wait_since").and_then(Value::as_u64),
            last_read_seq: info.get("last_read_seq").and_then(Value::as_u64),
            killed: info.get("killed").and_then(Value::as_bool).unwrap_or(false),
            activity: None,
            brief: None,
            last_post: None,
        });
    }
    out.sort_by(|a, b| {
        let a_coord = a.role == "coordinator" || a.name == "coordinator";
        let b_coord = b.role == "coordinator" || b.name == "coordinator";
        b_coord
            .cmp(&a_coord)
            .then_with(|| a.killed.cmp(&b.killed))
            .then_with(|| a.name.cmp(&b.name))
    });
    out
}

/// The names a message starts with, and the message without them. A name further on is only talked
/// about.
fn addressed_to(text: &str) -> (Vec<&str>, &str) {
    let mut names = Vec::new();
    let mut rest = text.trim_start();
    while let Some(mention) = rest.strip_prefix('@') {
        let name = mention
            .find(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
            .unwrap_or(mention.len());
        if name == 0 {
            break;
        }
        names.push(&mention[..name]);
        rest = mention[name..].trim_start_matches([',', ':', ' ', '\t', '\n', '\r']);
    }
    (names, rest)
}

fn parse_plan(value: Option<&Value>) -> (Option<String>, Vec<SwarmPlanGroup>) {
    let Some(v) = value else {
        return (None, Vec::new());
    };
    let goal = str_field(v, "goal").or_else(|| {
        let goal = v.get("goal")?;
        let parts: Vec<_> = ["title", "line"]
            .into_iter()
            .filter_map(|key| str_field(goal, key))
            .collect();
        (!parts.is_empty()).then(|| parts.join("\n\n"))
    });
    let list = v
        .get("groups")
        .and_then(Value::as_array)
        .or_else(|| v.get("threads").and_then(Value::as_array));
    let mut groups = Vec::new();
    if let Some(items) = list {
        for item in items {
            let name = str_field(item, "name")
                .or_else(|| str_field(item, "title"))
                .unwrap_or_else(|| "Group".into());
            groups.push(SwarmPlanGroup {
                name,
                status: str_field(item, "status"),
                owner: str_field(item, "owner").or_else(|| str_field(item, "agent")),
                detail: str_field(item, "detail").or_else(|| str_field(item, "summary")),
            });
        }
    }
    (goal, groups)
}

fn parse_board(path: &Path) -> Vec<SwarmMessage> {
    let Ok(file) = fs::File::open(path) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for line in BufReader::new(file)
        .lines()
        .map_while(std::result::Result::ok)
    {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let seq = v
            .get("seq")
            .and_then(Value::as_u64)
            .unwrap_or((out.len() + 1) as u64);
        let agent = str_field(&v, "agent").unwrap_or_else(|| "unknown".into());
        let text = v
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let mentions = extract_mentions(&text);
        out.push(SwarmMessage {
            seq,
            agent,
            text,
            time: str_field(&v, "time"),
            kind: str_field(&v, "kind"),
            request_id: str_field(&v, "request_id"),
            mentions,
        });
    }
    out
}

fn scan_board_stats(path: &Path) -> (u64, u32) {
    let Ok(file) = fs::File::open(path) else {
        return (0, 0);
    };
    let mut count = 0u32;
    let mut last_seq = 0u64;
    for line in BufReader::new(file)
        .lines()
        .map_while(std::result::Result::ok)
    {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        count += 1;
        if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
            if let Some(seq) = v.get("seq").and_then(Value::as_u64) {
                last_seq = last_seq.max(seq);
            }
        }
    }
    if last_seq == 0 && count > 0 {
        last_seq = u64::from(count);
    }
    (last_seq, count)
}

fn extract_mentions(text: &str) -> Vec<String> {
    let mut mentions = Vec::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'@'
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_')
        {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len()
                && (bytes[end].is_ascii_alphanumeric() || bytes[end] == b'-' || bytes[end] == b'_')
            {
                end += 1;
            }
            if end > start {
                let candidate = &text[start..end];
                if !mentions.iter().any(|m| m == candidate) {
                    mentions.push(candidate.to_owned());
                }
            }
            i = end;
        } else {
            i += 1;
        }
    }
    mentions
}

fn latest_swarm_mtime(dir: &Path) -> i64 {
    let mut latest = mtime_ms(dir).unwrap_or(0);
    for name in ["board.jsonl", "members.json", "plan.json", "swarm.json"] {
        if let Some(ms) = mtime_ms(&dir.join(name)) {
            latest = latest.max(ms);
        }
    }
    latest
}

fn list_artifacts(brain_dir: &Path) -> Vec<SwarmArtifact> {
    let mut out = Vec::new();
    collect_artifacts(brain_dir, brain_dir, 0, &mut out);
    out.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.rel_path.cmp(&b.rel_path))
    });
    out
}

fn collect_artifacts(root: &Path, dir: &Path, depth: usize, out: &mut Vec<SwarmArtifact>) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if depth == 0 && matches!(name, "scratch" | "artifacts" | "screenshots") {
                collect_artifacts(root, &path, depth + 1, out);
            }
            continue;
        }
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let kind = match ext.as_str() {
            "md" | "markdown" => "markdown",
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" => "image",
            "json" | "jsonl" => "json",
            _ => continue,
        };
        if name.ends_with(".resolved") || name.ends_with(".metadata.json") {
            continue;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        let rel_path = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        out.push(SwarmArtifact {
            name: name.to_owned(),
            rel_path,
            path: path.to_string_lossy().into_owned(),
            kind: kind.to_owned(),
            size_bytes: meta.len(),
            updated_at: mtime_ms(&path).unwrap_or(0),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_swarm_layout_and_mentions() {
        let tmp = tempfile::tempdir().unwrap();
        let sid = "fb30b1d5-9a78-4404-8acb-1e129992d154";
        let sdir = tmp
            .path()
            .join("brain")
            .join(sid)
            .join(".system_generated")
            .join("swarm");
        fs::create_dir_all(&sdir).unwrap();
        fs::write(
            sdir.join("swarm.json"),
            r#"{"version":1,"backend":"local","swarm_id":"fb30b1d5-9a78-4404-8acb-1e129992d154","created_at":"2026-12-06T03:13:58Z"}"#,
        )
        .unwrap();
        fs::write(
            sdir.join("plan.json"),
            r#"{"goal":"Ship GUI","groups":[{"name":"Frontend","status":"in_progress","owner":"ui-1","detail":"Build Swarm pane"}]}"#,
        )
        .unwrap();
        fs::write(
            sdir.join("members.json"),
            r#"{"title":"GUI Sprint","members":{"ui-1":{"conversation_id":"c2","role":"worker","phase":"working","model":"gemini-4-neon-high","killed":false},"coordinator":{"conversation_id":"c1","role":"coordinator","phase":"running","model":"gemini-4-neon-high","killed":false}}}"#,
        )
        .unwrap();
        fs::write(
            sdir.join("board.jsonl"),
            "{\"seq\":1,\"agent\":\"coordinator\",\"text\":\"@ui-1 please build the sidebar\",\"time\":\"2026-12-06 03:14:00\",\"kind\":\"brief\"}\n{\"seq\":2,\"agent\":\"ui-1\",\"text\":\"@coordinator done!\",\"time\":\"2026-12-06 03:15:00\",\"kind\":\"post\"}\n",
        )
        .unwrap();
        fs::write(
            tmp.path().join("brain").join(sid).join("walkthrough.md"),
            "# Walkthrough\n",
        )
        .unwrap();

        let listed = list_swarms(tmp.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "GUI Sprint");
        assert_eq!(listed[0].member_count, 2);
        assert_eq!(listed[0].active_count, 2);
        assert_eq!(listed[0].last_seq, 2);

        let snap = get_swarm(tmp.path(), &format!("antigravity:{sid}"), Some(1), None).unwrap();
        assert!(snap.exists);
        assert_eq!(snap.members[0].name, "coordinator");
        assert_eq!(snap.messages.len(), 1);
        assert_eq!(snap.messages[0].seq, 2);
        assert_eq!(snap.messages[0].mentions, vec!["coordinator"]);
        assert_eq!(snap.artifacts.len(), 1);
        assert_eq!(snap.artifacts[0].name, "walkthrough.md");
        assert!(Path::new(&snap.artifacts[0].path).is_file());

        let (rel, bytes) = read_artifact_bytes(tmp.path(), sid, "walkthrough.md").unwrap();
        assert_eq!(rel, "walkthrough.md");
        assert_eq!(bytes, b"# Walkthrough\n");
        assert!(read_artifact_bytes(tmp.path(), sid, "../escape.txt").is_err());
    }
    #[test]
    fn members_show_their_work_and_the_watcher_notices_it() {
        let tmp = tempfile::tempdir().unwrap();
        let (coordinator, worker) = ("c0ffee00-0000", "c0ffee00-0001");
        let generated = |id: &str| tmp.path().join("brain").join(id).join(".system_generated");
        let sdir = generated(coordinator).join("swarm");
        fs::create_dir_all(&sdir).unwrap();
        fs::write(
            sdir.join("plan.json"),
            r#"{"goal":{"title":"Ship it","line":"In small steps."}}"#,
        )
        .unwrap();
        fs::write(
            sdir.join("members.json"),
            format!(
                r#"{{"members":{{"coordinator":{{"conversation_id":"{coordinator}","role":"coordinator","phase":"working"}},"ui-1":{{"conversation_id":"{worker}","phase":"working"}},"gone":{{"conversation_id":"missing","killed":true,"phase":"working"}}}}}}"#
            ),
        )
        .unwrap();
        let long = "word ".repeat(200);
        let board: String = [
            serde_json::json!({"seq": 1, "agent": "coordinator", "kind": "brief", "text": "@ui-1 @ui-1:\n\n## You own **the sidebar**\nReport to @coordinator"}),
            serde_json::json!({"seq": 2, "agent": "ui-1", "text": "first"}),
            serde_json::json!({"seq": 3, "agent": "ui-1", "text": long}),
        ]
        .iter()
        .map(|message| format!("{message}\n"))
        .collect();
        fs::write(sdir.join("board.jsonl"), board).unwrap();
        let transcript = |id: &str, rows: &str| {
            fs::create_dir_all(generated(id).join("logs")).unwrap();
            fs::write(generated(id).join("logs/transcript.jsonl"), rows).unwrap();
        };
        transcript(
            coordinator,
            r#"{"step_index":4,"type":"PLANNER_RESPONSE","status":"DONE","content":"All set."}"#,
        );
        transcript(
            worker,
            r#"{"step_index":8,"type":"PLANNER_RESPONSE","status":"DONE","tool_calls":[{"name":"edit_file","args":{"Path":"\"/a/app.rs\""}}]}"#,
        );

        assert_eq!(list_swarms(tmp.path()).unwrap()[0].active_count, 1);
        let snap = get_swarm(tmp.path(), coordinator, Some(3), None).unwrap();
        assert_eq!(snap.goal.as_deref(), Some("Ship it\n\nIn small steps."));
        assert!(snap.messages.is_empty());
        let member = |name: &str| snap.members.iter().find(|m| m.name == name).unwrap();
        let ui = member("ui-1");
        assert_eq!(ui.brief.as_deref(), Some("You own the sidebar"));
        let post = ui.last_post.as_ref().unwrap();
        assert_eq!((post.seq, post.text.chars().count()), (3, LAST_POST_CHARS));
        let activity = ui.activity.as_ref().unwrap();
        assert!(activity.running);
        assert_eq!(activity.text.as_deref(), Some("Edit app.rs"));
        assert_eq!(activity.steps, 8);
        assert_eq!(member("coordinator").brief, None);
        assert!(!member("coordinator").activity.as_ref().unwrap().running);
        assert!(member("gone").activity.is_none());

        let head = swarm_head(tmp.path(), coordinator).unwrap();
        assert_eq!(head.last_seq, 3);
        assert_eq!(head.updated_at, snap.updated_at);
        assert_eq!(swarm_head(tmp.path(), coordinator).unwrap(), head);
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
        fs::File::options()
            .append(true)
            .open(generated(worker).join("logs/transcript.jsonl"))
            .unwrap()
            .set_modified(later)
            .unwrap();
        assert!(swarm_head(tmp.path(), coordinator).unwrap().updated_at > head.updated_at);
    }
}
