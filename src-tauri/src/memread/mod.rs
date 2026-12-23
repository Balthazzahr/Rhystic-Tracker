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

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Snapshot {
    pub pid: Option<u32>,
    pub fatal: Option<SectionError>,
    pub collection: Section<CollectionSection>,
    pub inventory: Section<InventorySection>,
    pub rank: Section<RankSection>,
    pub quests: Section<QuestsSection>,
    pub reward_tracks: Section<RewardTracksSection>,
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
        }
    }

    pub fn any_ok(&self) -> bool {
        self.collection.is_ok()
            || self.inventory.is_ok()
            || self.rank.is_ok()
            || self.quests.is_ok()
            || self.reward_tracks.is_ok()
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

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::*;
    use mono::{Object, Runtime, WalkError};
    use proc_mem::{Attach, Process};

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

    pub fn read_snapshot() -> Snapshot {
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
            }
            None => {
                let se = no_wrapper();
                snapshot.rank = Section::err(&se.error, &se.detail);
                snapshot.quests = Section::err(&se.error, &se.detail);
                snapshot.reward_tracks = Section::err(&se.error, &se.detail);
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
}

#[cfg(target_os = "linux")]
pub use linux_impl::{read_snapshot, read_status};

#[cfg(not(target_os = "linux"))]
pub fn read_snapshot() -> Snapshot {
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
    }

    #[test]
    fn invalid_helper_json_is_rejected() {
        assert!(serde_json::from_slice::<Snapshot>(b"segfault").is_err());
        assert!(serde_json::from_slice::<Snapshot>(br#"{"ok":true}"#).is_err());
    }
}
