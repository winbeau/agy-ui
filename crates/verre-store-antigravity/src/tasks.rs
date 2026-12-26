//! Commands and timers an Antigravity conversation left running in the background, read from its
//! transcript. Strictly read-only.

use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;
use verre_proto::rpc::BackgroundTask;

use crate::{
    activity,
    transcript::{
        argument, calls_of, cut, generated_dir, now_ms, one_line, tail, tail_lines, text_of,
        transcript_path, FileCache,
    },
    util::parse_time,
    valid_id,
};

const MAX_TASKS: usize = 200;
const MAX_TRANSCRIPT_BYTES: u64 = 16 * 1024 * 1024;
const MAX_OUTPUT_BYTES: u64 = 2 * 1024;
const MAX_NOTICES: usize = 256;
const MAX_NOTICE_BYTES: u64 = 512 * 1024;
const TITLE_CHARS: usize = 160;
/// Without a word about its end, a task of a conversation this quiet did not outlive it.
const ABANDONED_MS: i64 = 24 * 60 * 60 * 1000;
/// How long past its time a timer may still report.
const TIMER_GRACE_MS: i64 = 60 * 1000;

const STARTED: &str = "background task with task id: ";
const DESCRIPTION: &str = "Task Description: ";
const KILLED: &str = "\" cancelled.";
const STOPPED_ALL: &str = "background tasks have been stopped";

static TASKS: FileCache<Vec<Task>> = FileCache::new(16);
static NOTICES: FileCache<Option<Notice>> = FileCache::new(256);
static OUTPUTS: FileCache<Option<String>> = FileCache::new(2 * MAX_TASKS);

#[derive(Debug, Clone, Copy, PartialEq)]
enum Outcome {
    Done,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Command,
    /// Fires once at `due`, when its length is known.
    Timer {
        due: Option<i64>,
    },
    RepeatingTimer,
}

#[derive(Debug, Clone)]
pub(crate) struct Task {
    id: String,
    kind: Kind,
    daemon: bool,
    title: String,
    command: Option<String>,
    started_at: Option<i64>,
    end: Option<(Outcome, Option<i64>)>,
}

/// A message about the end of one task, or of all of them.
#[derive(Debug, Clone, PartialEq)]
struct Notice {
    task: Option<String>,
    /// Says that the task ended. A timer's prompt or "still running" does not.
    explicit: bool,
    outcome: Outcome,
    at: Option<i64>,
}

impl Notice {
    fn parse(sender: &str, content: &str, at: Option<i64>) -> Option<Self> {
        if sender == "system" {
            let all = content.starts_with("[Notice] All your") && content.contains(STOPPED_ALL);
            return all.then_some(Self {
                task: None,
                explicit: true,
                outcome: Outcome::Cancelled,
                at,
            });
        }
        let result = content.strip_prefix(&format!("Task id \"{sender}\" "));
        let outcome = match result {
            Some(rest) if rest.starts_with("was cancel") => Outcome::Cancelled,
            Some(rest) if exit_code(rest).is_some_and(|code| code != 0) => Outcome::Failed,
            _ => Outcome::Done,
        };
        Some(Self {
            task: Some(sender.to_owned()),
            explicit: result.is_some(),
            outcome,
            at,
        })
    }

    /// The envelope a message arrives in: `[Message] timestamp=… sender=… priority=… content=…`.
    fn from_step(content: &str) -> Option<Self> {
        let (_, message) = content.split_once("[Message] ")?;
        let (head, body) = message.split_once("content=")?;
        let field = |name: &str| {
            head.split_whitespace()
                .find_map(|part| part.strip_prefix(name)?.strip_prefix('='))
        };
        Self::parse(
            field("sender")?,
            body,
            field("timestamp").and_then(parse_time),
        )
    }

    fn applies_to(&self, task: &Task) -> bool {
        match &self.task {
            None => true,
            // A one-shot timer ends by sending its prompt.
            Some(id) => {
                *id == task.id && (self.explicit || matches!(task.kind, Kind::Timer { .. }))
            }
        }
    }
}

fn exit_code(result: &str) -> Option<i32> {
    let (_, rest) = result.split_once("Command exited with code ")?;
    let end = rest
        .find(|c: char| c != '-' && !c.is_ascii_digit())
        .unwrap_or(rest.len());
    rest[..end].parse().ok()
}

