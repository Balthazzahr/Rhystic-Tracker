//! Reconstructs booster-pack openings from live memory inventory updates and
//! pre/post collection/economy snapshot diffs. This is the Linux fallback for
//! clients that do not emit a `CrackBoostersV3` log line.

use crate::db::{DatabaseManager, EconomySnapshotRecord};
use crate::memread::{Section, Snapshot};
use crate::parser::{BoosterCardDetail, BoosterOpeningRecord};
use std::collections::{BTreeMap, HashMap};

pub async fn capture_memory_booster_openings(
    db: &DatabaseManager,
    snapshot: &Snapshot,
    before: &EconomySnapshotRecord,
    after: &EconomySnapshotRecord,
    before_collection: &HashMap<i64, i64>,
    after_collection: &HashMap<i64, i64>,
) -> usize {
    let before_packs: u32 = before.boosters.iter().map(|b| b.count).sum();
    let after_packs: u32 = after.boosters.iter().map(|b| b.count).sum();
    if after_packs >= before_packs {
        return 0;
    }
    let Section::Ok { data } = &snapshot.inventory_updates else {
        return 0;
    };
    let Ok(updates) = crate::memory_sync::map_inventory_updates(data) else {
        return 0;
    };
    let mut keys = Vec::new();
    let mut changes: BTreeMap<u32, u32> = BTreeMap::new();
    let mut wc_c = 0i32;
    let mut wc_u = 0i32;
    let mut wc_r = 0i32;
    let mut wc_m = 0i32;
    for u in &updates {
        if u.source != 23 {
            continue;
        }
        let mut negative = false;
        for b in &u.booster_changes {
            if b.count < 0 {
                negative = true;
                *changes.entry(b.collation_id as u32).or_insert(0) += (-b.count) as u32;
            }
        }
        if !negative {
            continue;
        }
        let exists: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM player_booster_openings WHERE memory_update_key = ? LIMIT 1",
        )
        .bind(&u.update_key)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten();
        if exists.is_some() {
            continue;
        }
        keys.push(u.update_key.clone());
        wc_c += u.wc_common_delta.max(0);
        wc_u += u.wc_uncommon_delta.max(0);
        wc_r += u.wc_rare_delta.max(0);
        wc_m += u.wc_mythic_delta.max(0);
    }
    let pack_count: u32 = changes.values().sum();
    if pack_count == 0 || keys.is_empty() {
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
    };
    let batch_key = keys.join(",");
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

    if cards_detail.is_empty() && total_wc == 0 {
        return 0;
    }

    // Inspect recent inventory updates for source attribution & non-reward filtering.
    let mut reward_label: Option<String> = None;
    let mut update_keys: Vec<String> = Vec::new();
    let mut saw_existing_igr = false;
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
                let exists: Option<i64> = sqlx::query_scalar(
                    "SELECT id FROM player_booster_openings WHERE memory_update_key = ? LIMIT 1",
                )
                .bind(format!("igr:{}", u.update_key))
                .fetch_optional(db.pool())
                .await
                .ok()
                .flatten();
                if exists.is_some() {
                    saw_existing_igr = true;
                    continue;
                }
                if reward_label.is_none() && u.source != 0 {
                    reward_label = Some(u.source_label.clone());
                }
                update_keys.push(u.update_key.clone());
            }
        }
    }
    if saw_existing_igr && update_keys.is_empty() {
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
    let batch_key = if !update_keys.is_empty() {
        format!("igr:{}", update_keys.join(","))
    } else {
        format!(
            "igr:{}:{}:{},{},{},{}",
            after.timestamp,
            cards_added
                .iter()
                .map(|g| g.to_string())
                .collect::<Vec<_>>()
                .join("-"),
            wc_c,
            wc_u,
            wc_r,
            wc_m
        )
    };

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
    use crate::memread::{InventoryUpdatesSection, MemoryBoosterChange, MemoryInventoryUpdate};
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
        let count = capture_memory_booster_openings(&db, &snapshot, &before, &after, &before_coll, &after_coll).await;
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
        let again = capture_memory_booster_openings(&db, &snapshot, &before, &after, &before_coll, &after_coll).await;
        assert_eq!(again, 0);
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
        let count = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll).await;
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
        let again = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll).await;
        assert_eq!(again, 0);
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
        let count = capture_memory_in_game_rewards(&db, &snapshot, &before, &after, &before_coll, &after_coll).await;
        assert_eq!(count, 0);
    }
}
