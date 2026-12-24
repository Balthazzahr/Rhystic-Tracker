//! Live Library Sync — opt-in, read-only sync of the player's own profile data
//! from the running MTG Arena client.
//!
//! The reader (`memread`) is compiled into both the app (direct read, the
//! preferred path when kernel permissions allow it) and the tiny
//! `rhystic-memread` helper (fallback for systems where the app cannot open
//! `/proc/<pid>/mem`, plus an optional one-off pkexec path).
//!
//! Safety rules:
//! - Reads only own visible profile data: collection, inventory, rank, quests,
//!   daily/weekly win progress. Never opponent/hidden/match state.
//! - Never injects, hooks, writes memory, touches game files, or calls servers.
//! - Every section is validated before it is applied; bad reads are rejected and
//!   never wipe existing data.
//! - Matches, match cards, turn events and decks are never touched. Collection
//!   rewrites keep `draw_seen` and record both pre-sync and applied snapshots.
//! - Off by default; auto-sync only runs when enabled in Settings.

use crate::db::{CollectionRestoreResult, CollectionSnapshotSummary, DatabaseManager};
use crate::memread::{
    self, CollectionSection, InventorySection, MasteryRewardsSection,
    MemoryMasteryReward, MemStatus, QuestsSection, RankSection, RewardTracksSection, Section,
    SectionError, Snapshot,
};
use crate::parser::{BoosterPackItem, PlayerEconomyRecord, PlayerRankRecord, RawQuestData};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const HELPER: &str = "rhystic-memread";
const HELPER_TIMEOUT: Duration = Duration::from_secs(20);
const ELEVATED_TIMEOUT: Duration = Duration::from_secs(180);
const AUTO_SYNC_INTERVAL: Duration = Duration::from_secs(30);

static SYNC_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static LAST_SYNC: Mutex<Option<LiveSyncReport>> = Mutex::new(None);
static MASTERY_SCENE_OPEN: AtomicBool = AtomicBool::new(false);
static MASTERY_SCENE_SEEN: AtomicBool = AtomicBool::new(false);
static MASTERY_SCENE_PRIMED: AtomicBool = AtomicBool::new(false);

fn prime_mastery_scene_from_log() {
    if MASTERY_SCENE_PRIMED.load(Ordering::Relaxed) {
        return;
    }
    let Some(path) = crate::settings::load_settings()
        .mtga_log_path
        .map(PathBuf::from)
        .or_else(crate::tailer::discover_log_path)
    else {
        return;
    };
    let Ok(mut file) = std::fs::File::open(&path) else { return };
    MASTERY_SCENE_PRIMED.store(true, Ordering::Relaxed);
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    use std::io::{Read, Seek, SeekFrom};
    if len > 128 * 1024 {
        let _ = file.seek(SeekFrom::Start(len - 128 * 1024));
    }
    let mut buf = Vec::new();
    if file.read_to_end(&mut buf).is_err() {
        return;
    }
    let text = String::from_utf8_lossy(&buf);
    for line in text.lines().filter(|l| l.contains("Client.SceneChange")) {
        note_log_line(line);
    }
}

/// Track Arena's `Client.SceneChange` log lines so the expensive Mastery
/// reward-track memory walk only runs when the RewardTrack scene is open (or
/// when the user explicitly triggers a manual sync).
pub fn note_log_line(line: &str) {
    if !line.contains("Client.SceneChange") {
        return;
    }
    let Some(pos) = line.find('{') else { return };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&line[pos..]) else {
        return;
    };
    let from = value.get("fromSceneName").and_then(|v| v.as_str()).unwrap_or("");
    let to = value.get("toSceneName").and_then(|v| v.as_str()).unwrap_or("");
    if !from.is_empty() || !to.is_empty() {
        MASTERY_SCENE_SEEN.store(true, Ordering::Relaxed);
    }
    if to == "RewardTrack" {
        MASTERY_SCENE_OPEN.store(true, Ordering::Relaxed);
    } else if from == "RewardTrack" {
        MASTERY_SCENE_OPEN.store(false, Ordering::Relaxed);
    }
}

pub fn mastery_scene_open() -> bool {
    MASTERY_SCENE_OPEN.load(Ordering::Relaxed)
}

fn should_capture_mastery_on_manual_sync() -> bool {
    prime_mastery_scene_from_log();
    // Avoid scanning up to 3 GB of Arena memory on every manual sync when we
    // know from Client.SceneChange that the Mastery Pass screen is not open.
    mastery_scene_open() || !MASTERY_SCENE_SEEN.load(Ordering::Relaxed)
}

fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SyncOutcome {
    Synced,
    Unchanged,
    Partial,
    Failed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SectionOutcome {
    /// "updated" | "unchanged" | "skipped" | "failed"
    pub outcome: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u64>,
}

impl SectionOutcome {
    fn updated(count: Option<u64>, detail: impl Into<String>) -> Self {
        Self {
            outcome: "updated".to_string(),
            error: None,
            detail: Some(detail.into()),
            count,
        }
    }

    fn unchanged(count: Option<u64>, detail: impl Into<String>) -> Self {
        Self {
            outcome: "unchanged".to_string(),
            error: None,
            detail: Some(detail.into()),
            count,
        }
    }

    fn skipped(error: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            outcome: "skipped".to_string(),
            error: Some(error.into()),
            detail: Some(detail.into()),
            count: None,
        }
    }

    fn failed(error: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            outcome: "failed".to_string(),
            error: Some(error.into()),
            detail: Some(detail.into()),
            count: None,
        }
    }

    fn is_updated(&self) -> bool {
        self.outcome == "updated"
    }

    fn is_ok(&self) -> bool {
        self.outcome == "updated" || self.outcome == "unchanged"
    }

    fn is_failed(&self) -> bool {
        self.outcome == "failed"
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LiveSyncReport {
    pub outcome: SyncOutcome,
    pub at: String,
    pub transport: String,
    pub elapsed_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub collection: SectionOutcome,
    pub inventory: SectionOutcome,
    pub rank: SectionOutcome,
    pub quests: SectionOutcome,
    pub reward_tracks: SectionOutcome,
    pub mastery_rewards: SectionOutcome,
}

impl LiveSyncReport {
    fn any_updated(&self) -> bool {
        self.collection.is_updated()
            || self.inventory.is_updated()
            || self.rank.is_updated()
            || self.quests.is_updated()
            || self.reward_tracks.is_updated()
            || self.mastery_rewards.is_updated()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Access {
    Unsupported,
    Ready {
        transport: String,
        helper: Option<String>,
        mtga_running: bool,
    },
    NeedsPermission {
        helper: Option<String>,
        ptrace_scope: Option<u8>,
        detail: String,
    },
    Blocked {
        helper: Option<String>,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LiveSyncStatus {
    pub enabled: bool,
    pub platform: String,
    pub can_elevate: bool,
    pub access: Access,
    pub last_sync: Option<LiveSyncReport>,
}

fn platform() -> String {
    match std::env::consts::OS {
        "macos" => return "macos".to_string(),
        "windows" => return "windows".to_string(),
        _ => {}
    }
    let os_release = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    let field = |key: &str| {
        os_release
            .lines()
            .find_map(|l| l.strip_prefix(key)?.strip_prefix('='))
            .map(|v| v.trim_matches('"').to_string())
            .unwrap_or_default()
    };
    let id = field("ID");
    let id_like = field("ID_LIKE");
    match id.as_str() {
        "nixos" => "nixos".to_string(),
        "steamos" => "steamos".to_string(),
        _ if id == "arch" || id_like.split(' ').any(|l| l == "arch") => "arch".to_string(),
        _ => "linux".to_string(),
    }
}

/// Places the helper can live, most-privileged first: a NixOS
/// `security.wrappers` entry, then wherever packaging or the user put it,
/// then next to our own binary.
fn helper_candidates() -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/run/wrappers/bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/usr/bin"),
    ];
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".local/bin"));
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    if let Some(own) = std::env::current_exe().ok().and_then(|e| e.parent().map(PathBuf::from)) {
        dirs.push(own);
    }
    let mut seen = std::collections::HashSet::new();
    dirs.into_iter()
        .map(|d| d.join(HELPER))
        .filter(|p| seen.insert(p.clone()))
        .collect()
}

fn find_helper() -> Option<PathBuf> {
    helper_candidates().into_iter().find(|p| p.is_file())
}

fn pkexec_available() -> bool {
    std::env::var_os("PATH")
        .is_some_and(|path| std::env::split_paths(&path).any(|d| d.join("pkexec").is_file()))
}

async fn run_helper(
    helper: &PathBuf,
    arg: &str,
    elevated: bool,
) -> Result<Vec<u8>, (String, String)> {
    let (mut cmd, timeout) = if elevated {
        let mut c = tokio::process::Command::new("pkexec");
        c.arg(helper);
        (c, ELEVATED_TIMEOUT)
    } else {
        (tokio::process::Command::new(helper), HELPER_TIMEOUT)
    };
    cmd.arg(arg).kill_on_drop(true);
    let output = tokio::time::timeout(timeout, cmd.output())
        .await
        .map_err(|_| {
            (
                "helper_failed".to_string(),
                format!("{} {arg} timed out", helper.display()),
            )
        })?
        .map_err(|e| {
            if elevated && e.kind() == std::io::ErrorKind::NotFound {
                ("no_pkexec".to_string(), "pkexec (polkit) is not installed".to_string())
            } else {
                (
                    "helper_failed".to_string(),
                    format!("{}: {e}", helper.display()),
                )
            }
        })?;
    if elevated {
        // pkexec's own exit codes: 126 = prompt dismissed, 127 = not
        // authorised or pkexec itself failed.
        match output.status.code() {
            Some(126) => {
                return Err((
                    "elevation_cancelled".to_string(),
                    "the password prompt was dismissed".to_string(),
                ))
            }
            Some(127) => {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                return Err(("elevation_failed".to_string(), stderr));
            }
            _ => {}
        }
    }
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err((
            "helper_failed".to_string(),
            if stderr.is_empty() {
                format!("{} exited with {:?}", helper.display(), output.status.code())
            } else {
                stderr
            },
        ));
    }
    Ok(output.stdout)
}

async fn helper_status(helper: &PathBuf) -> Result<MemStatus, (String, String)> {
    let stdout = run_helper(helper, "status", false).await?;
    serde_json::from_slice::<MemStatus>(&stdout)
        .map_err(|e| ("bad_output".to_string(), format!("helper status was not valid JSON: {e}")))
}

fn parse_helper_snapshot(stdout: &[u8]) -> Result<Snapshot, (String, String)> {
    serde_json::from_slice::<Snapshot>(stdout)
        .map_err(|e| ("bad_output".to_string(), format!("helper snapshot was not valid JSON: {e}")))
}

async fn helper_snapshot(
    helper: &PathBuf,
    elevated: bool,
    capture_mastery: bool,
) -> Result<Snapshot, (String, String)> {
    if !capture_mastery {
        let stdout = run_helper(helper, "snapshot", elevated).await?;
        return parse_helper_snapshot(&stdout);
    }
    match run_helper(helper, "snapshot-mastery", elevated).await {
        Ok(stdout) => parse_helper_snapshot(&stdout),
        Err((error, detail)) if error == "helper_failed" && detail.to_lowercase().contains("usage") => {
            // Older helper binaries predate the Mastery screen capture.
            let stdout = run_helper(helper, "snapshot", elevated).await?;
            parse_helper_snapshot(&stdout)
        }
        Err(e) => Err(e),
    }
}

/// Current access posture for the Settings panel. When Arena is closed we can
/// only report whether a direct attempt is likely; the real permission check
/// happens when a sync opens `/proc/<pid>/mem`.
pub async fn access() -> Access {
    if std::env::consts::OS != "linux" {
        return Access::Unsupported;
    }
    let direct: MemStatus = memread::read_status();
    let helper = find_helper();
    let helper_str = helper.as_ref().map(|p| p.display().to_string());
    if direct.mtga_pid.is_some() {
        if direct.attach == "ok" {
            return Access::Ready {
                transport: "direct".to_string(),
                helper: helper_str,
                mtga_running: true,
            };
        }
        if let Some(h) = &helper {
            if let Ok(st) = helper_status(h).await {
                if st.attach == "ok" {
                    return Access::Ready {
                        transport: "helper".to_string(),
                        helper: helper_str,
                        mtga_running: true,
                    };
                }
                if st.attach == "impossible" || direct.attach == "impossible" {
                    return Access::Blocked { helper: helper_str };
                }
            }
        }
        if direct.attach == "impossible" {
            return Access::Blocked { helper: helper_str };
        }
        return Access::NeedsPermission {
            helper: helper_str,
            ptrace_scope: direct.ptrace_scope,
            detail: "Arena is running but this process could not open its memory. Install/grant the rhystic-memread helper, or use Sync as Admin for a one-off privileged read.".to_string(),
        };
    }
    if direct.attach == "impossible" {
        return Access::Blocked { helper: helper_str };
    }
    Access::Ready {
        transport: if direct.attach == "ok" { "direct" } else { "auto" }.to_string(),
        helper: helper_str,
        mtga_running: false,
    }
}

pub async fn status() -> LiveSyncStatus {
    let enabled = crate::settings::load_settings().live_library_sync_enabled;
    let access = access().await;
    let helper = match &access {
        Access::Ready { helper, .. } | Access::NeedsPermission { helper, .. } | Access::Blocked { helper } => helper.clone(),
        Access::Unsupported => None,
    };
    LiveSyncStatus {
        enabled,
        platform: platform(),
        can_elevate: std::env::consts::OS == "linux" && helper.is_some() && pkexec_available(),
        access,
        last_sync: LAST_SYNC.lock().unwrap().clone(),
    }
}

