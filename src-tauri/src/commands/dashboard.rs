use crate::db::DatabaseManager;
use crate::dashboard::{self, DashboardLayoutPayload};
use sqlx::Row;

#[tauri::command]
pub async fn get_dashboard_layout() -> Result<DashboardLayoutPayload, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_dashboard_layout(dashboard::DEFAULT_LAYOUT_ID)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_dashboard_layout(layout: DashboardLayoutPayload) -> Result<DashboardLayoutPayload, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.save_dashboard_layout(dashboard::DEFAULT_LAYOUT_ID, &layout)
        .await
        .map_err(|e| e.to_string())?;
    Ok(layout)
}

#[tauri::command]
pub async fn reset_dashboard_layout() -> Result<DashboardLayoutPayload, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.reset_dashboard_layout(dashboard::DEFAULT_LAYOUT_ID)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_card_win_correlations() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let rows = sqlx::query(
        r#"
        SELECT 
            mc.grp_id,
            COALESCE(NULLIF(c.alt_name, ''), c.name, 'Unknown') as card_name,
            COUNT(DISTINCT m.id) as total_games,
            SUM(CASE WHEN m.result = 'win' THEN 1 ELSE 0 END) as wins,
            SUM(CASE WHEN m.result = 'loss' THEN 1 ELSE 0 END) as losses
        FROM match_cards mc
        JOIN matches m ON mc.match_id = m.id
        LEFT JOIN cards_cache c ON mc.grp_id = c.grp_id
        WHERE mc.is_opponent = 0 
          AND c.name NOT LIKE '%Plains%' 
          AND c.name NOT LIKE '%Island%' 
          AND c.name NOT LIKE '%Swamp%' 
          AND c.name NOT LIKE '%Mountain%' 
          AND c.name NOT LIKE '%Forest%'
          AND c.name NOT LIKE '%Wastes%'
          AND (c.card_type IS NULL OR c.card_type NOT LIKE '%Basic Land%')
          AND (m.result = 'win' OR m.result = 'loss')
        GROUP BY mc.grp_id
        HAVING total_games >= 2
        ORDER BY total_games DESC
        LIMIT 150
        "#
    )
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for r in rows {
        let grp_id: i64 = r.get("grp_id");
        let name: String = r.get("card_name");
        let total: i64 = r.get("total_games");
        let wins: i64 = r.get("wins");
        let losses: i64 = r.get("losses");
        let win_rate = if total > 0 { (wins as f64 / total as f64) * 100.0 } else { 0.0 };

        result.push(serde_json::json!({
            "grp_id": grp_id,
            "name": name,
            "total_games": total,
            "wins": wins,
            "losses": losses,
            "win_rate": (win_rate * 10.0).round() / 10.0,
        }));
    }

    Ok(serde_json::json!(result))
}

#[tauri::command]
pub async fn get_opponent_commander_records() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let rows = sqlx::query(
        r#"
        SELECT 
            m.opponent_commander_id as grp_id,
            COALESCE(NULLIF(c.alt_name, ''), c.name, m.opponent_commander_name, 'Unknown Commander') as commander_name,
            COUNT(*) as total_matches,
            SUM(CASE WHEN m.result = 'win' THEN 1 ELSE 0 END) as wins,
            SUM(CASE WHEN m.result = 'loss' THEN 1 ELSE 0 END) as losses,
            MAX(m.timestamp) as last_played
        FROM matches m
        LEFT JOIN cards_cache c ON m.opponent_commander_id = c.grp_id
        WHERE m.opponent_commander_id IS NOT NULL 
          AND m.opponent_commander_id > 0
          AND (m.result = 'win' OR m.result = 'loss')
        GROUP BY m.opponent_commander_id
        HAVING total_matches >= 1
        ORDER BY total_matches DESC
        LIMIT 50
        "#
    )
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for r in rows {
        let grp_id: i64 = r.get("grp_id");
        let name: String = r.get("commander_name");
        let total: i64 = r.get("total_matches");
        let wins: i64 = r.get("wins");
        let losses: i64 = r.get("losses");
        let last_played: Option<String> = r.try_get("last_played").ok();
        let win_rate = if total > 0 { (wins as f64 / total as f64) * 100.0 } else { 0.0 };

        result.push(serde_json::json!({
            "grp_id": grp_id,
            "commander_name": name,
            "total_matches": total,
            "wins": wins,
            "losses": losses,
            "win_rate": (win_rate * 10.0).round() / 10.0,
            "last_played": last_played,
        }));
    }

    Ok(serde_json::json!(result))
}

