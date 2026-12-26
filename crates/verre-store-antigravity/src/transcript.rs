//! Reading `brain/<id>/.system_generated/logs/transcript.jsonl`, the compact log Antigravity keeps
//! of a conversation: one JSON object per step. Strictly read-only, and an unchanged file is never
//! read twice.

use std::{
    collections::BTreeMap,
    fs,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use serde_json::Value;

use crate::valid_id;

pub(crate) fn generated_dir(cli_root: &Path, conversation: &str) -> Option<PathBuf> {
    valid_id(conversation).then(|| {
        cli_root
            .join("brain")
            .join(conversation)
            .join(".system_generated")
    })
}

pub(crate) fn transcript_path(cli_root: &Path, conversation: &str) -> Option<PathBuf> {
    Some(
        generated_dir(cli_root, conversation)?
            .join("logs")
            .join("transcript.jsonl"),
    )
}

pub(crate) fn now_ms() -> i64 {
    epoch_ms(SystemTime::now())
}

fn epoch_ms(time: SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| i64::try_from(elapsed.as_millis()).ok())
        .unwrap_or(0)
}

/// What tells one version of a file from the next without reading it.
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Stamp {
    modified: SystemTime,
    len: u64,
}

impl Stamp {
    fn of(path: &Path) -> Option<Self> {
        let meta = fs::metadata(path).ok().filter(fs::Metadata::is_file)?;
        Some(Self {
            modified: meta.modified().ok()?,
            len: meta.len(),
        })
    }

    pub(crate) fn modified_ms(&self) -> i64 {
        epoch_ms(self.modified)
    }
}

/// What was made of a file, kept until the file changes. The least recently used entry goes first.
pub(crate) struct FileCache<T> {
    capacity: usize,
    state: Mutex<CacheState<T>>,
}

struct CacheState<T> {
    clock: u64,
    files: BTreeMap<PathBuf, Cached<T>>,
}

struct Cached<T> {
    stamp: Stamp,
    used: u64,
    value: Arc<T>,
}

impl<T> FileCache<T> {
    pub(crate) const fn new(capacity: usize) -> Self {
        Self {
            capacity,
            state: Mutex::new(CacheState {
                clock: 0,
                files: BTreeMap::new(),
            }),
        }
    }

    pub(crate) fn get(
        &self,
        path: &Path,
        read: impl FnOnce(&Path) -> io::Result<T>,
    ) -> Option<(Stamp, Arc<T>)> {
        let stamp = Stamp::of(path);
        {
            let mut state = self.state.lock().unwrap();
            state.clock += 1;
            let clock = state.clock;
            let Some(stamp) = stamp else {
                state.files.remove(path);
                return None;
            };
            if let Some(hit) = state.files.get_mut(path).filter(|hit| hit.stamp == stamp) {
                hit.used = clock;
                return Some((stamp, hit.value.clone()));
            }
        }
        let stamp = stamp?;
        let value = Arc::new(read(path).ok()?);
        let mut state = self.state.lock().unwrap();
        let used = state.clock;
        state.files.insert(
            path.to_owned(),
            Cached {
                stamp,
                used,
                value: value.clone(),
            },
        );
        while state.files.len() > self.capacity {
            let oldest = state
                .files
                .iter()
                .min_by_key(|(_, entry)| entry.used)
                .map(|(path, _)| path.clone());
            if let Some(oldest) = oldest {
                state.files.remove(&oldest);
            }
        }
        Some((stamp, value))
    }
}

/// The whole lines among the last `limit` bytes of a file.
pub(crate) fn tail_lines(path: &Path, limit: u64) -> io::Result<String> {
    let (text, whole) = tail(path, limit)?;
    if whole {
        return Ok(text);
    }
    Ok(text
        .split_once('\n')
        .map(|(_, rest)| rest.to_owned())
        .unwrap_or_default())
}