fn classify_section_error(err: &SectionError) -> SectionOutcome {
    match err.error.as_str() {
        "not_running" => SectionOutcome::skipped(
            "not_running",
            "MTG Arena is not running — open the client to sync.",
        ),
        "in_match" => SectionOutcome::skipped(
            "in_match",
            "Arena keeps this profile data in the menus; it syncs again once you return to the menus",
        ),
        "not_logged_in" => SectionOutcome::skipped(
            "not_logged_in",
            "Arena has not loaded this profile data yet (log in and open the home screen)",
        ),
        "not_visible" => SectionOutcome::skipped(
            "not_visible",
            "Open the Mastery Pass screen in Arena to capture its reward schedule",
        ),
        other => SectionOutcome::failed(other, err.detail.clone()),
    }
}

fn section_outcome_from_err(error: &str, detail: &str) -> SectionOutcome {
    classify_section_error(&SectionError::new(error, detail))
}

/// Validate collection cards before touching the database: non-empty, bounded
/// counts, unique grpIds, and every grpId must exist in the local card cache.
pub async fn validate_collection(
    db: &DatabaseManager,
    cards: &[(u32, i32)],
) -> Result<Vec<(i64, i64)>, String> {
    if cards.is_empty() {
        return Err("memory snapshot contained an empty collection".to_string());
    }
    if cards.len() > 200_000 {
        return Err(format!("memory snapshot contained {} cards (implausible)", cards.len()));
    }
    let cache_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM cards_cache")
        .fetch_one(db.pool())
        .await
        .map_err(|e| format!("could not read cards_cache: {e}"))?;
    if cache_count == 0 {
        return Err("cards_cache is empty — sync the MTGA card database first".to_string());
    }
    let known: HashSet<i64> = sqlx::query_scalar::<_, i64>("SELECT grp_id FROM cards_cache")
        .fetch_all(db.pool())
        .await
        .map_err(|e| format!("could not read cards_cache: {e}"))?
        .into_iter()
        .collect();

    let mut seen = HashSet::new();
    let mut missing = Vec::new();
    let mut rows = Vec::with_capacity(cards.len());
    for &(grp, count) in cards {
        if grp == 0 {
            return Err("memory snapshot contained grpId 0".to_string());
        }
        if !(1..=4).contains(&count) {
            return Err(format!("memory snapshot contained invalid count {count} for grpId {grp}"));
        }
        if !seen.insert(grp) {
            return Err(format!("memory snapshot contained duplicate grpId {grp}"));
        }
        if !known.contains(&(grp as i64)) {
            missing.push(grp);
        }
        rows.push((grp as i64, count as i64));
    }
    if !missing.is_empty() {
        let sample: Vec<u32> = missing.iter().take(5).copied().collect();
        return Err(format!(
            "{} grpId(s) from memory are not in cards_cache (card database may be out of date; e.g. {:?})",
            missing.len(),
            sample
        ));
    }
    rows.sort_unstable();
    Ok(rows)
}

#[derive(Debug, Clone, PartialEq)]
pub struct MappedInventory {
    pub economy: PlayerEconomyRecord,
    pub mastery_orbs: HashMap<String, u32>,
}

fn token_count(tokens: &std::collections::BTreeMap<String, i32>, key: &str) -> Result<u32, String> {
    match tokens.get(key).copied() {
        None => Ok(0),
        Some(v) if v >= 0 => Ok(v as u32),
        Some(v) => Err(format!("token {key} was negative ({v})")),
    }
}

/// Map the memory inventory section onto the existing economy record shape.
pub fn map_inventory(
    data: &InventorySection,
    collation_map: &HashMap<u32, String>,
) -> Result<MappedInventory, String> {
    let nonneg = |name: &str, v: i32| -> Result<u32, String> {
        if v < 0 {
            Err(format!("{name} was negative ({v})"))
        } else if v > 1_000_000_000 {
            Err(format!("{name} was implausibly large ({v})"))
        } else {
            Ok(v as u32)
        }
    };
    if !data.vault_progress_raw.is_finite() || !(0.0..=100_000.0).contains(&data.vault_progress_raw) {
        return Err(format!("vaultProgress was implausible ({})", data.vault_progress_raw));
    }
    let vault_tenths_f = (data.vault_progress_raw * 10.0).round();
    if !(0.0..=(u32::MAX as f64)).contains(&vault_tenths_f) {
        return Err(format!("vaultProgress out of range ({})", data.vault_progress_raw));
    }
    let gold = nonneg("gold", data.gold)?;
    let gems = nonneg("gems", data.gems)?;
    let wc_common = nonneg("wcCommon", data.wc_common)?;
    let wc_uncommon = nonneg("wcUncommon", data.wc_uncommon)?;
    let wc_rare = nonneg("wcRare", data.wc_rare)?;
    let wc_mythic = nonneg("wcMythic", data.wc_mythic)?;
    let wc_track_pos = nonneg("wcTrackPosition", data.wc_track_position)?;

    let mut boosters = Vec::new();
    for b in &data.boosters {
        if b.collation_id < 0 || b.count < 0 {
            return Err(format!(
                "booster had negative collation/count ({}/{})",
                b.collation_id, b.count
            ));
        }
        if b.count == 0 {
            continue;
        }
        let cid = b.collation_id as u32;
        let set_code = collation_map.get(&cid).cloned().unwrap_or_else(|| {
            if b.collation_id >= 900_000 {
                "GOLDEN".to_string()
            } else {
                String::new()
            }
        });
        boosters.push(BoosterPackItem {
            collation_id: cid,
            set_code,
            count: b.count as u32,
        });
    }
    boosters.sort_by_key(|b| (b.collation_id, b.set_code.clone()));

    let draft_tokens = token_count(&data.custom_tokens, "DraftToken")?;
    let jump_in_tokens = token_count(&data.custom_tokens, "Token_JumpIn")?;
    let golden_pack_progress = token_count(&data.custom_tokens, "BonusPackProgress")?;
    let mut mastery_orbs = HashMap::new();
    for (k, v) in &data.custom_tokens {
        if (k.starts_with("BattlePass_") && k.ends_with("_Orb")) || k.contains("Orb") {
            if *v < 0 {
                return Err(format!("mastery orb token {k} was negative ({v})"));
            }
            mastery_orbs.insert(k.clone(), *v as u32);
        }
    }

    let economy = PlayerEconomyRecord {
        gold,
        gems,
        vault_progress_tenths: vault_tenths_f as u32,
        wc_track_pos,
        wc_common,
        wc_uncommon,
        wc_rare,
        wc_mythic,
        draft_tokens,
        jump_in_tokens,
        golden_pack_progress,
        mastery_orbs: mastery_orbs.clone(),
        boosters,
    };
    Ok(MappedInventory { economy, mastery_orbs })
}

