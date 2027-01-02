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
    self, ArenaAchievementsSection, CollectionSection, CosmeticsSection,
    InventorySection, InventoryUpdatesSection, MasteryProgressSection,
    MasteryRewardsSection, MemoryArenaAchievementNode, MemoryMasteryReward, MemStatus,
    PeriodicRewardsSection, QuestsSection, RankSection, RewardTracksSection, Section,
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
    pub periodic_rewards: SectionOutcome,
    pub mastery_progress: SectionOutcome,
    pub arena_achievements: SectionOutcome,
    pub cosmetics: SectionOutcome,
    pub inventory_updates: SectionOutcome,
}

impl LiveSyncReport {
    fn any_updated(&self) -> bool {
        self.collection.is_updated()
            || self.inventory.is_updated()
            || self.rank.is_updated()
            || self.quests.is_updated()
            || self.reward_tracks.is_updated()
            || self.mastery_rewards.is_updated()
            || self.periodic_rewards.is_updated()
            || self.mastery_progress.is_updated()
            || self.arena_achievements.is_updated()
            || self.cosmetics.is_updated()
            || self.inventory_updates.is_updated()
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
    let mut dirs = vec![PathBuf::from("/run/wrappers/bin")];
    // Prefer the helper bundled beside our own executable (AppImage sidecar /
    // tarball install dir) over potentially stale copies in other PATH entries.
    if let Some(own) = std::env::current_exe().ok().and_then(|e| e.parent().map(PathBuf::from)) {
        dirs.push(own);
    }
    dirs.extend([
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/usr/bin"),
    ]);
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".local/bin"));
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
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
        "unsupported" => SectionOutcome::skipped(
            "unsupported",
            "Update the rhystic-memread helper to read this section",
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

#[derive(Debug, Clone, PartialEq)]
struct MappedRankSide {
    tier: String,
    level: i32,
    step: i32,
    wins: i32,
    losses: i32,
    draws: i32,
    percentile: f32,
    leaderboard_place: i32,
}

/// Map the memory rank section onto the existing rank record shape.
pub fn map_rank(data: &RankSection) -> Result<PlayerRankRecord, String> {
    fn side(s: &memread::RankSide, label: &str) -> Result<MappedRankSide, String> {
        if s.season_ordinal < 0 {
            return Err(format!("{label} season ordinal was negative"));
        }
        if !(-1..=7).contains(&s.class_value) {
            return Err(format!("{label} rank class was implausible ({})", s.class_value));
        }
        if !(0..=4).contains(&s.level) || !(0..=50).contains(&s.step) {
            return Err(format!("{label} rank level/step was implausible ({}/{})", s.level, s.step));
        }
        if s.wins < 0 || s.losses < 0 || s.draws < 0 {
            return Err(format!("{label} rank record was negative"));
        }
        if !s.percentile.is_finite() || !(0.0..=100.0).contains(&s.percentile) {
            return Err(format!("{label} rank percentile was implausible ({})", s.percentile));
        }
        if !(0..=10_000_000).contains(&s.leaderboard_place) {
            return Err(format!("{label} leaderboard place was implausible ({})", s.leaderboard_place));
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
        Ok(MappedRankSide {
            tier: tier.to_string(),
            level,
            step: s.step,
            wins: s.wins,
            losses: s.losses,
            draws: s.draws,
            percentile: s.percentile,
            leaderboard_place: s.leaderboard_place,
        })
    }

    let season_ordinal = if data.constructed.season_ordinal > 0 {
        data.constructed.season_ordinal
    } else {
        data.limited.season_ordinal
    };
    if season_ordinal <= 0 {
        return Err("rank data has no season ordinal yet".to_string());
    }
    let constructed = side(&data.constructed, "constructed")?;
    let limited = side(&data.limited, "limited")?;
    Ok(PlayerRankRecord {
        season_ordinal,
        constructed_tier: constructed.tier,
        constructed_level: constructed.level,
        constructed_step: constructed.step,
        constructed_wins: constructed.wins,
        constructed_losses: constructed.losses,
        constructed_draws: constructed.draws,
        constructed_percentile: constructed.percentile,
        constructed_leaderboard_place: constructed.leaderboard_place,
        limited_tier: limited.tier,
        limited_level: limited.level,
        limited_step: limited.step,
        limited_wins: limited.wins,
        limited_losses: limited.losses,
        limited_draws: limited.draws,
        limited_percentile: limited.percentile,
        limited_leaderboard_place: limited.leaderboard_place,
    })
}

fn fnv1a64_hex(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// Validate and map owned cosmetics read from memory.
pub fn map_cosmetics(
    data: &CosmeticsSection,
) -> Result<(Vec<crate::parser::CosmeticEntryRecord>, crate::parser::CosmeticEquippedRecord), String> {
    fn clean_opt(raw: &Option<String>, max: usize, label: &str) -> Result<Option<String>, String> {
        match raw {
            None => Ok(None),
            Some(s) => {
                let t = s.trim();
                if t.len() > max || t.chars().any(|c| c.is_control()) {
                    return Err(format!("cosmetic {label} was implausible"));
                }
                Ok((!t.is_empty()).then(|| t.to_string()))
            }
        }
    }
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for st in &data.art_styles {
        let id = st.id.trim();
        if id.is_empty() || id.len() > 160 || id.chars().any(|c| c.is_control()) {
            return Err("card style had an invalid id".to_string());
        }
        if st.art_id > 10_000_000 {
            return Err(format!("card style {id} art id was implausible"));
        }
        if st.variant.len() > 40 || st.variant.chars().any(|c| c.is_control()) {
            return Err(format!("card style {id} variant was implausible"));
        }
        if !(0..=1_000_000).contains(&st.acquisition_flags) {
            return Err(format!("card style {id} flags were implausible"));
        }
        for &g in &st.explicit_grp_ids {
            if g == 0 || g > 10_000_000 {
                return Err(format!("card style {id} explicit grp id was implausible"));
            }
        }
        if !seen.insert(("style".to_string(), id.to_string())) {
            return Err(format!("duplicate card style {id}"));
        }
        items.push(crate::parser::CosmeticEntryRecord {
            kind: "style".to_string(),
            item_id: id.to_string(),
            art_id: Some(st.art_id),
            variant: (!st.variant.trim().is_empty()).then(|| st.variant.trim().to_string()),
            name: None,
            category: None,
            loc_key: None,
            explicit_grp_ids: st.explicit_grp_ids.clone(),
            acquisition_flags: st.acquisition_flags,
        });
    }
    let mut push_list = |kind: &str, list: &[memread::MemoryCosmeticItem]| -> Result<(), String> {
        if list.len() > 3000 {
            return Err(format!("{kind} list had {} entries", list.len()));
        }
        for it in list {
            let id = it.id.trim();
            if id.is_empty() || id.len() > 160 || id.chars().any(|c| c.is_control()) {
                return Err(format!("{kind} had an invalid id"));
            }
            if !(0..=1_000_000).contains(&it.acquisition_flags) {
                return Err(format!("{kind} {id} flags were implausible"));
            }
            if !seen.insert((kind.to_string(), id.to_string())) {
                return Err(format!("duplicate {kind} {id}"));
            }
            let variant = clean_opt(&it.variant, 40, "variant")?;
            let name = clean_opt(&it.name, 160, "name")?;
            let category = clean_opt(&it.category, 120, "category")?;
            let loc_key = clean_opt(&it.loc_key, 200, "loc key")?;
            items.push(crate::parser::CosmeticEntryRecord {
                kind: kind.to_string(),
                item_id: id.to_string(),
                art_id: None,
                variant,
                name,
                category,
                loc_key,
                explicit_grp_ids: Vec::new(),
                acquisition_flags: it.acquisition_flags,
            });
        }
        Ok(())
    };
    push_list("avatar", &data.avatars)?;
    push_list("pet", &data.pets)?;
    push_list("sleeve", &data.sleeves)?;
    push_list("emote", &data.emotes)?;
    push_list("title", &data.titles)?;
    if items.is_empty() {
        return Err("cosmetics snapshot was empty".to_string());
    }
    items.sort_by(|a, b| a.kind.cmp(&b.kind).then(a.item_id.cmp(&b.item_id)));
    let equipped = crate::parser::CosmeticEquippedRecord {
        avatar: clean_opt(&data.equipped.avatar, 160, "equipped avatar")?,
        card_back: clean_opt(&data.equipped.card_back, 160, "equipped card back")?,
        pet: clean_opt(&data.equipped.pet, 160, "equipped pet")?,
        title: clean_opt(&data.equipped.title, 160, "equipped title")?,
        emotes: data
            .equipped
            .emotes
            .iter()
            .filter_map(|s| {
                let t = s.trim();
                (!t.is_empty() && t.len() <= 160 && !t.chars().any(|c| c.is_control()))
                    .then(|| t.to_string())
            })
            .take(64)
            .collect(),
    };
    Ok((items, equipped))
}

pub fn inventory_update_source_label(source: i32) -> &'static str {
    match source {
        0 => "Unknown",
        1 => "Quest Reward",
        2 => "Daily Win",
        3 => "Weekly Win",
        4 => "Login Grant",
        5 => "Mastery Level Up",
        6 => "Mastery Tree",
        7 => "Early Progression",
        8 => "Early Mastery Tree",
        9 => "Progression Tier",
        10 => "Renewal Reward",
        11 => "Store Purchase",
        12 => "Store Chest",
        13 => "Store Booster",
        14 => "Event Reward",
        15 => "Redeem Voucher",
        16 => "Inventory Adjustment",
        17 => "Open Chest",
        18 => "Mass Open Chest",
        19 => "Basic Land Update",
        20 => "Complete Vault",
        21 => "Cosmetic Purchase",
        22 => "Wildcard Craft",
        23 => "Booster Open",
        24 => "Starter Deck Upgrade",
        25 => "Ranked Season Reward",
        26 => "Event Entry",
        27 => "Banned Card Grant",
        28 => "Restricted Card Grant",
        29 => "Event Entry Reward",
        30 => "Catalog Purchase",
        31 => "Campaign Reward",
        32 => "Event Refund",
        33 => "Cleanup",
        34 => "Login Grant",
        35 => "Support Grant",
        36 => "Entry Reward",
        37 => "Event Card Pool",
        38 => "Campaign Payout",
        39 => "Campaign Auto Payout",
        40 => "Campaign Purchase",
        41 => "Campaign Tiered Payout",
        42 => "Accumulative Payout",
        43 => "Mail Letter",
        44 => "Cross-Platform Reward",
        _ => "Other",
    }
}

/// Validate and map the recent inventory activity feed from memory.
pub fn map_inventory_updates(
    data: &InventoryUpdatesSection,
) -> Result<Vec<crate::db::InventoryUpdateRecord>, String> {
    if data.updates.len() > 200 {
        return Err(format!("inventory update list had {} entries", data.updates.len()));
    }
    let mut out = Vec::with_capacity(data.updates.len());
    let mut seen_counts: HashMap<String, u32> = HashMap::new();
    for u in &data.updates {
        if !(-1..=200).contains(&u.source) {
            return Err(format!("inventory update source {} implausible", u.source));
        }
        let clean_opt = |raw: &Option<String>, label: &str| -> Result<Option<String>, String> {
            match raw {
                None => Ok(None),
                Some(s) => {
                    let t = s.trim();
                    if t.len() > 160 || t.chars().any(|c| c.is_control()) {
                        return Err(format!("inventory update {label} was implausible"));
                    }
                    Ok((!t.is_empty()).then(|| t.to_string()))
                }
            }
        };
        if !(0..=1_000_000).contains(&u.xp_gained) {
            return Err(format!("inventory update XP {} implausible", u.xp_gained));
        }
        if !(-1_000_000_000..=1_000_000_000).contains(&u.gold_delta)
            || !(-1_000_000_000..=1_000_000_000).contains(&u.gems_delta)
        {
            return Err("inventory currency delta was implausible".to_string());
        }
        for d in [
            u.wc_common_delta,
            u.wc_uncommon_delta,
            u.wc_rare_delta,
            u.wc_mythic_delta,
        ] {
            if !(-100_000..=100_000).contains(&d) {
                return Err("inventory wildcard delta was implausible".to_string());
            }
        }
        if let Some(pos) = u.wc_track_position {
            if !(0..=100_000).contains(&pos) {
                return Err("inventory wildcard track position was implausible".to_string());
            }
        }
        if u.booster_changes.len() > 50 || u.cards_added.len() > 500
            || u.vanity_items_added.len() > 100 || u.art_skins_added.len() > 100
        {
            return Err("inventory update array was too large".to_string());
        }
        let mut boosters = Vec::with_capacity(u.booster_changes.len());
        for b in &u.booster_changes {
            if !(0..=1_000_000).contains(&b.collation_id) || !(-1_000_000..=1_000_000).contains(&b.count) {
                return Err("inventory booster change was implausible".to_string());
            }
            boosters.push(crate::db::InventoryBoosterChangeRecord {
                collation_id: b.collation_id,
                count: b.count,
            });
        }
        let mut cards = Vec::with_capacity(u.cards_added.len());
        for &g in &u.cards_added {
            if g == 0 || g > 10_000_000 {
                return Err(format!("inventory update card grpId {g} implausible"));
            }
            cards.push(g);
        }
        let mut vanity = Vec::new();
        for s in &u.vanity_items_added {
            let t = s.trim();
            if t.len() > 160 || t.chars().any(|c| c.is_control()) {
                return Err("inventory update vanity item was implausible".to_string());
            }
            if !t.is_empty() {
                vanity.push(t.to_string());
            }
        }
        let mut skins = Vec::new();
        for s in &u.art_skins_added {
            if s.art_id > 10_000_000 || s.ccv.len() > 40 || s.ccv.chars().any(|c| c.is_control()) {
                return Err("inventory update art skin was implausible".to_string());
            }
            skins.push(crate::db::InventoryArtSkinRecord { art_id: s.art_id, ccv: s.ccv.trim().to_string() });
        }
        let mut rec = crate::db::InventoryUpdateRecord {
            update_key: String::new(),
            source: u.source,
            source_label: inventory_update_source_label(u.source).to_string(),
            source_id: clean_opt(&u.source_id, "source id")?,
            parent_context: clean_opt(&u.parent_context, "parent context")?,
            xp_gained: u.xp_gained,
            gold_delta: u.gold_delta,
            gems_delta: u.gems_delta,
            wc_common_delta: u.wc_common_delta,
            wc_uncommon_delta: u.wc_uncommon_delta,
            wc_rare_delta: u.wc_rare_delta,
            wc_mythic_delta: u.wc_mythic_delta,
            wc_track_position: u.wc_track_position,
            booster_changes: boosters,
            cards_added: cards,
            vanity_items_added: vanity,
            art_skins_added: skins,
        };
        let canonical = serde_json::to_string(&rec).map_err(|e| e.to_string())?;
        let hash = fnv1a64_hex(canonical.as_bytes());
        let count = seen_counts.entry(hash.clone()).or_insert(0);
        *count += 1;
        rec.update_key = if *count == 1 { hash } else { format!("{hash}-{count}") };
        out.push(rec);
    }
    Ok(out)
}

/// Map memory Arena achievement nodes onto validated parser records.
pub fn map_arena_achievements(
    data: &ArenaAchievementsSection,
) -> Result<Vec<crate::parser::ArenaAchievementRecord>, String> {
    if data.nodes.len() > 2000 {
        return Err(format!("arena achievements node count {} was implausible", data.nodes.len()));
    }
    let mut out = Vec::with_capacity(data.nodes.len());
    for n in &data.nodes {
        let graph = n.graph_id.trim();
        let node = n.node_id.trim();
        if graph.is_empty() || node.is_empty() || graph.len() > 160 || node.len() > 200 {
            return Err("arena achievement had an invalid graph/node id".to_string());
        }
        if graph.chars().any(|c| c.is_control()) || node.chars().any(|c| c.is_control()) {
            return Err("arena achievement id contained control characters".to_string());
        }
        if let Some(status) = n.status {
            if !(-1..=10).contains(&status) {
                return Err(format!("arena achievement status {status} was implausible"));
            }
        }
        let label = n.status_label.trim().to_ascii_lowercase();
        if label.len() > 32 || label.chars().any(|c| c.is_control()) {
            return Err("arena achievement status label was implausible".to_string());
        }
        let progress_kind = match n.progress_kind.as_deref().map(str::trim) {
            Some("") | None => None,
            Some(k) if k.len() <= 32 && !k.chars().any(|c| c.is_control()) => Some(k.to_string()),
            Some(_) => return Err("arena achievement progress kind was implausible".to_string()),
        };
        for (name, value) in [
            ("current_progress", n.current_progress),
            ("max_progress", n.max_progress),
        ] {
            if let Some(v) = value {
                if !(0..=1_000_000_000).contains(&v) {
                    return Err(format!("arena achievement {name} {v} was implausible"));
                }
            }
        }
        if let Some(t) = n.threshold_progress {
            if !t.is_finite() || !(0.0..=1_000_000.0).contains(&t) {
                return Err(format!("arena achievement threshold {t} was implausible"));
            }
        }
        if let Some(ts) = n.completed_at.as_deref() {
            chrono::DateTime::parse_from_rfc3339(ts)
                .map_err(|e| format!("arena achievement completion time was invalid: {e}"))?;
        }
        out.push(crate::parser::ArenaAchievementRecord {
            graph_id: graph.to_string(),
            node_id: node.to_string(),
            status: n.status,
            status_label: if label.is_empty() { "unknown".to_string() } else { label },
            progress_kind,
            current_progress: n.current_progress,
            max_progress: n.max_progress,
            threshold_progress: n.threshold_progress,
            completed_at: n.completed_at.clone(),
            is_close_to_complete: n.is_close_to_complete,
            is_recently_progressed: n.is_recently_progressed,
            is_one_shot: n.is_one_shot,
            is_claimable: n.is_claimable,
            is_favorite: n.is_favorite,
        });
    }
    Ok(out)
}

/// Map the memory periodic reward reset schedule to normalized RFC3339 UTC
/// strings. Rejects unset/implausible dates and schedules where the weekly
/// reset does not fall after the daily reset.
pub fn map_periodic_rewards(data: &PeriodicRewardsSection) -> Result<(String, String), String> {
    fn parse(label: &str, raw: &str) -> Result<chrono::DateTime<chrono::Utc>, String> {
        let dt = chrono::DateTime::parse_from_rfc3339(raw)
            .map_err(|e| format!("{label} reset timestamp was invalid ({raw:?}): {e}"))?
            .with_timezone(&chrono::Utc);
        use chrono::Datelike;
        let year = dt.year();
        if !(2018..=2100).contains(&year) {
            return Err(format!("{label} reset timestamp year {year} was implausible"));
        }
        Ok(dt)
    }
    let daily = parse("daily", &data.daily_reset)?;
    let weekly = parse("weekly", &data.weekly_reset)?;
    if weekly <= daily {
        return Err(format!(
            "weekly reset {} was not after daily reset {}",
            data.weekly_reset, data.daily_reset
        ));
    }
    let fmt = |dt: chrono::DateTime<chrono::Utc>| {
        dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
    };
    Ok((fmt(daily), fmt(weekly)))
}

/// Validate and map Mastery progression read from the persistent provider.
/// Returns `(exit_or_set_code, ...)` fields via the section type.
pub fn map_mastery_progress(
    data: &MasteryProgressSection,
) -> Result<crate::mastery::MasteryProgressUpdate, String> {
    let set_code = data.set_code.trim().to_uppercase();
    if !(2..=6).contains(&set_code.len())
        || !set_code.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err(format!("mastery progression set code was implausible ({:?})", data.set_code));
    }
    let expected_pass = format!("BattlePass_{set_code}");
    if !data.pass_id.trim().eq_ignore_ascii_case(&expected_pass) {
        return Err(format!(
            "mastery progression pass id {:?} did not match set {}",
            data.pass_id, set_code
        ));
    }
    if !(1..=300).contains(&data.max_level) {
        return Err(format!("mastery progression max level {} was implausible", data.max_level));
    }
    if !(1..=data.max_level).contains(&data.current_level) {
        return Err(format!(
            "mastery progression current level {} was outside 1..={}",
            data.current_level, data.max_level
        ));
    }
    if data.current_xp > 1_000_000 {
        return Err(format!("mastery progression XP {} was implausible", data.current_xp));
    }
    if !(1..=100_000).contains(&data.xp_per_level) {
        return Err(format!("mastery XP per level {} was implausible", data.xp_per_level));
    }
    for &level in &data.claimed_levels {
        if level == 0 || level > data.max_level {
            return Err(format!("mastery claimed level {level} was out of range"));
        }
    }
    if let Some(exp) = data.expiration_time.as_deref() {
        let dt = chrono::DateTime::parse_from_rfc3339(exp)
            .map_err(|e| format!("mastery expiration timestamp was invalid ({exp:?}): {e}"))?;
        use chrono::Datelike;
        let year = dt.with_timezone(&chrono::Utc).year();
        if !(2018..=2100).contains(&year) {
            return Err(format!("mastery expiration year {year} was implausible"));
        }
    }
    if let Some(orbs) = data.orbs {
        if orbs > 1_000_000 {
            return Err(format!("mastery orb count {orbs} was implausible"));
        }
    }
    Ok(crate::mastery::MasteryProgressUpdate {
        set_code,
        pass_id: expected_pass,
        current_level: data.current_level,
        current_xp: data.current_xp,
        xp_per_level: data.xp_per_level,
        claimed_levels: data.claimed_levels.clone(),
        observed_max_level: data.max_level,
        orbs: data.orbs,
        expiration_time: data.expiration_time.clone(),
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

    // Capture pre-update state for memory-driven booster opening reconstruction.
    let before_economy = db.get_latest_economy().await.ok().flatten();
    let before_collection: HashMap<i64, i64> = db
        .owned_collection()
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();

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

    // ---- Memory-driven booster opening capture ---------------------------
    let after_economy = db.get_latest_economy().await.ok().flatten();
    let after_collection: HashMap<i64, i64> = db
        .owned_collection()
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();
    if let (Some(before), Some(after)) = (&before_economy, &after_economy) {
        let captured = crate::pack_capture::capture_memory_booster_openings(
            db,
            snapshot,
            before,
            after,
            &before_collection,
            &after_collection,
            &at,
        )
        .await;
        if captured > 0 {
            println!("[MEMORY_SYNC] Captured {} booster opening(s) from memory deltas", captured);
        } else {
            let igr_captured = crate::pack_capture::capture_memory_in_game_rewards(
                db,
                snapshot,
                before,
                after,
                &before_collection,
                &after_collection,
                &at,
            )
            .await;
            if igr_captured > 0 {
                println!("[MEMORY_SYNC] Captured {} in-game card/wildcard reward(s) from memory deltas", igr_captured);
            }
        }
    }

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

    // ---- Periodic reward reset timestamps (memory primary) ---------------
    let periodic_rewards = match &snapshot.periodic_rewards {
        Section::Ok { data } => match map_periodic_rewards(data) {
            Ok((daily_reset, weekly_reset)) => match db
                .record_reward_tracks_schedule(&daily_reset, &weekly_reset)
                .await
            {
                Ok(true) => SectionOutcome::updated(
                    Some(1),
                    format!("Daily reset {daily_reset}, weekly reset {weekly_reset}"),
                ),
                Ok(false) => SectionOutcome::unchanged(Some(1), "Reward reset schedule unchanged"),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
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

    // ---- Mastery progression (persistent provider, no screen required) ----
    let mastery_progress = match &snapshot.mastery_progress {
        Section::Ok { data } => match map_mastery_progress(data) {
            Ok(progress) => match db.record_mastery_progress_update(&progress).await {
                Ok(true) => SectionOutcome::updated(
                    Some(progress.claimed_levels.len() as u64),
                    format!(
                        "{} level {} ({} XP){}",
                        progress.set_code,
                        progress.current_level,
                        progress.current_xp,
                        progress
                            .expiration_time
                            .as_deref()
                            .map(|e| format!(", ends {e}"))
                            .unwrap_or_default()
                    ),
                ),
                Ok(false) => SectionOutcome::unchanged(
                    Some(progress.claimed_levels.len() as u64),
                    format!("{} Mastery progression unchanged", progress.set_code),
                ),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Arena native achievements (HomePageAchievements) ----------------
    let arena_achievements = match &snapshot.arena_achievements {
        Section::Ok { data } => match map_arena_achievements(data) {
            Ok(nodes) => match db.upsert_arena_achievements(&nodes, "memory").await {
                Ok(0) => SectionOutcome::unchanged(
                    Some(nodes.len() as u64),
                    "Arena achievements unchanged",
                ),
                Ok(changed) => SectionOutcome::updated(
                    Some(changed as u64),
                    format!("Arena achievements updated ({} nodes)", nodes.len()),
                ),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Owned cosmetics & recent unlocks ---------------------------------
    let cosmetics = match &snapshot.cosmetics {
        Section::Ok { data } => match map_cosmetics(data) {
            Ok((items, equipped)) => match db
                .sync_cosmetics(&items, Some(&equipped), "memory")
                .await
            {
                Ok(result) if result.changed => SectionOutcome::updated(
                    Some(result.total as u64),
                    format!(
                        "{} cosmetics ({} added, {} removed, {} new unlocks)",
                        result.total, result.added, result.removed, result.unlocks_added
                    ),
                ),
                Ok(result) => SectionOutcome::unchanged(
                    Some(result.total as u64),
                    format!("{} cosmetics unchanged", result.total),
                ),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // ---- Inventory activity feed ------------------------------------------
    let inventory_updates = match &snapshot.inventory_updates {
        Section::Ok { data } => match map_inventory_updates(data) {
            Ok(updates) => match db.insert_inventory_updates(&updates, "memory").await {
                Ok(0) => SectionOutcome::unchanged(
                    Some(updates.len() as u64),
                    "Inventory activity feed unchanged",
                ),
                Ok(added) => SectionOutcome::updated(
                    Some(added as u64),
                    format!("{} new inventory activity entries", added),
                ),
                Err(e) => SectionOutcome::failed("db", e.to_string()),
            },
            Err(e) => SectionOutcome::failed("validation", e),
        },
        Section::Err { error, detail } => section_outcome_from_err(error, detail),
    };

    // Persist per-section status for Settings diagnostics.
    for (name, outcome) in [
        ("collection", &collection),
        ("inventory", &inventory),
        ("rank", &rank),
        ("quests", &quests),
        ("reward_tracks", &reward_tracks),
        ("mastery_rewards", &mastery_rewards),
        ("periodic_rewards", &periodic_rewards),
        ("mastery_progress", &mastery_progress),
        ("arena_achievements", &arena_achievements),
        ("cosmetics", &cosmetics),
        ("inventory_updates", &inventory_updates),
    ] {
        let _ = db
            .record_profile_sync_section(
                name,
                "memory",
                &outcome.outcome,
                outcome.error.as_deref(),
                outcome.detail.as_deref(),
                outcome.count,
            )
            .await;
    }

    let any_updated = collection.is_updated()
        || inventory.is_updated()
        || rank.is_updated()
        || quests.is_updated()
        || reward_tracks.is_updated()
        || mastery_rewards.is_updated()
        || periodic_rewards.is_updated()
        || mastery_progress.is_updated()
        || arena_achievements.is_updated()
        || cosmetics.is_updated()
        || inventory_updates.is_updated();
    let any_ok = collection.is_ok()
        || inventory.is_ok()
        || rank.is_ok()
        || quests.is_ok()
        || reward_tracks.is_ok()
        || mastery_rewards.is_ok()
        || periodic_rewards.is_ok()
        || mastery_progress.is_ok()
        || arena_achievements.is_ok()
        || cosmetics.is_ok()
        || inventory_updates.is_ok();
    let any_failed = collection.is_failed()
        || inventory.is_failed()
        || rank.is_failed()
        || quests.is_failed()
        || reward_tracks.is_failed()
        || mastery_rewards.is_failed()
        || periodic_rewards.is_failed()
        || mastery_progress.is_failed()
        || arena_achievements.is_failed()
        || cosmetics.is_failed()
        || inventory_updates.is_failed();
    let all_in_match = [&collection, &inventory, &rank, &quests, &reward_tracks, &periodic_rewards]
        .iter()
        .all(|s| s.outcome == "skipped" && s.error.as_deref() == Some("in_match"))
        && mastery_rewards.outcome == "skipped"
        && matches!(mastery_rewards.error.as_deref(), Some("in_match") | Some("not_visible"))
        && mastery_progress.outcome == "skipped"
        && matches!(
            mastery_progress.error.as_deref(),
            Some("in_match") | Some("not_visible") | Some("not_logged_in")
        )
        && arena_achievements.outcome == "skipped"
        && matches!(
            arena_achievements.error.as_deref(),
            Some("in_match") | Some("not_visible") | Some("not_logged_in")
        )
        && cosmetics.outcome == "skipped"
        && matches!(
            cosmetics.error.as_deref(),
            Some("in_match") | Some("not_visible") | Some("not_logged_in")
        )
        && inventory_updates.outcome == "skipped"
        && matches!(
            inventory_updates.error.as_deref(),
            Some("in_match") | Some("not_visible") | Some("not_logged_in")
        );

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
        periodic_rewards,
        mastery_progress,
        arena_achievements,
        cosmetics,
        inventory_updates,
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
        mastery_rewards: section.clone(),
        periodic_rewards: section.clone(),
        mastery_progress: section.clone(),
        arena_achievements: section.clone(),
        cosmetics: section.clone(),
        inventory_updates: section,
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
        let db_for_sync = db.clone();
        let report = match tokio::task::spawn(async move {
            run_and_record(&db_for_sync, false, capture_mastery).await
        })
        .await
        {
            Ok(report) => report,
            Err(e) => {
                eprintln!("[MEMORY_SYNC] Auto sync task failed: {e}");
                continue;
            }
        };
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
pub async fn get_profile_sync_sections(
    app: tauri::AppHandle,
) -> Result<Vec<crate::db::ProfileSyncSectionRow>, String> {
    let _ = app;
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_profile_sync_sections().await.map_err(|e| e.to_string())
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
    use crate::memread::{MemoryArtSkin, MemoryBooster, MemoryBoosterChange, MemoryCardStyle, MemoryCosmeticItem, MemoryEquippedCosmetics, MemoryInventoryUpdate, MemoryQuest, RankSide};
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
            periodic_rewards: Section::Err {
                error: "not_logged_in".to_string(),
                detail: "no schedule yet".to_string(),
            },
            mastery_progress: Section::Err {
                error: "not_visible".to_string(),
                detail: "Mastery provider not ready".to_string(),
            },
            arena_achievements: Section::Err {
                error: "unsupported".to_string(),
                detail: "test".to_string(),
            },
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: Section::Err {
                error: "unsupported".to_string(),
                detail: "test".to_string(),
            },
            inventory_updates: Section::Err {
                error: "unsupported".to_string(),
                detail: "test".to_string(),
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
            periodic_rewards: in_match(),
            mastery_progress: in_match(),
            arena_achievements: in_match(),
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: in_match(),
            inventory_updates: in_match(),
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
            periodic_rewards: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            mastery_progress: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            arena_achievements: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
            inventory_updates: Section::Err { error: "in_match".to_string(), detail: "menus".to_string() },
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
            periodic_rewards: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            mastery_progress: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            arena_achievements: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            inventory_updates: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
        };
        let encoded = serde_json::to_vec(&snap).unwrap();
        assert_eq!(parse_helper_snapshot(&encoded).unwrap(), snap);
    }
    #[test]
    fn map_rank_carries_draws_percentile_and_placement() {
        let mut constructed = rank_side(96, 7, 4, 5);
        constructed.draws = 2;
        constructed.percentile = 72.5;
        constructed.leaderboard_place = 1234;
        let mut limited = rank_side(96, 3, 4, 5);
        limited.draws = 1;
        limited.percentile = 12.5;
        limited.leaderboard_place = 0;
        let rec = map_rank(&RankSection { constructed, limited }).unwrap();
        assert_eq!(rec.constructed_draws, 2);
        assert_eq!(rec.constructed_percentile, 72.5);
        assert_eq!(rec.constructed_leaderboard_place, 1234);
        assert_eq!(rec.limited_draws, 1);
        assert_eq!(rec.limited_percentile, 12.5);
        assert_eq!(rec.limited_leaderboard_place, 0);
    }

    #[test]
    fn map_periodic_rewards_normalizes_and_validates() {
        let data = PeriodicRewardsSection {
            daily_reset: "2026-12-28T09:00:00+00:00".to_string(),
            weekly_reset: "2027-01-03T09:00:00+00:00".to_string(),
        };
        let (daily, weekly) = map_periodic_rewards(&data).unwrap();
        assert_eq!(daily, "2026-12-28T09:00:00Z");
        assert_eq!(weekly, "2027-01-03T09:00:00Z");

        let bad = PeriodicRewardsSection {
            daily_reset: "2027-01-03T09:00:00+00:00".to_string(),
            weekly_reset: "2026-12-28T09:00:00+00:00".to_string(),
        };
        assert!(map_periodic_rewards(&bad).is_err());
        let bad_parse = PeriodicRewardsSection {
            daily_reset: "not-a-date".to_string(),
            weekly_reset: "2027-01-03T09:00:00+00:00".to_string(),
        };
        assert!(map_periodic_rewards(&bad_parse).is_err());
    }

    #[test]
    fn map_mastery_progress_validates_and_maps() {
        let data = MasteryProgressSection {
            set_code: "trk".to_string(),
            pass_id: "BattlePass_TRK".to_string(),
            current_level: 54,
            current_xp: 575,
            xp_per_level: 1000,
            claimed_levels: (1..=53).collect(),
            max_level: 80,
            orbs: Some(1),
            player_hit_max_level: false,
            expiration_time: Some("2027-02-02T12:00:00+00:00".to_string()),
        };
        let mapped = map_mastery_progress(&data).unwrap();
        assert_eq!(mapped.set_code, "TRK");
        assert_eq!(mapped.pass_id, "BattlePass_TRK");
        assert_eq!(mapped.current_level, 54);
        assert_eq!(mapped.claimed_levels.len(), 53);

        let mut bad = data.clone();
        bad.pass_id = "BattlePass_FRA".to_string();
        assert!(map_mastery_progress(&bad).is_err());
        let mut bad_level = data.clone();
        bad_level.current_level = 81;
        assert!(map_mastery_progress(&bad_level).is_err());
    }

    #[tokio::test]
    async fn apply_snapshot_persists_periodic_rewards_and_mastery_progress() {
        let db = DatabaseManager::init().await.unwrap();
        fn skipped_section<T>() -> Section<T> {
            Section::Err { error: "in_match".to_string(), detail: "menus only".to_string() }
        }
        let snapshot = Snapshot {
            pid: Some(1),
            fatal: None,
            collection: skipped_section(),
            inventory: skipped_section(),
            rank: skipped_section(),
            quests: skipped_section(),
            reward_tracks: skipped_section(),
            mastery_rewards: Section::Err {
                error: "not_visible".to_string(),
                detail: "Mastery screen not open".to_string(),
            },
            periodic_rewards: Section::Ok {
                data: PeriodicRewardsSection {
                    // Keep the fixture in the far future so the assertion below
                    // is not invalidated when the real clock passes these dates.
                    daily_reset: "2099-12-28T09:00:00+00:00".to_string(),
                    weekly_reset: "2100-01-03T09:00:00+00:00".to_string(),
                },
            },
            mastery_progress: Section::Ok {
                data: MasteryProgressSection {
                    set_code: "TRK".to_string(),
                    pass_id: "BattlePass_TRK".to_string(),
                    current_level: 54,
                    current_xp: 575,
                    xp_per_level: 1000,
                    claimed_levels: (1..=53).collect(),
                    max_level: 80,
                    orbs: Some(1),
                    player_hit_max_level: false,
                    expiration_time: Some("2027-02-02T12:00:00+00:00".to_string()),
                },
            },
            arena_achievements: Section::Ok {
                data: ArenaAchievementsSection {
                    nodes: vec![MemoryArenaAchievementNode {
                        graph_id: "Achievements_Core".to_string(),
                        node_id: "StandardMageTier2".to_string(),
                        status: Some(1),
                        status_label: "in_progress".to_string(),
                        progress_kind: Some("match".to_string()),
                        current_progress: Some(136),
                        max_progress: None,
                        threshold_progress: None,
                        completed_at: None,
                        is_close_to_complete: true,
                        is_recently_progressed: false,
                        is_one_shot: false,
                        is_claimable: false,
                        is_favorite: false,
                    }],
                    achievement_sets: vec!["Achievements_Core".to_string()],
                },
            },
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: Section::Err {
                error: "unsupported".to_string(),
                detail: "test".to_string(),
            },
            inventory_updates: Section::Err {
                error: "unsupported".to_string(),
                detail: "test".to_string(),
            },
        };
        let first = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(first.outcome, SyncOutcome::Synced, "{first:?}");
        assert_eq!(first.periodic_rewards.outcome, "updated");
        assert_eq!(first.mastery_progress.outcome, "updated");
        assert_eq!(first.arena_achievements.outcome, "updated");
        assert_eq!(first.collection.outcome, "skipped");
        let arena = db.get_arena_achievements().await.unwrap();
        assert_eq!(arena.len(), 1);
        assert_eq!(arena[0].node_id, "StandardMageTier2");
        assert_eq!(arena[0].current_progress, Some(136));
        assert!(arena[0].is_close_to_complete);

        let tracks = db.get_reward_tracks_status().await.unwrap();
        assert!(tracks.daily_reset_timestamp.starts_with("2099-12-28T09:00:00"));
        assert!(tracks.weekly_reset_timestamp.starts_with("2100-01-03T09:00:00"));
        let pass = db.get_mastery_pass_status().await.unwrap().unwrap();
        assert_eq!(pass.set_code, "TRK");
        assert_eq!(pass.current_level, 54);
        assert_eq!(pass.current_xp, 575);
        assert_eq!(pass.claimed_levels.len(), 53);
        assert_eq!(pass.orbs, 1);
        assert_eq!(pass.expiration_time.as_deref(), Some("2027-02-02T12:00:00+00:00"));

        let sections = db.get_profile_sync_sections().await.unwrap();
        assert!(sections.iter().any(|r| r.section == "periodic_rewards" && r.outcome == "updated"));
        assert!(sections.iter().any(|r| r.section == "mastery_progress" && r.outcome == "updated"));
        assert!(sections.iter().any(|r| r.section == "collection" && r.outcome == "skipped"));

        let second = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(second.outcome, SyncOutcome::Unchanged, "{second:?}");
        assert_eq!(second.periodic_rewards.outcome, "unchanged");
        assert_eq!(second.mastery_progress.outcome, "unchanged");
        assert_eq!(second.arena_achievements.outcome, "unchanged");
    }

    #[test]
    fn map_arena_achievements_validates() {
        let data = ArenaAchievementsSection {
            nodes: vec![MemoryArenaAchievementNode {
                graph_id: "Achievements_Core".to_string(),
                node_id: "StandardMageTier2".to_string(),
                status: Some(1),
                status_label: "in_progress".to_string(),
                progress_kind: Some("match".to_string()),
                current_progress: Some(136),
                max_progress: None,
                threshold_progress: None,
                completed_at: None,
                is_close_to_complete: true,
                is_recently_progressed: false,
                is_one_shot: false,
                is_claimable: false,
                is_favorite: false,
            }],
            achievement_sets: vec!["Achievements_Core".to_string()],
        };
        let mapped = map_arena_achievements(&data).unwrap();
        assert_eq!(mapped.len(), 1);
        assert_eq!(mapped[0].node_id, "StandardMageTier2");
        assert_eq!(mapped[0].current_progress, Some(136));

        let mut bad = data.clone();
        bad.nodes[0].node_id = String::new();
        assert!(map_arena_achievements(&bad).is_err());
        let mut bad_status = data;
        bad_status.nodes[0].status = Some(99);
        assert!(map_arena_achievements(&bad_status).is_err());
    }

    #[test]
    fn map_cosmetics_validates_and_normalizes() {
        let data = CosmeticsSection {
            art_styles: vec![MemoryCardStyle {
                id: "94623.DA".to_string(),
                art_id: 94623,
                variant: "DA".to_string(),
                explicit_grp_ids: vec![123],
                acquisition_flags: 4,
            }],
            avatars: vec![MemoryCosmeticItem {
                id: "Avatar_Basic_Kilo_EOE".to_string(),
                ..Default::default()
            }],
            pets: vec![MemoryCosmeticItem {
                id: "M20_BattlePass.Level1".to_string(),
                name: Some("M20_BattlePass".to_string()),
                variant: Some("Level1".to_string()),
                acquisition_flags: 8,
                ..Default::default()
            }],
            sleeves: vec![MemoryCosmeticItem { id: "CardBack_Winter2025".to_string(), ..Default::default() }],
            emotes: vec![MemoryCosmeticItem {
                id: "Phrase_Basic_Hello".to_string(),
                category: Some("Greeting".to_string()),
                ..Default::default()
            }],
            titles: vec![MemoryCosmeticItem {
                id: "Title_TRK_OfBorg".to_string(),
                loc_key: Some("Titles/TRK/OfBorg".to_string()),
                ..Default::default()
            }],
            equipped: MemoryEquippedCosmetics {
                avatar: Some("Avatar_Basic_Kilo_EOE".to_string()),
                card_back: Some("Cardback_Winter2025".to_string()),
                pet: Some("EOE_Mastery.Level3".to_string()),
                title: Some("Title_TRK_OfBorg".to_string()),
                emotes: vec!["Phrase_Basic_Hello".to_string()],
            },
        };
        let (items, equipped) = map_cosmetics(&data).unwrap();
        assert_eq!(items.len(), 6);
        assert_eq!(items.iter().filter(|i| i.kind == "style").count(), 1);
        assert_eq!(equipped.avatar.as_deref(), Some("Avatar_Basic_Kilo_EOE"));
        assert_eq!(equipped.emotes, vec!["Phrase_Basic_Hello".to_string()]);

        let mut bad = data.clone();
        bad.art_styles[0].art_id = 99_999_999;
        assert!(map_cosmetics(&bad).is_err());
        let mut dup = data.clone();
        dup.avatars.push(dup.avatars[0].clone());
        assert!(map_cosmetics(&dup).is_err());
    }

    #[tokio::test]
    async fn apply_snapshot_syncs_cosmetics_and_tracks_real_unlocks() {
        let db = DatabaseManager::init().await.unwrap();
        fn skipped_section<T>() -> Section<T> {
            Section::Err { error: "in_match".to_string(), detail: "menus only".to_string() }
        }
        let base_cosmetics = CosmeticsSection {
            art_styles: vec![MemoryCardStyle {
                id: "94623.DA".to_string(),
                art_id: 94623,
                variant: "DA".to_string(),
                explicit_grp_ids: vec![],
                acquisition_flags: 0,
            }],
            avatars: vec![MemoryCosmeticItem { id: "Avatar_Basic_Kilo_EOE".to_string(), ..Default::default() }],
            pets: vec![],
            sleeves: vec![],
            emotes: vec![],
            titles: vec![],
            equipped: MemoryEquippedCosmetics {
                avatar: Some("Avatar_Basic_Kilo_EOE".to_string()),
                ..Default::default()
            },
        };
        let make_snapshot = |cosmetics: CosmeticsSection| Snapshot {
            pid: Some(1),
            fatal: None,
            collection: skipped_section(),
            inventory: skipped_section(),
            rank: skipped_section(),
            quests: skipped_section(),
            reward_tracks: skipped_section(),
            mastery_rewards: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            periodic_rewards: skipped_section(),
            mastery_progress: skipped_section(),
            arena_achievements: skipped_section(),
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: Section::Ok { data: cosmetics },
            inventory_updates: skipped_section(),
        };
        let first = apply_snapshot(&db, &make_snapshot(base_cosmetics.clone()), "test").await;
        assert_eq!(first.outcome, SyncOutcome::Synced, "{first:?}");
        assert_eq!(first.cosmetics.outcome, "updated");
        let inv = db.get_cosmetics_inventory().await.unwrap();
        assert_eq!(inv.items.len(), 2);
        assert!(inv.unlocks.is_empty(), "initial seed must not fabricate unlock history");
        assert_eq!(inv.equipped.avatar.as_deref(), Some("Avatar_Basic_Kilo_EOE"));

        let mut updated = base_cosmetics.clone();
        updated.sleeves.push(MemoryCosmeticItem { id: "CardBack_Winter2025".to_string(), ..Default::default() });
        let second = apply_snapshot(&db, &make_snapshot(updated.clone()), "test").await;
        assert_eq!(second.cosmetics.outcome, "updated");
        let inv2 = db.get_cosmetics_inventory().await.unwrap();
        assert_eq!(inv2.items.len(), 3);
        assert_eq!(inv2.unlocks.len(), 1);
        assert_eq!(inv2.unlocks[0].kind, "sleeve");
        assert_eq!(inv2.unlocks[0].item_id, "CardBack_Winter2025");

        let third = apply_snapshot(&db, &make_snapshot(updated), "test").await;
        assert_eq!(third.outcome, SyncOutcome::Unchanged, "{third:?}");
        assert_eq!(third.cosmetics.outcome, "unchanged");
    }

    #[test]
    fn map_inventory_updates_validates_and_keys() {
        let data = InventoryUpdatesSection {
            updates: vec![
                MemoryInventoryUpdate {
                    source: 1,
                    xp_gained: 500,
                    gold_delta: 750,
                    ..Default::default()
                },
                MemoryInventoryUpdate {
                    source: 23,
                    source_id: Some("TRK_Pack".to_string()),
                    xp_gained: 0,
                    booster_changes: vec![MemoryBoosterChange { collation_id: 100064, count: -1 }],
                    cards_added: vec![91234, 91235],
                    vanity_items_added: vec!["CardBack_Winter2025".to_string()],
                    art_skins_added: vec![MemoryArtSkin { art_id: 91234, ccv: "DA".to_string() }],
                    wc_rare_delta: 1,
                    ..Default::default()
                },
                MemoryInventoryUpdate {
                    source: 1,
                    xp_gained: 500,
                    gold_delta: 750,
                    ..Default::default()
                },
            ],
        };
        let mapped = map_inventory_updates(&data).unwrap();
        assert_eq!(mapped.len(), 3);
        assert_eq!(mapped[0].source_label, "Quest Reward");
        assert_eq!(mapped[1].source_label, "Booster Open");
        assert_eq!(mapped[1].cards_added, vec![91234, 91235]);
        assert_eq!(mapped[1].booster_changes[0].collation_id, 100064);
        assert_eq!(mapped[1].art_skins_added[0].ccv, "DA");
        assert_ne!(mapped[0].update_key, mapped[2].update_key);

        let mut bad = data.clone();
        bad.updates[0].xp_gained = -1;
        assert!(map_inventory_updates(&bad).is_err());
        let mut bad2 = data;
        bad2.updates[0].cards_added = vec![0];
        assert!(map_inventory_updates(&bad2).is_err());
    }

    #[tokio::test]
    async fn apply_snapshot_inserts_inventory_feed_deduped() {
        let db = DatabaseManager::init().await.unwrap();
        fn skipped_section<T>() -> Section<T> {
            Section::Err { error: "in_match".to_string(), detail: "menus only".to_string() }
        }
        let snapshot = Snapshot {
            pid: Some(1),
            fatal: None,
            collection: skipped_section(),
            inventory: skipped_section(),
            rank: skipped_section(),
            quests: skipped_section(),
            reward_tracks: skipped_section(),
            mastery_rewards: Section::Err { error: "not_visible".to_string(), detail: "x".to_string() },
            periodic_rewards: skipped_section(),
            mastery_progress: skipped_section(),
            arena_achievements: skipped_section(),
            arena_decks: Section::Err { error: "removed".to_string(), detail: "removed".to_string() },
            cosmetics: skipped_section(),
            inventory_updates: Section::Ok {
                data: InventoryUpdatesSection {
                    updates: vec![MemoryInventoryUpdate {
                        source: 2,
                        xp_gained: 25,
                        gold_delta: 250,
                        ..Default::default()
                    }],
                },
            },
        };
        let first = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(first.outcome, SyncOutcome::Synced, "{first:?}");
        assert_eq!(first.inventory_updates.outcome, "updated");
        let rows = db.get_recent_inventory_updates(50).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].source_label, "Daily Win");
        assert_eq!(rows[0].xp_gained, 25);
        assert_eq!(rows[0].gold_delta, 250);
        assert_eq!(rows[0].source_channel, "memory");

        let second = apply_snapshot(&db, &snapshot, "test").await;
        assert_eq!(second.outcome, SyncOutcome::Unchanged, "{second:?}");
        assert_eq!(second.inventory_updates.outcome, "unchanged");
        let rows2 = db.get_recent_inventory_updates(50).await.unwrap();
        assert_eq!(rows2.len(), 1);
    }

}