#[tauri::command]
pub async fn get_player_economy() -> Result<Option<crate::db::EconomySnapshotRecord>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_latest_economy().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_economy_history(limit: Option<i64>) -> Result<Vec<crate::db::EconomySnapshotRecord>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_economy_history(limit.unwrap_or(50))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_recent_booster_openings(limit: Option<i64>) -> Result<Vec<crate::db::BoosterOpeningDbRecord>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_recent_booster_openings(limit.unwrap_or(50))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_pack_openings(limit: Option<i64>) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let openings = db
        .get_recent_booster_openings(limit.unwrap_or(500))
        .await
        .map_err(|e| e.to_string())?;

    let mut grp_ids: Vec<i64> = Vec::new();
    for o in &openings {
        for &g in &o.cards {
            grp_ids.push(g as i64);
        }
    }
    grp_ids.sort_unstable();
    grp_ids.dedup();

    let mut meta = std::collections::HashMap::<i64, serde_json::Value>::new();
    let mut ratings = std::collections::HashMap::<i64, f64>::new();
    if !grp_ids.is_empty() {
        let placeholders = grp_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT grp_id, COALESCE(NULLIF(alt_name, ''), name) AS name, mana_cost, cmc, card_type, rarity, set_code, colors, color_identity FROM cards_cache WHERE grp_id IN ({placeholders})"
        );
        let mut q = sqlx::query(&sql);
        for g in &grp_ids {
            q = q.bind(*g);
        }
        if let Ok(rows) = q.fetch_all(db.pool()).await {
            for r in rows {
                let gid: i64 = r.get("grp_id");
                meta.insert(gid, serde_json::json!({
                    "name": r.get::<Option<String>, _>("name"),
                    "mana_cost": r.get::<Option<String>, _>("mana_cost"),
                    "cmc": r.get::<Option<i64>, _>("cmc").unwrap_or(0),
                    "card_type": r.get::<Option<String>, _>("card_type"),
                    "rarity": r.get::<Option<i64>, _>("rarity").unwrap_or(0),
                    "card_set_code": r.get::<Option<String>, _>("set_code"),
                    "colors": r.get::<Option<String>, _>("colors"),
                    "color_identity": r.get::<Option<String>, _>("color_identity"),
                }));
            }
        }
        // Optional 17Lands GIH WR enrichment from cached draft_card_ratings (All Decks).
        let r_sql = format!(
            "SELECT grp_id, MAX(gih_wr) AS gih_wr FROM draft_card_ratings WHERE color_filter = 'ALL' AND gih_wr IS NOT NULL AND grp_id IN ({placeholders}) GROUP BY grp_id"
        );
        let mut rq = sqlx::query(&r_sql);
        for g in &grp_ids {
            rq = rq.bind(*g);
        }
        if let Ok(rows) = rq.fetch_all(db.pool()).await {
            for r in rows {
                let gid: i64 = r.get("grp_id");
                if let Ok(wr) = r.try_get::<f64, _>("gih_wr") {
                    ratings.insert(gid, wr);
                }
            }
        }
    }

    let mut set_names = std::collections::HashMap::<String, String>::new();
    if let Ok(rows) = sqlx::query("SELECT set_code, name FROM sets_metadata").fetch_all(db.pool()).await {
        for r in rows {
            let code: String = r.get("set_code");
            let name: String = r.get("name");
            set_names.insert(code.to_uppercase(), name);
        }
    }

    let out: Vec<serde_json::Value> = openings
        .into_iter()
        .map(|o| {
            let detail_source: Vec<crate::parser::BoosterCardDetail> = if !o.cards_detail.is_empty() {
                o.cards_detail.clone()
            } else {
                o.cards
                    .iter()
                    .map(|&g| crate::parser::BoosterCardDetail {
                        grp_id: g,
                        added_to_inventory: true,
                        ..Default::default()
                    })
                    .collect()
            };
            let cards: Vec<serde_json::Value> = detail_source
                .into_iter()
                .map(|d| {
                    let m = meta.get(&(d.grp_id as i64));
                    let mut v = serde_json::json!({
                        "grp_id": d.grp_id,
                        "added_to_inventory": d.added_to_inventory,
                        "is_first": d.is_first,
                        "vault_progress": d.vault_progress,
                        "gold_awarded": d.gold_awarded,
                        "gems_awarded": d.gems_awarded,
                        "set_code": d.set_code,
                        "gih_wr": ratings.get(&(d.grp_id as i64)).copied(),
                    });
                    if let (Some(obj), Some(m)) = (v.as_object_mut(), m) {
                        for (k, val) in m.as_object().unwrap() {
                            obj.insert(k.clone(), val.clone());
                        }
                    }
                    v
                })
                .collect();
            let set_code = o.set_code.clone().or_else(|| {
                cards
                    .iter()
                    .find_map(|c| c.get("set_code").and_then(|v| v.as_str()).map(|s| s.to_string()))
                    .or_else(|| {
                        cards
                            .iter()
                            .find_map(|c| c.get("card_set_code").and_then(|v| v.as_str()).map(|s| s.to_string()))
                    })
            });
            let set_name = set_code
                .as_deref()
                .and_then(|c| set_names.get(&c.to_uppercase()).cloned());
            serde_json::json!({
                "id": o.id,
                "timestamp": o.timestamp,
                "pack_id": o.pack_id,
                "set_code": set_code,
                "set_name": set_name,
                "pack_kind": o.pack_kind,
                "pack_count": o.pack_count,
                "cards_added": o.cards,
                "wildcards": o.wildcards,
                "vault_delta": o.vault_delta,
                "gold_awarded": o.gold_awarded,
                "gems_awarded": o.gems_awarded,
                "cards": cards,
                "capture_source": o.capture_source,
                "collation_id": o.collation_id,
                "cards_opened_count": if o.pack_kind.as_deref() == Some("reward") {
                    o.cards_opened_count
                        .max(o.cards_detail.len() as u32)
                        .max(o.cards.len() as u32)
                } else {
                    o.pack_count
                        .max(1)
                        .saturating_mul(8)
                        .max(o.cards_opened_count)
                        .max(o.cards_detail.len() as u32)
                        .max(o.cards.len() as u32)
                },
                "wheel_rewards": o.wheel_rewards,
                "cosmetic_rewards": o.cosmetic_rewards,
            })
        })
        .collect();
    Ok(serde_json::json!(out))
}

#[tauri::command]
pub async fn get_recent_inventory_updates(
    limit: Option<i64>,
) -> Result<Vec<crate::db::InventoryUpdateRow>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_recent_inventory_updates(limit.unwrap_or(100))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_active_quests() -> Result<crate::db::ActiveQuestsResponse, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_active_quests().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_quest_statistics() -> Result<crate::db::QuestStatistics, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_quest_statistics().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_reward_tracks_status() -> Result<crate::db::RewardTracksStatus, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_reward_tracks_status().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_player_rank_status() -> Result<Option<crate::db::PlayerRankStatusResponse>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_latest_rank_status().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_player_rank_history(limit: Option<i64>) -> Result<Vec<crate::db::PlayerRankSnapshotDbRecord>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_rank_history(limit.unwrap_or(50)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_mastery_calculator(
    target_level: Option<u32>,
) -> Result<Option<serde_json::Value>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_mastery_calculator(target_level)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_mastery_pass_status() -> Result<Option<crate::db::MasteryPassStatusResponse>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_mastery_pass_status().await.map_err(|e| e.to_string())
}