/// Map the memory rank section onto the existing rank record shape.
pub fn map_rank(data: &RankSection) -> Result<PlayerRankRecord, String> {
    fn side(s: &memread::RankSide, label: &str) -> Result<(String, i32, i32, i32, i32), String> {
        if s.season_ordinal < 0 {
            return Err(format!("{label} season ordinal was negative"));
        }
        if !(-1..=7).contains(&s.class_value) {
            return Err(format!("{label} rank class was implausible ({})", s.class_value));
        }
        if !(0..=4).contains(&s.level) || !(0..=50).contains(&s.step) {
            return Err(format!("{label} rank level/step was implausible ({}/{})", s.level, s.step));
        }
        if s.wins < 0 || s.losses < 0 {
            return Err(format!("{label} rank record was negative"));
        }
        let tier = match s.class_value {
            -1 => "Bronze",
            0 => "Spark",
            1 => "Bronze",
            2 => "Silver",
            3 => "Gold",
            4 => "Platinum",
            5 => "Diamond",
            6 => "Master",
            7 => "Mythic",
            _ => "Bronze",
        };
        let level = if s.level == 0 { 4 } else { s.level };
        Ok((tier.to_string(), level, s.step, s.wins, s.losses))
    }

    let season_ordinal = if data.constructed.season_ordinal > 0 {
        data.constructed.season_ordinal
    } else {
        data.limited.season_ordinal
    };
    if season_ordinal <= 0 {
        return Err("rank data has no season ordinal yet".to_string());
    }
    let (constructed_tier, constructed_level, constructed_step, constructed_wins, constructed_losses) =
        side(&data.constructed, "constructed")?;
    let (limited_tier, limited_level, limited_step, limited_wins, limited_losses) =
        side(&data.limited, "limited")?;
    Ok(PlayerRankRecord {
        season_ordinal,
        constructed_tier,
        constructed_level,
        constructed_step,
        constructed_wins,
        constructed_losses,
        limited_tier,
        limited_level,
        limited_step,
        limited_wins,
        limited_losses,
    })
}

/// Filter the memory quest list to the daily quests the existing UI tracks.
/// QuestType: Normal=1, Onboarding=2, Epic=3, Daily=4, Weekly=5, MasteryPass=6.
/// We accept Normal/Daily (1/4) as the daily pool and ignore weekly/mastery.
pub fn map_quests(data: &QuestsSection) -> Result<(Vec<RawQuestData>, bool), String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut any_swap = false;
    for q in &data.quests {
        if !matches!(q.quest_type, 1 | 4) {
            continue;
        }
        if q.id.is_empty() || q.loc_key.is_empty() {
            return Err("daily quest had an empty id or locKey".to_string());
        }
        if !(1..=1_000_000).contains(&q.goal)
            || !(0..=1_000_000).contains(&q.starting_progress)
            || !(0..=1_000_000).contains(&q.ending_progress)
        {
            return Err(format!("daily quest {} had implausible progress", q.id));
        }
        if !seen.insert(q.id.clone()) {
            return Err(format!("duplicate daily quest id {}", q.id));
        }
        any_swap |= q.can_swap;
        out.push(RawQuestData {
            quest_id: q.id.clone(),
            loc_key: q.loc_key.clone(),
            goal: q.goal as u32,
            starting_progress: q.starting_progress as u32,
            ending_progress: q.ending_progress as u32,
            can_swap: q.can_swap,
            reward_gold: q.reward_gold,
            reward_xp: q.reward_xp,
        });
    }
    if out.is_empty() {
        return Err("no_daily_quests".to_string());
    }
    out.sort_by(|a, b| a.quest_id.cmp(&b.quest_id));
    Ok((out, any_swap))
}

pub fn map_reward_tracks(data: &RewardTracksSection) -> Result<(u32, u32), String> {
    if !(0..=10_000).contains(&data.daily_sequence) || !(0..=10_000).contains(&data.weekly_sequence) {
        return Err(format!(
            "reward track sequences were implausible ({}/{})",
            data.daily_sequence, data.weekly_sequence
        ));
    }
    Ok((
        (data.daily_sequence as u32).min(15),
        (data.weekly_sequence as u32).min(15),
    ))
}

fn map_mastery_item(item: &MemoryMasteryReward) -> Result<crate::mastery::MasteryRewardItem, String> {
    const KINDS: &[&str] = &[
        "pack", "orb", "style", "mythic", "rare", "uncommon", "common", "draft_token",
        "gold", "gems", "pet", "sleeve", "avatar", "title", "unknown",
    ];
    if !KINDS.contains(&item.kind.as_str()) {
        return Err(format!("unknown mastery reward type {:?}", item.kind));
    }
    let label = item.label.trim();
    if label.is_empty() || label.len() > 200 {
        return Err(format!("implausible mastery reward label {:?}", item.label));
    }
    let description = item.description.trim();
    if description.len() > 500 {
        return Err("mastery reward description was too long".to_string());
    }
    if item.count.is_some_and(|c| c == 0 || c > 1_000_000) {
        return Err(format!("implausible mastery reward count {:?}", item.count));
    }
    let reference_id = item
        .reference_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(200).collect::<String>());
    let set_code = match item.set_code.as_deref() {
        Some(raw) => {
            let code = raw.trim().to_uppercase();
            if !(2..=6).contains(&code.len()) || !code.chars().all(|c| c.is_ascii_alphanumeric()) {
                return Err(format!("implausible mastery reward set code {raw:?}"));
            }
            Some(code)
        }
        None => None,
    };
    Ok(crate::mastery::MasteryRewardItem {
        kind: item.kind.clone(),
        label: label.to_string(),
        count: item.count,
        description: description.to_string(),
        reference_id,
        set_code,
    })
}

pub fn map_mastery_rewards(
    data: &MasteryRewardsSection,
) -> Result<(String, Vec<crate::mastery::MasteryLevelRewards>), String> {
    let set_code = data.set_code.trim().to_uppercase();
    if !(2..=6).contains(&set_code.len()) || !set_code.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("implausible mastery set code {:?}", data.set_code));
    }
    if data.pass_id.trim().is_empty() || data.pass_id.len() > 64 {
        return Err("mastery pass id was empty or too long".to_string());
    }
    if data.levels.len() < 30 || data.levels.len() > 300 {
        return Err(format!(
            "mastery reward schedule had implausible level count {}",
            data.levels.len()
        ));
    }
    let track = crate::mastery::resolve_mastery_track(
        &set_code,
        true,
        data.levels.len() as u32,
        data.levels.len() as u32,
    );
    if track.track_metadata_verified && data.levels.len() < track.premium_max_level as usize {
        return Err(format!(
            "mastery reward schedule for {set_code} had {} levels, expected at least {}",
            data.levels.len(),
            track.premium_max_level
        ));
    }
    let mut levels = Vec::with_capacity(data.levels.len());
    for (i, level) in data.levels.iter().enumerate() {
        if level.level as usize != i + 1 {
            return Err(format!(
                "mastery reward schedule was not sequential at index {i} (level {})",
                level.level
            ));
        }
        let free = level
            .free
            .iter()
            .map(map_mastery_item)
            .collect::<Result<Vec<_>, _>>()?;
        let premium = level
            .premium
            .iter()
            .map(map_mastery_item)
            .collect::<Result<Vec<_>, _>>()?;
        levels.push(crate::mastery::MasteryLevelRewards {
            level: level.level,
            free,
            premium,
        });
    }
    Ok((set_code, levels))
}

async fn quest_signature(db: &DatabaseManager) -> Result<String, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT quest_id, status, current_progress, can_swap FROM player_quests ORDER BY quest_id",
    )
    .fetch_all(db.pool())
    .await?;
    let mut sig = String::new();
    for r in rows {
        let id: String = r.get("quest_id");
        let status: String = r.get("status");
        let progress: i64 = r.get("current_progress");
        let can_swap: i64 = r.get("can_swap");
        sig.push_str(&format!("{id}|{status}|{progress}|{can_swap};"));
    }
    Ok(sig)
}

