//! What a swarm member is doing, judged from the end of its transcript. The rules are those of
//! Antigravity's own swarm board. Strictly read-only.

use std::path::Path;

use serde_json::Value;
use verre_proto::rpc::SwarmActivity;

use crate::{
    context,
    tasks::{self, Task},
    transcript::{
        argument, calls_of, cut, one_line, tail_lines, text_of, transcript_path, FileCache,
    },
    Store,
};

const TAIL_BYTES: u64 = 256 * 1024;
const TEXT_CHARS: usize = 120;
const ISSUE_CHARS: usize = 160;
/// A failed tool step is normally followed by another; only one that stays last stopped the member.
pub(crate) const SETTLED_MS: i64 = 60 * 1000;
pub(crate) const STUCK_MS: i64 = 10 * 60 * 1000;

static DIGESTS: FileCache<Option<Digest>> = FileCache::new(512);

struct Digest {
    steps: u32,
    ended: bool,
    asks_user: bool,
    text: Option<String>,
    failure: Option<Failure>,
    open_commands: Vec<Task>,
}

struct Failure {
    /// The model itself failed, which counts at once.
    model: bool,
    text: String,
}

/// Whether a member whose transcript has been still for `quiet` ms is compacting its context.
pub(crate) fn compacting(cli_root: &Path, conversation: &str, quiet: i64, now: i64) -> bool {
    (1000..=context::LONGEST_MS).contains(&quiet)
        && Store::open(cli_root)
            .compacting_since(conversation, now)
            .is_some()
}

pub(crate) struct MemberActivity {
    pub(crate) activity: SwarmActivity,
    /// Still at work, as opposed to a turn that broke off and never went on.
    pub(crate) working: bool,
}

pub(crate) fn of_member(
    cli_root: &Path,
    conversation: &str,
    killed: bool,
    now: i64,
) -> Option<MemberActivity> {
    let path = transcript_path(cli_root, conversation)?;
    let (stamp, digest) = DIGESTS.get(&path, |path| {
        Ok(Digest::parse(&tail_lines(path, TAIL_BYTES)?))
    })?;
    let digest = digest.as_ref().as_ref()?;
    let updated_at = stamp.modified_ms();
    let quiet = now - updated_at;
    let command = tasks::holding_command(cli_root, conversation, &digest.open_commands, quiet);
    let running = !killed && (!digest.ended || (command.is_some() && !digest.asks_user));
    let failure = digest
        .failure
        .as_ref()
        .filter(|failure| running && (failure.model || quiet >= SETTLED_MS));
    let stuck = running && command.is_none() && quiet > STUCK_MS;
    let (issue, issue_text) = match failure {
        Some(failure) if about_quota(&failure.text) => (Some("quota"), Some(&*failure.text)),
        Some(failure) => (Some("error"), Some(&*failure.text)),
        None if stuck => (Some("stuck"), Some("No recent progress")),
        None => (None, None),
    };
    let compacting = running && command.is_none() && compacting(cli_root, conversation, quiet, now);
    Some(MemberActivity {
        working: running && !stuck,
        activity: SwarmActivity {
            running,
            text: if digest.ended && running {
                command
            } else {
                digest.text.clone()
            },
            issue: issue.map(str::to_owned),
            issue_text: issue_text.map(str::to_owned),
            compacting,
            steps: digest.steps,
            updated_at,
        },
    })
}

impl Digest {
    fn parse(transcript: &str) -> Option<Self> {
        let mut rows = transcript
            .lines()
            .rev()
            .filter_map(|line| serde_json::from_str::<Value>(line).ok())
            .filter(Value::is_object)
            .peekable();
        let steps = rows
            .peek()?
            .get("step_index")
            .and_then(Value::as_u64)
            .and_then(|step| u32::try_from(step).ok())
            .unwrap_or(0);
        let mut rows = rows.filter(|row| !is_card(row)).peekable();
        let newest = rows.peek()?;
        let failure = Failure::of(newest);
        let mut ended = (text_of(newest, "status") == "CANCELED").then_some(true);
        let mut asks_user = false;
        let mut text = None;
        let mut results = Vec::new();
        // Back through the current turn, up to the planner step that says what it is doing.
        for row in rows {
            match text_of(&row, "type") {
                "GENERIC" => {
                    results.push(text_of(&row, "status").to_owned());
                    continue;
                }
                "USER_INPUT" => {
                    ended.get_or_insert(false);
                    break;
                }
                "PLANNER_RESPONSE" => {}
                _ => {
                    ended.get_or_insert(false);
                    continue;
                }
            }
            let calls = calls_of(&row);
            let failed = text_of(&row, "status") == "ERROR";
            if calls.is_empty() {
                let last = ended.is_none();
                let ended = *ended.get_or_insert(results.is_empty() && !failed);
                if failed {
                    continue;
                }
                if ended {
                    let reply = text_of(&row, "content");
                    asks_user = last && asks(reply);
                    text = summary_line(reply).or_else(|| heading(text_of(&row, "thinking")));
                }
                break;
            }
            let wait = calls
                .iter()
                .position(|call| text_of(call, "name") == "swarm_wait");
            let ended = *ended.get_or_insert_with(|| {
                // Results are logged in the order of the calls; these are newest first.
                wait.is_some_and(|wait| {
                    results.len() >= calls.len() && results[results.len() - 1 - wait] == "DONE"
                })
            });
            if ended || wait.is_none() {
                text = calls
                    .iter()
                    .rev()
                    .find_map(describe)
                    .or_else(|| summary_line(text_of(&row, "content")));
            }
            break;
        }
        Some(Self {
            steps,
            ended: ended.unwrap_or(false),
            asks_user,
            text,
            failure,
            open_commands: tasks::open_commands(transcript),
        })
    }
}

