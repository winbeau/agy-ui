//! How full the context of a conversation is, and when the agent compacts it. The agent records a
//! compaction only once it is done and says nothing until then, so one that is under way can only
//! be told from what comes before it.

use std::path::Path;

use rusqlite::OptionalExtension;
use verre_agent_api::ItemDraft;
use verre_proto::TokenUsage;

use crate::{
    sqlite, steps,
    wire::{timestamp_ms, Msg},
};

/// The agent compacts when a request would exceed about 512,000 tokens, and what was added since
/// the last answer is not counted yet.
const COMPACTS_AT: u64 = 508_000;
/// Of 150 requests this large that stayed silent for so long, 95 in 100 were compactions. Others
/// are answered sooner.
const SILENCE_MS: i64 = 15 * 1000;
/// The longest compaction on record took 139 s.
pub(crate) const LONGEST_MS: i64 = 5 * 60 * 1000;
/// Messages can arrive while a compaction runs, so its step need not be the newest.
const RECENT_STEPS: i64 = 16;

/// Since when the agent has been compacting the context, if it is doing so at `now`.
pub(crate) fn compacting_since(path: &Path, now: i64) -> rusqlite::Result<Option<i64>> {
    let conn = sqlite::open_readonly(path)?;
    let mut newest =
        conn.prepare("SELECT step_type, step_payload FROM steps ORDER BY idx DESC LIMIT 256")?;
    let mut rows = newest.query([])?;
    let lasts = |since: &i64| (0..=LONGEST_MS).contains(&(now - since));
    // When the oldest message without an answer came, and when the agent's newest step ended.
    let (mut asked_at, mut worked_at) = (None, None);
    let mut results = 0;
    while let Some(row) = rows.next()? {
        let kind: i64 = row.get(0)?;
        if kind == steps::STEP_TOOL {
            results += 1;
            if worked_at.is_some() {
                continue;
            }
        }
        let payload = row.get::<_, Option<Vec<u8>>>(1)?.unwrap_or_default();
        let payload = Msg(&payload);
        let time = |field| payload.path(&[5, field]).and_then(timestamp_ms);
        let at = time(8).or(time(1));
        match kind {
            steps::STEP_COMPACTION => return Ok(None),
            steps::STEP_USER_INPUT if asks_to_compact(payload) => return Ok(at.filter(lasts)),
            steps::STEP_USER_INPUT | steps::STEP_SYSTEM_MESSAGE => {
                if worked_at.is_none() {
                    asked_at = at.or(asked_at);
                }
            }
            steps::STEP_PLANNER => {
                let calls = payload.msg(20).map_or(0, |answer| answer.msgs(7).count());
                let since = match calls {
                    0 => worked_at.or(asked_at),
                    // A tool is still at work.
                    _ if results < calls => None,
                    _ => worked_at,
                };
                let full = context_used(payload).is_some_and(|used| used >= COMPACTS_AT);
                return Ok(since
                    .filter(lasts)
                    .filter(|since| full && now - since >= SILENCE_MS));
            }
            _ => worked_at = worked_at.or(at),
        }
    }
    Ok(None)
}

fn asks_to_compact(message: Msg<'_>) -> bool {
    message
        .msg(19)
        .and_then(|body| body.text(2))
        .is_some_and(|text| text.split_whitespace().next() == Some("/compact"))
}

/// The newest compaction, while it is among the newest steps.
pub(crate) fn read_compaction(path: &Path) -> rusqlite::Result<Option<ItemDraft>> {
    let conn = sqlite::open_readonly(path)?;
    let mut recent = conn.prepare(
        "SELECT idx, status, step_payload FROM steps
         WHERE step_type = ?1 AND idx > (SELECT MAX(idx) FROM steps) - ?2
         ORDER BY idx DESC LIMIT 1",
    )?;
    let mut rows = recent.query([steps::STEP_COMPACTION, RECENT_STEPS])?;
    let Some(row) = rows.next()? else {
        return Ok(None);
    };
    let mut builder = steps::Builder::default();
    builder.step(
        row.get(0)?,
        steps::STEP_COMPACTION,
        row.get(1)?,
        &row.get::<_, Option<Vec<u8>>>(2)?.unwrap_or_default(),
        None,
    );
    Ok(builder.finish().pop())
}

/// How full the context was at the newest answer, as a live session reports it. After a compaction
/// only the size of the window is known until the next answer.
pub(crate) fn read_usage(path: &Path) -> rusqlite::Result<Option<TokenUsage>> {
    let conn = sqlite::open_readonly(path)?;
    let mut answers = conn.prepare(
        "SELECT step_type, step_payload FROM steps WHERE step_type IN (?1, ?2)
         ORDER BY idx DESC LIMIT 8",
    )?;
    let mut rows = answers.query([steps::STEP_PLANNER, steps::STEP_COMPACTION])?;
    let (mut used, mut compacted) = (None, false);
    while let (None, false, Some(row)) = (used, compacted, rows.next()?) {
        if row.get::<_, i64>(0)? == steps::STEP_COMPACTION {
            compacted = true;
            continue;
        }
        // The newest answers may still lack their numbers.
        let payload = row.get::<_, Option<Vec<u8>>>(1)?.unwrap_or_default();
        used = context_used(Msg(&payload));
    }
    let window = conn
        .query_row(
            "SELECT data FROM gen_metadata ORDER BY idx DESC LIMIT 1",
            [],
            |row| row.get::<_, Option<Vec<u8>>>(0),
        )
        .optional()?
        .flatten()
        .and_then(|data| Msg(&data).path(&[3, 13, 2])?.uint(22));
    let known = window.is_some() && (used.is_some() || compacted);
    Ok(known.then(|| TokenUsage {
        context_used: used,
        context_window: window,
        ..TokenUsage::default()
    }))
}

fn context_used(answer: Msg<'_>) -> Option<u64> {
    let counts = answer.path(&[5, 9])?;
    let [input, output, cached] = [2, 3, 5].map(|field| counts.uint(field).unwrap_or(0));
    Some(input + output + cached).filter(|used| *used > 0)
}
