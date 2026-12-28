//! Side questions against an agent that keeps each session as a file, like Antigravity does, and
//! deletes them only through its own command.

use std::{
    collections::BTreeMap,
    env, fs,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use verre_agent_acp::{AcpAgent, DeleteCommand, SpawnSpec};
use verre_agent_api::{
    Agent, Compactions, Result, Session, SessionEvent, SideChat, SideProgress, StartRequest,
    SIDE_QUESTION_MARK,
};
use verre_proto::{rpc::ErrorCode, ContentBlock, SideAnswer, ToolStatus};

const STORE: &str = "VERRE_FAKE_STORE";

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["--agent"] => fake(),
        ["--version"] => println!("fake-acp 1.0"),
        ["conversations", "clean", "--yes", ids @ ..] => {
            let paths: Vec<_> = ids.iter().map(|id| store().join(id)).collect();
            if let Some(missing) = paths.iter().find(|path| !path.exists()) {
                eprintln!("Error: conversation {missing:?} not found");
                std::process::exit(1);
            }
            for path in paths {
                fs::remove_file(path).unwrap();
            }
        }
        ["--ignored"] => {}
        _ => {
            // The clock of the runtime is moved, so the limit is kept outside of it.
            std::thread::spawn(|| {
                std::thread::sleep(Duration::from_secs(60));
                eprintln!("the side chat suites hang");
                std::process::exit(1);
            });
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap()
                .block_on(suites());
            println!("side chat suites passed");
        }
    }
}

fn store() -> PathBuf {
    env::var_os(STORE).unwrap().into()
}

fn record(line: String) {
    let mut log = fs::File::options()
        .create(true)
        .append(true)
        .open(store().join("log"))
        .unwrap();
    writeln!(log, "{line}").unwrap();
}

fn output(mut message: Value) {
    message["jsonrpc"] = json!("2.0");
    println!("{message}");
    io::stdout().flush().unwrap();
}

fn update(session: &str, value: Value) {
    output(json!({"method":"session/update","params":{"sessionId":session,"update":value}}));
}

fn chunk(session: &str, kind: &str, message: &str, text: &str) {
    update(
        session,
        json!({"sessionUpdate":kind,"messageId":message,"content":{"type":"text","text":text}}),
    );
}

fn fake() {
    let mut forks = 0;
    let mut prompts = 0;
    let mut at_work = None;
    for line in io::stdin().lock().lines() {
        let message: Value = serde_json::from_str(&line.unwrap()).unwrap();
        let id = message["id"].clone();
        let session = message["params"]["sessionId"].as_str().unwrap_or_default();
        let method = message["method"].as_str().unwrap_or_default();
        let result = match method {
            "initialize" => json!({"protocolVersion":1,"agentCapabilities":{
                "loadSession":true,"sessionCapabilities":{"list":{},"close":{},"resume":{},"fork":{}}}}),
            "session/new" => {
                fs::write(store().join("parent"), "").unwrap();
                json!({"sessionId":"parent"})
            }
            "session/list" => {
                let sessions: Vec<_> = fs::read_dir(store())
                    .unwrap()
                    .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                    .filter(|name| name != "log")
                    .map(|name| json!({"sessionId":name,"cwd":"/","title":"Saved"}))
                    .collect();
                json!({ "sessions": sessions })
            }
            "session/fork" => {
                forks += 1;
                let fork = format!("fork-{forks}");
                fs::write(store().join(&fork), "").unwrap();
                record(format!("fork {session} -> {fork}"));
                json!({ "sessionId": fork })
            }
            "session/close" | "session/cancel" => {
                record(format!("{method} {session}"));
                if let Some(id) = at_work.take() {
                    output(json!({"id":id,"result":{"stopReason":"cancelled"}}));
                }
                if id.is_null() {
                    continue;
                }
                json!({})
            }
            "session/prompt" => {
                prompts += 1;
                let text = message["params"]["prompt"][0]["text"].as_str().unwrap();
                if session == "parent" {
                    chunk(session, "agent_message_chunk", "m0", "ok");
                } else {
                    assert!(text.starts_with(SIDE_QUESTION_MARK), "{text}");
                    let question = text.rsplit_once("\nSide Question: ").unwrap().1;
                    let instructed = text.contains("Do NOT edit files");
                    let earlier = text.matches("\nQ: ").count();
                    record(format!(
                        "ask {session} {question} instructed={instructed} earlier={earlier}"
                    ));
                    let (first, second) = (format!("m{prompts}"), format!("m{prompts}b"));
                    match question {
                        "Slow?" => {
                            chunk(session, "agent_message_chunk", &first, "It ");
                            continue;
                        }
                        // Goes on with the work of the main conversation, as after a compaction.
                        "Full?" if instructed && at_work.is_none() && prompts < 3 => {
                            chunk(session, "agent_message_chunk", &first, "Next step.");
                            at_work = Some(id);
                            continue;
                        }
                        "Crash?" => std::process::exit(71),
                        "Fail?" => {
                            output(json!({"id":id,"error":{"code":-32603,"message":"overloaded"}}));
                            continue;
                        }
                        "Run?" => {
                            output(
                                json!({"id":"permission","method":"session/request_permission","params":{"sessionId":session,"toolCall":{"toolCallId":"t","title":"rm"},"options":[{"optionId":"once","kind":"allow_once","name":"Allow once"}]}}),
                            );
                            continue;
                        }
                        _ => {}
                    }
                    chunk(session, "agent_thought_chunk", &format!("t{prompts}"), "Hm");
                    let call = json!({"sessionUpdate":"tool_call","toolCallId":format!("c{prompts}"),
                        "title":"ls","kind":"execute","status":"in_progress","rawInput":{"command":"ls"}});
                    update(session, call.clone());
                    pause();
                    let mut done = call;
                    done["sessionUpdate"] = json!("tool_call_update");
                    done["status"] = json!("completed");
                    update(session, done);
                    pause();
                    for text in ["Be", "cause", " so."] {
                        chunk(session, "agent_message_chunk", &first, text);
                        pause();
                    }
                    chunk(session, "agent_message_chunk", &second, question);
                }
                json!({"stopReason":"end_turn"})
            }
            "" if id == "permission" => {
                record(format!("permission {}", message["result"]));
                continue;
            }
            other => panic!("unexpected {other}"),
        };
        output(json!({ "id": id, "result": result }));
    }
}