/// Every background task `transcript` tells about, oldest first.
fn parse(transcript: &str) -> Vec<Task> {
    let mut tasks: Vec<Task> = Vec::new();
    if !transcript.contains(STARTED) {
        return tasks;
    }
    let mut planner = Value::Null;
    for line in transcript.lines() {
        let relevant = line.contains(STARTED)
            || line.contains("[Message] ")
            || line.contains("cancelled.")
            || (line.contains("PLANNER_RESPONSE")
                && (line.contains("run_command") || line.contains("schedule")));
        if !relevant {
            continue;
        }
        let Ok(row) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let content = text_of(&row, "content");
        match text_of(&row, "type") {
            "PLANNER_RESPONSE" => planner = row,
            "GENERIC" if text_of(&row, "status") == "RUNNING" => {
                if let Some(task) = started(&row, content, &planner) {
                    tasks.push(task);
                }
            }
            "GENERIC" => {
                let killed = content
                    .split_once("Task \"")
                    .and_then(|(_, rest)| rest.split_once(KILLED))
                    .map(|(id, _)| id);
                if let Some(id) = killed {
                    let at = parse_time(text_of(&row, "created_at"));
                    for task in &mut tasks {
                        if task.id == id && task.end.is_none() {
                            task.end = Some((Outcome::Cancelled, at));
                        }
                    }
                }
            }
            "SYSTEM_MESSAGE" => {
                if let Some(mut notice) = Notice::from_step(content) {
                    notice.at = notice
                        .at
                        .or_else(|| parse_time(text_of(&row, "created_at")));
                    apply(&mut tasks, &notice);
                }
            }
            _ => {}
        }
    }
    tasks
}

fn apply(tasks: &mut [Task], notice: &Notice) {
    for task in tasks {
        if task.end.is_none() && notice.applies_to(task) {
            task.end = Some((notice.outcome, notice.at));
        }
    }
}

fn started(row: &Value, content: &str, planner: &Value) -> Option<Task> {
    let (_, rest) = content.split_once(STARTED)?;
    let id = rest.split_whitespace().next()?.to_owned();
    // Results follow their planner step in the order of its calls.
    let call = row
        .get("step_index")
        .and_then(Value::as_u64)
        .zip(planner.get("step_index").and_then(Value::as_u64))
        .and_then(|(own, planner)| own.checked_sub(planner)?.checked_sub(1))
        .and_then(|index| calls_of(planner).get(usize::try_from(index).ok()?));
    let argument = |key| call.and_then(|call| argument(call, key));
    let description = rest
        .split_once(DESCRIPTION)
        .map(|(_, text)| {
            text.rsplit_once("\nTask logs are available at: ")
                .map_or(text, |(text, _)| text)
                .trim()
        })
        .unwrap_or_default();
    let started_at = parse_time(text_of(row, "created_at"));
    let timer = |prefix: &str| {
        let (when, prompt) = description.strip_prefix(prefix)?.split_once(", Prompt: ")?;
        Some((when.to_owned(), prompt.to_owned()))
    };
    let (kind, title, command) = if let Some((length, prompt)) = timer("Timer: ") {
        let due = argument("DurationSeconds")
            .and_then(|seconds| seconds.parse::<i64>().ok())
            .zip(started_at)
            .map(|(seconds, start)| start.saturating_add(seconds.saturating_mul(1000)));
        (Kind::Timer { due }, format!("{length} timer"), prompt)
    } else if let Some((schedule, prompt)) = timer("Cron: ") {
        let title = format!("Repeating timer ({schedule})");
        (Kind::RepeatingTimer, title, prompt)
    } else {
        let command = argument("CommandLine").unwrap_or_else(|| description.to_owned());
        let first = command
            .lines()
            .find(|line| !line.trim().is_empty())
            .unwrap_or("Background command")
            .to_owned();
        let title = argument("toolSummary").unwrap_or(first);
        (Kind::Command, title, command)
    };
    Some(Task {
        id,
        kind,
        daemon: argument("IsDaemon").is_some_and(|value| value == "true"),
        title: one_line(&title, TITLE_CHARS),
        command: (!command.is_empty()).then(|| cut(&command, 4000)),
        started_at,
        end: None,
    })
}

