//! Draft History & Pick-by-Pick Replay persistence and hydration.
//!
//! Stores every draft session and pick snapshot (offered pack, chosen card(s)
//! supporting both 1-pick and Pick Two, and what 17Lands rated as Best Overall
//! and Best For Your Deck at pick time).

use super::{load_cards_metadata, ratings, DraftCardInfo};
use crate::db::DatabaseManager;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DraftSessionSummary {
    pub draft_id: String,
    pub event_name: String,
    pub set_code: String,
    pub format: String,
    pub picks_per_step: u8,
    pub source: String,
    pub is_simulated: bool,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub pick_count: i64,
    pub pool_count: usize,
    pub rated_picks: i64,
    pub matched_top_count: i64,
    pub matched_deck_count: i64,
    /// Average (picked_gih_wr - top_gih_wr) across rated picks (<= 0; closer to 0 = less value left on table).
    pub avg_wr_delta: Option<f64>,
    /// Linked Draft matches played after this real draft started (0 for simulated drafts).
    pub match_wins: i64,
    pub match_losses: i64,
    /// True on a completed trophy run (7 wins in Bo1 Draft, or 3–0 in Traditional Draft).
    pub is_trophy: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ReplayPackCard {
    pub card: DraftCardInfo,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
    pub gih_games: i32,
    pub alsa: Option<f64>,
    pub iwd: Option<f64>,
    pub is_picked: bool,
    pub is_top_rated: bool,
    pub is_best_deck: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DraftReplayPick {
    pub pack_number: u8,
    pub pick_number: u8,
    pub picks_expected: u8,
    pub active_color_filter: String,
    pub source: String,
    pub timestamp: String,
    pub picked_grp_ids: Vec<u32>,
    pub picked_cards: Vec<DraftCardInfo>,
    pub top_rated_grp_id: Option<u32>,
    pub best_deck_grp_id: Option<u32>,
    pub top_gih_wr: Option<f64>,
    pub picked_gih_wr: Option<f64>,
    pub wr_delta: Option<f64>,
    pub matched_top: bool,
    pub matched_deck: bool,
    pub pack_cards: Vec<ReplayPackCard>,
    /// Cumulative picked pool up to (but not including) this pick.
    pub pool_before_pick: Vec<DraftCardInfo>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DraftReplayDetail {
    pub session: DraftSessionSummary,
    pub picks: Vec<DraftReplayPick>,
    pub final_pool: Vec<DraftCardInfo>,
    pub final_deck_style: Option<ratings::DeckStyleEstimate>,
}

#[derive(Clone, Debug)]
pub struct PickSnapshotInput {
    pub draft_id: String,
    pub event_name: String,
    pub set_code: String,
    pub format: String,
    pub picks_per_step: u8,
    pub source: String,
    pub is_simulated: bool,
    pub pack_number: u8,
    pub pick_number: u8,
    pub pack_grp_ids: Vec<u32>,
    pub picked_grp_ids: Vec<u32>,
    pub pool_before_pick: Vec<u32>,
    pub pool_after_pick: Vec<u32>,
}

pub async fn upsert_draft_session_start(
    db: &DatabaseManager,
    draft_id: &str,
    event_name: &str,
    set_code: &str,
    format: &str,
    picks_per_step: u8,
    source: &str,
    is_simulated: bool,
) -> Result<(), String> {
    let now = chrono::Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO draft_sessions \
         (draft_id, event_name, set_code, format, picks_per_step, source, is_simulated, started_at, picked_pool_json) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]') \
         ON CONFLICT(draft_id) DO UPDATE SET \
           event_name = excluded.event_name, \
           set_code = CASE WHEN excluded.set_code != '' THEN excluded.set_code ELSE draft_sessions.set_code END, \
           format = CASE WHEN excluded.format != 'Unknown Draft' THEN excluded.format ELSE draft_sessions.format END, \
           picks_per_step = MAX(draft_sessions.picks_per_step, excluded.picks_per_step), \
           source = excluded.source",
    )
    .bind(draft_id)
    .bind(event_name)
    .bind(set_code)
    .bind(format)
    .bind(picks_per_step as i32)
    .bind(source)
    .bind(if is_simulated { 1 } else { 0 })
    .bind(&now)
    .execute(db.pool())
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Persist a single pick snapshot, evaluating the pack against the cached 17Lands
/// ratings so Best Overall / Best For Your Deck and WR deltas are captured accurately.
pub async fn record_draft_pick(
    db: &DatabaseManager,
    input: &PickSnapshotInput,
) -> Result<(), String> {
    upsert_draft_session_start(
        db,
        &input.draft_id,
        &input.event_name,
        &input.set_code,
        &input.format,
        input.picks_per_step,
        &input.source,
        input.is_simulated,
    )
    .await?;

    // Hydrate pack + pool_before_pick to score the offered pack cleanly.
    let mut all_ids = input.pack_grp_ids.clone();
    all_ids.extend_from_slice(&input.pool_before_pick);
    let card_map = load_cards_metadata(db, &all_ids).await;

    let to_card = |id: &u32| -> DraftCardInfo {
        card_map.get(id).cloned().unwrap_or_else(|| DraftCardInfo {
            grp_id: *id,
            name: format!("Unknown Card (#{id})"),
            mana_cost: None,
            cmc: 0,
            card_type: None,
            subtypes: None,
            rules_text: None,
            colors: String::new(),
            set_code: None,
            rarity: 0,
            owned_count: 0,
            known: false,
        })
    };

    let pack_cards: Vec<DraftCardInfo> = input.pack_grp_ids.iter().map(to_card).collect();
    let pool_cards: Vec<DraftCardInfo> = input.pool_before_pick.iter().map(to_card).collect();

    let eval = ratings::evaluate_pack_from_db(
        db,
        &input.set_code,
        &input.format,
        "ALL",
        input.pack_number.max(1),
        &pack_cards,
        &pool_cards,
    )
    .await;

    let top_rated_grp_id = eval.best_overall.as_ref().map(|h| h.grp_id as i64);
    let top_gih_wr = eval.best_overall.as_ref().and_then(|h| h.gih_wr);
    let best_deck_grp_id = eval.best_for_colors.as_ref().map(|h| h.grp_id as i64);

    // For Pick Two, take the best GIH WR among the picked cards for delta comparison.
    let picked_gih_wr: Option<f64> = input
        .picked_grp_ids
        .iter()
        .filter_map(|pid| eval.cards.iter().find(|c| c.grp_id == *pid)?.gih_wr)
        .reduce(f64::max);

    let pack_json = serde_json::to_string(&input.pack_grp_ids).unwrap_or_else(|_| "[]".into());
    let picked_json = serde_json::to_string(&input.picked_grp_ids).unwrap_or_else(|_| "[]".into());
    let pool_json = serde_json::to_string(&input.pool_after_pick).unwrap_or_else(|_| "[]".into());
    let now = chrono::Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO draft_picks \
         (draft_id, pack_number, pick_number, picks_expected, pack_grp_ids_json, picked_grp_ids_json, \
          top_rated_grp_id, top_gih_wr, best_deck_grp_id, picked_gih_wr, active_color_filter, source, timestamp) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(draft_id, pack_number, pick_number) DO UPDATE SET \
           pack_grp_ids_json = CASE WHEN length(excluded.pack_grp_ids_json) > 2 THEN excluded.pack_grp_ids_json ELSE draft_picks.pack_grp_ids_json END, \
           picked_grp_ids_json = excluded.picked_grp_ids_json, \
           top_rated_grp_id = COALESCE(excluded.top_rated_grp_id, draft_picks.top_rated_grp_id), \
           top_gih_wr = COALESCE(excluded.top_gih_wr, draft_picks.top_gih_wr), \
           best_deck_grp_id = COALESCE(excluded.best_deck_grp_id, draft_picks.best_deck_grp_id), \
           picked_gih_wr = COALESCE(excluded.picked_gih_wr, draft_picks.picked_gih_wr), \
           timestamp = excluded.timestamp",
    )
    .bind(&input.draft_id)
    .bind(input.pack_number as i32)
    .bind(input.pick_number as i32)
    .bind(input.picks_per_step as i32)
    .bind(&pack_json)
    .bind(&picked_json)
    .bind(top_rated_grp_id)
    .bind(top_gih_wr)
    .bind(best_deck_grp_id)
    .bind(picked_gih_wr)
    .bind(&eval.active_color_filter)
    .bind(&input.source)
    .bind(&now)
    .execute(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    sqlx::query("UPDATE draft_sessions SET picked_pool_json = ?, source = ? WHERE draft_id = ?")
        .bind(&pool_json)
        .bind(&input.source)
        .bind(&input.draft_id)
        .execute(db.pool())
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

pub async fn mark_draft_completed(
    db: &DatabaseManager,
    draft_id: &str,
    picked_pool: &[u32],
) -> Result<(), String> {
    let now = chrono::Utc::now().to_rfc3339();
    let pool_json = serde_json::to_string(picked_pool).unwrap_or_else(|_| "[]".into());
    sqlx::query(
        "UPDATE draft_sessions SET completed_at = COALESCE(completed_at, ?), picked_pool_json = ? WHERE draft_id = ?",
    )
    .bind(&now)
    .bind(&pool_json)
    .bind(draft_id)
    .execute(db.pool())
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn delete_draft_session(db: &DatabaseManager, draft_id: &str) -> Result<(), String> {
    sqlx::query("DELETE FROM draft_picks WHERE draft_id = ?")
        .bind(draft_id)
        .execute(db.pool())
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM draft_sessions WHERE draft_id = ?")
        .bind(draft_id)
        .execute(db.pool())
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn list_draft_history(
    db: &DatabaseManager,
    limit: i64,
) -> Result<Vec<DraftSessionSummary>, String> {
    let sessions = sqlx::query(
        "SELECT draft_id, event_name, set_code, format, picks_per_step, source, \
         is_simulated, started_at, completed_at, picked_pool_json \
         FROM draft_sessions \
         ORDER BY started_at DESC \
         LIMIT ?",
    )
    .bind(limit.clamp(1, 200))
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    // Pre-compute next real draft timestamp per session so real Draft matches are
    // bounded cleanly to each draft's active window without double-counting.
    let real_started_times: Vec<String> = sessions
        .iter()
        .filter(|r| r.get::<i64, _>("is_simulated") == 0)
        .map(|r| r.get::<String, _>("started_at"))
        .collect();

    let mut out = Vec::with_capacity(sessions.len());
    for row in sessions {
        let draft_id: String = row.get("draft_id");
        let is_simulated = row.get::<i64, _>("is_simulated") != 0;
        let started_at: String = row.get("started_at");
        let format: String = row.get("format");
        let pool_json: String = row.get("picked_pool_json");
        let pool_ids: Vec<u32> = serde_json::from_str(&pool_json).unwrap_or_default();

        // Link real (non-simulated) draft sessions to Draft matches played in their time window.
        let (match_wins, match_losses, is_trophy) = if is_simulated {
            (0, 0, false)
        } else {
            let next_real_start = real_started_times
                .iter()
                .filter(|t| t.as_str() > started_at.as_str())
                .min()
                .cloned();

            let match_rows = if let Some(ref end_ts) = next_real_start {
                sqlx::query(
                    "SELECT result FROM matches \
                     WHERE lower(format) LIKE '%draft%' \
                       AND timestamp >= ? AND timestamp < ? \
                     ORDER BY timestamp ASC \
                     LIMIT 10",
                )
                .bind(&started_at)
                .bind(end_ts)
                .fetch_all(db.pool())
                .await
                .unwrap_or_default()
            } else {
                sqlx::query(
                    "SELECT result FROM matches \
                     WHERE lower(format) LIKE '%draft%' \
                       AND timestamp >= ? \
                     ORDER BY timestamp ASC \
                     LIMIT 10",
                )
                .bind(&started_at)
                .fetch_all(db.pool())
                .await
                .unwrap_or_default()
            };

            let is_trad = format.to_ascii_lowercase().contains("trad");
            let mut wins = 0i64;
            let mut losses = 0i64;
            for mr in match_rows {
                let res: String = mr.get("result");
                let r_low = res.to_ascii_lowercase();
                if r_low.contains("win") || r_low == "victory" {
                    wins += 1;
                } else if r_low.contains("loss") || r_low == "defeat" {
                    losses += 1;
                }
                if is_trad {
                    if wins + losses >= 3 {
                        break;
                    }
                } else if wins >= 7 || losses >= 3 {
                    break;
                }
            }
            let trophy = if is_trad {
                wins >= 3 && losses == 0
            } else {
                wins >= 7
            };
            (wins, losses, trophy)
        };

        let pick_rows = sqlx::query(
            "SELECT picked_grp_ids_json, top_rated_grp_id, best_deck_grp_id, top_gih_wr, picked_gih_wr \
             FROM draft_picks WHERE draft_id = ?",
        )
        .bind(&draft_id)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default();

        let pick_count = pick_rows.len() as i64;
        let mut rated_picks = 0i64;
        let mut matched_top = 0i64;
        let mut matched_deck = 0i64;
        let mut delta_sum = 0.0f64;
        let mut delta_n = 0i64;

        for pr in &pick_rows {
            let picked_str: String = pr.get("picked_grp_ids_json");
            let picked_ids: Vec<u32> = serde_json::from_str(&picked_str).unwrap_or_default();
            let top_id = pr.get::<Option<i64>, _>("top_rated_grp_id").map(|v| v as u32);
            let deck_id = pr.get::<Option<i64>, _>("best_deck_grp_id").map(|v| v as u32);
            let top_wr: Option<f64> = pr.get("top_gih_wr");
            let picked_wr: Option<f64> = pr.get("picked_gih_wr");

            if let Some(tid) = top_id {
                rated_picks += 1;
                if picked_ids.contains(&tid) {
                    matched_top += 1;
                }
            }
            if let Some(did) = deck_id {
                if picked_ids.contains(&did) {
                    matched_deck += 1;
                }
            }
            if let (Some(tw), Some(pw)) = (top_wr, picked_wr) {
                delta_sum += pw - tw;
                delta_n += 1;
            }
        }

        out.push(DraftSessionSummary {
            draft_id,
            event_name: row.get("event_name"),
            set_code: row.get("set_code"),
            format,
            picks_per_step: row.get::<i32, _>("picks_per_step").max(1) as u8,
            source: row.get("source"),
            is_simulated,
            started_at,
            completed_at: row.get("completed_at"),
            pick_count,
            pool_count: pool_ids.len(),
            rated_picks,
            matched_top_count: matched_top,
            matched_deck_count: matched_deck,
            avg_wr_delta: if delta_n > 0 {
                Some(((delta_sum / delta_n as f64) * 10000.0).round() / 10000.0)
            } else {
                None
            },
            match_wins,
            match_losses,
            is_trophy,
        });
    }
    Ok(out)
}

pub async fn get_draft_replay(
    db: &DatabaseManager,
    draft_id: &str,
) -> Result<DraftReplayDetail, String> {
    let summaries = list_draft_history(db, 200).await?;
    let session = summaries
        .into_iter()
        .find(|s| s.draft_id == draft_id)
        .ok_or_else(|| format!("Draft session '{draft_id}' not found"))?;

    let pick_rows = sqlx::query(
        "SELECT pack_number, pick_number, picks_expected, pack_grp_ids_json, picked_grp_ids_json, \
         top_rated_grp_id, top_gih_wr, best_deck_grp_id, picked_gih_wr, active_color_filter, source, timestamp \
         FROM draft_picks \
         WHERE draft_id = ? \
         ORDER BY pack_number ASC, pick_number ASC",
    )
    .bind(draft_id)
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    let pool_row = sqlx::query("SELECT picked_pool_json FROM draft_sessions WHERE draft_id = ?")
        .bind(draft_id)
        .fetch_optional(db.pool())
        .await
        .map_err(|e| e.to_string())?;
    let final_pool_ids: Vec<u32> = pool_row
        .and_then(|r| serde_json::from_str(&r.get::<String, _>("picked_pool_json")).ok())
        .unwrap_or_default();

    // Collect every unique grpId across all packs and pools for one bulk hydration query.
    let mut all_ids_set: HashSet<u32> = final_pool_ids.iter().copied().collect();
    struct RawPick {
        pack_number: u8,
        pick_number: u8,
        picks_expected: u8,
        pack_ids: Vec<u32>,
        picked_ids: Vec<u32>,
        top_id: Option<u32>,
        top_wr: Option<f64>,
        deck_id: Option<u32>,
        picked_wr: Option<f64>,
        color_filter: String,
        source: String,
        timestamp: String,
    }
    let mut raw_picks = Vec::with_capacity(pick_rows.len());
    for pr in pick_rows {
        let pack_ids: Vec<u32> =
            serde_json::from_str(&pr.get::<String, _>("pack_grp_ids_json")).unwrap_or_default();
        let picked_ids: Vec<u32> =
            serde_json::from_str(&pr.get::<String, _>("picked_grp_ids_json")).unwrap_or_default();
        all_ids_set.extend(pack_ids.iter().copied());
        all_ids_set.extend(picked_ids.iter().copied());
        raw_picks.push(RawPick {
            pack_number: pr.get::<i32, _>("pack_number") as u8,
            pick_number: pr.get::<i32, _>("pick_number") as u8,
            picks_expected: pr.get::<i32, _>("picks_expected").max(1) as u8,
            pack_ids,
            picked_ids,
            top_id: pr.get::<Option<i64>, _>("top_rated_grp_id").map(|v| v as u32),
            top_wr: pr.get("top_gih_wr"),
            deck_id: pr.get::<Option<i64>, _>("best_deck_grp_id").map(|v| v as u32),
            picked_wr: pr.get("picked_gih_wr"),
            color_filter: pr.get("active_color_filter"),
            source: pr.get("source"),
            timestamp: pr.get("timestamp"),
        });
    }

    let all_ids: Vec<u32> = all_ids_set.into_iter().collect();
    let card_map = load_cards_metadata(db, &all_ids).await;
    let to_card = |id: &u32| -> DraftCardInfo {
        card_map.get(id).cloned().unwrap_or_else(|| DraftCardInfo {
            grp_id: *id,
            name: format!("Unknown Card (#{id})"),
            mana_cost: None,
            cmc: 0,
            card_type: None,
            subtypes: None,
            rules_text: None,
            colors: String::new(),
            set_code: None,
            rarity: 0,
            owned_count: 0,
            known: false,
        })
    };

    // Load cached ALL-decks ratings once for this set/format to annotate replay cards.
    let rating_rows = sqlx::query(
        "SELECT r.grp_id, r.letter_grade, r.gih_wr, r.gih_games, r.alsa, r.iwd \
         FROM draft_card_ratings r \
         JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
         WHERE s.expansion = ? AND s.color_filter = 'ALL' \
         ORDER BY s.is_test_fixture ASC, s.dataset_date DESC",
    )
    .bind(session.set_code.to_ascii_uppercase())
    .fetch_all(db.pool())
    .await
    .unwrap_or_default();

    let mut rating_map: HashMap<u32, (Option<String>, Option<f64>, i32, Option<f64>, Option<f64>)> =
        HashMap::new();
    for r in rating_rows {
        let gid = r.get::<i64, _>("grp_id") as u32;
        rating_map.entry(gid).or_insert_with(|| {
            (
                r.get("letter_grade"),
                r.get("gih_wr"),
                r.get("gih_games"),
                r.get("alsa"),
                r.get("iwd"),
            )
        });
    }

    let mut cumulative_pool: Vec<DraftCardInfo> = Vec::new();
    let mut picks = Vec::with_capacity(raw_picks.len());

    for rp in raw_picks {
        let pool_before_pick = cumulative_pool.clone();
        let pack_cards: Vec<ReplayPackCard> = rp
            .pack_ids
            .iter()
            .map(|gid| {
                let card = to_card(gid);
                let (letter_grade, gih_wr, gih_games, alsa, iwd) = rating_map
                    .get(gid)
                    .cloned()
                    .unwrap_or((None, None, 0, None, None));
                ReplayPackCard {
                    card,
                    letter_grade,
                    gih_wr,
                    gih_games,
                    alsa,
                    iwd,
                    is_picked: rp.picked_ids.contains(gid),
                    is_top_rated: rp.top_id == Some(*gid),
                    is_best_deck: rp.deck_id == Some(*gid),
                }
            })
            .collect();

        let matched_top = rp.top_id.is_some_and(|tid| rp.picked_ids.contains(&tid));
        let matched_deck = rp.deck_id.is_some_and(|did| rp.picked_ids.contains(&did));
        let wr_delta = match (rp.picked_wr, rp.top_wr) {
            (Some(pw), Some(tw)) => Some(((pw - tw) * 10000.0).round() / 10000.0),
            _ => None,
        };

        let picked_cards: Vec<DraftCardInfo> = rp.picked_ids.iter().map(to_card).collect();
        for pid in &rp.picked_ids {
            cumulative_pool.push(to_card(pid));
        }

        picks.push(DraftReplayPick {
            pack_number: rp.pack_number,
            pick_number: rp.pick_number,
            picks_expected: rp.picks_expected,
            active_color_filter: rp.color_filter,
            source: rp.source,
            timestamp: rp.timestamp,
            picked_grp_ids: rp.picked_ids,
            picked_cards,
            top_rated_grp_id: rp.top_id,
            best_deck_grp_id: rp.deck_id,
            top_gih_wr: rp.top_wr,
            picked_gih_wr: rp.picked_wr,
            wr_delta,
            matched_top,
            matched_deck,
            pack_cards,
            pool_before_pick,
        });
    }

    let final_pool: Vec<DraftCardInfo> = if !final_pool_ids.is_empty() {
        final_pool_ids.iter().map(to_card).collect()
    } else {
        cumulative_pool
    };

    let final_deck_style = ratings::estimate_deck_style(
        &final_pool,
        &HashMap::new(),
        Some(&session.set_code),
        None,
    );

    Ok(DraftReplayDetail {
        session,
        picks,
        final_pool,
        final_deck_style,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn records_and_replays_pick_two_and_standard_drafts() {
        let db = DatabaseManager::init().await.unwrap();
        let draft_id = format!("sim-draft-test-{}", chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1));
        let input = PickSnapshotInput {
            draft_id: draft_id.clone(),
            event_name: "PickTwoDraft_TRK".into(),
            set_code: "TRK".into(),
            format: "Pick Two Draft".into(),
            picks_per_step: 2,
            source: "Log".into(),
            is_simulated: true,
            pack_number: 1,
            pick_number: 1,
            pack_grp_ids: vec![91001, 91002, 91003, 91004],
            picked_grp_ids: vec![91001, 91002],
            pool_before_pick: vec![],
            pool_after_pick: vec![91001, 91002],
        };
        record_draft_pick(&db, &input).await.unwrap();
        mark_draft_completed(&db, &draft_id, &[91001, 91002])
            .await
            .unwrap();

        let history = list_draft_history(&db, 50).await.unwrap();
        let entry = history.iter().find(|s| s.draft_id == draft_id).expect("draft summary saved");
        assert_eq!(entry.pick_count, 1);
        assert_eq!(entry.pool_count, 2);
        assert_eq!(entry.picks_per_step, 2);
        assert!(entry.completed_at.is_some());

        let replay = get_draft_replay(&db, &draft_id).await.unwrap();
        assert_eq!(replay.picks.len(), 1);
        assert_eq!(replay.picks[0].picked_grp_ids, vec![91001, 91002]);
        assert_eq!(replay.picks[0].picked_cards.len(), 2);
        assert_eq!(replay.picks[0].pack_cards.iter().filter(|c| c.is_picked).count(), 2);

        delete_draft_session(&db, &draft_id).await.unwrap();
        let after = list_draft_history(&db, 50).await.unwrap();
        assert!(!after.iter().any(|s| s.draft_id == draft_id));
    }

    #[tokio::test]
    async fn links_real_draft_to_draft_matches_and_detects_trophy() {
        let db = DatabaseManager::init().await.unwrap();
        let draft_id = format!("real-draft-trophy-{}", chrono::Utc::now().timestamp_nanos_opt().unwrap_or(2));
        upsert_draft_session_start(
            &db,
            &draft_id,
            "PremierDraft_TRK",
            "TRK",
            "Premier Draft",
            1,
            "Log",
            false,
        )
        .await
        .unwrap();

        // Set deterministic draft start timestamp before 8 linked matches (7 wins, 1 loss).
        sqlx::query("UPDATE draft_sessions SET started_at = '2026-12-25T10:00:00Z' WHERE draft_id = ?")
            .bind(&draft_id)
            .execute(db.pool())
            .await
            .unwrap();

        for i in 0..8 {
            let mid = format!("draft-match-link-{draft_id}-{i}");
            let ts = format!("2026-12-25T10:{:02}:00Z", 10 + i * 5);
            let res = if i == 2 { "LOSS" } else { "WIN" };
            sqlx::query(
                "INSERT INTO matches (id, timestamp, date_str, format, result, duration_seconds, turns, going_first) \
                 VALUES (?, ?, '2026-12-25', 'Premier Draft', ?, 300, 7, 1)",
            )
            .bind(&mid)
            .bind(&ts)
            .bind(res)
            .execute(db.pool())
            .await
            .unwrap();
        }

        let history = list_draft_history(&db, 50).await.unwrap();
        let entry = history.iter().find(|s| s.draft_id == draft_id).unwrap();
        assert_eq!(entry.match_wins, 7);
        assert_eq!(entry.match_losses, 1);
        assert!(entry.is_trophy, "7-1 Bo1 Premier Draft must be flagged as a trophy");

        delete_draft_session(&db, &draft_id).await.unwrap();
    }
}