/// Long enough for every state in between to be seen.
fn pause() {
    std::thread::sleep(Duration::from_millis(40));
}

struct Bench {
    store: tempfile::TempDir,
    agent: AcpAgent,
    session: Arc<dyn Session>,
    events: mpsc::UnboundedReceiver<SessionEvent>,
}

struct Asked {
    chat: SideChat,
    progress: watch::Receiver<SideProgress>,
    stop: watch::Sender<bool>,
}

fn chat(id: &str, context: &str) -> Asked {
    let (progress, seen) = watch::channel(SideProgress::default());
    let (stop, stopped) = watch::channel(false);
    Asked {
        chat: SideChat {
            id: id.into(),
            context: context.into(),
            progress,
            stop: stopped,
            compactions: None,
        },
        progress: seen,
        stop,
    }
}

impl Bench {
    async fn new() -> Self {
        let store = tempfile::tempdir().unwrap();
        let mut spec = SpawnSpec::new(env::current_exe().unwrap());
        spec.args = vec!["--agent".into()];
        spec.env.insert(STORE.into(), store.path().into());
        let agent =
            AcpAgent::new("fake", "Fake ACP", spec).with_delete_command(DeleteCommand::ANTIGRAVITY);
        let (sink, events) = mpsc::unbounded_channel();
        let session = agent
            .start(
                StartRequest {
                    cwd: env::current_dir().unwrap(),
                    content: vec![ContentBlock::Text { text: "hi".into() }],
                    options: BTreeMap::new(),
                    gate: Default::default(),
                },
                sink,
            )
            .await
            .unwrap();
        Self {
            store,
            agent,
            session,
            events,
        }
    }

    async fn ask(&self, id: &str, context: &str, question: &str) -> Result<String> {
        let asked = chat(id, context);
        self.session.side_chat(&asked.chat, question, &[]).await
    }

    fn log(&self) -> Vec<String> {
        fs::read_to_string(self.store.path().join("log"))
            .unwrap_or_default()
            .lines()
            .map(Into::into)
            .collect()
    }

    fn stored(&self) -> Vec<String> {
        stored(self.store.path())
    }

