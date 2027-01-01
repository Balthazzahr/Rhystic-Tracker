//! Reconstructs booster-pack openings from live memory inventory updates and
//! pre/post collection/economy snapshot diffs. This is the Linux fallback for
//! clients that do not emit a `CrackBoostersV3` log line.

use crate::db::{DatabaseManager, EconomySnapshotRecord};
use crate::memread::{Section, Snapshot};
use crate::parser::{BoosterCardDetail, BoosterOpeningRecord, CosmeticRewardRecord};
use sqlx::Row;
use std::collections::{BTreeMap, HashMap, HashSet};

pub async fn capture_memory_booster_openings(
    db: &DatabaseManager,
    snapshot: &Snapshot,
    before: &EconomySnapshotRecord,
    after: &EconomySnapshotRecord,
    before_collection: &HashMap<i64, i64>,
    after_collection: &HashMap<i64, i64>,
    sync_at: &str,
) -> usize {
    let before_packs: u32 = before.boosters.iter().map(|b| b.count).sum();
    let after_packs: u32 = after.boosters.iter().map(|b| b.count).sum();
    if after_packs >= before_packs {
        return 0;
    }
    let pack_count = before_packs - after_packs;
    let Section::Ok { data } = &snapshot.inventory_updates else {
        return 0;
    };
    let Ok(updates) = crate::memory_sync::map_inventory_updates(data) else {
        return 0;
    };

    // The memory activity feed retains earlier entries and appends new ones in
    // order. Pick the newest Booster Open updates needed to cover the observed
    // pack-count drop. Identical openings can share the same content-hash key
    // across sessions, so never filter against historical stored keys here.
    let mut selected: Vec<&crate::db::InventoryUpdateRecord> = Vec::new();
    let mut selected_packs: u32 = 0;
    for u in updates.iter().rev() {
        if u.source != 23 {
            continue;
        }
        let negative: u32 = u
            .booster_changes
            .iter()
            .filter(|b| b.count < 0)
            .map(|b| (-b.count) as u32)
            .sum();
        if negative == 0 {
            continue;
        }
        selected.push(u);
        selected_packs = selected_packs.saturating_add(negative);
        if selected_packs >= pack_count {
            break;
        }
    }
    selected.reverse();
    if selected.is_empty() {
        return 0;
    }

    let mut keys = Vec::new();
    let mut changes: BTreeMap<u32, u32> = BTreeMap::new();
    let mut wc_c = 0i32;
    let mut wc_u = 0i32;
    let mut wc_r = 0i32;
    let mut wc_m = 0i32;
    for u in &selected {
        for b in &u.booster_changes {
            if b.count < 0 {
                *changes.entry(b.collation_id as u32).or_insert(0) += (-b.count) as u32;
            }
        }
        keys.push(u.update_key.clone());
        wc_c += u.wc_common_delta.max(0);
        wc_u += u.wc_uncommon_delta.max(0);
        wc_r += u.wc_rare_delta.max(0);
        wc_m += u.wc_mythic_delta.max(0);
    }
    if changes.is_empty() || keys.is_empty() {
        return 0;
    }
    let collation_map = db.booster_collation_map().await;
    let collation_id = changes.keys().next().copied();
    let set_code = collation_id
        .and_then(|cid| collation_map.get(&cid).cloned())
        .or_else(|| {
            collation_id.and_then(|cid| {
                before
                    .boosters
                    .iter()
                    .find(|b| b.collation_id == cid)
                    .map(|b| b.set_code.clone())
            })
        });
    let mut cards_added = Vec::new();
    let mut cards_detail = Vec::new();
    let mut grp_ids: Vec<i64> = after_collection.keys().copied().collect();
    grp_ids.sort_unstable();
    for gid in grp_ids {
        let old = before_collection.get(&gid).copied().unwrap_or(0);
        let new = after_collection.get(&gid).copied().unwrap_or(0);
        if new > old && gid > 0 && gid <= 10_000_000 {
            for copy_idx in 0..(new - old) {
                cards_added.push(gid as u32);
                cards_detail.push(BoosterCardDetail {
                    grp_id: gid as u32,
                    added_to_inventory: true,
                    is_first: old == 0 && copy_idx == 0,
                    ..Default::default()
                });
            }
        }
    }
    let mut wildcards = HashMap::new();
    for (name, delta) in [
        ("common", wc_c),
        ("uncommon", wc_u),
        ("rare", wc_r),
        ("mythic", wc_m),
    ] {
        if delta > 0 {
            wildcards.insert(name.to_string(), delta as u32);
        }
    }
    let before_pos = before.wc_track_pos as i32;
    let steps = pack_count.min(100) as i32;
    let mut wheel_rewards = Vec::new();
    for step in 1..=steps {
        let pos = before_pos + step;
        if (pos + 4) % 6 == 0 {
            wheel_rewards.push(serde_json::json!({
                "wheel": "uncommon",
                "reward": "uncommon_wildcard",
                "count": 1,
                "position_before": before_pos,
                "position_after": pos,
                "completed": true,
            }));
        }
        if (pos + 1) % 6 == 0 {
            // Arena's Rare/Mythic wildcard wheel cycles 4× Rare then 1× Mythic
            // every 30 packs (`(pos + 1) % 30 == 0` is Mythic).
            let reward = if wc_r > 0 && wc_m > 0 {
                if (pos + 1) % 30 == 0 {
                    "mythic_wildcard"
                } else {
                    "rare_wildcard"
                }
            } else if wc_r > 0 {
                "rare_wildcard"
            } else if wc_m > 0 {
                "mythic_wildcard"
            } else {
                "rare_or_mythic_wildcard"
            };
            wheel_rewards.push(serde_json::json!({
                "wheel": "rare_mythic",
                "reward": reward,
                "count": 1,
                "position_before": before_pos,
                "position_after": pos,
                "completed": true,
            }));
        }
    }
    let vault_delta = {
        let diff = after.vault_progress_tenths as i64 - before.vault_progress_tenths as i64;
        if diff > 0 { Some(diff as f64 / 10.0) } else { None }
    };
    let gems_awarded = if after.gems > before.gems {
        after.gems - before.gems
    } else {
        0
    };
    let pack_kind = if set_code.as_deref() == Some("GOLDEN")
        || collation_id.map(|c| c >= 900_000).unwrap_or(false)
    {
        "golden"
    } else {
        "booster"
    };
    // Every Arena booster contains 8 cards; memory diffs only expose new
    // additions, so always account for the full pack.
    let cards_opened_count = pack_count.saturating_mul(8).max(cards_detail.len() as u32);
    let record = BoosterOpeningRecord {
        pack_id: None,
        cards_added,
        wildcards,
        vault_progress_delta: vault_delta,
        set_code,
        pack_kind: Some(pack_kind.to_string()),
        pack_count,
        cards_detail,
        gold_awarded: 0,
        gems_awarded,
        collation_id,
        cards_opened_count,
        wheel_rewards,
        cosmetic_rewards: Vec::new(),
    };
    let batch_key = format!("mem:{}:{}", sync_at, keys.join(","));
    match db
        .record_memory_booster_opening(&record, &batch_key, "memory")
        .await
    {
        Ok(Some(_)) => 1,
        Ok(None) => 0,
        Err(e) => {
            eprintln!("[MEMORY_SYNC] Failed to record memory booster opening: {e}");
            0
        }
    }
}