impl Failure {
    fn of(row: &Value) -> Option<Self> {
        let model = text_of(row, "type") == "ERROR_MESSAGE";
        if !model && text_of(row, "status") != "ERROR" {
            return None;
        }
        let text = text_of(row, "error")
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or(if model {
                "The model stopped with an error"
            } else {
                "The last step failed"
            });
        Some(Self {
            model,
            text: cut(text, ISSUE_CHARS),
        })
    }
}

/// A card a hook drew for the user. It carries nothing for the model and does not reopen a turn.
fn is_card(row: &Value) -> bool {
    text_of(row, "type") == "SYSTEM_MESSAGE"
        && text_of(row, "source") == "SYSTEM_SDK"
        && text_of(row, "status") == "DONE"
        && text_of(row, "error").is_empty()
        && text_of(row, "content").is_empty()
        && row
            .get("media")
            .and_then(Value::as_array)
            .is_none_or(Vec::is_empty)
}

fn about_quota(error: &str) -> bool {
    let error = error.to_ascii_lowercase();
    [
        "resource_exhausted",
        "resourceexhausted",
        "exhausted your capacity",
        "quota",
        "credits",
        "rate limit",
        "rate-limit",
        "rate_limit",
        "ratelimit",
    ]
    .iter()
    .any(|sign| error.contains(sign))
        || error
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == "429")
}

/// A short label for a tool call, such as "Unit test execution" or "Edit app.rs".
fn describe(call: &Value) -> Option<String> {
    let name = call.get("name").and_then(Value::as_str)?;
    let argument = |key| argument(call, key);
    let file = || {
        let path = argument("Path")
            .or_else(|| argument("AbsolutePath"))
            .or_else(|| argument("TargetFile"))?;
        path.rsplit(['/', '\\']).next().map(str::to_owned)
    };
    let labelled = |verb: &str, object: Option<String>| match object {
        Some(object) => format!("{verb} {object}"),
        None => verb.to_owned(),
    };
    let label = match name {
        "swarm_wait" => "Waiting for messages".into(),
        "read_board" => "Reading the board".into(),
        "post_message" => "Posting to the board".into(),
        _ => match argument("toolSummary").or_else(|| argument("toolAction")) {
            Some(summary) => summary,
            None => match name {
                "read_file" => labelled("Read", file()),
                "write_file" => labelled("Write", file()),
                "edit_file" => labelled("Edit", file()),
                "run_command" => labelled("Run", argument("CommandLine")),
                "code_search" | "search_web" => {
                    labelled("Search", argument("Query").or_else(|| argument("query")))
                }
                "swarm" => match argument("action").as_deref() {
                    Some("status") => "Checking the swarm".into(),
                    Some("model") => "Changing the model".into(),
                    action => [action.map(str::to_owned), argument("name")]
                        .into_iter()
                        .flatten()
                        .fold("Swarm".to_owned(), |label, part| format!("{label} {part}")),
                },
                "manage_task" => labelled("Background task:", argument("Action")),
                "schedule" => "Setting a timer".into(),
                "invoke_subagent" => "Starting a subagent".into(),
                "send_message" => "Sending a message".into(),
                other => {
                    let words = other.replace('_', " ");
                    let mut chars = words.chars();
                    let first = chars.next()?;
                    first.to_uppercase().chain(chars).collect()
                }
            },
        },
    };
    let label = one_line(&label, TEXT_CHARS);
    (!label.is_empty()).then_some(label)
}

/// The first line of a text that says something, without its Markdown marks.
pub(crate) fn summary_line(text: &str) -> Option<String> {
    plain_line(text, TEXT_CHARS)
}