/// The last `limit` bytes of a file as text, and whether that is all of it.
pub(crate) fn tail(path: &Path, limit: u64) -> io::Result<(String, bool)> {
    let mut file = fs::File::open(path)?;
    let start = file.metadata()?.len().saturating_sub(limit);
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.take(limit).read_to_end(&mut bytes)?;
    if start > 0 {
        // The cut may have split a character.
        let split = bytes
            .iter()
            .take(3)
            .take_while(|byte| **byte & 0xC0 == 0x80)
            .count();
        bytes.drain(..split);
    }
    Ok((String::from_utf8_lossy(&bytes).into_owned(), start == 0))
}

pub(crate) fn text_of<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or_default()
}

pub(crate) fn calls_of(row: &Value) -> &[Value] {
    row.get("tool_calls")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// An argument of a tool call. The transcript keeps strings in their JSON quotes.
pub(crate) fn argument(call: &Value, key: &str) -> Option<String> {
    let value = match call.get("args")?.get(key)? {
        Value::String(raw) => {
            serde_json::from_str::<String>(raw.trim()).unwrap_or_else(|_| raw.trim().to_owned())
        }
        Value::Null => return None,
        other => other.to_string(),
    };
    (!value.trim().is_empty()).then_some(value)
}

/// Text on one line without Markdown emphasis, at most `limit` characters.
pub(crate) fn one_line(text: &str, limit: usize) -> String {
    let plain = text.replace("**", "").replace('`', "");
    let line = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    cut(&line, limit)
}

pub(crate) fn cut(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_owned();
    }
    let kept: String = text.chars().take(limit.saturating_sub(1)).collect();
    format!("{}…", kept.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unchanged_files_are_read_once_and_the_cache_stays_bounded() {
        let dir = tempfile::tempdir().unwrap();
        let cache = FileCache::new(2);
        let reads = std::cell::Cell::new(0);
        let read = |path: &Path| {
            reads.set(reads.get() + 1);
            fs::read_to_string(path)
        };
        let path = |name: &str| dir.path().join(name);
        for name in ["a", "b", "c"] {
            fs::write(path(name), name).unwrap();
        }
        assert_eq!(*cache.get(&path("a"), read).unwrap().1, "a");
        assert_eq!(*cache.get(&path("a"), read).unwrap().1, "a");
        assert_eq!(reads.get(), 1);
        fs::write(path("a"), "changed").unwrap();
        assert_eq!(*cache.get(&path("a"), read).unwrap().1, "changed");
        assert_eq!(reads.get(), 2);

        cache.get(&path("b"), read);
        cache.get(&path("a"), read);
        cache.get(&path("c"), read);
        assert_eq!(cache.state.lock().unwrap().files.len(), 2);
        assert_eq!(reads.get(), 4);
        cache.get(&path("a"), read);
        assert_eq!(reads.get(), 4, "the least recently used file goes first");

        fs::remove_file(path("a")).unwrap();
        assert!(cache.get(&path("a"), read).is_none());
    }

    #[test]
    fn tails_keep_whole_lines_and_characters() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("log");
        fs::write(&path, "first\nsecond\nthird\n").unwrap();
        assert_eq!(tail_lines(&path, 100).unwrap(), "first\nsecond\nthird\n");
        assert_eq!(tail_lines(&path, 9).unwrap(), "third\n");
        fs::write(&path, "é1").unwrap();
        assert_eq!(tail(&path, 2).unwrap(), ("1".into(), false));
    }

    #[test]
    fn arguments_lose_their_json_quotes() {
        let call = serde_json::json!({"args": {
            "Path": "\"/a b/c.rs\"", "since": "10", "plain": "as is", "n": 5, "empty": "\"\"",
        }});
        assert_eq!(argument(&call, "Path").unwrap(), "/a b/c.rs");
        assert_eq!(argument(&call, "since").unwrap(), "10");
        assert_eq!(argument(&call, "plain").unwrap(), "as is");
        assert_eq!(argument(&call, "n").unwrap(), "5");
        assert_eq!(argument(&call, "empty"), None);
        assert_eq!(argument(&call, "missing"), None);
    }
}
