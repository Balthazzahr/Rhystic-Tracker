//! Unified Draft state machine, source reconciliation (Memory primary on Linux
//! once verified, Log fallback), and Test Environment simulator/event trace.

pub mod deck_builder;
pub mod history;
pub mod log_provider;
pub mod ratings;
pub mod simulator;

use crate::db::DatabaseManager;
use log_provider::{DraftFormat, DraftLogEvent, DraftLogParseOutcome};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DraftPhase {
    Idle,
    Drafting,
    Completed,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MemoryTestMode {
    Match,
    Mismatch,
    Unavailable,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DraftCardInfo {
    pub grp_id: u32,
    pub name: String,
    pub mana_cost: Option<String>,
    pub cmc: i32,
    pub card_type: Option<String>,
    #[serde(default)]
    pub subtypes: Option<String>,
    #[serde(default)]
    pub rules_text: Option<String>,
    pub colors: String,
    pub set_code: Option<String>,
    pub rarity: i32,
    pub owned_count: i32,
    pub known: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DraftTraceEntry {
    pub id: u64,
    pub timestamp: String,
    pub raw_line: String,
    /// "fixture-verified" | "provisional" | "live"
    pub format_tag: String,
    pub parser_summary: String,
    pub resulting_state: String,
    /// "ok" | "ignored" | "error"
    pub status: String,
    pub error_detail: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DraftStateView {
    pub phase: DraftPhase,
    pub draft_id: Option<String>,
    pub event_name: Option<String>,
    pub set_code: Option<String>,
    pub format: String,
    pub pack_number: u8,
    pub pick_number: u8,
    pub picks_per_step: u8,
    pub current_pack: Vec<DraftCardInfo>,
    pub picked_pool: Vec<DraftCardInfo>,
    /// "Idle" | "Memory" | "Log"
    pub active_source: String,
    pub memory_verified: bool,
    pub last_updated: Option<String>,
    pub fallback_reason: Option<String>,
    pub memory_locked_to_log: bool,
    pub winning_source_reason: Option<String>,
}

/// Candidate memory snapshot passed into reconciliation (from fake memory in
/// Test Environment or real read-only memory once live-verified).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MemoryDraftCandidate {
    pub set_code: Option<String>,
    pub pack_number: u8,
    pub pick_number: u8,
    pub picks_per_step: u8,
    pub current_pack: Vec<u32>,
    pub picked_pool: Vec<u32>,
}

/// Side-effect emitted by `DraftEngine::ingest_log_line` when a pick or draft
/// completion should be persisted to SQLite (`draft_sessions` / `draft_picks`).
#[derive(Clone, Debug)]
pub enum DraftPersistAction {
    PickRecorded(history::PickSnapshotInput),
    DraftCompleted {
        draft_id: String,
        picked_pool: Vec<u32>,
    },
}

#[derive(Clone, Debug)]
pub struct DraftEngine {
    pub phase: DraftPhase,
    pub draft_id: Option<String>,
    pub event_name: Option<String>,
    pub set_code: Option<String>,
    pub format: DraftFormat,
    pub pack_number: u8,
    pub pick_number: u8,
    pub picks_per_step: u8,
    pub initial_pack_size: Option<usize>,
    pub current_pack: Vec<u32>,
    /// Authoritative pack most recently reported by `Player.log` for the active
    /// pick step (`None` when the log has not sent a pack yet, e.g. Premier P1P1
    /// missing `Draft.Notify`). Kept separate from `current_pack` so memory is
    /// only compared against an actual log pack, never against its own prior read.
    log_pack: Option<(u8, u8, Vec<u32>)>,
    pub picked_pool: Vec<u32>,
    /// "Idle" | "Memory" | "Log"
    pub active_source: String,
    /// Always `false` until a real live draft confirms the Mono layout.
    pub memory_verified: bool,
    pub last_updated: Option<String>,
    pub fallback_reason: Option<String>,
    pub memory_locked_to_log: bool,
    pub winning_source_reason: Option<String>,
    /// Deduplication for duplicate pack/pick notifications.
    last_pack_key: Option<(u8, u8, Vec<u32>)>,
    last_pick_key: Option<(Option<u8>, Option<u8>, Vec<u32>)>,
    pub trace: Vec<DraftTraceEntry>,
    next_trace_id: u64,
}

impl Default for DraftEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl DraftEngine {
    pub fn new() -> Self {
        Self {
            phase: DraftPhase::Idle,
            draft_id: None,
            event_name: None,
            set_code: None,
            format: DraftFormat::Unknown,
            pack_number: 0,
            pick_number: 0,
            picks_per_step: 1,
            initial_pack_size: None,
            current_pack: Vec::new(),
            log_pack: None,
            picked_pool: Vec::new(),
            active_source: "Idle".to_string(),
            memory_verified: false,
            last_updated: None,
            fallback_reason: None,
            memory_locked_to_log: false,
            winning_source_reason: None,
            last_pack_key: None,
            last_pick_key: None,
            trace: Vec::new(),
            next_trace_id: 1,
        }
    }

    pub fn reset(&mut self) {
        *self = Self::new();
    }

    fn now_hms() -> String {
        chrono::Local::now().format("%H:%M:%S").to_string()
    }

    fn now_iso() -> String {
        chrono::Utc::now().to_rfc3339()
    }

    fn push_trace(
        &mut self,
        raw_line: &str,
        format_tag: &str,
        parser_summary: String,
        status: &str,
        error_detail: Option<String>,
    ) {
        const MAX_TRACE: usize = 300;
        let resulting_state = match self.phase {
            DraftPhase::Idle => "Idle".to_string(),
            DraftPhase::Drafting => format!(
                "Drafting {} {} P{}P{} (pack={}, pool={}, src={})",
                self.set_code.as_deref().unwrap_or("?"),
                self.format.as_str(),
                self.pack_number,
                self.pick_number,
                self.current_pack.len(),
                self.picked_pool.len(),
                self.active_source
            ),
            DraftPhase::Completed => format!(
                "Completed {} {} (pool={}, src={})",
                self.set_code.as_deref().unwrap_or("?"),
                self.format.as_str(),
                self.picked_pool.len(),
                self.active_source
            ),
        };
        let id = self.next_trace_id;
        self.next_trace_id += 1;
        self.trace.push(DraftTraceEntry {
            id,
            timestamp: Self::now_hms(),
            raw_line: raw_line.to_string(),
            format_tag: format_tag.to_string(),
            parser_summary,
            resulting_state,
            status: status.to_string(),
            error_detail,
        });
        if self.trace.len() > MAX_TRACE {
            let drain = self.trace.len() - MAX_TRACE;
            self.trace.drain(0..drain);
        }
    }

    /// Apply a raw `Player.log` line (real or simulated) and record the trace.
    /// Returns an optional persistence action when a pick or draft completion occurred.
    pub fn ingest_log_line(
        &mut self,
        raw_line: &str,
        record_non_draft_ignored: bool,
        is_simulated: bool,
    ) -> Option<DraftPersistAction> {
        let outcome = log_provider::parse_draft_log_line(raw_line);
        match outcome {
            DraftLogParseOutcome::Ignored { reason, verification } => {
                if record_non_draft_ignored || verification.is_some() {
                    let tag = verification.map(|v| v.as_str()).unwrap_or("live");
                    self.push_trace(raw_line, tag, format!("Ignored: {reason}"), "ignored", None);
                }
                None
            }
            DraftLogParseOutcome::Error { reason, verification } => {
                let tag = verification.map(|v| v.as_str()).unwrap_or("live");
                self.push_trace(
                    raw_line,
                    tag,
                    "Parse error".to_string(),
                    "error",
                    Some(reason),
                );
                None
            }
            DraftLogParseOutcome::Parsed(ev) => self.apply_log_event(raw_line, ev, is_simulated),
        }
    }

    fn apply_log_event(
        &mut self,
        raw_line: &str,
        ev: DraftLogEvent,
        is_simulated: bool,
    ) -> Option<DraftPersistAction> {
        let now = Self::now_iso();
        match ev {
            DraftLogEvent::EventJoined {
                event_name,
                set_code,
                format,
                verification,
            } => {
                // Start a fresh draft session on EventJoin.
                self.phase = DraftPhase::Drafting;
                self.draft_id = None;
                self.event_name = Some(event_name.clone());
                if set_code.is_some() {
                    self.set_code = set_code;
                }
                if format != DraftFormat::Unknown {
                    self.format = format;
                }
                self.picks_per_step = if self.format == DraftFormat::PickTwoDraft { 2 } else { 1 };
                self.pack_number = 1;
                self.pick_number = 1;
                self.initial_pack_size = None;
                self.current_pack.clear();
                self.log_pack = None;
                self.picked_pool.clear();
                self.memory_locked_to_log = false;
                self.fallback_reason = None;
                self.last_pack_key = None;
                self.last_pick_key = None;
                self.active_source = "Log".to_string();
                self.winning_source_reason = Some("Log: EventJoin started draft".to_string());
                self.last_updated = Some(now);
                self.push_trace(
                    raw_line,
                    verification.as_str(),
                    format!("EventJoined({event_name}, {})", self.format.as_str()),
                    "ok",
                    None,
                );
                None
            }
            DraftLogEvent::PackPresented {
                draft_id,
                event_name,
                set_code,
                format,
                pack_number,
                pick_number,
                picks_per_step,
                pack_grp_ids,
                picked_pool,
                verification,
            } => {
                let key = (pack_number, pick_number, pack_grp_ids.clone());
                if self.last_pack_key.as_ref() == Some(&key) {
                    self.push_trace(
                        raw_line,
                        verification.as_str(),
                        format!("Duplicate pack P{pack_number}P{pick_number} ({} cards)", pack_grp_ids.len()),
                        "ignored",
                        None,
                    );
                    return None;
                }
                self.last_pack_key = Some(key);
                self.phase = DraftPhase::Drafting;
                if draft_id.is_some() {
                    self.draft_id = draft_id;
                }
                if event_name.is_some() {
                    self.event_name = event_name;
                }
                if set_code.is_some() {
                    self.set_code = set_code;
                }
                if format != DraftFormat::Unknown {
                    self.format = format;
                }
                if picks_per_step > 1 || self.picks_per_step == 0 {
                    self.picks_per_step = picks_per_step;
                }
                if self.initial_pack_size.is_none() && pick_number == 1 {
                    self.initial_pack_size = Some(pack_grp_ids.len());
                }
                self.pack_number = pack_number;
                self.pick_number = pick_number;
                self.current_pack = pack_grp_ids.clone();
                self.log_pack = Some((pack_number, pick_number, pack_grp_ids.clone()));
                if let Some(pool) = picked_pool {
                    if pool.len() >= self.picked_pool.len() {
                        self.picked_pool = pool;
                    }
                }
                self.active_source = "Log".to_string();
                if self.winning_source_reason.is_none() || self.memory_locked_to_log {
                    self.winning_source_reason = Some(if self.memory_locked_to_log {
                        format!(
                            "Log (locked for this draft: {})",
                            self.fallback_reason.as_deref().unwrap_or("memory disagreed with log")
                        )
                    } else {
                        "Log: pack notification received".to_string()
                    });
                }
                self.last_updated = Some(now);
                self.push_trace(
                    raw_line,
                    verification.as_str(),
                    format!(
                        "PackPresented(P{pack_number}P{pick_number}, {} cards, pick {})",
                        pack_grp_ids.len(),
                        self.picks_per_step
                    ),
                    "ok",
                    None,
                );
                None
            }
            DraftLogEvent::PickSubmitted {
                draft_id,
                pack_number,
                pick_number,
                picked_grp_ids,
                verification,
            } => {
                let key = (pack_number, pick_number, picked_grp_ids.clone());
                if self.last_pick_key.as_ref() == Some(&key) {
                    self.push_trace(
                        raw_line,
                        verification.as_str(),
                        format!("Duplicate pick {:?}", picked_grp_ids),
                        "ignored",
                        None,
                    );
                    return None;
                }
                self.last_pick_key = Some(key);
                if draft_id.is_some() {
                    self.draft_id = draft_id;
                }
                if self.draft_id.is_none() {
                    let set_tag = self.set_code.as_deref().unwrap_or("UNK").to_ascii_uppercase();
                    self.draft_id = Some(format!(
                        "draft-{set_tag}-{}",
                        chrono::Utc::now().timestamp_millis()
                    ));
                }
                if self.phase == DraftPhase::Idle {
                    self.phase = DraftPhase::Drafting;
                }
                if let Some(p) = pack_number {
                    self.pack_number = p;
                }
                if let Some(pk) = pick_number {
                    self.pick_number = pk;
                }
                // Snapshot pack & pool BEFORE mutating so replay has the exact offered pack.
                let pack_before = self.current_pack.clone();
                let pool_before = self.picked_pool.clone();
                let source_before = if self.active_source == "Idle" {
                    "Log".to_string()
                } else {
                    self.active_source.clone()
                };

                for id in &picked_grp_ids {
                    self.picked_pool.push(*id);
                    if let Some(pos) = self.current_pack.iter().position(|x| x == id) {
                        self.current_pack.remove(pos);
                    }
                }
                let pool_after = self.picked_pool.clone();
                self.log_pack = None;
                self.active_source = "Log".to_string();
                self.last_updated = Some(now);
                self.push_trace(
                    raw_line,
                    verification.as_str(),
                    format!("PickSubmitted({:?})", picked_grp_ids),
                    "ok",
                    None,
                );

                Some(DraftPersistAction::PickRecorded(history::PickSnapshotInput {
                    draft_id: self.draft_id.clone().unwrap_or_default(),
                    event_name: self
                        .event_name
                        .clone()
                        .unwrap_or_else(|| self.format.as_str().to_string()),
                    set_code: self
                        .set_code
                        .clone()
                        .unwrap_or_else(|| "UNK".to_string()),
                    format: self.format.as_str().to_string(),
                    picks_per_step: self.picks_per_step.max(picked_grp_ids.len().max(1) as u8),
                    source: source_before,
                    is_simulated,
                    pack_number: self.pack_number.max(1),
                    pick_number: self.pick_number.max(1),
                    pack_grp_ids: pack_before,
                    picked_grp_ids,
                    pool_before_pick: pool_before,
                    pool_after_pick: pool_after,
                }))
            }
            DraftLogEvent::DraftCompleted {
                draft_id,
                event_name,
                picked_pool,
                verification,
            } => {
                if draft_id.is_some() {
                    self.draft_id = draft_id;
                }
                if event_name.is_some() {
                    self.event_name = event_name;
                }
                if let Some(pool) = picked_pool {
                    if !pool.is_empty() {
                        self.picked_pool = pool;
                    }
                }
                self.current_pack.clear();
                self.log_pack = None;
                self.phase = DraftPhase::Completed;
                self.active_source = "Log".to_string();
                self.last_updated = Some(now);
                self.push_trace(
                    raw_line,
                    verification.as_str(),
                    format!("DraftCompleted({} cards in pool)", self.picked_pool.len()),
                    "ok",
                    None,
                );
                self.draft_id.clone().map(|id| DraftPersistAction::DraftCompleted {
                    draft_id: id,
                    picked_pool: self.picked_pool.clone(),
                })
            }
        }
    }

    /// Reconcile a memory candidate against the current log state and known card
    /// metadata. Strict rules:
    /// 1. If already locked to Log for this draft, ignore memory.
    /// 2. All grpIds must be known in `cards_cache`.
    /// 3. Known card set codes must match the active draft set (when known).
    /// 4. Pack size must fit the pick (`1..=16` and compatible with `initial_pack_size`).
    /// 5. On any disagreement with the log's pack/pick/cards, lock to Log for the rest
    ///    of the draft and record the exact fallback reason.
    pub fn reconcile_memory(
        &mut self,
        candidate: Option<MemoryDraftCandidate>,
        known_cards: &HashMap<u32, DraftCardInfo>,
    ) {
        if self.phase != DraftPhase::Drafting {
            return;
        }
        if self.memory_locked_to_log {
            self.active_source = "Log".to_string();
            return;
        }
        let Some(mem) = candidate else {
            self.active_source = "Log".to_string();
            self.fallback_reason = Some("Memory reader unavailable".to_string());
            self.winning_source_reason = Some("Log won: memory reader unavailable".to_string());
            return;
        };

        // Check 1: pack non-empty and fits plausible pick size
        if mem.current_pack.is_empty() || mem.current_pack.len() > 16 {
            self.lock_to_log(format!(
                "Memory pack size {} does not fit pick P{}P{}",
                mem.current_pack.len(),
                mem.pack_number,
                mem.pick_number
            ));
            return;
        }
        if let Some(init_sz) = self.initial_pack_size {
            let expected = init_sz.saturating_sub(
                (mem.pick_number.saturating_sub(1) as usize) * (mem.picks_per_step.max(1) as usize),
            );
            if expected > 0 && mem.current_pack.len() != expected {
                self.lock_to_log(format!(
                    "Memory pack size {} does not fit P{}P{} (expected {})",
                    mem.current_pack.len(),
                    mem.pack_number,
                    mem.pick_number,
                    expected
                ));
                return;
            }
        }

        // Check 2: all grpIds must be known in cards_cache
        if let Some(unknown_id) = mem
            .current_pack
            .iter()
            .find(|id| !known_cards.get(id).is_some_and(|c| c.known))
        {
            self.lock_to_log(format!("Memory contained unknown grpId {unknown_id}"));
            return;
        }

        // Check 3: card set codes match the active draft set (when both known)
        if let Some(expected_set) = self.set_code.as_deref() {
            let exp = expected_set.to_ascii_uppercase();
            if let Some(bad_card) = mem.current_pack.iter().find_map(|id| {
                let c = known_cards.get(id)?;
                let cs = c.set_code.as_deref()?.to_ascii_uppercase();
                (cs != exp).then_some((id, cs))
            }) {
                self.lock_to_log(format!(
                    "Memory card {} has set {} (expected {})",
                    bad_card.0, bad_card.1, exp
                ));
                return;
            }
        }

        // Check 4: agreement with log (only when the log actually supplied a pack for this step).
        let describe_diff = |a: &[u32], b: &[u32]| -> (Vec<String>, Vec<String>) {
            let a_set: HashSet<u32> = a.iter().copied().collect();
            let b_set: HashSet<u32> = b.iter().copied().collect();
            let name_of = |id: &u32| -> String {
                known_cards
                    .get(id)
                    .map(|c| c.name.clone())
                    .unwrap_or_else(|| format!("#{id}"))
            };
            let only_a: Vec<String> = a.iter().filter(|id| !b_set.contains(id)).map(name_of).collect();
            let only_b: Vec<String> = b.iter().filter(|id| !a_set.contains(id)).map(name_of).collect();
            (only_a, only_b)
        };

        if let Some((log_p, log_pk, ref log_cards)) = self.log_pack {
            let log_set: HashSet<u32> = log_cards.iter().copied().collect();
            let mem_set: HashSet<u32> = mem.current_pack.iter().copied().collect();
            if mem.pack_number != log_p || mem.pick_number != log_pk || mem_set != log_set {
                let (only_mem, only_log) = describe_diff(&mem.current_pack, log_cards);
                let diff_detail = if !only_mem.is_empty() || !only_log.is_empty() {
                    format!(
                        "memory had [{}], log had [{}]",
                        if only_mem.is_empty() { "none".to_string() } else { only_mem.join(", ") },
                        if only_log.is_empty() { "none".to_string() } else { only_log.join(", ") }
                    )
                } else {
                    format!("memory P{}P{} vs log P{}P{}", mem.pack_number, mem.pick_number, log_p, log_pk)
                };
                self.current_pack = log_cards.clone();
                self.lock_to_log(format!(
                    "Memory disagreed with log on P{log_p}P{log_pk}: {diff_detail} — locked to Log for rest of draft"
                ));
                return;
            }
        } else if !self.current_pack.is_empty()
            && self.pack_number == mem.pack_number
            && self.pick_number == mem.pick_number
        {
            // Log had no pack for this pick (e.g. Premier P1P1 missing Draft.Notify),
            // and Memory previously supplied this pack — detect if Memory now contradicts itself.
            let prev_set: HashSet<u32> = self.current_pack.iter().copied().collect();
            let mem_set: HashSet<u32> = mem.current_pack.iter().copied().collect();
            if mem_set != prev_set {
                let (only_new, only_prev) = describe_diff(&mem.current_pack, &self.current_pack);
                self.current_pack.clear();
                self.lock_to_log(format!(
                    "Memory contradicted its own P{}P{} read (log has no P{}P{} pack): previously [{}], now [{}] — locked to Log for rest of draft",
                    mem.pack_number,
                    mem.pick_number,
                    mem.pack_number,
                    mem.pick_number,
                    only_prev.join(", "),
                    only_new.join(", ")
                ));
                return;
            }
        } else {
            // Log had no pack yet (e.g. Premier P1P1 missing Draft.Notify) — memory fills it!
            self.pack_number = mem.pack_number;
            self.pick_number = mem.pick_number;
            self.picks_per_step = mem.picks_per_step.max(1);
            self.current_pack = mem.current_pack;
            if self.picked_pool.is_empty() && !mem.picked_pool.is_empty() {
                self.picked_pool = mem.picked_pool;
            }
        }

        self.active_source = "Memory".to_string();
        self.fallback_reason = None;
        self.winning_source_reason = Some(if self.log_pack.is_some() {
            "Memory won (unverified): all grpIds known, set matched, pack size valid, agreed with log"
                .to_string()
        } else {
            "Memory won (unverified): filled missing log pack (all grpIds known, set matched, pack size valid)"
                .to_string()
        });
        self.last_updated = Some(Self::now_iso());
    }

    fn lock_to_log(&mut self, reason: String) {
        self.memory_locked_to_log = true;
        self.active_source = "Log".to_string();
        self.winning_source_reason = Some(format!("Log won (fallback): {reason}"));
        self.fallback_reason = Some(reason);
        self.last_updated = Some(Self::now_iso());
    }

    pub fn to_view(&self, card_lookup: &HashMap<u32, DraftCardInfo>) -> DraftStateView {
        let map_card = |id: &u32| -> DraftCardInfo {
            card_lookup.get(id).cloned().unwrap_or_else(|| DraftCardInfo {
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
        DraftStateView {
            phase: self.phase,
            draft_id: self.draft_id.clone(),
            event_name: self.event_name.clone(),
            set_code: self.set_code.clone(),
            format: self.format.as_str().to_string(),
            pack_number: self.pack_number,
            pick_number: self.pick_number,
            picks_per_step: self.picks_per_step,
            current_pack: self.current_pack.iter().map(map_card).collect(),
            picked_pool: self.picked_pool.iter().map(map_card).collect(),
            active_source: self.active_source.clone(),
            memory_verified: self.memory_verified,
            last_updated: self.last_updated.clone(),
            fallback_reason: self.fallback_reason.clone(),
            memory_locked_to_log: self.memory_locked_to_log,
            winning_source_reason: self.winning_source_reason.clone(),
        }
    }
}

/// Hydrate a list of `grp_id`s from `cards_cache` + `collection_cards`.
pub async fn load_cards_metadata(
    db: &DatabaseManager,
    grp_ids: &[u32],
) -> HashMap<u32, DraftCardInfo> {
    let mut map = HashMap::new();
    if grp_ids.is_empty() {
        return map;
    }
    let unique: Vec<u32> = {
        let mut seen = HashSet::new();
        grp_ids.iter().copied().filter(|id| seen.insert(*id)).collect()
    };
    let placeholders = vec!["?"; unique.len()].join(",");
    let sql = format!(
        "SELECT c.grp_id, COALESCE(c.alt_name, c.name) AS display_name, c.mana_cost, c.cmc, \
         c.card_type, c.subtypes, c.rules_text, COALESCE(c.colors, '') AS colors, c.set_code, c.rarity, \
         COALESCE(col.owned_count, 0) AS owned_count \
         FROM cards_cache c \
         LEFT JOIN collection_cards col ON col.grp_id = c.grp_id \
         WHERE c.grp_id IN ({placeholders})"
    );
    let mut query = sqlx::query(&sql);
    for id in &unique {
        query = query.bind(*id as i64);
    }
    if let Ok(rows) = query.fetch_all(db.pool()).await {
        for r in rows {
            let grp_id = r.get::<i64, _>("grp_id") as u32;
            map.insert(
                grp_id,
                DraftCardInfo {
                    grp_id,
                    name: r.get("display_name"),
                    mana_cost: r.get("mana_cost"),
                    cmc: r.get("cmc"),
                    card_type: r.get("card_type"),
                    subtypes: r.try_get("subtypes").ok().flatten(),
                    rules_text: r.try_get("rules_text").ok().flatten(),
                    colors: r.get("colors"),
                    set_code: r.get("set_code"),
                    rarity: r.get("rarity"),
                    owned_count: r.get("owned_count"),
                    known: true,
                },
            );
        }
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_cards(ids: &[u32], set: &str) -> HashMap<u32, DraftCardInfo> {
        ids.iter()
            .map(|&id| {
                (
                    id,
                    DraftCardInfo {
                        grp_id: id,
                        name: format!("Card {id}"),
                        mana_cost: Some("{1}{U}".to_string()),
                        cmc: 2,
                        card_type: Some("Creature".to_string()),
                        subtypes: None,
                        rules_text: None,
                        colors: "U".to_string(),
                        set_code: Some(set.to_string()),
                        rarity: 2,
                        owned_count: 1,
                        known: true,
                    },
                )
            })
            .collect()
    }

    #[test]
    fn memory_mismatch_locks_to_log_for_rest_of_draft() {
        let mut eng = DraftEngine::new();
        eng.ingest_log_line(
            r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {"DraftId":"d1","EventName":"QuickDraft_TRK","DraftStatus":"PickNext","PackNumber":0,"PickNumber":0,"DraftPack":[101,102,103],"PickedCards":[]}"#,
            false,
            false,
        );
        let cards = sample_cards(&[101, 102, 103, 104], "TRK");

        // Matching memory wins
        eng.reconcile_memory(
            Some(MemoryDraftCandidate {
                set_code: Some("TRK".into()),
                pack_number: 1,
                pick_number: 1,
                picks_per_step: 1,
                current_pack: vec![101, 102, 103],
                picked_pool: vec![],
            }),
            &cards,
        );
        assert_eq!(eng.active_source, "Memory");
        assert!(!eng.memory_locked_to_log);

        // Mismatch locks to Log
        eng.reconcile_memory(
            Some(MemoryDraftCandidate {
                set_code: Some("TRK".into()),
                pack_number: 1,
                pick_number: 1,
                picks_per_step: 1,
                current_pack: vec![101, 102, 104],
                picked_pool: vec![],
            }),
            &cards,
        );
        assert_eq!(eng.active_source, "Log");
        assert!(eng.memory_locked_to_log);
        let reason = eng.fallback_reason.as_deref().unwrap_or("");
        assert!(reason.contains("disagreed"), "reason was: {reason}");
        assert!(reason.contains("Card 104"), "expected memory card name in: {reason}");
        assert!(reason.contains("Card 103"), "expected log card name in: {reason}");

        // Even a later matching memory read stays locked to Log for this draft
        eng.reconcile_memory(
            Some(MemoryDraftCandidate {
                set_code: Some("TRK".into()),
                pack_number: 1,
                pick_number: 1,
                picks_per_step: 1,
                current_pack: vec![101, 102, 103],
                picked_pool: vec![],
            }),
            &cards,
        );
        assert_eq!(eng.active_source, "Log");
    }

    #[test]
    fn memory_rejects_unknown_grpid_and_falls_back_to_log() {
        let mut eng = DraftEngine::new();
        eng.ingest_log_line(
            r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {"DraftId":"d1","EventName":"QuickDraft_TRK","DraftStatus":"PickNext","PackNumber":0,"PickNumber":0,"DraftPack":[101,9999999],"PickedCards":[]}"#,
            false,
            false,
        );
        let cards = sample_cards(&[101], "TRK");
        eng.reconcile_memory(
            Some(MemoryDraftCandidate {
                set_code: Some("TRK".into()),
                pack_number: 1,
                pick_number: 1,
                picks_per_step: 1,
                current_pack: vec![101, 9999999],
                picked_pool: vec![],
            }),
            &cards,
        );
        assert_eq!(eng.active_source, "Log");
        assert!(eng.memory_locked_to_log);
        assert!(eng.fallback_reason.as_deref().unwrap_or("").contains("unknown grpId"));
    }

    #[test]
    fn duplicate_pack_lines_are_ignored_idempotently() {
        let mut eng = DraftEngine::new();
        let line = r#"[UnityCrossThreadLogger]Draft.Notify {"draftId":"d1","SelfPack":1,"SelfPick":2,"PackCards":"101,102"}"#;
        eng.ingest_log_line(line, false, false);
        eng.ingest_log_line(line, false, false);
        assert_eq!(eng.trace.len(), 2);
        assert_eq!(eng.trace[0].status, "ok");
        assert_eq!(eng.trace[1].status, "ignored");
    }

    #[test]
    fn pick_and_completion_emit_persist_actions_with_full_offered_pack() {
        let mut eng = DraftEngine::new();
        let a1 = eng.ingest_log_line(
            r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {"DraftId":"d-replay","EventName":"QuickDraft_TRK","DraftStatus":"PickNext","PackNumber":0,"PickNumber":0,"DraftPack":[101,102,103],"PickedCards":[]}"#,
            false,
            true,
        );
        assert!(a1.is_none());

        let a2 = eng.ingest_log_line(
            r#"[UnityCrossThreadLogger]==> BotDraft_DraftPick {"DraftId":"d-replay","PackNumber":0,"PickNumber":0,"CardId":102}"#,
            false,
            true,
        );
        match a2 {
            Some(DraftPersistAction::PickRecorded(snap)) => {
                assert_eq!(snap.draft_id, "d-replay");
                assert_eq!(snap.pack_number, 1);
                assert_eq!(snap.pick_number, 1);
                assert_eq!(snap.pack_grp_ids, vec![101, 102, 103]);
                assert_eq!(snap.picked_grp_ids, vec![102]);
                assert!(snap.pool_before_pick.is_empty());
                assert_eq!(snap.pool_after_pick, vec![102]);
                assert!(snap.is_simulated);
            }
            other => panic!("expected PickRecorded, got {other:?}"),
        }

        let a3 = eng.ingest_log_line(
            r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {"DraftId":"d-replay","EventName":"QuickDraft_TRK","DraftStatus":"DraftComplete","PackNumber":2,"PickNumber":0,"DraftPack":[],"PickedCards":[102]}"#,
            false,
            true,
        );
        match a3 {
            Some(DraftPersistAction::DraftCompleted { draft_id, picked_pool }) => {
                assert_eq!(draft_id, "d-replay");
                assert_eq!(picked_pool, vec![102]);
            }
            other => panic!("expected DraftCompleted, got {other:?}"),
        }
    }
}
