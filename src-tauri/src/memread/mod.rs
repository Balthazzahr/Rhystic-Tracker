//! Read-only reader for the player's own visible profile data kept in the
//! running MTG Arena client: owned cards, inventory/economy, ranked ladder
//! state, daily quests and daily/weekly win progress.
//!
//! Nothing is injected, hooked, written or sent over the network. Every hop
//! checks class and field names from the Mono metadata, and every value is
//! bounded before it is returned so a game update fails closed with a
//! "layout" error instead of returning garbage.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[cfg(target_os = "linux")]
mod mono;
#[cfg(target_os = "linux")]
pub mod proc_mem;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SectionError {
    pub error: String,
    pub detail: String,
}

impl SectionError {
    pub fn new(error: impl Into<String>, detail: impl Into<String>) -> Self {
        Self { error: error.into(), detail: detail.into() }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Section<T> {
    Ok { data: T },
    Err { error: String, detail: String },
}

impl<T> Section<T> {
    pub fn err(error: impl Into<String>, detail: impl Into<String>) -> Self {
        Self::Err { error: error.into(), detail: detail.into() }
    }

    pub fn is_ok(&self) -> bool {
        matches!(self, Section::Ok { .. })
    }

    pub fn error(&self) -> Option<SectionError> {
        match self {
            Section::Err { error, detail } => Some(SectionError::new(error.clone(), detail.clone())),
            Section::Ok { .. } => None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CollectionSection {
    /// Sorted `(grpId, owned_count)` pairs, counts 1..=4.
    pub cards: Vec<(u32, i32)>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MemoryBooster {
    pub collation_id: i32,
    pub count: i32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct InventorySection {
    pub gold: i32,
    pub gems: i32,
    pub wc_common: i32,
    pub wc_uncommon: i32,
    pub wc_rare: i32,
    pub wc_mythic: i32,
    pub wc_track_position: i32,
    /// `ClientPlayerInventory.vaultProgress` is `TotalVaultProgress / 10.0`
    /// (a percentage, e.g. 220.0 for 220%). Stored raw; UI/DB stores tenths.
    pub vault_progress_raw: f64,
    pub boosters: Vec<MemoryBooster>,
    pub custom_tokens: BTreeMap<String, i32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RankSide {
    pub season_ordinal: i64,
    pub class_value: i32,
    pub tier: String,
    pub level: i32,
    pub step: i32,
    pub wins: i32,
    pub losses: i32,
    pub draws: i32,
    pub percentile: f32,
    pub leaderboard_place: i32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RankSection {
    pub constructed: RankSide,
    pub limited: RankSide,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MemoryQuest {
    pub id: String,
    pub goal: i32,
    pub loc_key: String,
    pub starting_progress: i32,
    pub ending_progress: i32,
    pub can_swap: bool,
    pub quest_type: i32,
    pub reward_gold: u32,
    pub reward_xp: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct QuestsSection {
    pub quests: Vec<MemoryQuest>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RewardTracksSection {
    pub daily_sequence: i32,
    pub weekly_sequence: i32,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MemoryMasteryReward {
    /// UI reward type: pack, orb, style, mythic, rare, uncommon, common,
    /// draft_token, gold, gems, pet, sleeve, avatar, title, or unknown.
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_id: Option<String>,
    /// Booster set code for pack rewards (e.g. TRK, SOS, EOE).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_code: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MemoryMasteryLevel {
    pub level: u32,
    pub free: Vec<MemoryMasteryReward>,
    pub premium: Vec<MemoryMasteryReward>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MasteryRewardsSection {
    pub set_code: String,
    pub pass_id: String,
    /// Every level of the active track, including levels the player has not
    /// reached yet, captured from the visible Mastery Pass screen.
    pub levels: Vec<MemoryMasteryLevel>,
}

fn unsupported_mastery_rewards() -> Section<MasteryRewardsSection> {
    Section::err("unsupported", "this memory reader build does not capture Mastery rewards")
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Snapshot {
    pub pid: Option<u32>,
    pub fatal: Option<SectionError>,
    pub collection: Section<CollectionSection>,
    pub inventory: Section<InventorySection>,
    pub rank: Section<RankSection>,
    pub quests: Section<QuestsSection>,
    pub reward_tracks: Section<RewardTracksSection>,
    #[serde(default = "unsupported_mastery_rewards")]
    pub mastery_rewards: Section<MasteryRewardsSection>,
}

impl Snapshot {
    fn fatal(pid: Option<u32>, error: &SectionError) -> Self {
        Self {
            pid,
            fatal: Some(error.clone()),
            collection: Section::err(&error.error, &error.detail),
            inventory: Section::err(&error.error, &error.detail),
            rank: Section::err(&error.error, &error.detail),
            quests: Section::err(&error.error, &error.detail),
            reward_tracks: Section::err(&error.error, &error.detail),
            mastery_rewards: Section::err(&error.error, &error.detail),
        }
    }

    pub fn any_ok(&self) -> bool {
        self.collection.is_ok()
            || self.inventory.is_ok()
            || self.rank.is_ok()
            || self.quests.is_ok()
            || self.reward_tracks.is_ok()
            || self.mastery_rewards.is_ok()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MemStatus {
    pub os: String,
    pub ptrace_scope: Option<u8>,
    pub cap_sys_ptrace: bool,
    pub mtga_pid: Option<u32>,
    /// "ok" | "denied" | "impossible" | "unsupported"
    pub attach: String,
}

/// Read-only discovery snapshot of the player's own visible draft state.
/// Strictly limited to own visible pack, own picked pool, pack/pick numbers,
/// event metadata, and Mono field type diagnostics (never opponent/pod seats).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DraftProbeSnapshot {
    /// "bot" | "human" | "unknown"
    pub pod_kind: String,
    pub pod_class: String,
    pub controller_active: Option<bool>,
    pub event_name: Option<String>,
    pub draft_id: Option<String>,
    pub draft_state: Option<i32>,
    pub draft_state_name: Option<String>,
    pub pack_number: Option<i32>,
    pub pick_number: Option<i32>,
    pub picks_per_step: Option<i32>,
    pub current_pack_grp_ids: Vec<u32>,
    pub picked_pool_grp_ids: Vec<u32>,
    pub field_diagnostics: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DraftProbeReport {
    pub access: MemStatus,
    pub live_polling_without_admin_prompt: bool,
    pub access_note: String,
    /// "ok" | "partial" | "not_visible" | "not_running" | "permission_denied" | "not_logged_in" | "unsupported" | "error"
    pub status: String,
    pub detail: Option<String>,
    pub elapsed_ms: u64,
    pub controllers_found: usize,
    pub active_draft: Option<DraftProbeSnapshot>,
}

impl DraftProbeReport {
    /// Returns true if two probe reports represent the same observable draft
    /// state (ignoring `elapsed_ms`), used by `--record` to log every state
    /// transition, partial read, and failure change without spamming idle ticks.
    #[allow(dead_code)]
    pub fn same_observable_state(&self, other: &Self) -> bool {
        self.access == other.access
            && self.live_polling_without_admin_prompt == other.live_polling_without_admin_prompt
            && self.status == other.status
            && self.detail == other.detail
            && self.controllers_found == other.controllers_found
            && self.active_draft == other.active_draft
    }
}

pub fn draft_state_label(value: i32) -> &'static str {
    match value {
        0 => "None",
        1 => "Podmaking",
        2 => "Picking",
        3 => "Completing",
        _ => "Unknown",
    }
}

pub fn format_dotnet_guid(raw: [u8; 16]) -> String {
    let d1 = u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]);
    let d2 = u16::from_le_bytes([raw[4], raw[5]]);
    let d3 = u16::from_le_bytes([raw[6], raw[7]]);
    format!(
        "{d1:08x}-{d2:04x}-{d3:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        raw[8], raw[9], raw[10], raw[11], raw[12], raw[13], raw[14], raw[15]
    )
}

pub fn describe_live_polling_access(access: &MemStatus) -> (bool, String) {
    match access.attach.as_str() {
        "ok" => (
            true,
            if access.cap_sys_ptrace {
                "Direct read-only memory polling works without an admin prompt (cap_sys_ptrace enabled).".to_string()
            } else {
                "Direct read-only memory polling works without an admin prompt.".to_string()
            },
        ),
        "denied" => {
            let scope = access.ptrace_scope.map(|s| s.to_string()).unwrap_or_else(|| "unknown".into());
            (
                false,
                format!(
                    "Direct memory read is blocked (ptrace_scope={scope}, cap_sys_ptrace={}). Live polling without an admin prompt requires setting cap_sys_ptrace+ep once on rhystic-memread.",
                    access.cap_sys_ptrace
                ),
            )
        }
        "impossible" => (
            false,
            "Kernel ptrace_scope=3 blocks all process memory reads until reboot; log-only mode must be used.".to_string(),
        ),
        _ => (
            false,
            format!("Memory reading is not implemented on {}; log-only mode will be used.", access.os),
        ),
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::*;
    use mono::{Object, Runtime, WalkError};
    use proc_mem::{Attach, Process};
    use std::sync::Mutex;

    fn section_err(e: &WalkError) -> SectionError {
        SectionError::new(e.kind(), e.to_string())
    }

    fn from_walk<T>(r: Result<T, WalkError>) -> Section<T> {
        match r {
            Ok(data) => Section::Ok { data },
            Err(e) => Section::Err { error: e.kind().to_string(), detail: e.to_string() },
        }
    }

    fn nonneg(v: i32, name: &str) -> Result<i32, WalkError> {
        if v < 0 || v > 1_000_000_000 {
            return Err(WalkError::Layout(format!("{name} out of range: {v}")));
        }
        Ok(v)
    }

    fn tier_from_class(v: i32) -> &'static str {
        // Matches Wizards.Mtga.FrontDoorModels.RankingClassType metadata.
        match v {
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
        }
    }

    fn read_collection(rt: &Runtime, service: Object) -> Result<CollectionSection, WalkError> {
        let cards_obj = rt
            .object_field(service, "<Cards>k__BackingField")?
            .ok_or(WalkError::NotLoggedIn)?;
        let entries = rt.dictionary_u32_i32(cards_obj)?;
        if entries.is_empty() {
            // An empty dictionary means the collection hasn't loaded yet, never
            // that the player owns zero cards.
            return Err(WalkError::NotLoggedIn);
        }
        let mut cards = Vec::with_capacity(entries.len());
        for (grp, count) in entries {
            if grp == 0 || !(1..=4).contains(&count) {
                return Err(WalkError::Layout(format!("implausible card entry grp={grp} count={count}")));
            }
            cards.push((grp, count));
        }
        cards.sort_unstable_by_key(|(grp, _)| *grp);
        if cards.windows(2).any(|w| w[0].0 == w[1].0) {
            return Err(WalkError::Layout("duplicate grpId in collection dictionary".into()));
        }
        Ok(CollectionSection { cards })
    }

    fn read_booster(rt: &Runtime, obj: Object) -> Result<MemoryBooster, WalkError> {
        let collation_id = rt.instance_i32(obj, "collationId")?;
        let count = rt.instance_i32(obj, "count")?;
        if !(0..=1_000_000).contains(&collation_id) || !(0..=100_000).contains(&count) {
            return Err(WalkError::Layout(format!("implausible booster collation={collation_id} count={count}")));
        }
        Ok(MemoryBooster { collation_id, count })
    }

    fn read_inventory(rt: &Runtime, service: Object) -> Result<InventorySection, WalkError> {
        let inv = rt.object_field(service, "m_inventory")?.ok_or(WalkError::NotLoggedIn)?;
        let gold = nonneg(rt.instance_i32(inv, "gold")?, "gold")?;
        let gems = nonneg(rt.instance_i32(inv, "gems")?, "gems")?;
        let wc_common = nonneg(rt.instance_i32(inv, "wcCommon")?, "wcCommon")?;
        let wc_uncommon = nonneg(rt.instance_i32(inv, "wcUncommon")?, "wcUncommon")?;
        let wc_rare = nonneg(rt.instance_i32(inv, "wcRare")?, "wcRare")?;
        let wc_mythic = nonneg(rt.instance_i32(inv, "wcMythic")?, "wcMythic")?;
        let wc_track_position = nonneg(rt.instance_i32(inv, "wcTrackPosition")?, "wcTrackPosition")?;
        let vault_progress_raw = rt.instance_f64(inv, "vaultProgress")?;
        if !vault_progress_raw.is_finite() || !(0.0..=100_000.0).contains(&vault_progress_raw) {
            return Err(WalkError::Layout(format!("implausible vaultProgress {vault_progress_raw}")));
        }

        let mut boosters = Vec::new();
        if let Some(list) = rt.object_field(inv, "boosters")? {
            for obj in rt.list_objects(list, 500)? {
                let b = read_booster(rt, obj)?;
                if b.count > 0 {
                    boosters.push(b);
                }
            }
        }
        boosters.sort_unstable_by_key(|b| (b.collation_id, b.count));

        let mut custom_tokens = BTreeMap::new();
        if let Some(dict) = rt.object_field(inv, "CustomTokens")? {
            for (key, value) in rt.dictionary_string_i32(dict)? {
                if value < 0 || value > 1_000_000_000 {
                    return Err(WalkError::Layout(format!("implausible token {key:?}={value}")));
                }
                if custom_tokens.insert(key.clone(), value).is_some() {
                    return Err(WalkError::Layout(format!("duplicate token key {key:?}")));
                }
            }
        }

        Ok(InventorySection {
            gold,
            gems,
            wc_common,
            wc_uncommon,
            wc_rare,
            wc_mythic,
            wc_track_position,
            vault_progress_raw,
            boosters,
            custom_tokens,
        })
    }

    fn read_rank_side(rt: &Runtime, cri: Object, prefix: &str) -> Result<RankSide, WalkError> {
        let season_ordinal = rt.instance_i32(cri, &format!("{prefix}SeasonOrdinal"))? as i64;
        let class_value = rt.instance_i32(cri, &format!("{prefix}Class"))?;
        if season_ordinal < 0 || season_ordinal > 1_000_000 {
            return Err(WalkError::Layout(format!("implausible season ordinal {season_ordinal}")));
        }
        if !(-1..=7).contains(&class_value) {
            return Err(WalkError::Layout(format!("implausible rank class {class_value}")));
        }
        let level = rt.instance_i32(cri, &format!("{prefix}Level"))?;
        let step = rt.instance_i32(cri, &format!("{prefix}Step"))?;
        if !(0..=4).contains(&level) || !(0..=50).contains(&step) {
            return Err(WalkError::Layout(format!("implausible rank level={level} step={step}")));
        }
        let wins = nonneg(rt.instance_i32(cri, &format!("{prefix}MatchesWon"))?, "rank wins")?;
        let losses = nonneg(rt.instance_i32(cri, &format!("{prefix}MatchesLost"))?, "rank losses")?;
        let draws = nonneg(rt.instance_i32(cri, &format!("{prefix}MatchesDrawn"))?, "rank draws")?;
        let percentile = rt.instance_f32(cri, &format!("{prefix}Percentile"))?;
        if !percentile.is_finite() {
            return Err(WalkError::Layout("rank percentile was not finite".into()));
        }
        let leaderboard_place = rt.instance_i32(cri, &format!("{prefix}LeaderboardPlace"))?;
        Ok(RankSide {
            season_ordinal,
            class_value,
            tier: tier_from_class(class_value).to_string(),
            level,
            step,
            wins,
            losses,
            draws,
            percentile,
            leaderboard_place,
        })
    }

    fn read_rank(rt: &Runtime, wrapper: Object) -> Result<RankSection, WalkError> {
        let service = rt
            .object_field(wrapper, "<PlayerRankServiceWrapper>k__BackingField")?
            .ok_or(WalkError::NotLoggedIn)?;
        let cri = rt.object_field(service, "_combinedRankInfo")?.ok_or(WalkError::NotLoggedIn)?;
        Ok(RankSection {
            constructed: read_rank_side(rt, cri, "constructed")?,
            limited: read_rank_side(rt, cri, "limited")?,
        })
    }

    fn read_guid(rt: &Runtime, obj: Object, field: &str) -> Result<String, WalkError> {
        let b: [u8; 16] = rt.instance_bytes(obj, field)?;
        if b.iter().all(|&x| x == 0) {
            return Err(WalkError::Layout("quest id was empty".into()));
        }
        let d1 = u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        let d2 = u16::from_le_bytes([b[4], b[5]]);
        let d3 = u16::from_le_bytes([b[6], b[7]]);
        Ok(format!(
            "{:08x}-{:04x}-{:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
            d1, d2, d3, b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]
        ))
    }

    fn read_quest_reward(rt: &Runtime, quest: Object) -> Result<(u32, u32), WalkError> {
        let Some(reward) = rt.object_field(quest, "Reward")? else {
            return Ok((500, 500));
        };
        let quantity = rt.instance_i32(reward, "Quantity")?;
        if quantity < 0 {
            return Err(WalkError::Layout(format!("implausible quest reward quantity {quantity}")));
        }
        let mut gold = if quantity > 0 { quantity as u32 } else { 500 };
        let mut xp = 500u32;
        if let Some(loc_params) = rt.object_field(reward, "LocParams")? {
            for (key, value) in rt.dictionary_string_string(loc_params)? {
                let parsed = value.trim().parse::<u32>().ok().filter(|n| *n > 0);
                if key.eq_ignore_ascii_case("number1") {
                    if let Some(n) = parsed {
                        gold = n;
                    }
                } else if key.eq_ignore_ascii_case("number2") {
                    if let Some(n) = parsed {
                        xp = n;
                    }
                }
            }
        }
        Ok((gold, xp))
    }

    fn read_quest(rt: &Runtime, obj: Object) -> Result<MemoryQuest, WalkError> {
        let id = read_guid(rt, obj, "Id")?;
        let goal = rt.instance_i32(obj, "Goal")?;
        if !(1..=1_000_000).contains(&goal) {
            return Err(WalkError::Layout(format!("implausible quest goal {goal}")));
        }
        let loc_key = rt
            .object_string(obj, "LocKey")?
            .filter(|s| !s.is_empty())
            .ok_or_else(|| WalkError::Layout("quest LocKey was empty".into()))?;
        let starting_progress = rt.instance_i32(obj, "StartingProgress")?;
        let ending_progress = rt.instance_i32(obj, "EndingProgress")?;
        if !(0..=1_000_000).contains(&starting_progress) || !(0..=1_000_000).contains(&ending_progress) {
            return Err(WalkError::Layout(format!(
                "implausible quest progress start={starting_progress} end={ending_progress}"
            )));
        }
        let can_swap = rt.instance_bool(obj, "CanSwap")?;
        let quest_type = rt.instance_i32(obj, "QuestType")?;
        if !(0..=10).contains(&quest_type) {
            return Err(WalkError::Layout(format!("implausible quest type {quest_type}")));
        }
        let (reward_gold, reward_xp) = read_quest_reward(rt, obj)?;
        Ok(MemoryQuest {
            id,
            goal,
            loc_key,
            starting_progress,
            ending_progress,
            can_swap,
            quest_type,
            reward_gold,
            reward_xp,
        })
    }

    fn read_quests(rt: &Runtime, wrapper: Object) -> Result<QuestsSection, WalkError> {
        let provider = rt
            .object_field(wrapper, "_questDataProvider")?
            .ok_or(WalkError::NotLoggedIn)?;
        let list = rt.object_field(provider, "_questData")?.ok_or(WalkError::NotLoggedIn)?;
        let mut quests = Vec::new();
        for obj in rt.list_objects(list, 200)? {
            quests.push(read_quest(rt, obj)?);
        }
        quests.sort_unstable_by(|a, b| a.id.cmp(&b.id));
        Ok(QuestsSection { quests })
    }

    fn read_reward_tracks(rt: &Runtime, wrapper: Object) -> Result<RewardTracksSection, WalkError> {
        let provider = rt
            .object_field(wrapper, "_questDataProvider")?
            .ok_or(WalkError::NotLoggedIn)?;
        let progress = rt
            .object_field(provider, "_dailyWeeklyProgress")?
            .ok_or(WalkError::NotLoggedIn)?;
        let daily_sequence = rt.instance_i32(progress, "dailySequence")?;
        let weekly_sequence = rt.instance_i32(progress, "weeklySequence")?;
        if !(0..=10_000).contains(&daily_sequence) || !(0..=10_000).contains(&weekly_sequence) {
            return Err(WalkError::Layout(format!(
                "implausible reward track sequence daily={daily_sequence} weekly={weekly_sequence}"
            )));
        }
        Ok(RewardTracksSection { daily_sequence, weekly_sequence })
    }

    static MASTERY_VIEW_CACHE: Mutex<Option<(u32, u64)>> = Mutex::new(None);

    fn token_after<'a>(path: &'a str, prefix: &str) -> Option<&'a str> {
        let idx = path.find(prefix)? + prefix.len();
        let rest = &path[idx..];
        let end = rest.find(|c| c == '.' || c == '_' || c == '/').unwrap_or(rest.len());
        (end > 0).then_some(&rest[..end])
    }

    fn pack_set_code(thumb: &str, bg: &str, fg: &str, fallback: &str) -> String {
        [
            (bg, "BoosterPack_"),
            (fg, "SetLogo_"),
            (thumb, "ObjectiveIcon_Pack_"),
        ]
        .into_iter()
        .find_map(|(path, prefix)| token_after(path, prefix))
        .map(|s| s.to_uppercase())
        .filter(|s| (2..=6).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| fallback.to_uppercase())
    }

    fn humanize_reward_key(key: &str) -> String {
        let leaf = key.rsplit('/').next().unwrap_or(key);
        let words = leaf.replace('_', " ");
        if words.trim().is_empty() {
            "Reward".to_string()
        } else {
            words
        }
    }

    fn read_mastery_reward(
        rt: &Runtime,
        obj: Object,
        default_set: &str,
    ) -> Result<Option<MemoryMasteryReward>, WalkError> {
        if rt.object_class_name(obj)? != "Wizards.MDN.Objectives.RewardDisplayData" {
            return Err(WalkError::Layout(format!(
                "unexpected mastery reward class {}",
                rt.object_class_name(obj)?
            )));
        }
        let thumb = rt.object_string(obj, "Thumbnail1Path")?.unwrap_or_default();
        let popup = rt.object_string(obj, "Popup3dObjectPath")?.unwrap_or_default();
        let bg = rt
            .object_string(obj, "PopupObjectBackgroundTexturePath")?
            .unwrap_or_default();
        let fg = rt
            .object_string(obj, "PopupObjectForegroundTexturePath")?
            .unwrap_or_default();
        let key = match rt.object_field(obj, "MainText")? {
            Some(main) => rt.object_string(main, "Key")?.unwrap_or_default(),
            None => String::new(),
        };
        let reference_id = rt
            .object_string(obj, "ReferenceID")?
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let quantity = rt.instance_i32(obj, "Quantity")?;
        if !(0..=1_000_000).contains(&quantity) {
            return Err(WalkError::Layout(format!(
                "implausible mastery reward quantity {quantity}"
            )));
        }
        if thumb.is_empty() && popup.is_empty() && key.is_empty() && reference_id.is_none() {
            return Ok(None);
        }

        let haystack = format!("{thumb} {popup} {key}").to_lowercase();
        let kind = if haystack.contains("objectiveicon_masteryorb")
            || haystack.contains("rewardpopup3diicon_orb_")
            || haystack.contains("/rewards/orb")
            || haystack.contains("/2orb")
            || haystack.contains("orbs_bp")
        {
            "orb"
        } else if haystack.contains("premiumskin") || haystack.contains("cardstyle") {
            "style"
        } else if haystack.contains("objectiveicon_pack")
            || haystack.contains("rewardpopup3diicon_pack")
            || haystack.contains("/eventrewards/pack")
        {
            "pack"
        } else if haystack.contains("mythicrare") || haystack.contains("mythicicr") {
            "mythic"
        } else if haystack.contains("uncommoncard") || haystack.contains("uncommonicr") {
            "uncommon"
        } else if haystack.contains("rarecard") || haystack.contains("rareicr") {
            "rare"
        } else if haystack.contains("commoncard") || haystack.contains("commonicr") {
            "common"
        } else if haystack.contains("drafttoken") {
            "draft_token"
        } else if haystack.contains("objectiveicon_gold")
            || haystack.contains("/eventrewards/gold")
        {
            "gold"
        } else if haystack.contains("gembunch")
            || haystack.contains("/eventrewards/gems")
            || haystack.contains("rewardpopup3diicon_gem.")
        {
            "gems"
        } else if haystack.contains("companion") || haystack.contains("_pet") {
            "pet"
        } else if haystack.contains("sleeve") || haystack.contains("cardback") {
            "sleeve"
        } else if haystack.contains("avatar") {
            "avatar"
        } else if haystack.contains("title") {
            "title"
        } else {
            "unknown"
        };

        let qty = quantity.max(1) as u32;
        let (label, description, count, set_code) = match kind {
            "pack" => {
                let set = pack_set_code(&thumb, &bg, &fg, default_set);
                let plural = if qty == 1 { "Pack" } else { "Packs" };
                (
                    format!("{set} Booster Pack"),
                    format!("{qty} {set} Booster {plural}"),
                    Some(qty),
                    Some(set),
                )
            }
            "orb" => (
                "Mastery Orb".to_string(),
                "Spend in the Mastery Tree to unlock card styles and avatars.".to_string(),
                Some(qty),
                None,
            ),
            "style" => (
                "Card Style".to_string(),
                "Premium card style".to_string(),
                None,
                None,
            ),
            "mythic" => (
                "Mythic Rare ICR".to_string(),
                "Individual Mythic Rare card reward".to_string(),
                None,
                None,
            ),
            "rare" => (
                "Rare ICR".to_string(),
                "Individual Rare card reward".to_string(),
                None,
                None,
            ),
            "uncommon" => (
                "Uncommon ICR".to_string(),
                "Individual Uncommon card reward".to_string(),
                None,
                None,
            ),
            "common" => (
                "Common ICR".to_string(),
                "Individual Common card reward".to_string(),
                None,
                None,
            ),
            "draft_token" => (
                "Player Draft Token".to_string(),
                "Entry token for a Premier or Traditional Draft".to_string(),
                None,
                None,
            ),
            "gold" => (
                format!("{qty} Gold"),
                format!("{qty} Arena Gold"),
                Some(qty),
                None,
            ),
            "gems" => (
                format!("{qty} Gems"),
                format!("{qty} Arena Gems"),
                Some(qty),
                None,
            ),
            "pet" => (
                "Companion Pet".to_string(),
                "Mastery Pass companion pet".to_string(),
                None,
                None,
            ),
            "sleeve" => (
                "Card Sleeve".to_string(),
                "Mastery Pass card sleeve".to_string(),
                None,
                None,
            ),
            "avatar" => (
                "Player Avatar".to_string(),
                "Mastery Pass player avatar".to_string(),
                None,
                None,
            ),
            "title" => (
                "Player Title".to_string(),
                "Mastery Pass player title".to_string(),
                None,
                None,
            ),
            _ => (
                humanize_reward_key(&key),
                "Mastery Pass reward".to_string(),
                None,
                None,
            ),
        };

        Ok(Some(MemoryMasteryReward {
            kind: kind.to_string(),
            label,
            count,
            description,
            reference_id,
            set_code,
        }))
    }

    fn is_live_unity_object(rt: &Runtime, obj: Object) -> bool {
        // UnityEngine.Object stores its native C++ backing pointer in
        // `m_CachedPtr`; destroyed MonoBehaviours/controllers have it zeroed
        // even before Boehm GC collects the managed wrapper.
        match rt.instance_ptr(obj, "m_CachedPtr") {
            Ok(ptr) => ptr != 0,
            Err(_) => true,
        }
    }

    fn mastery_view(rt: &Runtime, controller: Object) -> Option<(Object, String)> {
        if !is_live_unity_object(rt, controller) {
            return None;
        }
        let view = rt.object_field(controller, "_activeView").ok().flatten()?;
        if !is_live_unity_object(rt, view) {
            return None;
        }
        if rt.object_class_name(view).ok().as_deref() != Some("RewardTrackView") {
            return None;
        }
        let context = rt.object_field(controller, "_context").ok().flatten()?;
        if rt.object_class_name(context).ok().as_deref()
            != Some("ProgressionTrackPageContext")
        {
            return None;
        }
        let track = rt.object_string(view, "TrackName").ok().flatten()?;
        track.starts_with("BattlePass_").then_some((view, track))
    }

    fn find_mastery_view(rt: &Runtime) -> Result<(Object, String), WalkError> {
        let classes = rt.find_classes_by_name("Core", "ProgressionTracksContentController")?;
        let class = *classes.first().ok_or(WalkError::NotVisible)?;
        let class_name = rt.class_name(class)?;

        let cached = MASTERY_VIEW_CACHE.lock().ok().and_then(|g| *g);
        if let Some((pid, addr)) = cached {
            if pid == rt.pid() {
                let obj = Object(addr);
                if rt.object_class_name(obj).ok().as_deref() == Some(class_name.as_str()) {
                    if let Some((view, track)) = mastery_view(rt, obj) {
                        return Ok((view, track));
                    }
                }
            }
            if let Ok(mut guard) = MASTERY_VIEW_CACHE.lock() {
                *guard = None;
            }
        }

        let instances = rt.find_instances(class, 3 * 1024 * 1024 * 1024)?;
        for obj in instances {
            if let Some((view, track)) = mastery_view(rt, obj) {
                if let Ok(mut guard) = MASTERY_VIEW_CACHE.lock() {
                    *guard = Some((rt.pid(), obj.0));
                }
                return Ok((view, track));
            }
        }
        Err(WalkError::NotVisible)
    }

    fn read_mastery_rewards(rt: &Runtime) -> Result<MasteryRewardsSection, WalkError> {
        let (view, pass_id) = find_mastery_view(rt)?;
        let set_code = pass_id
            .strip_prefix("BattlePass_")
            .map(|s| s.to_uppercase())
            .filter(|s| (2..=6).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric()))
            .ok_or_else(|| WalkError::Layout(format!("implausible mastery track {pass_id:?}")))?;

        let levels_obj = rt
            .object_field(view, "_levels")?
            .ok_or(WalkError::NotVisible)?;
        let rewards_obj = rt
            .object_field(view, "_levelRewardData")?
            .ok_or(WalkError::NotVisible)?;
        let levels = rt.list_objects(levels_obj, 300)?;
        let reward_arrays = rt.list_objects(rewards_obj, 300)?;
        if levels.is_empty() || levels.len() != reward_arrays.len() {
            return Err(WalkError::Layout(format!(
                "mastery level/reward count mismatch levels={} rewards={}",
                levels.len(),
                reward_arrays.len()
            )));
        }
        if levels.len() < 30 {
            return Err(WalkError::Layout(format!(
                "mastery reward track has only {} levels",
                levels.len()
            )));
        }

        let mut out = Vec::with_capacity(levels.len());
        let mut total_rewards = 0usize;
        for (i, (level_obj, reward_array)) in levels.iter().zip(reward_arrays.iter()).enumerate() {
            let raw_level = rt.instance_i32(*level_obj, "RawLevel")?;
            if raw_level < 1 || raw_level as usize != i + 1 {
                return Err(WalkError::Layout(format!(
                    "mastery level at index {i} has raw level {raw_level}"
                )));
            }
            let level_id = rt.object_string(*level_obj, "LevelId")?.unwrap_or_default();
            if !level_id.is_empty() && level_id != format!("LevelTrack_Level_{raw_level}") {
                return Err(WalkError::Layout(format!(
                    "mastery level {raw_level} has unexpected id {level_id:?}"
                )));
            }
            let slots = rt.array_objects_optional(*reward_array, 8)?;
            let mut free = Vec::new();
            let mut premium = Vec::new();
            for (slot_idx, slot) in slots.into_iter().enumerate().take(2) {
                let Some(reward_obj) = slot else { continue };
                let Some(item) = read_mastery_reward(rt, reward_obj, &set_code)? else {
                    continue;
                };
                if slot_idx == 0 {
                    free.push(item);
                } else {
                    premium.push(item);
                }
                total_rewards += 1;
            }
            out.push(MemoryMasteryLevel {
                level: raw_level as u32,
                free,
                premium,
            });
        }
        if total_rewards == 0 {
            return Err(WalkError::Layout(
                "mastery reward track contained no rewards".into(),
            ));
        }
        Ok(MasteryRewardsSection {
            set_code,
            pass_id,
            levels: out,
        })
    }

    /// Locate the inventory service via WrapperController (menus) or PAPA
    /// (survives into matches). Returns the service object or a descriptive error.
    fn locate_inventory_service(
        rt: &Runtime,
        wrapper: Option<Object>,
        papa: Option<Object>,
    ) -> Result<Object, WalkError> {
        let mut first_err: Option<WalkError> = None;
        for root in [wrapper, papa].into_iter().flatten() {
            match rt.object_field(root, "<InventoryManager>k__BackingField") {
                Ok(Some(manager)) => match rt.object_field(manager, "InventoryServiceWrapper") {
                    Ok(Some(service)) => return Ok(service),
                    Ok(None) => {}
                    Err(e) => {
                        if first_err.is_none() {
                            first_err = Some(e);
                        }
                    }
                },
                Ok(None) => {}
                Err(e) => {
                    if first_err.is_none() {
                        first_err = Some(e);
                    }
                }
            }
        }
        if let Some(e) = first_err {
            Err(e)
        } else {
            Err(WalkError::NotLoggedIn)
        }
    }

    pub fn read_snapshot(capture_mastery: bool) -> Snapshot {
        let mtga = match proc_mem::find_mtga() {
            Some(m) => m,
            None => {
                return Snapshot::fatal(
                    None,
                    &SectionError::new("not_running", "MTG Arena is not running — open the client to sync."),
                );
            }
        };
        let process = match Process::open(mtga.pid) {
            Ok(p) => p,
            Err(e) => {
                let (kind, detail) = if e.kind() == std::io::ErrorKind::PermissionDenied {
                    (
                        "permission_denied",
                        format!("cannot open /proc/{}/mem: {e}", mtga.pid),
                    )
                } else {
                    ("read", format!("cannot open /proc/{}/mem: {e}", mtga.pid))
                };
                return Snapshot::fatal(Some(mtga.pid), &SectionError::new(kind, detail));
            }
        };
        let rt = match Runtime::attach(&process, mtga.mono_base) {
            Ok(rt) => rt,
            Err(e) => return Snapshot::fatal(Some(mtga.pid), &section_err(&e)),
        };

        let mut snapshot = Snapshot {
            pid: Some(mtga.pid),
            fatal: None,
            collection: Section::err("uninitialized", "not read"),
            inventory: Section::err("uninitialized", "not read"),
            rank: Section::err("uninitialized", "not read"),
            quests: Section::err("uninitialized", "not read"),
            reward_tracks: Section::err("uninitialized", "not read"),
            mastery_rewards: Section::err("uninitialized", "not read"),
        };

        let mut root_err: Option<SectionError> = None;
        let wrapper_class = match rt.find_class("Core", "", "WrapperController") {
            Ok(c) => Some(c),
            Err(e) => {
                root_err = Some(section_err(&e));
                None
            }
        };
        let wrapper = match wrapper_class {
            Some(c) => match rt.static_object(c, "<Instance>k__BackingField") {
                Ok(obj) => obj,
                Err(e) => {
                    if root_err.is_none() {
                        root_err = Some(section_err(&e));
                    }
                    None
                }
            },
            None => None,
        };
        let wrapper_scene_ever_loaded = wrapper_class
            .map(|c| rt.static_bool(c, "wrapperSceneEverLoaded").unwrap_or(false))
            .unwrap_or(false);
        let no_wrapper = || {
            root_err.clone().unwrap_or_else(|| {
                if wrapper_scene_ever_loaded {
                    SectionError::new(
                        "in_match",
                        "Arena keeps this profile data in the menus; it refreshes once you return to the menus",
                    )
                } else {
                    SectionError::new("not_logged_in", "Arena has not loaded this profile data yet (log in first)")
                }
            })
        };

        let papa = rt
            .find_class("Core", "", "PAPA")
            .ok()
            .and_then(|c| rt.static_object(c, "_instance").ok().flatten());

        match locate_inventory_service(&rt, wrapper, papa) {
            Ok(service) => {
                snapshot.collection = from_walk(read_collection(&rt, service));
                snapshot.inventory = from_walk(read_inventory(&rt, service));
            }
            Err(e) => {
                let se = root_err.clone().unwrap_or_else(|| {
                    if matches!(e, WalkError::NotLoggedIn) && wrapper_scene_ever_loaded {
                        SectionError::new(
                            "in_match",
                            "Arena keeps this profile data in the menus; it refreshes once you return to the menus",
                        )
                    } else {
                        section_err(&e)
                    }
                });
                snapshot.collection = Section::err(&se.error, &se.detail);
                snapshot.inventory = Section::err(&se.error, &se.detail);
            }
        }

        match wrapper {
            Some(w) => {
                snapshot.rank = from_walk(read_rank(&rt, w));
                snapshot.quests = from_walk(read_quests(&rt, w));
                snapshot.reward_tracks = from_walk(read_reward_tracks(&rt, w));
                snapshot.mastery_rewards = if capture_mastery {
                    from_walk(read_mastery_rewards(&rt))
                } else {
                    Section::err(
                        "not_visible",
                        "Open the Mastery Pass screen in Arena to capture its reward schedule",
                    )
                };
            }
            None => {
                let se = no_wrapper();
                snapshot.rank = Section::err(&se.error, &se.detail);
                snapshot.quests = Section::err(&se.error, &se.detail);
                snapshot.reward_tracks = Section::err(&se.error, &se.detail);
                snapshot.mastery_rewards = Section::err(
                    "not_visible",
                    "Open the Mastery Pass screen in Arena to capture its reward schedule",
                );
            }
        }

        snapshot
    }

    pub fn read_status() -> MemStatus {
        let scope = proc_mem::ptrace_scope();
        let cap = proc_mem::has_cap_sys_ptrace();
        let mtga = proc_mem::find_mtga();
        let attach = match &mtga {
            Some(m) => match Process::open(m.pid) {
                Ok(_) => Attach::Ok.as_str(),
                Err(_) => match Attach::predict(scope, cap) {
                    Attach::Impossible => Attach::Impossible.as_str(),
                    _ => Attach::Denied.as_str(),
                },
            },
            None => Attach::predict(scope, cap).as_str(),
        };
        MemStatus {
            os: "linux".to_string(),
            ptrace_scope: scope,
            cap_sys_ptrace: cap,
            mtga_pid: mtga.map(|m| m.pid),
            attach: attach.to_string(),
        }
    }

    #[allow(dead_code)]
    static DRAFT_CONTROLLER_CACHE: Mutex<Option<(u32, u64)>> = Mutex::new(None);

    #[allow(dead_code)]
    fn read_draft_id_field(
        rt: &Runtime,
        pod: Object,
        field_name: &str,
        diag: &mut BTreeMap<String, String>,
    ) -> Option<String> {
        // Try as a MonoString reference first (common for Guid-as-string DTOs).
        if let Ok(Some(obj)) = rt.object_field(pod, field_name) {
            if let Ok(cname) = rt.object_class_name(obj) {
                diag.insert(field_name.to_string(), cname.clone());
                if cname == "System.String" {
                    if let Ok(s) = rt.mono_string(obj) {
                        if !s.is_empty() {
                            return Some(s);
                        }
                    }
                }
            }
        }
        // Fallback: 16-byte System.Guid value-type field stored inline.
        if let Ok(raw) = rt.instance_bytes::<16>(pod, field_name) {
            if raw.iter().any(|&b| b != 0) {
                diag.entry(field_name.to_string())
                    .or_insert_with(|| "System.Guid (inline 16B)".to_string());
                return Some(format_dotnet_guid(raw));
            }
        }
        None
    }

    /// Inspect and read a Mono collection of card grpIds (`List<uint>`,
    /// `List<int>`, `uint[]`, `int[]`, `List<string>`, or `string[]`).
    /// Strictly bounded to 200 items and positive grpIds.
    #[allow(dead_code)]
    fn read_card_id_collection(
        rt: &Runtime,
        parent: Object,
        field_name: &str,
        diag: &mut BTreeMap<String, String>,
    ) -> Vec<u32> {
        const MAX_DRAFT_CARDS: usize = 200;
        let obj = match rt.object_field(parent, field_name) {
            Ok(Some(o)) => o,
            Ok(None) => {
                diag.insert(field_name.to_string(), "null".to_string());
                return Vec::new();
            }
            Err(e) => {
                diag.insert(field_name.to_string(), format!("err: {e}"));
                return Vec::new();
            }
        };
        let cname = match rt.object_class_name(obj) {
            Ok(c) => c,
            Err(e) => {
                diag.insert(field_name.to_string(), format!("class err: {e}"));
                return Vec::new();
            }
        };
        diag.insert(field_name.to_string(), cname.clone());

        let parsed: Result<Vec<u32>, WalkError> = if cname.contains("UInt32[]") || cname.contains("Int32[]") {
            rt.array_u32(obj, MAX_DRAFT_CARDS)
        } else if cname.contains("String[]") {
            rt.array_strings(obj, MAX_DRAFT_CARDS).map(|v| {
                v.into_iter()
                    .filter_map(|s| s.trim().parse::<u32>().ok())
                    .collect()
            })
        } else if cname.contains("List`1") {
            // Distinguish List<string> vs List<uint>/List<int> by checking _items array class.
            match rt.object_field(obj, "_items") {
                Ok(Some(items)) => match rt.object_class_name(items) {
                    Ok(ic) => {
                        diag.insert(format!("{field_name}._items"), ic.clone());
                        if ic.contains("String[]") {
                            rt.list_strings(obj, MAX_DRAFT_CARDS).map(|v| {
                                v.into_iter()
                                    .filter_map(|s| s.trim().parse::<u32>().ok())
                                    .collect()
                            })
                        } else if ic.contains("UInt32[]") || ic.contains("Int32[]") {
                            rt.list_u32(obj, MAX_DRAFT_CARDS)
                        } else {
                            Err(WalkError::Layout(format!("unsupported list backing array {ic}")))
                        }
                    }
                    Err(e) => Err(e),
                },
                Ok(None) => Ok(Vec::new()),
                Err(e) => Err(e),
            }
        } else {
            Err(WalkError::Layout(format!("unhandled collection class {cname}")))
        };

        match parsed {
            Ok(ids) => ids
                .into_iter()
                .filter(|&id| id > 0 && id < 10_000_000)
                .collect(),
            Err(e) => {
                diag.insert(format!("{field_name}.read_err"), e.to_string());
                Vec::new()
            }
        }
    }

    #[allow(dead_code)]
    fn read_i32_diag(
        rt: &Runtime,
        obj: Object,
        field_name: &str,
        diag: &mut BTreeMap<String, String>,
    ) -> Option<i32> {
        match rt.instance_i32(obj, field_name) {
            Ok(v) => Some(v),
            Err(e) => {
                diag.insert(format!("{field_name}.err"), e.to_string());
                None
            }
        }
    }

    #[allow(dead_code)]
    fn inspect_draft_controller(rt: &Runtime, controller: Object) -> Option<DraftProbeSnapshot> {
        if !is_live_unity_object(rt, controller) {
            return None;
        }
        let mut diag = BTreeMap::new();
        let controller_active = match rt.instance_bool(controller, "_active") {
            Ok(v) => Some(v),
            Err(e) => {
                diag.insert("_active.err".to_string(), e.to_string());
                None
            }
        };
        let deck_mgr = match rt.object_field(controller, "_draftDeckManager") {
            Ok(Some(o)) => o,
            Ok(None) => {
                diag.insert("_draftDeckManager".to_string(), "null".to_string());
                return Some(DraftProbeSnapshot {
                    pod_kind: "partial".to_string(),
                    pod_class: "none".to_string(),
                    controller_active,
                    event_name: None,
                    draft_id: None,
                    draft_state: None,
                    draft_state_name: None,
                    pack_number: None,
                    pick_number: None,
                    picks_per_step: None,
                    current_pack_grp_ids: Vec::new(),
                    picked_pool_grp_ids: Vec::new(),
                    field_diagnostics: diag,
                });
            }
            Err(e) => {
                diag.insert("_draftDeckManager".to_string(), format!("err: {e}"));
                return Some(DraftProbeSnapshot {
                    pod_kind: "partial".to_string(),
                    pod_class: "none".to_string(),
                    controller_active,
                    event_name: None,
                    draft_id: None,
                    draft_state: None,
                    draft_state_name: None,
                    pack_number: None,
                    pick_number: None,
                    picks_per_step: None,
                    current_pack_grp_ids: Vec::new(),
                    picked_pool_grp_ids: Vec::new(),
                    field_diagnostics: diag,
                });
            }
        };
        let pod = match rt.object_field(deck_mgr, "<DraftPod>k__BackingField") {
            Ok(Some(o)) => o,
            Ok(None) => {
                diag.insert("<DraftPod>k__BackingField".to_string(), "null".to_string());
                return Some(DraftProbeSnapshot {
                    pod_kind: "partial".to_string(),
                    pod_class: "none".to_string(),
                    controller_active,
                    event_name: None,
                    draft_id: None,
                    draft_state: None,
                    draft_state_name: None,
                    pack_number: None,
                    pick_number: None,
                    picks_per_step: None,
                    current_pack_grp_ids: Vec::new(),
                    picked_pool_grp_ids: Vec::new(),
                    field_diagnostics: diag,
                });
            }
            Err(e) => {
                diag.insert("<DraftPod>k__BackingField".to_string(), format!("err: {e}"));
                return Some(DraftProbeSnapshot {
                    pod_kind: "partial".to_string(),
                    pod_class: "none".to_string(),
                    controller_active,
                    event_name: None,
                    draft_id: None,
                    draft_state: None,
                    draft_state_name: None,
                    pack_number: None,
                    pick_number: None,
                    picks_per_step: None,
                    current_pack_grp_ids: Vec::new(),
                    picked_pool_grp_ids: Vec::new(),
                    field_diagnostics: diag,
                });
            }
        };
        let pod_class = match rt.object_class_name(pod) {
            Ok(c) => c,
            Err(e) => {
                diag.insert("pod_class.err".to_string(), e.to_string());
                return Some(DraftProbeSnapshot {
                    pod_kind: "partial".to_string(),
                    pod_class: "error".to_string(),
                    controller_active,
                    event_name: None,
                    draft_id: None,
                    draft_state: None,
                    draft_state_name: None,
                    pack_number: None,
                    pick_number: None,
                    picks_per_step: None,
                    current_pack_grp_ids: Vec::new(),
                    picked_pool_grp_ids: Vec::new(),
                    field_diagnostics: diag,
                });
            }
        };

        let event_name = match rt.object_string(pod, "<InternalEventName>k__BackingField") {
            Ok(Some(s)) if !s.is_empty() => Some(s),
            Ok(_) => None,
            Err(e) => {
                diag.insert("<InternalEventName>k__BackingField.err".to_string(), e.to_string());
                None
            }
        };
        let draft_id = read_draft_id_field(rt, pod, "<DraftId>k__BackingField", &mut diag);
        let draft_state = read_i32_diag(rt, pod, "<DraftState>k__BackingField", &mut diag);
        let draft_state_name = draft_state.map(|v| draft_state_label(v).to_string());

        if pod_class.ends_with("BotDraftPod") {
            let pack_number = read_i32_diag(rt, pod, "_currentPack", &mut diag);
            let pick_number = read_i32_diag(rt, pod, "_currentPick", &mut diag);
            let picks_per_step = read_i32_diag(rt, pod, "_numCardsToPick", &mut diag);
            let current_pack_grp_ids =
                read_card_id_collection(rt, pod, "_currentPackCards", &mut diag);
            let picked_pool_grp_ids =
                read_card_id_collection(rt, pod, "<PickedCards>k__BackingField", &mut diag);
            return Some(DraftProbeSnapshot {
                pod_kind: "bot".to_string(),
                pod_class,
                controller_active,
                event_name,
                draft_id,
                draft_state,
                draft_state_name,
                pack_number,
                pick_number,
                picks_per_step,
                current_pack_grp_ids,
                picked_pool_grp_ids,
                field_diagnostics: diag,
            });
        }

        if pod_class.ends_with("HumanDraftPod") {
            let mut pack_number = None;
            let mut pick_number = None;
            let mut picks_per_step = None;
            let mut current_pack_grp_ids = Vec::new();
            let mut picked_pool_grp_ids = Vec::new();

            match rt.object_field(pod, "_currentPickInfo") {
                Ok(Some(pick_info)) => {
                    if let Ok(c) = rt.object_class_name(pick_info) {
                        diag.insert("_currentPickInfo".to_string(), c);
                    }
                    pack_number = read_i32_diag(rt, pick_info, "SelfPack", &mut diag);
                    pick_number = read_i32_diag(rt, pick_info, "SelfPick", &mut diag);
                    picks_per_step = read_i32_diag(rt, pick_info, "NumCardsToPick", &mut diag);
                    current_pack_grp_ids =
                        read_card_id_collection(rt, pick_info, "PackCards", &mut diag);
                }
                Ok(None) => {
                    diag.insert("_currentPickInfo".to_string(), "null".to_string());
                }
                Err(e) => {
                    diag.insert("_currentPickInfo".to_string(), format!("err: {e}"));
                }
            }

            // Strictly read ONLY own `PickedCards` from `_currentTableInfo` — never `Players`.
            match rt.object_field(pod, "_currentTableInfo") {
                Ok(Some(table_info)) => {
                    if let Ok(c) = rt.object_class_name(table_info) {
                        diag.insert("_currentTableInfo".to_string(), c);
                    }
                    picked_pool_grp_ids =
                        read_card_id_collection(rt, table_info, "PickedCards", &mut diag);
                }
                Ok(None) => {
                    diag.insert("_currentTableInfo".to_string(), "null".to_string());
                }
                Err(e) => {
                    diag.insert("_currentTableInfo".to_string(), format!("err: {e}"));
                }
            }

            return Some(DraftProbeSnapshot {
                pod_kind: "human".to_string(),
                pod_class,
                controller_active,
                event_name,
                draft_id,
                draft_state,
                draft_state_name,
                pack_number,
                pick_number,
                picks_per_step,
                current_pack_grp_ids,
                picked_pool_grp_ids,
                field_diagnostics: diag,
            });
        }

        Some(DraftProbeSnapshot {
            pod_kind: "unknown".to_string(),
            pod_class,
            controller_active,
            event_name,
            draft_id,
            draft_state,
            draft_state_name,
            pack_number: None,
            pick_number: None,
            picks_per_step: None,
            current_pack_grp_ids: Vec::new(),
            picked_pool_grp_ids: Vec::new(),
            field_diagnostics: diag,
        })
    }

    #[allow(dead_code)]
    pub fn probe_draft() -> DraftProbeReport {
        let started = std::time::Instant::now();
        let access = read_status();
        let (live_ok, access_note) = describe_live_polling_access(&access);

        let Some(mtga) = proc_mem::find_mtga() else {
            return DraftProbeReport {
                access,
                live_polling_without_admin_prompt: live_ok,
                access_note,
                status: "not_running".to_string(),
                detail: Some("MTG Arena is not running".to_string()),
                elapsed_ms: started.elapsed().as_millis() as u64,
                controllers_found: 0,
                active_draft: None,
            };
        };

        let proc = match Process::open(mtga.pid) {
            Ok(p) => p,
            Err(e) => {
                return DraftProbeReport {
                    access,
                    live_polling_without_admin_prompt: false,
                    access_note,
                    status: "permission_denied".to_string(),
                    detail: Some(format!("cannot open /proc/{}/mem: {e}", mtga.pid)),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    controllers_found: 0,
                    active_draft: None,
                };
            }
        };

        let rt = match Runtime::attach(&proc, mtga.mono_base) {
            Ok(rt) => rt,
            Err(e) => {
                return DraftProbeReport {
                    access,
                    live_polling_without_admin_prompt: live_ok,
                    access_note,
                    status: e.kind().to_string(),
                    detail: Some(e.to_string()),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    controllers_found: 0,
                    active_draft: None,
                };
            }
        };

        let classes = match rt.find_classes_by_name("Core", "DraftContentController") {
            Ok(c) => c,
            Err(e) => {
                return DraftProbeReport {
                    access,
                    live_polling_without_admin_prompt: live_ok,
                    access_note,
                    status: e.kind().to_string(),
                    detail: Some(e.to_string()),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    controllers_found: 0,
                    active_draft: None,
                };
            }
        };
        let Some(&class) = classes.first() else {
            return DraftProbeReport {
                access,
                live_polling_without_admin_prompt: live_ok,
                access_note,
                status: "not_visible".to_string(),
                detail: Some("DraftContentController class not initialized yet (enter a draft)".to_string()),
                elapsed_ms: started.elapsed().as_millis() as u64,
                controllers_found: 0,
                active_draft: None,
            };
        };

        let class_name = rt.class_name(class).unwrap_or_default();
        if let Some((pid, addr)) = DRAFT_CONTROLLER_CACHE.lock().ok().and_then(|g| *g) {
            if pid == rt.pid() {
                let obj = Object(addr);
                if rt.object_class_name(obj).ok().as_deref() == Some(class_name.as_str()) {
                    if let Some(snap) = inspect_draft_controller(&rt, obj) {
                        return DraftProbeReport {
                            access,
                            live_polling_without_admin_prompt: live_ok,
                            access_note,
                            status: "ok".to_string(),
                            detail: None,
                            elapsed_ms: started.elapsed().as_millis() as u64,
                            controllers_found: 1,
                            active_draft: Some(snap),
                        };
                    }
                }
            }
            if let Ok(mut guard) = DRAFT_CONTROLLER_CACHE.lock() {
                *guard = None;
            }
        }

        let instances = match rt.find_instances(class, 3 * 1024 * 1024 * 1024) {
            Ok(v) => v,
            Err(e) => {
                return DraftProbeReport {
                    access,
                    live_polling_without_admin_prompt: live_ok,
                    access_note,
                    status: e.kind().to_string(),
                    detail: Some(e.to_string()),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    controllers_found: 0,
                    active_draft: None,
                };
            }
        };

        let controllers_found = instances.len();
        let mut best_partial: Option<DraftProbeSnapshot> = None;
        for obj in instances {
            if let Some(snap) = inspect_draft_controller(&rt, obj) {
                if snap.pod_kind == "bot" || snap.pod_kind == "human" {
                    let has_errors = snap
                        .field_diagnostics
                        .keys()
                        .any(|k| k.ends_with(".err") || k.ends_with(".read_err"));
                    if let Ok(mut guard) = DRAFT_CONTROLLER_CACHE.lock() {
                        *guard = Some((rt.pid(), obj.0));
                    }
                    return DraftProbeReport {
                        access,
                        live_polling_without_admin_prompt: live_ok,
                        access_note,
                        status: if has_errors { "partial" } else { "ok" }.to_string(),
                        detail: if has_errors {
                            Some("Draft pod found with partial field read errors — see field_diagnostics".to_string())
                        } else {
                            None
                        },
                        elapsed_ms: started.elapsed().as_millis() as u64,
                        controllers_found,
                        active_draft: Some(snap),
                    };
                }
                if best_partial.is_none() {
                    best_partial = Some(snap);
                }
            }
        }

        if let Some(partial) = best_partial {
            return DraftProbeReport {
                access,
                live_polling_without_admin_prompt: live_ok,
                access_note,
                status: "partial".to_string(),
                detail: Some("Live DraftContentController found, but pod was missing or unknown — see field_diagnostics".to_string()),
                elapsed_ms: started.elapsed().as_millis() as u64,
                controllers_found,
                active_draft: Some(partial),
            };
        }

        DraftProbeReport {
            access,
            live_polling_without_admin_prompt: live_ok,
            access_note,
            status: "not_visible".to_string(),
            detail: Some("No active DraftContentController with a live draft pod found (enter a draft screen)".to_string()),
            elapsed_ms: started.elapsed().as_millis() as u64,
            controllers_found,
            active_draft: None,
        }
    }
}

#[cfg(target_os = "linux")]
#[allow(unused_imports)]
pub use linux_impl::{probe_draft, read_snapshot, read_status};

#[cfg(not(target_os = "linux"))]
#[allow(dead_code)]
pub fn probe_draft() -> DraftProbeReport {
    let access = read_status();
    let (live_ok, access_note) = describe_live_polling_access(&access);
    DraftProbeReport {
        access,
        live_polling_without_admin_prompt: live_ok,
        access_note,
        status: "unsupported".to_string(),
        detail: Some("draft memory probe is only implemented for Linux".to_string()),
        elapsed_ms: 0,
        controllers_found: 0,
        active_draft: None,
    }
}

#[cfg(not(target_os = "linux"))]
pub fn read_snapshot(_capture_mastery: bool) -> Snapshot {
    Snapshot::fatal(
        None,
        &SectionError::new("unsupported", "memory reading is only implemented for Linux"),
    )
}

#[cfg(not(target_os = "linux"))]
pub fn read_status() -> MemStatus {
    MemStatus {
        os: std::env::consts::OS.to_string(),
        ptrace_scope: None,
        cap_sys_ptrace: false,
        mtga_pid: None,
        attach: "unsupported".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_roundtrip_preserves_sections() {
        let mut tokens = BTreeMap::new();
        tokens.insert("DraftToken".to_string(), 3);
        let snap = Snapshot {
            pid: Some(42),
            fatal: None,
            collection: Section::Ok { data: CollectionSection { cards: vec![(100, 4), (200, 1)] } },
            inventory: Section::Ok {
                data: InventorySection {
                    gold: 1200,
                    gems: 700,
                    wc_common: 10,
                    wc_uncommon: 8,
                    wc_rare: 2,
                    wc_mythic: 1,
                    wc_track_position: 5,
                    vault_progress_raw: 188.6,
                    boosters: vec![MemoryBooster { collation_id: 100063, count: 2 }],
                    custom_tokens: tokens,
                },
            },
            rank: Section::err("in_match", "menus only"),
            quests: Section::err("in_match", "menus only"),
            reward_tracks: Section::err("in_match", "menus only"),
            mastery_rewards: Section::Ok {
                data: MasteryRewardsSection {
                    set_code: "TRK".to_string(),
                    pass_id: "BattlePass_TRK".to_string(),
                    levels: vec![MemoryMasteryLevel {
                        level: 1,
                        free: vec![MemoryMasteryReward {
                            kind: "pack".to_string(),
                            label: "TRK Booster Pack".to_string(),
                            count: Some(1),
                            description: "1 TRK Booster Pack".to_string(),
                            reference_id: Some("100064".to_string()),
                            set_code: Some("TRK".to_string()),
                        }],
                        premium: vec![MemoryMasteryReward {
                            kind: "style".to_string(),
                            label: "Card Style".to_string(),
                            count: None,
                            description: "Premium card style".to_string(),
                            reference_id: Some("DA.106599".to_string()),
                            set_code: None,
                        }],
                    }],
                },
            },
        };
        let json = serde_json::to_vec(&snap).unwrap();
        let parsed: Snapshot = serde_json::from_slice(&json).unwrap();
        assert_eq!(parsed, snap);
    }

    #[test]
    fn fatal_snapshot_marks_every_section_failed() {
        let snap = Snapshot::fatal(None, &SectionError::new("not_running", "gone"));
        assert_eq!(snap.fatal.as_ref().unwrap().error, "not_running");
        assert!(!snap.any_ok());
        assert!(snap.collection.error().is_some());
        assert!(snap.inventory.error().is_some());
        assert!(snap.rank.error().is_some());
        assert!(snap.quests.error().is_some());
        assert!(snap.reward_tracks.error().is_some());
        assert!(snap.mastery_rewards.error().is_some());
    }

    #[test]
    fn invalid_helper_json_is_rejected() {
        assert!(serde_json::from_slice::<Snapshot>(b"segfault").is_err());
        assert!(serde_json::from_slice::<Snapshot>(br#"{"ok":true}"#).is_err());
    }

    #[test]
    fn dotnet_guid_formats_mixed_endian_correctly() {
        let raw: [u8; 16] = [
            0x78, 0x56, 0x34, 0x12, // 12345678
            0xbc, 0x9a,             // 9abc
            0xf0, 0xde,             // def0
            0x11, 0x22,             // 1122
            0x33, 0x44, 0x55, 0x66, 0x77, 0x88,
        ];
        assert_eq!(
            format_dotnet_guid(raw),
            "12345678-9abc-def0-1122-334455667788"
        );
    }

    #[test]
    fn draft_probe_report_roundtrips_and_reports_polling_access() {
        let ok_status = MemStatus {
            os: "linux".to_string(),
            ptrace_scope: Some(1),
            cap_sys_ptrace: true,
            mtga_pid: Some(1234),
            attach: "ok".to_string(),
        };
        let (ok, note) = describe_live_polling_access(&ok_status);
        assert!(ok);
        assert!(note.contains("without an admin prompt"));

        let denied_status = MemStatus {
            os: "linux".to_string(),
            ptrace_scope: Some(1),
            cap_sys_ptrace: false,
            mtga_pid: Some(1234),
            attach: "denied".to_string(),
        };
        let (ok2, note2) = describe_live_polling_access(&denied_status);
        assert!(!ok2);
        assert!(note2.contains("cap_sys_ptrace+ep"));

        assert_eq!(draft_state_label(2), "Picking");
        assert_eq!(draft_state_label(99), "Unknown");

        let mut diag = BTreeMap::new();
        diag.insert("PackCards".to_string(), "System.Collections.Generic.List`1".to_string());
        let report = DraftProbeReport {
            access: ok_status,
            live_polling_without_admin_prompt: true,
            access_note: note,
            status: "ok".to_string(),
            detail: None,
            elapsed_ms: 14,
            controllers_found: 1,
            active_draft: Some(DraftProbeSnapshot {
                pod_kind: "human".to_string(),
                pod_class: "Wotc.Mtga.Wrapper.Draft.HumanDraftPod".to_string(),
                controller_active: Some(true),
                event_name: Some("PremierDraft_TRK_20261201".to_string()),
                draft_id: Some("12345678-9abc-def0-1122-334455667788".to_string()),
                draft_state: Some(2),
                draft_state_name: Some("Picking".to_string()),
                pack_number: Some(1),
                pick_number: Some(1),
                picks_per_step: Some(1),
                current_pack_grp_ids: vec![91234, 91235],
                picked_pool_grp_ids: vec![],
                field_diagnostics: diag,
            }),
        };
        let encoded = serde_json::to_vec(&report).unwrap();
        let decoded: DraftProbeReport = serde_json::from_slice(&encoded).unwrap();
        assert_eq!(decoded, report);
    }
}