/// Sources that represent non-reward collection changes (crafting, booster opens,
/// draft/sealed card pools, basic land grants, starter decks, cleanup).
const NON_REWARD_SOURCES: &[i32] = &[19, 22, 23, 24, 33, 37];

/// Store/purchase sources that should never be classified as in-game rewards.
const PURCHASE_SOURCES: &[i32] = &[11, 12, 13, 21, 30];

fn classify_vanity_kind(raw: &str) -> &'static str {
    let lower = raw.to_lowercase();
    if lower.starts_with("cardback_") || lower.starts_with("cardback") {
        "sleeve"
    } else if lower.starts_with("avatar_") {
        "avatar"
    } else if lower.starts_with("title_") || lower.contains("/titles/") || lower.contains("title/") {
        "title"
    } else if lower.starts_with("phrase_")
        || lower.starts_with("sticker_")
        || lower.starts_with("achievements_")
        || lower.contains("emote")
        || lower.contains("sticker")
    {
        "emote"
    } else {
        "pet"
    }
}

/// Collect cosmetics newly added between the previous `cosmetic_inventory`
/// snapshot and the current memory snapshot (plus any fresh reward update
/// deltas), so non-card rewards like card styles/pets render as rewards.
async fn collect_new_cosmetic_rewards(
    db: &DatabaseManager,
    snapshot: &Snapshot,
    fresh_updates: &[crate::db::InventoryUpdateRecord],
    skip_for_purchase: bool,
) -> Vec<CosmeticRewardRecord> {
    let existing_rows = sqlx::query("SELECT kind, item_id FROM cosmetic_inventory")
        .fetch_all(db.pool())
        .await
        .unwrap_or_default();
    if existing_rows.is_empty() || skip_for_purchase {
        return Vec::new();
    }
    let mut existing: HashSet<(String, String)> = existing_rows
        .iter()
        .map(|r| {
            let kind: String = r.get("kind");
            let item_id: String = r.get("item_id");
            (kind, item_id)
        })
        .collect();
    // Also treat cosmetics already captured in reward history as seen, so a
    // delayed full cosmetics snapshot cannot log the same reward twice.
    if let Ok(rows) = sqlx::query(
        "SELECT cosmetic_rewards_json FROM player_booster_openings \
         WHERE pack_kind = 'reward' AND cosmetic_rewards_json IS NOT NULL AND cosmetic_rewards_json != '[]'",
    )
    .fetch_all(db.pool())
    .await
    {
        for r in rows {
            let raw: String = r.try_get("cosmetic_rewards_json").unwrap_or_default();
            if let Ok(list) = serde_json::from_str::<Vec<CosmeticRewardRecord>>(&raw) {
                for c in list {
                    existing.insert((c.kind, c.item_id));
                }
            }
        }
    }

    let snapshot_items: Vec<crate::parser::CosmeticEntryRecord> =
        if let Section::Ok { data } = &snapshot.cosmetics {
            crate::memory_sync::map_cosmetics(data)
                .map(|(items, _)| items)
                .unwrap_or_default()
        } else {
            Vec::new()
        };

    let mut out: Vec<CosmeticRewardRecord> = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();
    let mut push_unique = |rec: CosmeticRewardRecord| {
        let key = (rec.kind.clone(), rec.item_id.clone());
        if existing.contains(&key) || !seen.insert(key) {
            return;
        }
        out.push(rec);
    };

    for it in &snapshot_items {
        push_unique(CosmeticRewardRecord {
            kind: it.kind.clone(),
            item_id: it.item_id.clone(),
            name: it.name.clone(),
            art_id: it.art_id,
            variant: it.variant.clone(),
        });
    }

    // Fresh reward update deltas can reveal cosmetics even when the full
    // cosmetics section was unavailable for this snapshot.
    for u in fresh_updates {
        for skin in &u.art_skins_added {
            let ccv = skin.ccv.trim();
            let matched = snapshot_items.iter().find(|it| {
                it.kind == "style"
                    && it.art_id == Some(skin.art_id)
                    && (ccv.is_empty() || it.variant.as_deref() == Some(ccv))
            });
            let rec = if let Some(it) = matched {
                CosmeticRewardRecord {
                    kind: "style".to_string(),
                    item_id: it.item_id.clone(),
                    name: it.name.clone(),
                    art_id: it.art_id.or(Some(skin.art_id)),
                    variant: it.variant.clone(),
                }
            } else {
                let item_id = if ccv.is_empty() {
                    skin.art_id.to_string()
                } else {
                    format!("{}.{}", skin.art_id, ccv)
                };
                CosmeticRewardRecord {
                    kind: "style".to_string(),
                    item_id,
                    name: None,
                    art_id: Some(skin.art_id),
                    variant: (!ccv.is_empty()).then(|| ccv.to_string()),
                }
            };
            push_unique(rec);
        }
        for raw in &u.vanity_items_added {
            let raw_trim = raw.trim();
            if raw_trim.is_empty() {
                continue;
            }
            let matched = snapshot_items.iter().find(|it| {
                it.kind != "style"
                    && (it.item_id == raw_trim
                        || (it.kind == "pet"
                            && it.item_id.starts_with(&format!("{}.", raw_trim))))
            });
            let rec = if let Some(it) = matched {
                CosmeticRewardRecord {
                    kind: it.kind.clone(),
                    item_id: it.item_id.clone(),
                    name: it.name.clone(),
                    art_id: None,
                    variant: it.variant.clone(),
                }
            } else {
                CosmeticRewardRecord {
                    kind: classify_vanity_kind(raw_trim).to_string(),
                    item_id: raw_trim.to_string(),
                    name: None,
                    art_id: None,
                    variant: None,
                }
            };
            push_unique(rec);
        }
    }

    out.sort_by(|a, b| a.kind.cmp(&b.kind).then(a.item_id.cmp(&b.item_id)));
    out
}