async fn apply_snapshot(
    db: &DatabaseManager,
    snapshot: &Snapshot,
    transport: &str,
) -> LiveSyncReport {
    let started = Instant::now();
    let at = now();

    // ---- Collection -----------------------------------------------------
    let collection = match &snapshot.collection {
        Section::Ok { data } => apply_collection(db, data).await,
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Inventory / economy -------------------------------------------
    let inventory = match &snapshot.inventory {
        Section::Ok { data } => match apply_inventory(db, data).await {
            Ok(outcome) => outcome,
            Err(e) => SectionOutcome::failed("db", e.to_string()),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Rank ------------------------------------------------------------
    let rank = match &snapshot.rank {
        Section::Ok { data } => match map_rank(data) {
            Ok(record) => match db.record_rank_update(&record).await {
                Ok(true) => SectionOutcome::updated(
                    Some(1),
                    format!(
                        "{} {} (step {}) / {} {} (step {})",
                        record.constructed_tier,
                        record.constructed_level,
                        record.constructed_step,
                        record.limited_tier,
                        record.limited_level,
                        record.limited_step
                    ),
                ),
                Ok(false) => SectionOutcome::unchanged(Some(1), "Rank unchanged"),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Quests ----------------------------------------------------------
    let quests = match &snapshot.quests {
        Section::Ok { data } => match map_quests(data) {
            Ok((raw, can_swap)) => {
                let before = quest_signature(db).await.unwrap_or_default();
                match db.record_quests_update(&raw, can_swap).await {
                    Ok(()) => {
                        let after = quest_signature(db).await.unwrap_or_default();
                        if before != after {
                            SectionOutcome::updated(Some(raw.len() as u64), format!("{} daily quests", raw.len()))
                        } else {
                            SectionOutcome::unchanged(Some(raw.len() as u64), "Daily quests unchanged")
                        }
                    }
                    Err(e) => SectionOutcome::failed("db", e.to_string()),
                }
            }
            Err(e) if e == "no_daily_quests" => {
                SectionOutcome::skipped("no_quests", "Arena has not loaded daily quests yet")
            }
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Daily/weekly reward-track win progress --------------------------
    let reward_tracks = match &snapshot.reward_tracks {
        Section::Ok { data } => match map_reward_tracks(data) {
            Ok((daily, weekly)) => match db.update_reward_track_wins(daily, weekly).await {
                Ok(true) => SectionOutcome::updated(
                    Some(1),
                    format!("Daily wins {daily}, weekly wins {weekly}"),
                ),
                Ok(false) => {
                    let has_row: Option<i64> =
                        sqlx::query_scalar("SELECT 1 FROM player_reward_tracks WHERE id = 1")
                            .fetch_optional(db.pool())
                            .await
                            .ok()
                            .flatten();
                    if has_row.is_some() {
                        SectionOutcome::unchanged(Some(1), "Win progress unchanged")
                    } else {
                        SectionOutcome::skipped(
                            "not_ready",
                            "Reward track reset timestamps not learned from the log yet",
                        )
                    }
                }
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Mastery reward schedule (visible Mastery screen only) -----------
    let mastery_rewards = match &snapshot.mastery_rewards {
        Section::Ok { data } => match map_mastery_rewards(data) {
            Ok((set_code, levels)) => match db
                .record_mastery_reward_schedule(&set_code, &levels, "memory")
                .await
            {
                Ok(true) => SectionOutcome::updated(
                    Some(levels.len() as u64),
                    format!("{set_code} Mastery rewards ({} levels)", levels.len()),
                ),
                Ok(false) => {
                    let has_row: Option<i64> = sqlx::query_scalar(
                        "SELECT 1 FROM player_mastery_pass WHERE UPPER(set_code) = UPPER(?) LIMIT 1",
                    )
                    .bind(&set_code)
                    .fetch_optional(db.pool())
                    .await
                    .ok()
                    .flatten();
                    if has_row.is_some() {
                        SectionOutcome::unchanged(
                            Some(levels.len() as u64),
                            format!("{set_code} Mastery rewards unchanged"),
                        )
                    } else {
                        SectionOutcome::skipped(
                            "not_ready",
                            "Mastery Pass progress has not been logged yet",
                        )
                    }
                }
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    let any_updated = collection.is_updated()
        || inventory.is_updated()
        || rank.is_updated()
        || quests.is_updated()
        || reward_tracks.is_updated()
        || mastery_rewards.is_updated();
    let any_ok = collection.is_ok()
        || inventory.is_ok()
        || rank.is_ok()
        || quests.is_ok()
        || reward_tracks.is_ok()
        || mastery_rewards.is_ok();
    let any_failed = collection.is_failed()
        || inventory.is_failed()
        || rank.is_failed()
        || quests.is_failed()
        || reward_tracks.is_failed()
        || mastery_rewards.is_failed();
    let all_in_match = [&collection, &inventory, &rank, &quests, &reward_tracks]
        .iter()
        .all(|s| s.outcome == "skipped" && s.error.as_deref() == Some("in_match"))
        && mastery_rewards.outcome == "skipped"
        && matches!(mastery_rewards.error.as_deref(), Some("in_match") | Some("not_visible"));

    let outcome = if any_updated && any_failed {
        SyncOutcome::Partial
    } else if any_updated {
        SyncOutcome::Synced
    } else if !any_ok && all_in_match {
        // Profile data is only available from the menus; an in-match pause is
        // normal, not a failed sync.
        SyncOutcome::Unchanged
    } else if !any_ok {
        SyncOutcome::Failed
    } else if any_failed {
        SyncOutcome::Partial
    } else {
        SyncOutcome::Unchanged
    };

    LiveSyncReport {
        outcome,
        at,
        transport: transport.to_string(),
        elapsed_ms: started.elapsed().as_millis() as u64,
        detail: snapshot.fatal.as_ref().map(|e| e.detail.clone()),
        collection,
        inventory,
        rank,
        quests,
        reward_tracks,
        mastery_rewards,
    }
}

async fn apply_collection(db: &DatabaseManager, data: &CollectionSection) -> SectionOutcome {
    let rows = match validate_collection(db, &data.cards).await {
        Ok(rows) => rows,
        Err(e) => return SectionOutcome::failed("validation", e),
    };
    match db.replace_collection_from_inventory(&rows).await {
        Ok(result) if result.changed => {
            crate::commands::clear_universe_cache();
            SectionOutcome::updated(
                Some(result.card_count as u64),
                format!("{} printings / {} copies (snapshot saved)", result.card_count, result.total_copies),
            )
        }
        Ok(result) => SectionOutcome::unchanged(
            Some(result.card_count as u64),
            format!("{} printings / {} copies", result.card_count, result.total_copies),
        ),
        Err(e) => SectionOutcome::failed("db", e.to_string()),
    }
}

async fn apply_inventory(db: &DatabaseManager, data: &InventorySection) -> Result<SectionOutcome, String> {
    let collation_map = db.booster_collation_map().await;
    let mapped = map_inventory(data, &collation_map)?;
    let changed = db
        .record_economy_snapshot_with_source(&mapped.economy, "memory")
        .await
        .map_err(|e| e.to_string())?;
    for (token_id, count) in &mapped.mastery_orbs {
        let _ = db.update_mastery_orbs(token_id, *count).await;
    }
    let total_packs: u64 = mapped
        .economy
        .boosters
        .iter()
        .map(|b| b.count as u64)
        .sum();
    let detail = format!(
        "{} gold, {} gems, {} wildcards, {} packs",
        mapped.economy.gold,
        mapped.economy.gems,
        mapped.economy.wc_common + mapped.economy.wc_uncommon + mapped.economy.wc_rare + mapped.economy.wc_mythic,
        total_packs
    );
    Ok(if changed {
        SectionOutcome::updated(None, detail)
    } else {
        SectionOutcome::unchanged(None, detail)
    })
}

fn failed_report(transport: &str, error: &str, detail: &str) -> LiveSyncReport {
    let started = Instant::now();
    let section = if error == "not_running" {
        SectionOutcome::skipped(
            "not_running",
            "MTG Arena is not running — open the client to sync.",
        )
    } else {
        SectionOutcome::failed(error, detail)
    };
    LiveSyncReport {
        outcome: SyncOutcome::Failed,
        at: now(),
        transport: transport.to_string(),
        elapsed_ms: started.elapsed().as_millis() as u64,
        detail: Some(detail.to_string()),
        collection: section.clone(),
        inventory: section.clone(),
        rank: section.clone(),
        quests: section.clone(),
        reward_tracks: section.clone(),
        mastery_rewards: section,
    }
}

async fn run_sync_inner(
    db: &DatabaseManager,
    elevated_only: bool,
    capture_mastery: bool,
) -> LiveSyncReport {
    let (snapshot, transport) = if elevated_only {
        let Some(helper) = find_helper() else {
            return failed_report(
                "elevated",
                "helper_missing",
                "rhystic-memread helper is not installed; see the setup instructions in Settings",
            );
        };
        match helper_snapshot(&helper, true, capture_mastery).await {
            Ok(snap) => (snap, "elevated"),
            Err((error, detail)) => return failed_report("elevated", &error, &detail),
        }
    } else {
        let direct = match tokio::time::timeout(
            HELPER_TIMEOUT,
            tokio::task::spawn_blocking(move || memread::read_snapshot(capture_mastery)),
        )
        .await
        {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                return failed_report("direct", "reader_panicked", &e.to_string());
            }
            Err(_) => {
                return failed_report(
                    "direct",
                    "reader_timeout",
                    "direct memory read timed out",
                );
            }
        };
        let needs_helper = direct
            .fatal
            .as_ref()
            .is_some_and(|e| e.error == "permission_denied");
        if needs_helper {
            if let Some(helper) = find_helper() {
                match helper_snapshot(&helper, false, capture_mastery).await {
                    Ok(snap) => (snap, "helper"),
                    Err((error, detail)) => {
                        let direct_detail = direct
                            .fatal
                            .as_ref()
                            .map(|e| e.detail.clone())
                            .unwrap_or_default();
                        return failed_report(
                            "helper",
                            &error,
                            &format!("{detail} (direct read also failed: {direct_detail})"),
                        );
                    }
                }
            } else {
                let detail = direct
                    .fatal
                    .as_ref()
                    .map(|e| e.detail.clone())
                    .unwrap_or_else(|| "permission denied opening /proc/<pid>/mem".to_string());
                return failed_report(
                    "direct",
                    "permission_denied",
                    &format!("{detail}. Install/grant the rhystic-memread helper, or use Sync as Admin."),
                );
            }
        } else {
            (direct, "direct")
        }
    };

    apply_snapshot(db, &snapshot, transport).await
}

async fn run_and_record(
    db: &DatabaseManager,
    elevated_only: bool,
    capture_mastery: bool,
) -> LiveSyncReport {
    let report = run_sync_inner(db, elevated_only, capture_mastery).await;
    *LAST_SYNC.lock().unwrap() = Some(report.clone());
    report
}

fn emit_if_updated(app: &tauri::AppHandle, report: &LiveSyncReport) {
    use tauri::Emitter;
    if report.any_updated() {
        let _ = app.emit("live-library-synced", report);
    }
}

/// Keeps the profile data current while Arena runs, but only when the user has
/// enabled Live Library Sync. Quietly skips when Arena isn't running.
pub async fn auto_sync_loop(app: tauri::AppHandle) {
    if std::env::consts::OS != "linux" {
        return;
    }
    prime_mastery_scene_from_log();
    loop {
        tokio::time::sleep(AUTO_SYNC_INTERVAL).await;
        if !crate::settings::load_settings().live_library_sync_enabled {
            continue;
        }
        let status = match tokio::task::spawn_blocking(memread::read_status).await {
            Ok(s) => s,
            Err(_) => continue,
        };
        if status.mtga_pid.is_none() {
            MASTERY_SCENE_OPEN.store(false, Ordering::Relaxed);
            continue;
        }
        let Ok(_guard) = SYNC_LOCK.try_lock() else { continue };
        let Ok(db) = DatabaseManager::init().await else { continue };
        // The Mastery reward walk scans several GB of UI heap, so auto-sync only
        // runs it while the RewardTrack scene is open and the active pass has no
        // cached schedule yet. Manual sync always forces a fresh capture.
        let capture_mastery = if mastery_scene_open() {
            let cached: Option<String> = sqlx::query_scalar(
                "SELECT rewards_json FROM player_mastery_pass ORDER BY updated_at DESC LIMIT 1",
            )
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten();
            !cached.is_some_and(|json| !json.is_empty() && json != "[]")
        } else {
            false
        };
        let report = run_and_record(&db, false, capture_mastery).await;
        emit_if_updated(&app, &report);
    }
}

#[tauri::command]
pub async fn get_live_library_sync_status() -> LiveSyncStatus {
    status().await
}

#[tauri::command]
pub fn set_live_library_sync_enabled(enabled: bool) -> Result<bool, String> {
    let mut settings = crate::settings::load_settings();
    settings.live_library_sync_enabled = enabled;
    crate::settings::save_settings(&settings)?;
    Ok(enabled)
}

#[tauri::command]
pub async fn sync_live_library_now(app: tauri::AppHandle) -> Result<LiveSyncReport, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let _guard = SYNC_LOCK.lock().await;
    let capture_mastery = should_capture_mastery_on_manual_sync();
    let report = run_and_record(&db, false, capture_mastery).await;
    emit_if_updated(&app, &report);
    Ok(report)
}

#[tauri::command]
pub async fn sync_live_library_elevated(app: tauri::AppHandle) -> Result<LiveSyncReport, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let _guard = SYNC_LOCK.lock().await;
    let capture_mastery = should_capture_mastery_on_manual_sync();
    let report = run_and_record(&db, true, capture_mastery).await;
    emit_if_updated(&app, &report);
    Ok(report)
}

#[tauri::command]
pub async fn get_collection_sync_authority() -> Result<String, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    Ok(db.collection_authority().await)
}

#[tauri::command]
pub async fn get_collection_snapshots(
    limit: Option<i64>,
) -> Result<Vec<CollectionSnapshotSummary>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.list_collection_snapshots(limit.unwrap_or(25))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn restore_collection_snapshot(
    snapshot_id: i64,
    app: tauri::AppHandle,
) -> Result<CollectionRestoreResult, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let result = db
        .restore_collection_snapshot(snapshot_id)
        .await
        .map_err(|e| e.to_string())?;
    crate::commands::clear_universe_cache();
    use tauri::Emitter;
    let _ = app.emit(
        "live-library-synced",
        serde_json::json!({ "restored": result }),
    );
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::memread::{MemoryBooster, MemoryQuest, RankSide};
    use std::collections::BTreeMap;

    fn inv() -> InventorySection {
        let mut tokens = BTreeMap::new();
        tokens.insert("DraftToken".to_string(), 9);
        tokens.insert("Token_JumpIn".to_string(), 2);
        tokens.insert("BonusPackProgress".to_string(), 4);
        tokens.insert("BattlePass_FRA_Orb".to_string(), 7);
        InventorySection {
            gold: 85060,
            gems: 1360,
            wc_common: 158,
            wc_uncommon: 155,
            wc_rare: 8,
            wc_mythic: 3,
            wc_track_position: 5,
            vault_progress_raw: 220.0,
            boosters: vec![
                MemoryBooster { collation_id: 100063, count: 2 },
                MemoryBooster { collation_id: 900980, count: 1 },
            ],
            custom_tokens: tokens,
        }
    }

    #[test]
    fn maps_inventory_tokens_vault_boosters_and_orbs() {
        let mut map = HashMap::new();
        map.insert(100063u32, "FRA".to_string());
        let mapped = map_inventory(&inv(), &map).unwrap();
        assert_eq!(mapped.economy.gold, 85060);
        assert_eq!(mapped.economy.gems, 1360);
        assert_eq!(mapped.economy.vault_progress_tenths, 2200);
        assert_eq!(mapped.economy.draft_tokens, 9);
        assert_eq!(mapped.economy.jump_in_tokens, 2);
        assert_eq!(mapped.economy.golden_pack_progress, 4);
        assert_eq!(mapped.mastery_orbs.get("BattlePass_FRA_Orb"), Some(&7));
        assert_eq!(mapped.economy.boosters.len(), 2);
        assert_eq!(mapped.economy.boosters[0].set_code, "FRA");
        assert_eq!(mapped.economy.boosters[1].set_code, "GOLDEN");
    }

    #[test]
    fn rejects_negative_inventory_values() {
        let mut bad = inv();
        bad.gold = -1;
        assert!(map_inventory(&bad, &HashMap::new()).is_err());
        let mut bad = inv();
        bad.vault_progress_raw = f64::NAN;
        assert!(map_inventory(&bad, &HashMap::new()).is_err());
    }

    fn rank_side(season: i64, class_value: i32, level: i32, step: i32) -> RankSide {
        RankSide {
            season_ordinal: season,
            class_value,
            tier: "ignored".to_string(),
            level,
            step,
            wins: 8,
            losses: 5,
            draws: 0,
            percentile: 0.0,
            leaderboard_place: 0,
        }
    }

    #[test]
    fn maps_rank_tier_values() {
        let section = RankSection {
            constructed: rank_side(96, 3, 4, 5),
            limited: rank_side(96, -1, 0, 0),
        };
        let rec = map_rank(&section).unwrap();
        assert_eq!(rec.season_ordinal, 96);
        assert_eq!(rec.constructed_tier, "Gold");
        assert_eq!(rec.constructed_level, 4);
        assert_eq!(rec.constructed_step, 5);
        assert_eq!(rec.limited_tier, "Bronze");
        assert_eq!(rec.limited_level, 4);

        let mythic = RankSection {
            constructed: rank_side(97, 7, 1, 50),
            limited: rank_side(97, 6, 1, 0),
        };
        let rec = map_rank(&mythic).unwrap();
        assert_eq!(rec.constructed_tier, "Mythic");
        assert_eq!(rec.limited_tier, "Master");

        let empty = RankSection {
            constructed: rank_side(0, 1, 4, 0),
            limited: rank_side(0, 1, 4, 0),
        };
        assert!(map_rank(&empty).is_err());
    }

    #[test]
    fn filters_quest_types_to_daily_pool() {
        let mk = |id: &str, qtype: i32| MemoryQuest {
            id: id.to_string(),
            goal: 20,
            loc_key: "Quests/Quest_Creature_Comforts".to_string(),
            starting_progress: 0,
            ending_progress: 19,
            can_swap: true,
            quest_type: qtype,
            reward_gold: 500,
            reward_xp: 500,
        };
        let section = QuestsSection {
            quests: vec![
                mk("a", 4),
                mk("b", 5),
                mk("c", 6),
                mk("d", 1),
            ],
        };
        let (raw, can_swap) = map_quests(&section).unwrap();
        assert_eq!(raw.len(), 2);
        assert!(can_swap);
        assert_eq!(raw[0].quest_id, "a");
        assert_eq!(raw[1].quest_id, "d");

        let empty = QuestsSection {
            quests: vec![mk("w", 5)],
        };
        assert_eq!(map_quests(&empty).unwrap_err(), "no_daily_quests");
    }

    #[test]
    fn reward_tracks_clamp_to_fifteen() {
        let data = RewardTracksSection { daily_sequence: 100, weekly_sequence: 3 };
        assert_eq!(map_reward_tracks(&data).unwrap(), (15, 3));
        let bad = RewardTracksSection { daily_sequence: -1, weekly_sequence: 0 };
        assert!(map_reward_tracks(&bad).is_err());
    }

    #[test]
    fn scene_change_tracks_mastery_screen() {
        note_log_line(
            r#"[UnityCrossThreadLogger]Client.SceneChange {"fromSceneName":"Home","toSceneName":"RewardTrack","initiator":"User"}"#,
        );
        assert!(mastery_scene_open());
        note_log_line(
            r#"[UnityCrossThreadLogger]Client.SceneChange {"fromSceneName":"RewardTrack","toSceneName":"Home","initiator":"User"}"#,
        );
        assert!(!mastery_scene_open());
    }

    #[test]
    fn mastery_reward_schedule_validates_full_track_and_items() {
        let levels = (1..=80u32)
            .map(|level| crate::memread::MemoryMasteryLevel {
                level,
                free: Vec::new(),
                premium: vec![crate::memread::MemoryMasteryReward {
                    kind: "pack".to_string(),
                    label: "TRK Booster Pack".to_string(),
                    count: Some(1),
                    description: "1 TRK Booster Pack".to_string(),
                    reference_id: Some("100064".to_string()),
                    set_code: Some("TRK".to_string()),
                }],
            })
            .collect();
        let data = MasteryRewardsSection {
            set_code: "TRK".to_string(),
            pass_id: "BattlePass_TRK".to_string(),
            levels,
        };
        let (set, mapped) = map_mastery_rewards(&data).unwrap();
        assert_eq!(set, "TRK");
        assert_eq!(mapped.len(), 80);
        assert_eq!(mapped[79].premium[0].kind, "pack");

        let mut short = data.clone();
        short.levels.truncate(60);
        assert!(map_mastery_rewards(&short).is_err());

        let mut bad_kind = data.clone();
        bad_kind.levels[0].premium[0].kind = "bogus".to_string();
        assert!(map_mastery_rewards(&bad_kind).is_err());

        // Unknown/future sets without verified premium metadata must not be
        // rejected by the +10 fallback estimate.
        let mut future_set = data;
        future_set.set_code = "XYZ".to_string();
        future_set.pass_id = "BattlePass_XYZ".to_string();
        future_set.levels.truncate(70);
        let (future_code, future_mapped) = map_mastery_rewards(&future_set).unwrap();
        assert_eq!(future_code, "XYZ");
        assert_eq!(future_mapped.len(), 70);
    }

    #[tokio::test]
    async fn apply_snapshot_syncs_everything_and_is_idempotent() {
        let db = DatabaseManager::init().await.unwrap();
        for grp in [1001i64, 1002i64] {
            sqlx::query(
                "INSERT INTO cards_cache (grp_id, name, mana_cost, cmc, colors, color_identity, set_code, rarity, collector_number, card_type, last_updated) \
                 VALUES (?, ?, '', 0, '', '', 'TST', 2, ?, 'Creature', datetime('now'))",
            )
            .bind(grp)
            .bind(format!("Card {grp}"))
            .bind(grp.to_string())
            .execute(db.pool())
            .await
            .unwrap();
        }
        let snapshot = Snapshot {
            pid: Some(1),
            fatal: None,
            collection: Section::Ok {
                data: CollectionSection { cards: vec![(1001, 4), (1002, 1)] },
            },
            inventory: Section::Ok { data: inv() },
            rank: Section::Ok {
                data: RankSection {
                    constructed: rank_side(96, 3, 4, 5),
                    limited: rank_side(96, -1, 0, 0),
                },
            },
            quests: Section::Ok {
                data: QuestsSection {
                    quests: vec![MemoryQuest {
                        id: "a4a06519-fd8a-422a-b20f-8fc7a175feef".to_string(),
                        goal: 20,
                        loc_key: "Quests/Quest_Creature_Comforts".to_string(),
                        starting_progress: 0,
                        ending_progress: 19,
                        can_swap: true,
                        quest_type: 4,
                        reward_gold: 500,
                        reward_xp: 500,
                    }],
                },
            },
            reward_tracks: Section::Err {
                error: "not_logged_in".to_string(),
                detail: "no timestamps yet".to_string(),
            },
            mastery_rewards: Section::Err {
                error: "not_visible".to_string(),
                detail: "Mastery screen not open".to_string(),
            },
        };

        let first = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(first.outcome, SyncOutcome::Synced, "{first:?}");
        assert_eq!(first.collection.outcome, "updated");
        assert_eq!(first.inventory.outcome, "updated");
        assert_eq!(first.rank.outcome, "updated");
        assert_eq!(first.quests.outcome, "updated");
        assert_eq!(db.owned_collection().await.unwrap(), vec![(1001, 4), (1002, 1)]);
        let latest = db.get_latest_economy().await.unwrap().unwrap();
        assert_eq!(latest.gold, 85060);
        assert_eq!(latest.vault_progress_tenths, 2200);
        let rank_status = db.get_latest_rank_status().await.unwrap().unwrap();
        assert_eq!(rank_status.constructed_tier, "Gold");
        let quests = db.get_active_quests().await.unwrap();
        assert_eq!(quests.quests.len(), 1);
        assert_eq!(quests.quests[0].current_progress, 19);

        let second = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(second.outcome, SyncOutcome::Unchanged, "{second:?}");
        assert_eq!(second.collection.outcome, "unchanged");
        assert_eq!(second.inventory.outcome, "unchanged");
        assert_eq!(second.rank.outcome, "unchanged");
        assert_eq!(second.quests.outcome, "unchanged");
    }

    #[tokio::test]
    async fn in_match_profile_pause_is_reported_as_unchanged_not_failed() {
        let db = DatabaseManager::init().await.unwrap();
        fn in_match<T>() -> Section<T> {
            Section::Err {
                error: "in_match".to_string(),
                detail: "Arena keeps this profile data in the menus; it refreshes once you return to the menus"
                    .to_string(),
            }
        }
        let snapshot = Snapshot {
            pid: Some(1),
            fatal: None,
            collection: in_match(),
            inventory: in_match(),
            rank: in_match(),
            quests: in_match(),
            reward_tracks: in_match(),
            mastery_rewards: Section::Err {
                error: "not_visible".to_string(),
                detail: "Mastery screen not open".to_string(),
            },
        };
        let report = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(report.outcome, SyncOutcome::Unchanged, "{report:?}");
        assert_eq!(report.collection.outcome, "skipped");
        assert_eq!(report.collection.error.as_deref(), Some("in_match"));
    }

    #[tokio::test]
    async fn rejects_unknown_grp_ids_without_wiping_collection() {
        let db = DatabaseManager::init().await.unwrap();
        sqlx::query(
            "INSERT INTO cards_cache (grp_id, name, mana_cost, cmc, colors, color_identity, set_code, rarity, collector_number, card_type, last_updated) \
             VALUES (1001, 'Known', '', 0, '', '', 'TST', 2, '1', 'Creature', datetime('now'))",
        )
        .execute(db.pool())
        .await
        .unwrap();
        db.replace_collection_from_inventory(&[(1001, 2)]).await.unwrap();

        let snapshot = Snapshot {
            pid: Some(1),
            fatal: None,
            collection: Section::Ok {
                data: CollectionSection { cards: vec![(1001, 4), (9999, 1)] },
            },
            inventory: Section::Ok { data: inv() },
            rank: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            quests: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            reward_tracks: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            mastery_rewards: Section::Err { error: "not_visible".to_string(), detail: "menus".to_string() },
        };
        let report = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(report.collection.outcome, "failed");
        assert_eq!(report.collection.error.as_deref(), Some("validation"));
        assert!(report.collection.detail.unwrap().contains("cards_cache"));
        assert_eq!(db.owned_collection().await.unwrap(), vec![(1001, 2)]);
    }

    #[test]
    fn helper_snapshot_parse_rejects_garbage() {
        assert!(parse_helper_snapshot(b"segfault").is_err());
        let snap = Snapshot {
            pid: Some(7),
            fatal: None,
            collection: Section::Ok { data: CollectionSection { cards: vec![(1, 1)] } },
            inventory: Section::Err { error: "in_match".to_string(), detail: "x".to_string() },
            rank: Section::Err { error: "in_match".to_string(), detail: "x".to_string() },
            quests: Section::Err { error: "in_match".to_string(), detail: "x".to_string() },
            reward_tracks: Section::Err { error: "in_match".to_string(), detail: "x".to_string() },
            mastery_rewards: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
        };
        let encoded = serde_json::to_vec(&snap).unwrap();
        assert_eq!(parse_helper_snapshot(&encoded).unwrap(), snap);
    }
}