pub(crate) fn plain_line(text: &str, limit: usize) -> Option<String> {
    text.lines().find_map(|line| {
        let line = line
            .trim()
            .trim_start_matches(['#', '>', '-', '*', '+', ' ', '\t']);
        let line = one_line(line, limit);
        line.chars().any(char::is_alphanumeric).then_some(line)
    })
}

/// The last bold heading in the model's thinking.
fn heading(thinking: &str) -> Option<String> {
    thinking.lines().rev().find_map(|line| {
        let heading = line.trim().strip_prefix("**")?.strip_suffix("**")?;
        (!heading.contains('*') && !heading.trim().is_empty())
            .then(|| one_line(heading, TEXT_CHARS))
    })
}

/// Whether a reply ends its turn by asking the user something, leaving out code, quotes, tables
/// and headings.
fn asks(reply: &str) -> bool {
    let mut fenced = false;
    reply.lines().any(|line| {
        let line = line.trim();
        if line.starts_with("```") {
            fenced = !fenced;
            return false;
        }
        !fenced
            && !line.starts_with(['>', '|', '#'])
            && line
                .trim_end_matches(['*', '_', ' ', ')', '"', '”'])
                .ends_with(['?', '？'])
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcript::{generated_dir, now_ms};
    use serde_json::json;
    use std::fs;

    const ID: &str = "c0ffee00-0000-4000-8000-000000000001";

    fn row(step: u32, kind: &str, status: &str, extra: Value) -> Value {
        let mut row = json!({"step_index": step, "source": "MODEL", "type": kind, "status": status,
            "created_at": "2026-12-26T07:23:00Z"});
        for (key, value) in extra.as_object().unwrap() {
            row[key] = value.clone();
        }
        row
    }

    fn calls(step: u32, calls: Value) -> Value {
        row(
            step,
            "PLANNER_RESPONSE",
            "DONE",
            json!({"tool_calls": calls}),
        )
    }

    fn result(step: u32, status: &str) -> Value {
        row(
            step,
            "GENERIC",
            status,
            json!({"content": "Completed At: x"}),
        )
    }

    fn reply(step: u32, text: &str) -> Value {
        row(step, "PLANNER_RESPONSE", "DONE", json!({"content": text}))
    }

    fn run(summary: &str) -> Value {
        json!({"name": "run_command", "args": {"CommandLine": "\"ls\"", "toolSummary": format!("\"{summary}\"")}})
    }

    fn wait() -> Value {
        json!({"name": "swarm_wait", "args": {"since": "3"}})
    }

    fn background(step: u32) -> Value {
        row(
            step,
            "GENERIC",
            "RUNNING",
            json!({"content": format!("Tool is running as a background task with task id: {ID}/task-{step}\nTask Description: ls")}),
        )
    }

    /// The activity of a member whose newest step was `quiet` ms ago.
    fn activity(rows: &[Value], quiet: i64) -> (SwarmActivity, bool) {
        let root = tempfile::tempdir().unwrap();
        let logs = generated_dir(root.path(), ID).unwrap().join("logs");
        fs::create_dir_all(&logs).unwrap();
        let text: String = rows.iter().map(|row| format!("{row}\n")).collect();
        fs::write(logs.join("transcript.jsonl"), text).unwrap();
        let member = of_member(root.path(), ID, false, now_ms() + quiet).unwrap();
        (member.activity, member.working)
    }

    fn state(rows: &[Value], quiet: i64) -> (bool, Option<String>, Option<String>) {
        let (activity, _) = activity(rows, quiet);
        (activity.running, activity.text, activity.issue)
    }

    #[test]
    fn a_turn_ends_on_a_reply_or_a_wait_that_returned() {
        let input = row(1, "USER_INPUT", "DONE", json!({"content": "Go"}));
        let running = |rows: &[Value]| state(rows, 0);
        let label = |text: &str| Some(text.to_owned());
        assert_eq!(running(std::slice::from_ref(&input)), (true, None, None));
        let working = [input.clone(), calls(2, json!([run("Run the tests")]))];
        assert_eq!(running(&working), (true, label("Run the tests"), None));
        assert_eq!(
            running(&[&working[..], &[result(3, "DONE")]].concat()),
            (true, label("Run the tests"), None)
        );
        let done = [
            &working[..],
            &[result(3, "DONE"), reply(4, "\n## All **green**\nMore")],
        ]
        .concat();
        assert_eq!(running(&done), (false, label("All green"), None));

        // A batch with a wait: the wait's own result decides, a background sibling does not.
        let batch = [calls(5, json!([run("Watch"), wait()])), result(6, "ERROR")];
        assert!(running(&batch).0);
        let parked = [&batch[..], &[result(7, "DONE")]].concat();
        assert_eq!(
            running(&parked),
            (false, label("Waiting for messages"), None)
        );
        let refused = [calls(5, json!([wait()])), result(6, "INVALID")];
        assert_eq!(running(&refused), (true, None, None));

        // A card a hook drew does not wake the member; a message with content does.
        let card = row(8, "SYSTEM_MESSAGE", "DONE", json!({"source": "SYSTEM_SDK"}));
        assert!(!running(&[&parked[..], &[card]].concat()).0);
        let woken = row(
            8,
            "SYSTEM_MESSAGE",
            "DONE",
            json!({"source": "SYSTEM", "content": "new"}),
        );
        assert_eq!(
            running(&[&parked[..], &[woken]].concat()),
            (true, None, None)
        );

        let stopped = [&working[..], &[result(3, "CANCELED")]].concat();
        assert_eq!(running(&stopped), (false, label("Run the tests"), None));
    }

    #[test]
    fn failures_count_once_they_have_settled() {
        let failed = [
            calls(2, json!([run("Build")])),
            row(
                3,
                "GENERIC",
                "ERROR",
                json!({"error": "\nfile does not exist\nmore"}),
            ),
        ];
        assert_eq!(activity(&failed, 0).0.issue, None);
        let settled = activity(&failed, SETTLED_MS + 5000).0;
        assert_eq!(settled.issue.as_deref(), Some("error"));
        assert_eq!(settled.issue_text.as_deref(), Some("file does not exist"));
        assert_eq!((settled.running, settled.steps), (true, 3));

        for (error, issue) in [
            ("API error (attempt 1): unexpected EOF", "error"),
            (
                "transport error (ResourceExhausted, HTTP 429): wait",
                "quota",
            ),
            (
                "RESOURCE_EXHAUSTED: You have exhausted your capacity",
                "quota",
            ),
            ("read tcp 10.0.0.1:54429->1.2.3.4:443: reset", "error"),
        ] {
            let rows = [
                calls(2, json!([run("Build")])),
                row(
                    3,
                    "ERROR_MESSAGE",
                    "DONE",
                    json!({"source": "SYSTEM", "error": error}),
                ),
            ];
            assert_eq!(
                activity(&rows, 0).0.issue.as_deref(),
                Some(issue),
                "{error}"
            );
        }
        let long = "x".repeat(400);
        let rows = [row(3, "ERROR_MESSAGE", "DONE", json!({"error": long}))];
        let text = activity(&rows, 0).0.issue_text.unwrap();
        assert_eq!(text.chars().count(), ISSUE_CHARS);
    }

    #[test]
    fn a_silent_member_is_stuck_unless_its_command_still_runs() {
        let silent = [calls(2, json!([run("Build")]))];
        assert_eq!(activity(&silent, STUCK_MS - 5000).0.issue, None);
        let (stuck, working) = activity(&silent, STUCK_MS + 5000);
        assert_eq!(stuck.issue.as_deref(), Some("stuck"));
        assert_eq!(stuck.issue_text.as_deref(), Some("No recent progress"));
        assert!(stuck.running && !working);

        let held = [calls(2, json!([run("Train")])), background(3)];
        assert_eq!(activity(&held, STUCK_MS + 5000).0.issue, None);

        // Its turn is over, but the command keeps it at work, unless it asked the user something.
        let after = |text| [&held[..], &[reply(4, text)]].concat();
        assert_eq!(
            state(&after("Started."), STUCK_MS + 5000),
            (true, Some("Train".into()), None)
        );
        assert_eq!(
            state(&after("Shall I go on?"), 0),
            (false, Some("Shall I go on?".into()), None)
        );
        assert!(!state(&after("Started."), 2 * 24 * 60 * 60 * 1000).0);
    }

    #[test]
    fn tool_calls_read_as_short_phrases() {
        let label =
            |name: &str, args: Value| describe(&json!({"name": name, "args": args})).unwrap();
        assert_eq!(
            label("edit_file", json!({"Path": "\"/a/b/app.rs\""})),
            "Edit app.rs"
        );
        assert_eq!(
            label("run_command", json!({"CommandLine": "\"cargo\\n test\""})),
            "Run cargo test"
        );
        assert_eq!(
            label("search_web", json!({"query": "\"pty\""})),
            "Search pty"
        );
        assert_eq!(
            label("swarm", json!({"action": "\"spawn\"", "name": "\"ui-1\""})),
            "Swarm spawn ui-1"
        );
        assert_eq!(
            label("swarm", json!({"action": "\"status\""})),
            "Checking the swarm"
        );
        assert_eq!(label("update_steps", json!({})), "Update steps");
        assert_eq!(describe(&json!({"args": {}})), None);
    }

    #[test]
    fn questions_in_code_or_quotes_do_not_wait_on_the_user() {
        assert!(asks("Done.\n**Which one do you prefer?**"));
        assert!(asks("要继续吗？"));
        assert!(!asks("> why?\n```\nwhat?\n```\n## Next?\nAll good."));
    }
}