/// End notices that wait for the agent's next turn, so its transcript does not show them yet.
fn undelivered(generated: &Path) -> Vec<Notice> {
    let messages = generated.join("messages");
    let Ok(waiting) = fs::read_dir(messages.join("undelivered")) else {
        return Vec::new();
    };
    waiting
        .flatten()
        .take(MAX_NOTICES)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name.strip_suffix(".json").unwrap_or(&name);
            if !valid_id(id) {
                return None;
            }
            let (_, notice) = NOTICES.get(&messages.join(format!("{id}.json")), |path| {
                let (text, whole) = tail(path, MAX_NOTICE_BYTES)?;
                if !whole {
                    return Ok(None);
                }
                Ok(serde_json::from_str::<Value>(&text)
                    .ok()
                    .and_then(|message| {
                        Notice::parse(
                            text_of(&message, "sender"),
                            text_of(&message, "content"),
                            parse_time(text_of(&message, "timestamp")),
                        )
                    }))
            })?;
            Option::clone(&notice)
        })
        .collect()
}

/// Commands `transcript` left running that hold its conversation open, oldest first.
pub(crate) fn open_commands(transcript: &str) -> Vec<Task> {
    let mut tasks = parse(transcript);
    tasks.retain(|task| task.kind == Kind::Command && !task.daemon && task.end.is_none());
    for task in &mut tasks {
        task.command = None;
    }
    tasks
}

/// The title of the newest of a conversation's `open_commands` that is still running.
pub(crate) fn holding_command(
    cli_root: &Path,
    conversation: &str,
    tasks: &[Task],
    quiet_ms: i64,
) -> Option<String> {
    if quiet_ms > ABANDONED_MS || tasks.is_empty() {
        return None;
    }
    let mut tasks = tasks.to_vec();
    for notice in undelivered(&generated_dir(cli_root, conversation)?) {
        apply(&mut tasks, &notice);
    }
    tasks
        .into_iter()
        .rev()
        .find(|task| task.end.is_none())
        .map(|task| task.title)
}

/// Background commands and timers of a conversation, newest first. `roots` are the stores that may
/// hold it.
pub fn background_tasks(roots: &[PathBuf], conversation: &str) -> Vec<BackgroundTask> {
    roots
        .iter()
        .find_map(|root| read(root, conversation, now_ms()))
        .unwrap_or_default()
}

/// Those of `conversations` whose turn still goes on, judged from their own transcripts.
pub fn working(roots: &[PathBuf], conversations: &[String]) -> Vec<String> {
    let now = now_ms();
    let at_work = |id: &&String| {
        roots
            .iter()
            .find_map(|root| activity::of_member(root, id, false, now))
            .is_some_and(|member| member.working)
    };
    conversations.iter().filter(at_work).cloned().collect()
}

fn read(root: &Path, conversation: &str, now: i64) -> Option<Vec<BackgroundTask>> {
    let (stamp, parsed) = TASKS.get(&transcript_path(root, conversation)?, |path| {
        let mut tasks = parse(&tail_lines(path, MAX_TRANSCRIPT_BYTES)?);
        tasks.drain(..tasks.len().saturating_sub(MAX_TASKS));
        Ok(tasks)
    })?;
    let generated = generated_dir(root, conversation)?;
    let mut tasks = parsed.to_vec();
    if tasks.iter().any(|task| task.end.is_none()) {
        for notice in undelivered(&generated) {
            apply(&mut tasks, &notice);
        }
    }
    let quiet = now - stamp.modified_ms() > ABANDONED_MS;
    let logs = generated.join("tasks");
    Some(
        tasks
            .into_iter()
            .rev()
            .map(|task| {
                let missed = matches!(task.kind, Kind::Timer { due: Some(due) } if now > due + TIMER_GRACE_MS);
                let (status, ended_at) = match task.end {
                    Some((Outcome::Done, at)) => ("done", at),
                    Some((Outcome::Failed, at)) => ("failed", at),
                    Some((Outcome::Cancelled, at)) => ("cancelled", at),
                    None if quiet || missed => ("cancelled", None),
                    None => ("running", None),
                };
                BackgroundTask {
                    output: output(&logs, &task.id),
                    kind: match task.kind {
                        Kind::Command => "command".into(),
                        Kind::Timer { .. } | Kind::RepeatingTimer => "timer".into(),
                    },
                    id: task.id,
                    title: task.title,
                    status: status.into(),
                    command: task.command,
                    started_at: task.started_at,
                    ended_at,
                }
            })
            .collect(),
    )
}