/// Reconstructs In-Game Reward (IGR) card & wildcard grants (Mastery Pass,
/// Daily/Weekly Wins, Events, Ranked Season, Mail, Vault) when no booster pack
/// was opened in the sync.
pub async fn capture_memory_in_game_rewards(
    db: &DatabaseManager,
    snapshot: &Snapshot,
    before: &EconomySnapshotRecord,
    after: &EconomySnapshotRecord,
    before_collection: &HashMap<i64, i64>,
    after_collection: &HashMap<i64, i64>,
    sync_at: &str,
) -> usize {
    let before_packs: u32 = before.boosters.iter().map(|b| b.count).sum();
    let after_packs: u32 = after.boosters.iter().map(|b| b.count).sum();
    if after_packs < before_packs {
        return 0;
    }
    // Never misclassify wildcard crafting as an in-game reward.
    if after.wc_common < before.wc_common
        || after.wc_uncommon < before.wc_uncommon
        || after.wc_rare < before.wc_rare
        || after.wc_mythic < before.wc_mythic
    {
        return 0;
    }

    let mut cards_added = Vec::new();
    let mut cards_detail = Vec::new();
    let mut grp_ids: Vec<i64> = after_collection.keys().copied().collect();
    grp_ids.sort_unstable();
    for gid in grp_ids {
        let old = before_collection.get(&gid).copied().unwrap_or(0);
        let new = after_collection.get(&gid).copied().unwrap_or(0);
        if new > old && gid > 0 && gid <= 10_000_000 {
            for copy_idx in 0..(new - old) {
                cards_added.push(gid as u32);
                cards_detail.push(BoosterCardDetail {
                    grp_id: gid as u32,
                    added_to_inventory: true,
                    is_first: old == 0 && copy_idx == 0,
                    ..Default::default()
                });
            }
        }
    }

    let wc_c = after.wc_common.saturating_sub(before.wc_common);
    let wc_u = after.wc_uncommon.saturating_sub(before.wc_uncommon);
    let wc_r = after.wc_rare.saturating_sub(before.wc_rare);
    let wc_m = after.wc_mythic.saturating_sub(before.wc_mythic);
    let total_wc = wc_c + wc_u + wc_r + wc_m;

    let vault_delta = {
        let diff = after.vault_progress_tenths as i64 - before.vault_progress_tenths as i64;
        if diff > 0 { Some(diff as f64 / 10.0) } else { None }
    };
    let gems_awarded = after.gems.saturating_sub(before.gems);

    // Inspect recent inventory updates for source attribution & non-reward
    // filtering. Memory's `_updates` feed can keep returning stale historical
    // entries from earlier sessions, so only updates that have not already been
    // persisted in `inventory_updates` are treated as fresh attribution.
    let mut reward_label: Option<String> = None;
    let mut fresh_updates: Vec<crate::db::InventoryUpdateRecord> = Vec::new();
    let mut cosmetic_purchase = false;
    if let Section::Ok { data } = &snapshot.inventory_updates {
        if let Ok(updates) = crate::memory_sync::map_inventory_updates(data) {
            for u in &updates {
                if NON_REWARD_SOURCES.contains(&u.source) {
                    // If a craft or draft pool update is present in this sync,
                    // avoid falsely logging it as an in-game reward.
                    if u.source == 22 || u.source == 37 {
                        return 0;
                    }
                    continue;
                }
                let seen: Option<String> = sqlx::query_scalar(
                    "SELECT update_key FROM inventory_updates WHERE update_key = ? LIMIT 1",
                )
                .bind(&u.update_key)
                .fetch_optional(db.pool())
                .await
                .ok()
                .flatten();
                if seen.is_some() {
                    continue;
                }
                if PURCHASE_SOURCES.contains(&u.source) {
                    cosmetic_purchase = true;
                    continue;
                }
                if reward_label.is_none() && u.source != 0 {
                    reward_label = Some(u.source_label.clone());
                }
                fresh_updates.push(u.clone());
            }
        }
    }

    // In-game rewards can be non-card cosmetics (e.g. the final Midweek Magic
    // reward card style/pet). Include newly observed cosmetics, but never
    // classify store purchases as rewards.
    let currency_spent = after.gems < before.gems || after.gold < before.gold;
    let cosmetic_rewards = collect_new_cosmetic_rewards(
        db,
        snapshot,
        &fresh_updates,
        currency_spent || cosmetic_purchase,
    )
    .await;

    if cards_detail.is_empty() && total_wc == 0 && cosmetic_rewards.is_empty() {
        return 0;
    }

    let mut wildcards = HashMap::new();
    for (name, delta) in [
        ("common", wc_c),
        ("uncommon", wc_u),
        ("rare", wc_r),
        ("mythic", wc_m),
    ] {
        if delta > 0 {
            wildcards.insert(name.to_string(), delta);
        }
    }

    let source_label = reward_label.unwrap_or_else(|| "In-Game Reward".to_string());
    // Always include the fresh sync timestamp plus the captured delta so a
    // stale/repeated inventory update can never collide with an earlier reward
    // and silently drop a new one.
    let cosmetics_fp = cosmetic_rewards
        .iter()
        .map(|c| format!("{}:{}", c.kind, c.item_id))
        .collect::<Vec<_>>()
        .join("|");
    let batch_key = format!(
        "igr:{}:{}:{},{},{},{}:{}",
        sync_at,
        cards_added
            .iter()
            .map(|g| g.to_string())
            .collect::<Vec<_>>()
            .join("-"),
        wc_c,
        wc_u,
        wc_r,
        wc_m,
        cosmetics_fp
    );

    let record = BoosterOpeningRecord {
        pack_id: Some(source_label),
        cards_added,
        wildcards,
        vault_progress_delta: vault_delta,
        set_code: None,
        pack_kind: Some("reward".to_string()),
        pack_count: 0,
        cards_opened_count: cards_detail.len() as u32 + total_wc,
        cards_detail,
        gold_awarded: 0,
        gems_awarded,
        collation_id: None,
        wheel_rewards: Vec::new(),
        cosmetic_rewards,
    };

    match db
        .record_memory_booster_opening(&record, &batch_key, "memory")
        .await
    {
        Ok(Some(_)) => 1,
        Ok(None) => 0,
        Err(e) => {
            eprintln!("[MEMORY_SYNC] Failed to record memory in-game reward: {e}");
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{BoosterPackDto, DatabaseManager, EconomySnapshotRecord};
    use crate::memread::{
        CosmeticsSection, InventoryUpdatesSection, MemoryBoosterChange, MemoryCardStyle,
        MemoryCosmeticItem, MemoryInventoryUpdate,
    };
    use std::collections::BTreeMap;

    fn err<T>() -> Section<T> {
        Section::Err { error: "in_match".to_string(), detail: "test".to_string() }
    }
    fn eco(packs: u32, trk_count: u32, wc_u: u32, pos: u32, vault: u32) -> EconomySnapshotRecord {
        EconomySnapshotRecord {
            id: 1, timestamp: "2026-12-28T01:24:42Z".to_string(),
            gold: 0, gems: 1360, vault_progress_tenths: vault, vault_progress_pct: vault as f64 / 10.0,
            wc_track_pos: pos, wc_common: 157, wc_uncommon: wc_u, wc_rare: 8, wc_mythic: 3,
            draft_tokens: 9, jump_in_tokens: 2, golden_pack_progress: 3,
            boosters: vec![
                BoosterPackDto { collation_id: 100063, set_code: "FRA".to_string(), count: packs - trk_count, set_name: None },
                BoosterPackDto { collation_id: 100064, set_code: "TRK".to_string(), count: trk_count, set_name: None },
            ],
        }
    }

    #[tokio::test]
    async fn captures_memory_booster_open_with_wheel_reward() {
        let db = DatabaseManager::init().await.unwrap();
        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: Section::Ok { data: InventoryUpdatesSection { updates: vec![MemoryInventoryUpdate {
                source: 23, xp_gained: 0, wc_uncommon_delta: 1,
                booster_changes: vec![MemoryBoosterChange { collation_id: 100064, count: -1 }],
                ..Default::default()
            }] } },
        };
        let before = eco(2, 1, 154, 1, 2205);
        let after = eco(1, 0, 155, 2, 2207);
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll: HashMap<i64, i64> = BTreeMap::from([(100, 2), (101, 1)]).into_iter().collect();
        let count = capture_memory_booster_openings(&db, &snapshot, &before, &after, &before_coll, &after_coll, "2026-12-28T01:24:42Z").await;
        assert_eq!(count, 1);
        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].set_code.as_deref(), Some("TRK"));
        assert_eq!(rows[0].cards.len(), 2);
        assert_eq!(rows[0].cards_opened_count, 8);
        assert!(!rows[0].cards_detail[0].is_first);
        assert!(rows[0].cards_detail[1].is_first);
        assert_eq!(rows[0].capture_source, "memory");
        assert_eq!(rows[0].wheel_rewards.len(), 1);
        assert_eq!(rows[0].wheel_rewards[0]["reward"], "uncommon_wildcard");
        assert_eq!(rows[0].vault_delta, Some(0.2));
        // Second pass with same update is idempotent.
        let again = capture_memory_booster_openings(&db, &snapshot, &before, &after, &before_coll, &after_coll, "2026-12-28T01:24:42Z").await;
        assert_eq!(again, 0);
    }

    #[tokio::test]
    async fn counts_only_fresh_update_when_feed_still_contains_recorded_opening() {
        let db = DatabaseManager::init().await.unwrap();
        let feed = |count: usize| InventoryUpdatesSection {
            updates: (0..count)
                .map(|_| MemoryInventoryUpdate {
                    source: 23,
                    booster_changes: vec![MemoryBoosterChange { collation_id: 100064, count: -1 }],
                    ..Default::default()
                })
                .collect(),
        };
        let snapshot = |updates| Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: Section::Ok { data: updates },
        };
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll_1: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (101, 1)]).into_iter().collect();
        let after_coll_2: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (101, 1), (102, 1)]).into_iter().collect();

        let first = capture_memory_booster_openings(
            &db,
            &snapshot(feed(1)),
            &eco(2, 2, 156, 5, 2213),
            &eco(1, 1, 156, 6, 2213),
            &before_coll,
            &after_coll_1,
            "2026-12-28T01:24:42Z",
        )
        .await;
        assert_eq!(first, 1);

        // Second opening: the memory feed retains the already-recorded update
        // and appends an identical new one (mapped to `H` and `H-2`).
        let second = capture_memory_booster_openings(
            &db,
            &snapshot(feed(2)),
            &eco(1, 1, 156, 6, 2213),
            &eco(0, 0, 156, 7, 2214),
            &after_coll_1,
            &after_coll_2,
            "2026-12-28T01:25:42Z",
        )
        .await;
        assert_eq!(second, 1);

        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 2);
        for row in &rows {
            assert_eq!(row.pack_count, 1);
            assert_eq!(row.cards_opened_count, 8);
            assert!(row.wheel_rewards.is_empty());
        }
    }

    #[tokio::test]
    async fn identical_update_content_in_later_session_still_captures_opening() {
        let db = DatabaseManager::init().await.unwrap();
        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: Section::Ok { data: InventoryUpdatesSection { updates: vec![MemoryInventoryUpdate {
                source: 23,
                booster_changes: vec![MemoryBoosterChange { collation_id: 100064, count: -1 }],
                wc_uncommon_delta: 1,
                ..Default::default()
            }] } },
        };
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll_1: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (101, 1)]).into_iter().collect();
        let after_coll_2: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (101, 1), (102, 1)]).into_iter().collect();

        let first = capture_memory_booster_openings(
            &db,
            &snapshot,
            &eco(2, 1, 154, 1, 2205),
            &eco(1, 0, 155, 2, 2205),
            &before_coll,
            &after_coll_1,
            "2026-12-28T01:24:42Z",
        )
        .await;
        assert_eq!(first, 1);

        // Later session: the retained/cleared feed yields the exact same
        // content-hash update key as the earlier opening. The new opening must
        // still be recorded because the pack count dropped again.
        let second = capture_memory_booster_openings(
            &db,
            &snapshot,
            &eco(1, 0, 155, 2, 2205),
            &eco(0, 0, 155, 2, 2205),
            &after_coll_1,
            &after_coll_2,
            "2027-01-01T11:06:57Z",
        )
        .await;
        assert_eq!(second, 1);

        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 2);
        let keys: Vec<String> = sqlx::query_scalar(
            "SELECT memory_update_key FROM player_booster_openings ORDER BY id",
        )
        .fetch_all(db.pool())
        .await
        .unwrap();
        assert_eq!(keys.len(), 2);
        assert_ne!(keys[0], keys[1]);
        assert!(keys[0].starts_with("mem:2026-12-28T01:24:42Z:"));
        assert!(keys[1].starts_with("mem:2027-01-01T11:06:57Z:"));
        assert_eq!(rows[0].cards, vec![102]);
        assert_eq!(rows[0].set_code.as_deref(), Some("TRK"));
    }

    #[tokio::test]
    async fn captures_in_game_reward_card_without_padding_to_8() {
        let db = DatabaseManager::init().await.unwrap();
        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: Section::Ok { data: InventoryUpdatesSection { updates: vec![MemoryInventoryUpdate {
                source: 5, // Mastery Level Up
                xp_gained: 0,
                ..Default::default()
            }] } },
        };
        let before = eco(2, 1, 154, 1, 2205);
        let after = eco(2, 1, 154, 1, 2205);
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1), (202, 1)]).into_iter().collect();
        let count = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll, "2026-12-29T23:16:55Z").await;
        assert_eq!(count, 1);
        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].pack_kind.as_deref(), Some("reward"));
        assert_eq!(rows[0].pack_id.as_deref(), Some("Mastery Level Up"));
        assert_eq!(rows[0].pack_count, 0);
        assert_eq!(rows[0].cards_opened_count, 1);
        assert_eq!(rows[0].cards, vec![202]);
        assert!(rows[0].cards_detail[0].is_first);
        // Idempotent on second sync.
        let again = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll, "2026-12-29T23:16:55Z").await;
        assert_eq!(again, 0);
    }

    #[tokio::test]
    async fn stale_inventory_update_keys_do_not_drop_second_reward() {
        let db = DatabaseManager::init().await.unwrap();
        // Simulate stale memory `_updates` entries already persisted earlier in
        // the day. Both reward captures see the same update list, but the
        // second reward must still be recorded with a distinct key.
        let stale_updates = InventoryUpdatesSection {
            updates: vec![MemoryInventoryUpdate {
                source: 2, // Daily Win
                xp_gained: 25,
                ..Default::default()
            }],
        };
        let mapped = crate::memory_sync::map_inventory_updates(&stale_updates).unwrap();
        db.insert_inventory_updates(&mapped, "memory").await.unwrap();
        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: Section::Ok { data: stale_updates },
        };
        let before = eco(2, 1, 154, 1, 2205);
        let after = eco(2, 1, 154, 1, 2205);
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll_1: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (94879, 1)]).into_iter().collect();
        let first = capture_memory_in_game_rewards(
            &db,
            &snapshot,
            &before,
            &after,
            &before_coll,
            &after_coll_1,
            "2026-12-29T23:16:55Z",
        )
        .await;
        assert_eq!(first, 1);

        let after_coll_2: HashMap<i64, i64> =
            BTreeMap::from([(100, 1), (94879, 1), (94856, 1)]).into_iter().collect();
        let second = capture_memory_in_game_rewards(
            &db,
            &snapshot,
            &before,
            &after,
            &after_coll_1,
            &after_coll_2,
            "2026-12-29T23:32:31Z",
        )
        .await;
        assert_eq!(second, 1);

        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 2);
        let first_row = rows.iter().find(|r| r.cards == vec![94879]).expect("first reward row");
        let second_row = rows.iter().find(|r| r.cards == vec![94856]).expect("second reward row");
        assert_eq!(first_row.pack_id.as_deref(), Some("In-Game Reward"));
        assert_eq!(second_row.pack_id.as_deref(), Some("In-Game Reward"));
        let keys: Vec<String> = sqlx::query_scalar(
            "SELECT memory_update_key FROM player_booster_openings ORDER BY id",
        )
        .fetch_all(db.pool())
        .await
        .unwrap();
        assert_eq!(keys.len(), 2);
        assert_ne!(keys[0], keys[1]);
        assert!(keys[0].starts_with("igr:2026-12-29T23:16:55Z:"));
        assert!(keys[1].starts_with("igr:2026-12-29T23:32:31Z:"));
    }

    #[tokio::test]
    async fn ignores_wildcard_craft_when_wildcards_decrease() {
        let db = DatabaseManager::init().await.unwrap();
        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: err(),
            inventory_updates: err(),
        };
        let before = eco(2, 1, 154, 1, 2205);
        let mut after = eco(2, 1, 153, 1, 2205); // spent 1 uncommon wildcard
        after.wc_uncommon = 153;
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1), (205, 1)]).into_iter().collect();
        let count = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll, "2026-12-29T23:16:55Z").await;
        assert_eq!(count, 0);
    }

    #[tokio::test]
    async fn captures_cosmetic_rewards_from_new_cosmetics_snapshot() {
        let db = DatabaseManager::init().await.unwrap();
        // Seed a previous cosmetics inventory so the sync has a baseline.
        let initial = vec![crate::parser::CosmeticEntryRecord {
            kind: "pet".to_string(),
            item_id: "INIT_Pet".to_string(),
            ..Default::default()
        }];
        db.sync_cosmetics(&initial, None, "memory").await.unwrap();

        let snapshot = Snapshot {
            pid: Some(1), fatal: None,
            collection: err(), inventory: err(), rank: err(), quests: err(),
            reward_tracks: err(), mastery_rewards: err(), periodic_rewards: err(),
            mastery_progress: err(), arena_achievements: err(), arena_decks: err(),
            cosmetics: Section::Ok { data: CosmeticsSection {
                art_styles: vec![MemoryCardStyle {
                    id: "12345.ALT".to_string(),
                    art_id: 12345,
                    variant: "ALT".to_string(),
                    explicit_grp_ids: vec![],
                    acquisition_flags: 0,
                }],
                avatars: vec![],
                pets: vec![
                    MemoryCosmeticItem { id: "INIT_Pet".to_string(), ..Default::default() },
                    MemoryCosmeticItem {
                        id: "MWM_Pet".to_string(),
                        name: Some("MWM Pet".to_string()),
                        variant: Some("Level1".to_string()),
                        ..Default::default()
                    },
                ],
                sleeves: vec![], emotes: vec![], titles: vec![],
                equipped: Default::default(),
            } },
            inventory_updates: err(),
        };
        let before = eco(2, 1, 154, 1, 2205);
        let after = eco(2, 1, 154, 1, 2205);
        let before_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let after_coll: HashMap<i64, i64> = BTreeMap::from([(100, 1)]).into_iter().collect();
        let count = capture_memory_in_game_rewards(
            &db,
            &snapshot,
            &before,
            &after,
            &before_coll,
            &after_coll,
            "2026-12-31T02:00:00Z",
        )
        .await;
        assert_eq!(count, 1);
        let rows = db.get_recent_booster_openings(5).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].pack_kind.as_deref(), Some("reward"));
        assert_eq!(rows[0].pack_id.as_deref(), Some("In-Game Reward"));
        assert!(rows[0].cards.is_empty());
        assert_eq!(rows[0].cards_opened_count, 0);
        assert_eq!(rows[0].cosmetic_rewards.len(), 2);
        assert_eq!(rows[0].cosmetic_rewards[0].kind, "pet");
        assert_eq!(rows[0].cosmetic_rewards[0].item_id, "MWM_Pet");
        assert_eq!(rows[0].cosmetic_rewards[0].name.as_deref(), Some("MWM Pet"));
        assert_eq!(rows[0].cosmetic_rewards[1].kind, "style");
        assert_eq!(rows[0].cosmetic_rewards[1].item_id, "12345.ALT");
        assert_eq!(rows[0].cosmetic_rewards[1].art_id, Some(12345));

        // Idempotent once the snapshot no longer differs.
        let again = capture_memory_in_game_rewards(
            &db,
            &snapshot,
            &before,
            &after,
            &before_coll,
            &after_coll,
            "2026-12-31T02:00:00Z",
        )
        .await;
        assert_eq!(again, 0);
    }
}