    async fn until_stored(&self, expected: &[&str]) {
        let end = tokio::time::Instant::now() + Duration::from_secs(10);
        while self.stored() != expected {
            assert!(
                tokio::time::Instant::now() < end,
                "stored {:?} instead of {expected:?}",
                self.stored()
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    async fn listed(&self) -> Vec<String> {
        let page = self.agent.list(None).await.unwrap();
        page.sessions
            .into_iter()
            .map(|record| record.native_id)
            .collect()
    }

    async fn end(self) {
        self.session.detach().await;
        self.agent.shutdown().await;
        assert_eq!(self.stored(), ["parent"]);
    }
}

fn unix_ms() -> i64 {
    let since = std::time::UNIX_EPOCH.elapsed().unwrap();
    since.as_millis().try_into().unwrap()
}

fn stored(root: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(root)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| name != "log")
        .collect();
    names.sort();
    names
}

async fn suites() {
    an_answer_is_reported_while_it_grows().await;
    follow_ups_stay_on_one_branch().await;
    a_branch_that_fell_behind_is_replaced().await;
    a_question_without_a_chat_keeps_nothing().await;
    stopping_ends_the_question_and_its_branch().await;
    a_refused_permission_and_an_error_keep_nothing().await;
    a_branch_expires().await;
    a_question_lost_to_a_compaction_is_asked_again().await;
    an_agent_that_exits_leaves_nothing().await;
    leaving_the_conversation_takes_its_branches().await;
}

async fn an_answer_is_reported_while_it_grows() {
    let bench = Bench::new().await;
    let Asked {
        chat,
        mut progress,
        stop: _stop,
    } = chat("a", "1");
    let watching = tokio::spawn(async move {
        let mut seen = Vec::new();
        while progress.changed().await.is_ok() {
            seen.push(progress.borrow_and_update().clone());
        }
        seen
    });
    let answer = bench.session.side_chat(&chat, "Why?", &[]).await.unwrap();
    drop(chat);
    assert_eq!(answer, "Because so.\n\nWhy?");
    let seen = watching.await.unwrap();
    assert_eq!(seen[0], SideProgress::default());
    let step = seen.iter().position(|shown| shown.step.is_some()).unwrap();
    let call = seen[step].step.as_ref().unwrap();
    assert_eq!(
        (call.title.as_str(), call.status),
        ("ls", ToolStatus::InProgress)
    );
    assert_eq!((&call.input, &call.output), (&None, &None));
    assert_eq!(seen[step].answer, "");
    let mut answers: Vec<_> = seen[step..]
        .iter()
        .filter(|shown| shown.step.is_none())
        .map(|shown| shown.answer.as_str())
        .collect();
    answers.dedup();
    assert_eq!(answers[..4], ["", "Be", "Because", "Because so."]);
    assert!(answers.iter().all(|shown| answer.starts_with(shown)));
    bench.end().await;
}

async fn follow_ups_stay_on_one_branch() {
    let bench = Bench::new().await;
    assert_eq!(
        bench.ask("a", "1", "Why?").await.unwrap(),
        "Because so.\n\nWhy?"
    );
    assert_eq!(bench.listed().await, ["parent"]);
    // Nothing of the first answer comes back in the second one.
    assert_eq!(
        bench.ask("a", "1", "How?").await.unwrap(),
        "Because so.\n\nHow?"
    );
    bench.ask("b", "1", "Else?").await.unwrap();
    assert_eq!(
        bench.log(),
        [
            "fork parent -> fork-1",
            "ask fork-1 Why? instructed=true earlier=0",
            "ask fork-1 How? instructed=false earlier=0",
            "fork parent -> fork-2",
            "ask fork-2 Else? instructed=true earlier=0",
        ]
    );
    assert_eq!(bench.listed().await, ["parent"]);
    bench.session.end_side_chat("a").await;
    bench.until_stored(&["fork-2", "parent"]).await;
    bench.end().await;
}

async fn a_branch_that_fell_behind_is_replaced() {
    let bench = Bench::new().await;
    bench.ask("a", "1", "Why?").await.unwrap();
    let earlier = SideAnswer {
        id: "s".into(),
        ts: 0,
        chat: None,
        question: "Why?".into(),
        answer: "Because so.".into(),
    };
    let asked = chat("a", "2");
    bench
        .session
        .side_chat(&asked.chat, "How?", &[earlier])
        .await
        .unwrap();
    bench.until_stored(&["fork-2", "parent"]).await;
    let log = bench.log();
    assert!(log.contains(&"ask fork-2 How? instructed=true earlier=1".to_owned()));
    assert!(log.contains(&"session/close fork-1".to_owned()));
    bench.end().await;
}

async fn a_question_lost_to_a_compaction_is_asked_again() {
    let bench = Bench::new().await;
    let mut asked = chat("a", "1");
    // One from before the question, then one that runs for two looks, then its record.
    let looks = Arc::new(Mutex::new(0));
    let began = unix_ms();
    let seen = looks.clone();
    asked.chat.compactions = Some(Arc::new(move |id: &str| {
        assert_eq!(id, "fork-1");
        let mut looks = seen.lock().unwrap();
        *looks += 1;
        match *looks {
            1 | 2 => Compactions {
                running_since: Some(began),
                newest: Some(began - 60_000),
            },
            3 => Compactions {
                running_since: None,
                newest: Some(unix_ms()),
            },
            _ => Compactions::default(),
        }
    }));
    let shown = async {
        let shown = asked
            .progress
            .wait_for(|shown| shown.compacting_since.is_some())
            .await
            .unwrap();
        assert_eq!(shown.compacting_since, Some(began));
    };
    let answering = bench.session.side_chat(&asked.chat, "Full?", &[]);
    let (answer, ()) = tokio::join!(answering, shown);
    assert_eq!(answer.unwrap(), "Because so.\n\nFull?");
    assert_eq!(
        bench.log(),
        [
            "fork parent -> fork-1",
            "ask fork-1 Full? instructed=true earlier=0",
            "session/cancel fork-1",
            "ask fork-1 Full? instructed=true earlier=0",
        ]
    );
    assert_eq!(asked.progress.borrow().compacting_since, None);
    bench.session.end_side_chat("a").await;
    bench.until_stored(&["parent"]).await;
    bench.end().await;
}

async fn a_question_without_a_chat_keeps_nothing() {
    let bench = Bench::new().await;
    assert_eq!(
        bench.session.side_question("Why?", &[]).await.unwrap(),
        "Because so.\n\nWhy?"
    );
    bench.until_stored(&["parent"]).await;
    bench.end().await;
}

async fn stopping_ends_the_question_and_its_branch() {
    let bench = Bench::new().await;
    let mut asked = chat("a", "1");
    let stopping = async {
        asked
            .progress
            .wait_for(|shown| shown.answer == "It")
            .await
            .unwrap();
        asked.stop.send_replace(true);
    };
    let (answer, ()) = tokio::join!(bench.session.side_chat(&asked.chat, "Slow?", &[]), stopping);
    assert_eq!(answer.unwrap_err().code, ErrorCode::Cancelled);
    bench.until_stored(&["parent"]).await;
    let log = bench.log();
    assert_eq!(
        log[log.len() - 2..],
        ["session/cancel fork-1", "session/close fork-1"]
    );
    // The same chat goes on with a new branch.
    bench.ask("a", "1", "Why?").await.unwrap();
    assert_eq!(bench.stored(), ["fork-2", "parent"]);
    bench.end().await;
}

async fn a_refused_permission_and_an_error_keep_nothing() {
    let bench = Bench::new().await;
    let asked = chat("a", "1");
    let stopping = async {
        while !bench
            .log()
            .iter()
            .any(|line| line.starts_with("permission"))
        {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        asked.stop.send_replace(true);
    };
    let (answer, ()) = tokio::join!(bench.session.side_chat(&asked.chat, "Run?", &[]), stopping);
    assert_eq!(answer.unwrap_err().code, ErrorCode::Cancelled);
    assert!(bench
        .log()
        .contains(&r#"permission {"outcome":{"outcome":"cancelled"}}"#.to_owned()));
    let error = bench.ask("a", "1", "Fail?").await.unwrap_err();
    assert!(error.message.contains("overloaded"), "{}", error.message);
    bench.until_stored(&["parent"]).await;
    bench.end().await;
}

async fn a_branch_expires() {
    let bench = Bench::new().await;
    bench.ask("a", "1", "Why?").await.unwrap();
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(9 * 60)).await;
    tokio::time::resume();
    bench.ask("a", "1", "How?").await.unwrap();
    assert_eq!(bench.stored(), ["fork-1", "parent"]);
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(2 * 60)).await;
    tokio::time::resume();
    bench.until_stored(&["parent"]).await;
    bench.ask("a", "1", "Then?").await.unwrap();
    assert!(bench.log().contains(&"fork parent -> fork-2".to_owned()));
    bench.end().await;
}

async fn an_agent_that_exits_leaves_nothing() {
    let mut bench = Bench::new().await;
    bench.ask("a", "1", "Why?").await.unwrap();
    let error = bench.ask("b", "1", "Crash?").await.unwrap_err();
    assert_eq!(error.code, ErrorCode::AgentUnavailable);
    while !matches!(
        bench.events.recv().await.unwrap(),
        SessionEvent::Closed { .. }
    ) {}
    bench.until_stored(&["parent"]).await;
    assert_eq!(
        bench.ask("a", "1", "Why?").await.unwrap_err().code,
        ErrorCode::AgentUnavailable
    );
    bench.end().await;
}

async fn leaving_the_conversation_takes_its_branches() {
    let bench = Bench::new().await;
    bench.ask("a", "1", "Why?").await.unwrap();
    bench.ask("b", "1", "Why?").await.unwrap();
    assert_eq!(bench.stored(), ["fork-1", "fork-2", "parent"]);
    bench.session.detach().await;
    bench.until_stored(&["parent"]).await;
    bench.end().await;

    // Also when the agent goes while it still answers.
    let bench = Bench::new().await;
    let mut asked = chat("a", "1");
    let leaving = async {
        asked
            .progress
            .wait_for(|shown| shown.answer == "It")
            .await
            .unwrap();
        bench.agent.shutdown().await;
        assert_eq!(bench.stored(), ["parent"]);
    };
    let (answer, ()) = tokio::join!(bench.session.side_chat(&asked.chat, "Slow?", &[]), leaving);
    assert_eq!(answer.unwrap_err().code, ErrorCode::AgentUnavailable);
    bench.end().await;
}
