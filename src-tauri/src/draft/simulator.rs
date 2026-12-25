//! Test Environment–only Draft Simulator.
//!
//! Writes Arena-format draft lines to a dedicated fake log file inside the OS
//! temp directory (`rhystic-tracker-draft-sim.log`) and attaches the REAL
//! `FileTailer` + `draft::log_provider` + `DraftEngine` reconciler.
//! Never writes to the real `Player.log` or production `rhystic.db`.

use super::{
    history, load_cards_metadata, DraftCardInfo, DraftEngine, DraftPersistAction, DraftPhase,
    DraftStateView, DraftTraceEntry, MemoryDraftCandidate, MemoryTestMode,
};
use crate::db::DatabaseManager;
use crate::tailer::{FileTailer, TailerEvent};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex};
use tokio::time::{sleep, Duration};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SimScenario {
    Quick,
    PremierMissingP1p1,
    PickTwo,
    MidDraftLaunch,
    DuplicateLines,
    UnknownGrpid,
}

impl SimScenario {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Quick => "quick",
            Self::PremierMissingP1p1 => "premier-missing-p1p1",
            Self::PickTwo => "pick-two",
            Self::MidDraftLaunch => "mid-draft-launch",
            Self::DuplicateLines => "duplicate-lines",
            Self::UnknownGrpid => "unknown-grpid",
        }
    }

    pub fn is_bot(&self) -> bool {
        matches!(self, Self::Quick | Self::MidDraftLaunch | Self::DuplicateLines | Self::UnknownGrpid)
    }

    pub fn picks_per_step(&self) -> u8 {
        match self {
            Self::PickTwo => 2,
            _ => 1,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DraftSimStatus {
    pub running: bool,
    pub auto_playing: bool,
    pub scenario: Option<SimScenario>,
    pub memory_mode: MemoryTestMode,
    pub pack_source: String,
    pub fake_log_path: Option<String>,
    pub fixture_verified_count: usize,
    pub provisional_count: usize,
    pub trace: Vec<DraftTraceEntry>,
    pub state: DraftStateView,
}

struct SimSession {
    scenario: SimScenario,
    set_code: String,
    draft_id: String,
    event_name: String,
    pack_source: String,
    fake_log_path: PathBuf,
    /// Pre-built 3 rounds × 8 seats × 14-card packs (real rotating 8-seat pod).
    rounds: Vec<Vec<Vec<u32>>>,
    /// Active round's 8 rotating packs (seat 0 is always the human player).
    table_packs: Vec<Vec<u32>>,
    /// 0-based current pack round (0..3).
    pack_idx: usize,
    /// 0-based current pick index within the round.
    pick_idx: usize,
    /// Seat 0's currently visible pack (kept in sync with `table_packs[0]`).
    remaining_pack: Vec<u32>,
    /// Cards picked so far on the simulator side.
    picked_pool: Vec<u32>,
    /// Whether the active pack was withheld (Premier missing P1P1).
    p1p1_withheld: bool,
    /// Backup card ID for generating a mismatching fake memory card.
    alternate_card_id: u32,
    completed: bool,
    tailer_stop: Arc<AtomicBool>,
    auto_stop: Option<Arc<AtomicBool>>,
}

pub struct DraftRuntime {
    pub engine: Arc<Mutex<DraftEngine>>,
    sim: Arc<Mutex<Option<SimSession>>>,
    memory_mode: Arc<Mutex<MemoryTestMode>>,
    /// True while a Test Environment simulation is active (so real Player.log
    /// lines don't interleave with the fake simulation).
    pub sim_active: Arc<AtomicBool>,
}

impl Default for DraftRuntime {
    fn default() -> Self {
        Self::new()
    }
}

impl DraftRuntime {
    pub fn new() -> Self {
        Self {
            engine: Arc::new(Mutex::new(DraftEngine::new())),
            sim: Arc::new(Mutex::new(None)),
            memory_mode: Arc::new(Mutex::new(MemoryTestMode::Unavailable)),
            sim_active: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn fake_log_path() -> PathBuf {
        std::env::temp_dir().join("rhystic-tracker-draft-sim.log")
    }

    /// Feed a line from the real `Player.log` tailer (ignored while a Test Env
    /// simulation is running so the two streams never mix).
    pub async fn ingest_real_log_line(&self, line: &str, db: &DatabaseManager) -> bool {
        if self.sim_active.load(Ordering::Relaxed) {
            return false;
        }
        if !super::log_provider::is_draft_related_line(line) {
            return false;
        }
        let action = {
            let mut eng = self.engine.lock().await;
            eng.ingest_log_line(line, false, false)
        };
        apply_persist_action(db, action).await;
        true
    }

    pub async fn get_state_view(&self, db: &DatabaseManager) -> DraftStateView {
        let (ids, eng_clone) = {
            let eng = self.engine.lock().await;
            let mut ids = eng.current_pack.clone();
            ids.extend_from_slice(&eng.picked_pool);
            (ids, eng.clone())
        };
        let cards = load_cards_metadata(db, &ids).await;
        eng_clone.to_view(&cards)
    }

    pub async fn get_sim_status(&self, db: &DatabaseManager) -> DraftSimStatus {
        let state = self.get_state_view(db).await;
        let trace = {
            let eng = self.engine.lock().await;
            eng.trace.clone()
        };
        let fixture_verified_count = trace
            .iter()
            .filter(|t| t.format_tag == "fixture-verified")
            .count();
        let provisional_count = trace
            .iter()
            .filter(|t| t.format_tag == "provisional")
            .count();
        let memory_mode = *self.memory_mode.lock().await;
        let sim_guard = self.sim.lock().await;
        let (running, auto_playing, scenario, pack_source, fake_log_path) = match sim_guard.as_ref()
        {
            Some(s) => (
                !s.completed,
                s.auto_stop
                    .as_ref()
                    .is_some_and(|flag| flag.load(Ordering::Relaxed)),
                Some(s.scenario),
                s.pack_source.clone(),
                Some(s.fake_log_path.to_string_lossy().to_string()),
            ),
            None => (
                false,
                false,
                None,
                "None (click Start to load packs)".to_string(),
                None,
            ),
        };
        DraftSimStatus {
            running,
            auto_playing,
            scenario,
            memory_mode,
            pack_source,
            fake_log_path,
            fixture_verified_count,
            provisional_count,
            trace,
            state,
        }
    }

    pub async fn set_memory_mode(&self, mode: MemoryTestMode, db: &DatabaseManager) {
        *self.memory_mode.lock().await = mode;
        self.apply_fake_memory_reconcile(db).await;
    }

    pub async fn reset(&self) {
        let mut sim_guard = self.sim.lock().await;
        if let Some(s) = sim_guard.take() {
            s.tailer_stop.store(false, Ordering::Relaxed);
            if let Some(a) = s.auto_stop {
                a.store(false, Ordering::Relaxed);
            }
        }
        self.sim_active.store(false, Ordering::Relaxed);
        let mut eng = self.engine.lock().await;
        eng.reset();
        let _ = std::fs::remove_file(Self::fake_log_path());
    }

    pub async fn start_sim<F>(
        &self,
        scenario: SimScenario,
        memory_mode: MemoryTestMode,
        db: Arc<DatabaseManager>,
        emit_update: F,
    ) -> Result<DraftSimStatus, String>
    where
        F: Fn() + Send + Sync + 'static,
    {
        // Clean up any previous simulation first.
        self.reset().await;
        *self.memory_mode.lock().await = memory_mode;

        let (set_code, pack_source, rounds, alternate_card_id) = build_pod_rounds_from_db(&db).await;
        let fake_log_path = Self::fake_log_path();
        // Truncate/create fresh fake log file.
        File::create(&fake_log_path)
            .map_err(|e| format!("failed to create fake log {}: {e}", fake_log_path.display()))?;

        let ts_ms = chrono::Utc::now().timestamp_millis();
        let draft_id = format!("sim-{}-{ts_ms}", scenario.as_str());
        let event_name = match scenario {
            SimScenario::Quick
            | SimScenario::MidDraftLaunch
            | SimScenario::DuplicateLines
            | SimScenario::UnknownGrpid => format!("QuickDraft_{set_code}_20261225"),
            SimScenario::PremierMissingP1p1 => format!("PremierDraft_{set_code}_20261225"),
            SimScenario::PickTwo => format!("PickTwoDraft_{set_code}_20261225"),
        };

        let mut table_packs = rounds[0].clone();
        if scenario == SimScenario::UnknownGrpid {
            // Inject an uncached grpId at index 0 of seat 0's P1P1 pack alongside real cards.
            table_packs[0][0] = 9_999_999;
        }
        let first_pack = table_packs[0].clone();

        let mut session = SimSession {
            scenario,
            set_code: set_code.clone(),
            draft_id: draft_id.clone(),
            event_name: event_name.clone(),
            pack_source,
            fake_log_path: fake_log_path.clone(),
            rounds,
            table_packs,
            pack_idx: 0,
            pick_idx: 0,
            remaining_pack: first_pack,
            picked_pool: Vec::new(),
            p1p1_withheld: scenario == SimScenario::PremierMissingP1p1,
            alternate_card_id,
            completed: false,
            tailer_stop: Arc::new(AtomicBool::new(true)),
            auto_stop: None,
        };

        // For MidDraftLaunch, pre-write P1P1..P2P3 to the fake log BEFORE attaching the real tailer!
        if scenario == SimScenario::MidDraftLaunch {
            append_line(&fake_log_path, &format_event_join(&session.event_name))?;
            // Simulate all of Pack 1 + 3 picks of Pack 2 before the tailer attaches.
            while session.pack_idx == 0 || (session.pack_idx == 1 && session.pick_idx < 3) {
                let pack_line = format_bot_pack(&session);
                append_line(&fake_log_path, &pack_line)?;
                let chosen = vec![session.remaining_pack[0]];
                let pick_line = format_bot_pick(&session, &chosen);
                append_line(&fake_log_path, &pick_line)?;
                advance_session_after_pick(&mut session, &chosen);
            }
            // Write the current live pack (P2P4) so the tailer lands right on it.
            append_line(&fake_log_path, &format_bot_pack(&session))?;
        } else {
            // Write EventJoin + opening pack (except PremierMissingP1p1 which omits P1P1 Draft.Notify).
            append_line(&fake_log_path, &format_event_join(&session.event_name))?;
            if scenario == SimScenario::DuplicateLines {
                append_line(
                    &fake_log_path,
                    "[UnityCrossThreadLogger]Client.SceneChange {\"toSceneName\":\"DraftScene\"}",
                )?;
            }
            if !session.p1p1_withheld {
                let pack_line = format_pack_line(&session);
                append_line(&fake_log_path, &pack_line)?;
                if scenario == SimScenario::DuplicateLines {
                    append_line(&fake_log_path, &pack_line)?;
                }
            }
        }

        // Spawn the REAL FileTailer on the fake Player.log!
        let (tx, mut rx) = mpsc::channel::<TailerEvent>(256);
        let tailer = FileTailer::new_from_end(fake_log_path.clone(), tx);
        session.tailer_stop = tailer.stop_handle();
        let stop_flag = session.tailer_stop.clone();

        *self.sim.lock().await = Some(session);
        self.sim_active.store(true, Ordering::Relaxed);

        let engine_ref = self.engine.clone();
        let sim_ref = self.sim.clone();
        let mem_mode_ref = self.memory_mode.clone();
        let db_ref = db.clone();
        let emit_cb = Arc::new(emit_update);

        tokio::spawn(async move {
            tailer.run().await;
        });

        let emit_for_task = emit_cb.clone();
        tokio::spawn(async move {
            while let Some(ev) = rx.recv().await {
                if !stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                match ev {
                    TailerEvent::Line(line) => {
                        let action = {
                            let mut eng = engine_ref.lock().await;
                            eng.ingest_log_line(&line, true, true)
                        };
                        apply_persist_action(&db_ref, action).await;
                        reconcile_fake_memory(&engine_ref, &sim_ref, &mem_mode_ref, &db_ref).await;
                        (emit_for_task)();
                    }
                    TailerEvent::InitialCatchupComplete => {
                        reconcile_fake_memory(&engine_ref, &sim_ref, &mem_mode_ref, &db_ref).await;
                        (emit_for_task)();
                    }
                    TailerEvent::Rotated => {}
                }
            }
        });

        // Wait briefly for the real tailer to ingest the initial lines so the caller
        // gets the live P1P1 (or P2P4) state right away.
        sleep(Duration::from_millis(80)).await;
        self.apply_fake_memory_reconcile(&db).await;
        (emit_cb)();
        Ok(self.get_sim_status(&db).await)
    }

    pub async fn submit_pick(
        &self,
        requested_grp_ids: Vec<u32>,
        db: &DatabaseManager,
    ) -> Result<DraftSimStatus, String> {
        let mut sim_guard = self.sim.lock().await;
        let Some(session) = sim_guard.as_mut() else {
            return Err("No active draft simulation — click Start first".to_string());
        };
        if session.completed {
            return Ok({
                drop(sim_guard);
                self.get_sim_status(db).await
            });
        }

        let needed = (session.scenario.picks_per_step() as usize).min(session.remaining_pack.len());
        let chosen: Vec<u32> = if requested_grp_ids.is_empty() {
            session.remaining_pack.iter().take(needed).copied().collect()
        } else {
            if requested_grp_ids.len() != needed {
                return Err(format!(
                    "Expected {needed} card(s) for this pick, got {}",
                    requested_grp_ids.len()
                ));
            }
            for id in &requested_grp_ids {
                if !session.remaining_pack.contains(id) {
                    return Err(format!("Card grpId {id} is not in the current pack"));
                }
            }
            requested_grp_ids
        };

        let pick_line = format_pick_line(session, &chosen);
        append_line(&session.fake_log_path, &pick_line)?;
        if session.scenario == SimScenario::DuplicateLines {
            append_line(&session.fake_log_path, &pick_line)?;
        }

        session.p1p1_withheld = false;
        advance_session_after_pick(session, &chosen);

        if session.completed {
            let done_line = format_complete_line(session);
            append_line(&session.fake_log_path, &done_line)?;
        } else {
            let pack_line = format_pack_line(session);
            append_line(&session.fake_log_path, &pack_line)?;
            if session.scenario == SimScenario::DuplicateLines {
                append_line(&session.fake_log_path, &pack_line)?;
            }
        }
        drop(sim_guard);

        // Give the real tailer a tick to read the appended lines.
        sleep(Duration::from_millis(290)).await;
        Ok(self.get_sim_status(db).await)
    }

    pub async fn set_auto<F>(
        self: &Arc<Self>,
        enabled: bool,
        delay_ms: u64,
        db: Arc<DatabaseManager>,
        emit_update: F,
    ) -> Result<DraftSimStatus, String>
    where
        F: Fn() + Send + Sync + 'static,
    {
        let mut sim_guard = self.sim.lock().await;
        let Some(session) = sim_guard.as_mut() else {
            return Err("No active draft simulation — click Start first".to_string());
        };
        if let Some(prev) = session.auto_stop.take() {
            prev.store(false, Ordering::Relaxed);
        }
        if enabled && !session.completed {
            let flag = Arc::new(AtomicBool::new(true));
            session.auto_stop = Some(flag.clone());
            let runtime = self.clone();
            let db_for_task = db.clone();
            let interval = delay_ms.clamp(350, 5000);
            tokio::spawn(async move {
                while flag.load(Ordering::Relaxed) {
                    sleep(Duration::from_millis(interval)).await;
                    if !flag.load(Ordering::Relaxed) {
                        break;
                    }
                    let done = {
                        let g = runtime.sim.lock().await;
                        g.as_ref().map(|s| s.completed).unwrap_or(true)
                    };
                    if done {
                        flag.store(false, Ordering::Relaxed);
                        break;
                    }
                    if runtime.submit_pick(Vec::new(), &db_for_task).await.is_err() {
                        flag.store(false, Ordering::Relaxed);
                        break;
                    }
                    emit_update();
                }
            });
        }
        drop(sim_guard);
        Ok(self.get_sim_status(&db).await)
    }

    async fn apply_fake_memory_reconcile(&self, db: &DatabaseManager) {
        reconcile_fake_memory(&self.engine, &self.sim, &self.memory_mode, db).await;
    }
}

async fn apply_persist_action(db: &DatabaseManager, action: Option<DraftPersistAction>) {
    match action {
        Some(DraftPersistAction::PickRecorded(input)) => {
            if let Err(e) = history::record_draft_pick(db, &input).await {
                eprintln!("[DRAFT] Failed to persist draft pick: {e}");
            }
        }
        Some(DraftPersistAction::DraftCompleted {
            draft_id,
            picked_pool,
        }) => {
            if let Err(e) = history::mark_draft_completed(db, &draft_id, &picked_pool).await {
                eprintln!("[DRAFT] Failed to mark draft completed: {e}");
            }
        }
        None => {}
    }
}

async fn reconcile_fake_memory(
    engine_ref: &Arc<Mutex<DraftEngine>>,
    sim_ref: &Arc<Mutex<Option<SimSession>>>,
    mem_mode_ref: &Arc<Mutex<MemoryTestMode>>,
    db: &DatabaseManager,
) {
    let mode = *mem_mode_ref.lock().await;
    let candidate = {
        let sim_guard = sim_ref.lock().await;
        match sim_guard.as_ref() {
            Some(s) if !s.completed => match mode {
                MemoryTestMode::Unavailable => None,
                MemoryTestMode::Match => Some(MemoryDraftCandidate {
                    set_code: Some(s.set_code.clone()),
                    pack_number: (s.pack_idx + 1) as u8,
                    pick_number: (s.pick_idx + 1) as u8,
                    picks_per_step: s.scenario.picks_per_step(),
                    current_pack: s.remaining_pack.clone(),
                    picked_pool: s.picked_pool.clone(),
                }),
                MemoryTestMode::Mismatch => {
                    let mut mismatched = s.remaining_pack.clone();
                    if let Some(first) = mismatched.first_mut() {
                        *first = s.alternate_card_id;
                    }
                    Some(MemoryDraftCandidate {
                        set_code: Some(s.set_code.clone()),
                        pack_number: (s.pack_idx + 1) as u8,
                        pick_number: (s.pick_idx + 1) as u8,
                        picks_per_step: s.scenario.picks_per_step(),
                        current_pack: mismatched,
                        picked_pool: s.picked_pool.clone(),
                    })
                }
            },
            _ => None,
        }
    };

    let lookup_ids: Vec<u32> = {
        let mut ids = Vec::new();
        if let Some(ref c) = candidate {
            ids.extend_from_slice(&c.current_pack);
        }
        let eng = engine_ref.lock().await;
        ids.extend_from_slice(&eng.current_pack);
        ids
    };
    let known_cards: HashMap<u32, DraftCardInfo> = load_cards_metadata(db, &lookup_ids).await;

    let mut eng = engine_ref.lock().await;
    if eng.phase == DraftPhase::Drafting {
        eng.reconcile_memory(candidate, &known_cards);
    }
}

fn advance_session_after_pick(session: &mut SimSession, chosen: &[u32]) {
    // 1. Seat 0 (the player) takes their chosen card(s) from seat 0's current pack.
    for id in chosen {
        session.picked_pool.push(*id);
        if let Some(pos) = session.table_packs[0].iter().position(|x| x == id) {
            session.table_packs[0].remove(pos);
        }
    }

    // 2. Seats 1..7 (the 7 other drafters at the table) each draft `picks_per_step`
    //    card(s) from their own current pack (taking from the front — highest rarity first).
    let bot_picks = session.scenario.picks_per_step() as usize;
    for seat in 1..session.table_packs.len() {
        let take = bot_picks.min(session.table_packs[seat].len());
        session.table_packs[seat].drain(0..take);
    }

    // 3. Rotate all 8 packs around the table:
    //    Pack 1 & Pack 3 pass LEFT (seat 0 receives from seat 7 -> rotate_right(1)),
    //    Pack 2 passes RIGHT (seat 0 receives from seat 1 -> rotate_left(1)).
    if session.pack_idx == 1 {
        session.table_packs.rotate_left(1);
    } else {
        session.table_packs.rotate_right(1);
    }

    // 4. Advance to next pick, or open the next round of 8 fresh packs when empty.
    if session.table_packs[0].is_empty() {
        session.pack_idx += 1;
        session.pick_idx = 0;
        if session.pack_idx >= session.rounds.len() {
            session.completed = true;
            session.remaining_pack.clear();
        } else {
            session.table_packs = session.rounds[session.pack_idx].clone();
            session.remaining_pack = session.table_packs[0].clone();
        }
    } else {
        session.pick_idx += 1;
        session.remaining_pack = session.table_packs[0].clone();
    }
}

fn append_line(path: &PathBuf, line: &str) -> Result<(), String> {
    let mut f = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("failed opening fake log {}: {e}", path.display()))?;
    writeln!(f, "{line}").map_err(|e| format!("failed writing fake log: {e}"))?;
    f.flush().map_err(|e| format!("failed flushing fake log: {e}"))?;
    Ok(())
}

fn format_event_join(event_name: &str) -> String {
    format!(
        r#"[UnityCrossThreadLogger]==> EventJoin {{"EventName":"{event_name}"}}"#
    )
}

fn format_bot_pack(s: &SimSession) -> String {
    let pack_json: Vec<String> = s.remaining_pack.iter().map(|id| format!("\"{id}\"")).collect();
    let pool_json: Vec<String> = s.picked_pool.iter().map(|id| format!("\"{id}\"")).collect();
    format!(
        r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {{"DraftId":"{}","EventName":"{}","DraftStatus":"PickNext","PackNumber":{},"PickNumber":{},"DraftPack":[{}],"PickedCards":[{}]}}"#,
        s.draft_id,
        s.event_name,
        s.pack_idx,
        s.pick_idx,
        pack_json.join(","),
        pool_json.join(","),
    )
}

fn format_bot_pick(s: &SimSession, chosen: &[u32]) -> String {
    let first = chosen.first().copied().unwrap_or(0);
    format!(
        r#"[UnityCrossThreadLogger]==> BotDraft_DraftPick {{"DraftId":"{}","PackNumber":{},"PickNumber":{},"CardId":{}}}"#,
        s.draft_id, s.pack_idx, s.pick_idx, first
    )
}

fn format_human_pack(s: &SimSession) -> String {
    let cards = s
        .remaining_pack
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");
    if s.scenario == SimScenario::PickTwo {
        format!(
            r#"[UnityCrossThreadLogger]Draft.Notify {{"draftId":"{}","SelfPack":{},"SelfPick":{},"NumCardsToPick":2,"PackCards":"{}"}}"#,
            s.draft_id,
            s.pack_idx + 1,
            s.pick_idx + 1,
            cards
        )
    } else {
        format!(
            r#"[UnityCrossThreadLogger]Draft.Notify {{"draftId":"{}","SelfPack":{},"SelfPick":{},"PackCards":"{}"}}"#,
            s.draft_id,
            s.pack_idx + 1,
            s.pick_idx + 1,
            cards
        )
    }
}

fn format_human_pick(s: &SimSession, chosen: &[u32]) -> String {
    let ids = chosen
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");
    format!(
        r#"[UnityCrossThreadLogger]==> EventPlayerDraftMakePick {{"DraftId":"{}","Pack":{},"Pick":{},"GrpIds":[{}]}}"#,
        s.draft_id,
        s.pack_idx + 1,
        s.pick_idx + 1,
        ids
    )
}

fn format_pack_line(s: &SimSession) -> String {
    if s.scenario.is_bot() {
        format_bot_pack(s)
    } else {
        format_human_pack(s)
    }
}

fn format_pick_line(s: &SimSession, chosen: &[u32]) -> String {
    if s.scenario.is_bot() {
        format_bot_pick(s, chosen)
    } else {
        format_human_pick(s, chosen)
    }
}

fn format_complete_line(s: &SimSession) -> String {
    if s.scenario.is_bot() {
        let pool_json: Vec<String> = s.picked_pool.iter().map(|id| format!("\"{id}\"")).collect();
        format!(
            r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {{"DraftId":"{}","EventName":"{}","DraftStatus":"DraftComplete","PackNumber":2,"PickNumber":0,"DraftPack":[],"PickedCards":[{}]}}"#,
            s.draft_id,
            s.event_name,
            pool_json.join(","),
        )
    } else {
        format!(
            r#"[UnityCrossThreadLogger]<== Draft_CompleteDraft {{"DraftId":"{}","EventName":"{}"}}"#,
            s.draft_id, s.event_name
        )
    }
}

/// Build a full 8-seat rotating pod (3 rounds × 8 seats × 14-card packs) from
/// `cards_cache` with realistic booster rarity collation (1 rare/mythic,
/// 3 uncommons, 10 commons per pack). Returns `(set_code, pack_source_label,
/// rounds, alternate_card_id)`.
async fn build_pod_rounds_from_db(
    db: &DatabaseManager,
) -> (String, String, Vec<Vec<Vec<u32>>>, u32) {
    const ROUNDS: usize = 3;
    const SEATS: usize = 8;
    const PACK_SIZE: usize = 14;

    let target_set: String = match sqlx::query(
        "SELECT set_code, COUNT(*) AS cnt FROM cards_cache \
         WHERE set_code IS NOT NULL AND set_code != '' \
           AND rarity >= 2 \
           AND COALESCE(card_type, '') NOT LIKE '%Basic Land%' \
           AND COALESCE(card_type, '') NOT LIKE '%Token%' \
           AND COALESCE(card_type, '') NOT LIKE '%Emblem%' \
         GROUP BY set_code \
         ORDER BY CASE WHEN UPPER(set_code) = 'TRK' THEN 0 ELSE 1 END, cnt DESC \
         LIMIT 1",
    )
    .fetch_optional(db.pool())
    .await
    {
        Ok(Some(row)) => row
            .get::<String, _>("set_code")
            .trim()
            .to_ascii_uppercase(),
        _ => "TRK".to_string(),
    };

    let rows = sqlx::query(
        "SELECT grp_id, rarity FROM cards_cache \
         WHERE UPPER(set_code) = ? \
           AND rarity >= 2 \
           AND COALESCE(card_type, '') NOT LIKE '%Basic Land%' \
           AND COALESCE(card_type, '') NOT LIKE '%Token%' \
           AND COALESCE(card_type, '') NOT LIKE '%Emblem%' \
         ORDER BY grp_id ASC",
    )
    .bind(&target_set)
    .fetch_all(db.pool())
    .await
    .unwrap_or_default();

    let mut rares_mythics: Vec<u32> = Vec::new();
    let mut uncommons: Vec<u32> = Vec::new();
    let mut commons: Vec<u32> = Vec::new();
    let mut all_ids: Vec<u32> = Vec::new();

    for r in rows {
        let id = r.get::<i64, _>("grp_id") as u32;
        let rarity = r.get::<i32, _>("rarity");
        if id == 0 {
            continue;
        }
        all_ids.push(id);
        match rarity {
            4 | 5 => rares_mythics.push(id),
            3 => uncommons.push(id),
            _ => commons.push(id),
        }
    }

    if all_ids.len() < PACK_SIZE + 1 {
        all_ids = (90_001u32..=90_120u32).collect();
        rares_mythics = all_ids[0..24].to_vec();
        uncommons = all_ids[24..60].to_vec();
        commons = all_ids[60..120].to_vec();
    } else {
        if rares_mythics.is_empty() {
            rares_mythics = all_ids.clone();
        }
        if uncommons.is_empty() {
            uncommons = all_ids.clone();
        }
        if commons.is_empty() {
            commons = all_ids.clone();
        }
    }

    // Fresh time-seeded LCG shuffle per draft run (SplitMix64 avalanche) so every
    // Start deals a brand-new 8-seat pod of 24 packs (1 rare/mythic + 3 uncommons + 10 commons).
    let now_nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x517cc1b727220a95);
    let mut seed: u64 = now_nanos ^ 0x9e3779b97f4a7c15;
    seed = (seed ^ (seed >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    seed = (seed ^ (seed >> 27)).wrapping_mul(0x94d049bb133111eb);
    seed ^= seed >> 31;
    let mut next_idx = |len: usize| -> usize {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((seed >> 33) as usize) % len
    };

    let mut rounds = Vec::with_capacity(ROUNDS);
    for _round in 0..ROUNDS {
        let mut seats = Vec::with_capacity(SEATS);
        for _seat in 0..SEATS {
            let mut pack: Vec<u32> = Vec::with_capacity(PACK_SIZE);
            let mut push_unique = |pack: &mut Vec<u32>, pool: &[u32], count: usize| {
                let mut attempts = 0;
                let target = pack.len() + count;
                while pack.len() < target && attempts < pool.len() * 4 + 16 {
                    attempts += 1;
                    let c = pool[next_idx(pool.len())];
                    if !pack.contains(&c) {
                        pack.push(c);
                    }
                }
            };
            push_unique(&mut pack, &rares_mythics, 1);
            push_unique(&mut pack, &uncommons, 3);
            push_unique(&mut pack, &commons, 10);
            if pack.len() < PACK_SIZE {
                let rem = PACK_SIZE - pack.len();
                push_unique(&mut pack, &all_ids, rem);
            }
            seats.push(pack);
        }
        rounds.push(seats);
    }

    // Pick an alternate card not in seat 0's opening pack for mismatch tests.
    let alt = all_ids
        .iter()
        .copied()
        .find(|id| !rounds[0][0].contains(id))
        .unwrap_or(all_ids[0]);

    let source_label = if all_ids[0] >= 90_001 && all_ids[0] <= 90_120 && all_ids.len() == 120 {
        format!("Bundled fallback fixture (8-seat rotating pod, {ROUNDS}×{PACK_SIZE})")
    } else {
        format!("Bundled {target_set} fixture (cards_cache, 8-seat rotating pod, {ROUNDS}×{PACK_SIZE})")
    };

    (target_set, source_label, rounds, alt)
}