fn output(logs: &Path, id: &str) -> Option<String> {
    let name = id.rsplit('/').next().filter(|name| valid_id(name))?;
    let (_, output) = OUTPUTS.get(&logs.join(format!("{name}.log")), |path| {
        let (text, _) = tail(path, MAX_OUTPUT_BYTES)?;
        let text = text.replace("\r\n", "\n");
        Ok((!text.trim().is_empty()).then_some(text))
    })?;
    Option::clone(&output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ID: &str = "3f0c2a71-5b8e-4d19-9c64-1a7e0d52b8f3";

    fn planner(step: u32, calls: Value) -> Value {
        json!({"step_index": step, "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE",
            "created_at": "2026-12-26T07:23:00Z", "tool_calls": calls})
    }

    fn background(step: u32, description: &str) -> Value {
        json!({"step_index": step, "source": "MODEL", "type": "GENERIC", "status": "RUNNING",
            "created_at": "2026-12-26T07:23:50Z",
            "content": format!("Created At: x\nTool is running as a background task with task id: {ID}/task-{step}\nTask Description: {description}\nTask logs are available at: file:///x/task-{step}.log")})
    }

    fn message(step: u32, sender: &str, content: &str) -> Value {
        json!({"step_index": step, "source": "SYSTEM", "type": "SYSTEM_MESSAGE", "status": "DONE",
            "created_at": "2026-12-26T07:30:00Z",
            "content": format!("The following is a <SYSTEM_MESSAGE>.\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-26T07:28:40Z sender={sender} priority=MESSAGE_PRIORITY_HIGH content={content}\n</SYSTEM_MESSAGE>")})
    }

    fn command(summary: &str, line: &str) -> Value {
        json!({"name": "run_command", "args": {
            "CommandLine": serde_json::to_string(line).unwrap(),
            "toolSummary": serde_json::to_string(summary).unwrap()}})
    }

    fn write(root: &Path, rows: &[Value]) -> PathBuf {
        let generated = generated_dir(root, ID).unwrap();
        for dir in ["logs", "tasks", "messages/undelivered"] {
            fs::create_dir_all(generated.join(dir)).unwrap();
        }
        let text: String = rows.iter().map(|row| format!("{row}\n")).collect();
        fs::write(generated.join("logs/transcript.jsonl"), text).unwrap();
        generated
    }

    #[test]
    fn follows_commands_and_timers_to_their_end() {
        let root = tempfile::tempdir().unwrap();
        let ended = |step: u32, code: i32| {
            message(
                90,
                &format!("{ID}/task-{step}"),
                &format!("Task id \"{ID}/task-{step}\" finished with result:\nDuration: 2m14s\nCommand exited with code {code}.\n"),
            )
        };
        let generated = write(
            root.path(),
            &[
                planner(
                    1,
                    json!([
                        command("Run the tests", "cargo test"),
                        {"name": "schedule", "args": {"DurationSeconds": "2700", "Prompt": "\"Check\""}},
                        command("Watch", "watch"),
                    ]),
                ),
                background(2, "cargo test"),
                background(3, "Timer: 45m, Prompt: Check"),
                background(4, "watch"),
                ended(2, 101),
                message(6, &format!("{ID}/task-3"), "Check"),
                json!({"step_index": 7, "type": "GENERIC", "status": "DONE", "created_at": "2026-12-26T07:40:00Z",
                    "content": format!("Completed At: x\nTask \"{ID}/task-4\" cancelled.")}),
                background(9, "sleep 5\necho done"),
                ended(9, 0),
                background(20, "Cron: */10 * * * *, Prompt: Tick"),
                message(21, &format!("{ID}/task-20"), "Tick"),
                background(22, "tail -f log"),
                message(
                    23,
                    &format!("{ID}/task-22"),
                    "Background command is still running after 60s: tail -f log",
                ),
            ],
        );
        fs::write(
            generated.join("tasks/task-2.log"),
            format!("{}end\r\nFAILED\r\n", "x".repeat(5000)),
        )
        .unwrap();
        fs::write(generated.join("tasks/task-9.log"), "").unwrap();

        let tasks = background_tasks(&[root.path().to_owned()], ID);
        let brief: Vec<_> = tasks
            .iter()
            .map(|task| {
                (
                    task.title.as_str(),
                    task.kind.as_str(),
                    task.status.as_str(),
                )
            })
            .collect();
        assert_eq!(
            brief,
            [
                ("tail -f log", "command", "running"),
                ("Repeating timer (*/10 * * * *)", "timer", "running"),
                ("sleep 5", "command", "done"),
                ("Watch", "command", "cancelled"),
                ("45m timer", "timer", "done"),
                ("Run the tests", "command", "failed"),
            ]
        );
        let failed = tasks.last().unwrap();
        assert_eq!(failed.command.as_deref(), Some("cargo test"));
        assert_eq!(failed.started_at, parse_time("2026-12-26T07:23:50Z"));
        assert_eq!(failed.ended_at, parse_time("2026-12-26T07:28:40Z"));
        let output = failed.output.as_deref().unwrap();
        assert!(output.ends_with("end\nFAILED\n"));
        assert!(output.len() <= MAX_OUTPUT_BYTES as usize);
        assert_eq!(tasks[2].output, None);
        assert_eq!(tasks[4].command.as_deref(), Some("Check"));

        fs::write(generated.join("messages/undelivered/m1"), "").unwrap();
        fs::write(
            generated.join("messages/m1.json"),
            json!({"sender": format!("{ID}/task-22"), "timestamp": "2026-12-26T08:00:00.5Z",
                "content": format!("Task id \"{ID}/task-22\" was canceled with result:\nTool execution was canceled")})
            .to_string(),
        )
        .unwrap();
        let tasks = background_tasks(&[root.path().to_owned()], ID);
        assert_eq!(tasks[0].status, "cancelled");
        assert_eq!(tasks[0].ended_at, parse_time("2026-12-26T08:00:00.5Z"));
    }

    #[test]
    fn nothing_runs_after_a_restart_or_a_day_of_silence() {
        let root = tempfile::tempdir().unwrap();
        let rows = [
            planner(1, json!([command("Serve", "serve")])),
            background(2, "serve"),
        ];
        write(root.path(), &rows);
        let status = |now| read(root.path(), ID, now).unwrap()[0].status.clone();
        assert_eq!(status(now_ms()), "running");
        assert_eq!(status(now_ms() + ABANDONED_MS + 60_000), "cancelled");

        let mut rows = rows.to_vec();
        rows.push(message(
            3,
            "system",
            "[Notice] All your subagents and background tasks have been stopped due to server restart.",
        ));
        write(root.path(), &rows);
        assert_eq!(status(now_ms()), "cancelled");
    }

    #[test]
    fn unknown_conversations_have_no_tasks() {
        let root = tempfile::tempdir().unwrap();
        assert!(background_tasks(&[root.path().to_owned()], ID).is_empty());
        assert!(background_tasks(&[root.path().to_owned()], "../escape").is_empty());
    }

    #[test]
    fn a_conversation_works_until_its_turn_ends() {
        let root = tempfile::tempdir().unwrap();
        let busy = "11111111-1111-4111-8111-111111111111".to_owned();
        let done = "22222222-2222-4222-8222-222222222222".to_owned();
        for (id, last) in [
            (
                &busy,
                json!({"step_index": 2, "type": "USER_INPUT", "status": "DONE", "content": "Go"}),
            ),
            (
                &done,
                json!({"step_index": 2, "type": "PLANNER_RESPONSE", "status": "DONE", "content": "Done"}),
            ),
        ] {
            let logs = generated_dir(root.path(), id).unwrap().join("logs");
            fs::create_dir_all(&logs).unwrap();
            fs::write(logs.join("transcript.jsonl"), format!("{last}\n")).unwrap();
        }
        let unknown = "33333333-3333-4333-8333-333333333333".to_owned();
        assert_eq!(
            working(&[root.path().to_owned()], &[busy.clone(), done, unknown]),
            [busy]
        );
    }
}
