use crate::db::DatabaseManager;
use sqlx::{Pool, Row, Sqlite};

#[tauri::command]
pub async fn get_deck_achievements(_deck_name: String) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!([]))
}

#[tauri::command]
pub async fn get_all_deck_achievements() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!([]))
}

#[tauri::command]
pub async fn get_arena_achievements() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let rows = db.get_arena_achievements().await.map_err(|e| e.to_string())?;
    let mut value = serde_json::to_value(rows).map_err(|e| e.to_string())?;
    crate::arena_achievement_meta::enrich_arena_achievements_json(&mut value).await;
    Ok(value)
}

#[tauri::command]
pub async fn get_global_achievements() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let pool = db.pool();

    let rows = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code, i.titles, m.timestamp as match_timestamp, m.id as match_id
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id
          AND m.timestamp >= '2026-08-23T06:30:00'
          AND i.titles IS NOT NULL AND i.titles != '' AND i.titles != '[]'
        ORDER BY m.timestamp ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    fn parse_title_and_tier(raw: &str) -> (String, String) {
        let trimmed = raw.trim();
        let lower = trimmed.to_lowercase();
        if lower.contains("(legendary)") {
            (trimmed.replace("(Legendary)", "").replace("(legendary)", "").trim().to_string(), "legendary".to_string())
        } else if lower.contains("(platinum)") || lower.contains("(titanium)") {
            (trimmed.replace("(Platinum)", "").replace("(platinum)", "").replace("(Titanium)", "").replace("(titanium)", "").trim().to_string(), "platinum".to_string())
        } else if lower.contains("(gold)") {
            (trimmed.replace("(Gold)", "").replace("(gold)", "").trim().to_string(), "gold".to_string())
        } else if lower.contains("(silver)") {
            (trimmed.replace("(Silver)", "").replace("(silver)", "").trim().to_string(), "silver".to_string())
        } else if lower.contains("(bronze)") {
            (trimmed.replace("(Bronze)", "").replace("(bronze)", "").trim().to_string(), "bronze".to_string())
        } else if lower.contains("(iron)") {
            (trimmed.replace("(Iron)", "").replace("(iron)", "").trim().to_string(), "iron".to_string())
        } else {
            (trimmed.to_string(), "bronze".to_string())
        }
    }

    fn tier_rank(tier: &str) -> i32 {
        let lower = tier.to_lowercase();
        if lower.contains("legendary") {
            6
        } else if lower.contains("platinum") || lower.contains("titanium") {
            5
        } else if lower.contains("gold") {
            4
        } else if lower.contains("silver") {
            3
        } else if lower.contains("bronze") {
            2
        } else if lower.contains("iron") {
            1
        } else {
            2
        }
    }

    struct CardStats {
        grp_id: i64,
        card_name: String,
        mana_cost: Option<String>,
        card_type: Option<String>,
        rarity: Option<String>,
        set_code: Option<String>,
        count: i64,
        legendary_count: i64,
        platinum_count: i64,
        gold_count: i64,
        silver_count: i64,
        bronze_count: i64,
        iron_count: i64,
        highest_tier: String,
        first_earned_at: Option<String>,
        last_earned_at: Option<String>,
        match_id: Option<String>,
        first_match_id: Option<String>,
        earned_tiers: std::collections::HashSet<String>,
    }

    // HashMap: achievement_title -> (total, highest, first_earned, legendary, platinum, gold, silver, bronze, iron, cards_map)
    let mut ach_map: std::collections::HashMap<String, (i64, String, Option<String>, i64, i64, i64, i64, i64, i64, std::collections::HashMap<i64, CardStats>)> = std::collections::HashMap::new();

    let mut total_honors_count = 0i64;
    let mut legendary_count = 0i64;
    let mut platinum_count = 0i64;
    let mut gold_count = 0i64;
    let mut silver_count = 0i64;
    let mut bronze_count = 0i64;
    let mut iron_count = 0i64;

    for row in rows {
        let grp_id: i64 = row.get("grp_id");
        let card_name: String = row.try_get("card_name").unwrap_or_else(|_| format!("Card #{}", grp_id));
        let mana_cost: Option<String> = row.try_get("mana_cost").ok();
        let card_type: Option<String> = row.try_get("card_type").ok();
        let rarity: Option<String> = row.try_get("rarity").ok();
        let set_code: Option<String> = row.try_get("set_code").ok();
        let titles_json: String = row.try_get("titles").unwrap_or_default();
        let match_timestamp: Option<String> = row.try_get("match_timestamp").ok();
        let match_id: Option<String> = row.try_get("match_id").ok();

        if let Ok(titles) = serde_json::from_str::<Vec<String>>(&titles_json) {
            for raw in titles {
                if raw.is_empty() { continue; }
                let (clean_title, tier) = parse_title_and_tier(&raw);

                let entry = ach_map.entry(clean_title.clone()).or_insert_with(|| (0, tier.clone(), match_timestamp.clone(), 0, 0, 0, 0, 0, 0, std::collections::HashMap::new()));

                let card_entry = entry.9.entry(grp_id).or_insert_with(|| CardStats {
                    grp_id,
                    card_name: card_name.clone(),
                    mana_cost: mana_cost.clone(),
                    card_type: card_type.clone(),
                    rarity: rarity.clone(),
                    set_code: set_code.clone(),
                    count: 0,
                    legendary_count: 0,
                    platinum_count: 0,
                    gold_count: 0,
                    silver_count: 0,
                    bronze_count: 0,
                    iron_count: 0,
                    highest_tier: tier.clone(),
                    first_earned_at: match_timestamp.clone(),
                    last_earned_at: match_timestamp.clone(),
                    match_id: match_id.clone(),
                    first_match_id: match_id.clone(),
                    earned_tiers: std::collections::HashSet::new(),
                });

                // Progressive Achievement Rule: Each card can only earn each tier once.
                if card_entry.earned_tiers.insert(tier.clone()) {
                    total_honors_count += 1;
                    card_entry.count += 1;
                    entry.0 += 1;

                    match tier.as_str() {
                        "legendary" => {
                            legendary_count += 1;
                            entry.3 += 1;
                            card_entry.legendary_count += 1;
                        }
                        "platinum" => {
                            platinum_count += 1;
                            entry.4 += 1;
                            card_entry.platinum_count += 1;
                        }
                        "gold" => {
                            gold_count += 1;
                            entry.5 += 1;
                            card_entry.gold_count += 1;
                        }
                        "silver" => {
                            silver_count += 1;
                            entry.6 += 1;
                            card_entry.silver_count += 1;
                        }
                        "iron" => {
                            iron_count += 1;
                            entry.8 += 1;
                            card_entry.iron_count += 1;
                        }
                        _ => {
                            bronze_count += 1;
                            entry.7 += 1;
                            card_entry.bronze_count += 1;
                        }
                    }
                }

                if tier_rank(&tier) >= tier_rank(&card_entry.highest_tier) {
                    card_entry.match_id = match_id.clone();
                }

                if tier_rank(&tier) > tier_rank(&entry.1) {
                    entry.1 = tier.clone();
                }

                if let Some(ref ts) = match_timestamp {
                    match &entry.2 {
                        None => entry.2 = Some(ts.clone()),
                        Some(prev) if prev > ts => entry.2 = Some(ts.clone()),
                        _ => {}
                    }
                    if card_entry.last_earned_at.as_ref().map_or(true, |prev| ts > prev) {
                        card_entry.last_earned_at = Some(ts.clone());
                    }
                    if card_entry.first_earned_at.as_ref().map_or(true, |prev| ts < prev) {
                        card_entry.first_earned_at = Some(ts.clone());
                        card_entry.first_match_id = match_id.clone();
                    }
                }

                if tier_rank(&tier) > tier_rank(&card_entry.highest_tier) {
                    card_entry.highest_tier = tier.clone();
                }
            }
        }
    }

    let mut achievements: Vec<serde_json::Value> = ach_map.into_iter().map(|(title, (total_awards, highest_tier, first_earned, ac_leg, ac_plat, ac_gold, ac_silver, ac_bronze, ac_iron, cards_map))| {
        let mut cards: Vec<serde_json::Value> = cards_map.into_values().map(|c| {
            serde_json::json!({
                "grp_id": c.grp_id,
                "card_name": c.card_name,
                "mana_cost": c.mana_cost,
                "card_type": c.card_type,
                "rarity": c.rarity,
                "set_code": c.set_code,
                "count": c.count,
                "legendary_count": c.legendary_count,
                "platinum_count": c.platinum_count,
                "gold_count": c.gold_count,
                "silver_count": c.silver_count,
                "bronze_count": c.bronze_count,
                "iron_count": c.iron_count,
                "highest_tier": c.highest_tier,
                "first_earned_at": c.first_earned_at,
                "earned_at": c.last_earned_at,
                "match_id": c.match_id,
                "first_match_id": c.first_match_id
            })
        }).collect();

        cards.sort_by(|a, b| {
            let leg_a = a.get("legendary_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let leg_b = b.get("legendary_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let p_a = a.get("platinum_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let p_b = b.get("platinum_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let g_a = a.get("gold_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let g_b = b.get("gold_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let s_a = a.get("silver_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let s_b = b.get("silver_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let b_a = a.get("bronze_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let b_b = b.get("bronze_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let i_a = a.get("iron_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let i_b = b.get("iron_count").and_then(|v| v.as_i64()).unwrap_or(0);
            leg_b.cmp(&leg_a)
                .then_with(|| p_b.cmp(&p_a))
                .then_with(|| g_b.cmp(&g_a))
                .then_with(|| s_b.cmp(&s_a))
                .then_with(|| b_b.cmp(&b_a))
                .then_with(|| i_b.cmp(&i_a))
                .then_with(|| {
                    let cnt_b = b.get("count").and_then(|v| v.as_i64()).unwrap_or(0);
                    let cnt_a = a.get("count").and_then(|v| v.as_i64()).unwrap_or(0);
                    cnt_b.cmp(&cnt_a)
                })
        });

        serde_json::json!({
            "achievement": title,
            "total_awards": total_awards,
            "highest_tier": highest_tier,
            "legendary_count": ac_leg,
            "platinum_count": ac_plat,
            "gold_count": ac_gold,
            "silver_count": ac_silver,
            "bronze_count": ac_bronze,
            "iron_count": ac_iron,
            "first_earned_at": first_earned,
            "cards": cards
        })
    }).collect();

    // Priority Sort: Highest tier descending, then total_awards descending
    achievements.sort_by(|a, b| {
        let t_a = a.get("highest_tier").and_then(|v| v.as_str()).unwrap_or("bronze");
        let t_b = b.get("highest_tier").and_then(|v| v.as_str()).unwrap_or("bronze");
        tier_rank(t_b).cmp(&tier_rank(t_a)).then_with(|| {
            let tot_b = b.get("total_awards").and_then(|v| v.as_i64()).unwrap_or(0);
            let tot_a = a.get("total_awards").and_then(|v| v.as_i64()).unwrap_or(0);
            tot_b.cmp(&tot_a)
        })
    });

    Ok(serde_json::json!({
        "total_unlocked": achievements.len(),
        "total_possible": 26,
        "total_honors": total_honors_count,
        "legendary_count": legendary_count,
        "platinum_count": platinum_count,
        "gold_count": gold_count,
        "silver_count": silver_count,
        "bronze_count": bronze_count,
        "iron_count": iron_count,
        "achievements": achievements
    }))
}

#[tauri::command]
pub async fn get_global_leaderboards() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    compute_leaderboards(db.pool()).await
}

/// Runs the full leaderboard computation against the database. Expensive;
/// callers should normally go through the cached snapshot commands below.
pub async fn compute_leaderboards(pool: &Pool<Sqlite>) -> Result<serde_json::Value, String> {
    // ==========================================
    // ROW 1: COMBAT DAMAGE
    // ==========================================

    // 1.1 Highest Combat Damage in a Single Hit
    let combat_single_hit = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               MAX(CASE WHEN i.max_hit_combat > 0 THEN i.max_hit_combat ELSE (CASE WHEN i.damage_combat > 0 THEN i.max_hit ELSE 0 END) END) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id 
          AND (i.max_hit_combat > 0 OR i.damage_combat > 0)
          AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        HAVING record_value > 0
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // 1.2 Highest Combat Damage over an entire match (single game record)
    let combat_match_damage = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               MAX(i.damage_combat) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id AND i.damage_combat > 0 AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // 1.3 Total Highest Combat Damage over all logged matches
    let combat_lifetime_damage = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               SUM(i.damage_combat) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id AND i.damage_combat > 0 AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // ==========================================
    // ROW 2: NON-COMBAT (SPELLS & ABILITIES) DAMAGE
    // ==========================================

    // 2.1 Highest Non-Combat Damage in a Single Hit / Spell Cast (AoE aggregated)
    let spell_single_hit = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               MAX(CASE WHEN i.max_hit_spell > 0 THEN i.max_hit_spell ELSE (CASE WHEN i.damage_spell > 0 THEN i.max_hit ELSE 0 END) END) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id 
          AND (i.max_hit_spell > 0 OR i.damage_spell > 0)
          AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        HAVING record_value > 0
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // 2.2 Highest Non-Combat Damage over an entire match (single game record)
    let spell_match_damage = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               MAX(i.damage_spell) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id AND i.damage_spell > 0 AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // 2.3 Total Highest Non-Combat Damage over all logged matches
    let spell_lifetime_damage = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               SUM(i.damage_spell) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id AND i.damage_spell > 0 AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // ==========================================
    // ROW 3: HONORS & MASTERY (NON-DAMAGE)
    // ==========================================

    // 3.1 Most Decorated Cards (Total Lifetime Achievements / Honors Awarded)
    let rows_honors = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code, i.titles
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        LEFT JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id
          AND m.timestamp >= '2026-08-23T06:30:00'
          AND i.titles IS NOT NULL AND i.titles != '' AND i.titles != '[]'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    struct HonorAgg {
        grp_id: i64,
        card_name: String,
        mana_cost: Option<String>,
        card_type: Option<String>,
        rarity: Option<String>,
        set_code: Option<String>,
        count: i64,
    }

    let mut honors_map: std::collections::HashMap<String, HonorAgg> = std::collections::HashMap::new();
    for r in rows_honors {
        let grp_id: i64 = r.get("grp_id");
        let card_name: String = r.try_get("card_name").unwrap_or_else(|_| format!("Card #{}", grp_id));
        let mana_cost: Option<String> = r.try_get("mana_cost").ok();
        let card_type: Option<String> = r.try_get("card_type").ok();
        let rarity: Option<String> = r.try_get("rarity").ok();
        let set_code: Option<String> = r.try_get("set_code").ok();
        let titles_json: String = r.try_get("titles").unwrap_or_default();

        if let Ok(titles) = serde_json::from_str::<Vec<String>>(&titles_json) {
            let valid_count = titles.iter().filter(|t| !t.is_empty()).count() as i64;
            if valid_count > 0 {
                let entry = honors_map.entry(card_name.clone()).or_insert_with(|| HonorAgg {
                    grp_id,
                    card_name,
                    mana_cost,
                    card_type,
                    rarity,
                    set_code,
                    count: 0,
                });
                entry.count += valid_count;
            }
        }
    }

    let mut top_honors_vec: Vec<HonorAgg> = honors_map.into_values().collect();
    top_honors_vec.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.card_name.cmp(&b.card_name)));

    let most_decorated_json: Vec<serde_json::Value> = top_honors_vec.into_iter().enumerate().map(|(idx, h)| {
        serde_json::json!({
            "rank": idx + 1,
            "grp_id": h.grp_id,
            "card_name": h.card_name,
            "mana_cost": h.mana_cost,
            "card_type": h.card_type,
            "rarity": h.rarity,
            "set_code": h.set_code,
            "value": h.count,
            "unit": "Honors Won"
        })
    }).collect();

    // 3.2 Card Draw Engines (Cards causing extra card draws across matches)
    let top_draw_engines = sqlx::query(
        r#"
        SELECT i.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               SUM(i.cards_drawn) as record_value
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        JOIN cards_cache c ON i.grp_id = c.grp_id
        WHERE i.seat_id = m.hero_seat_id
          AND i.cards_drawn > 0
          AND c.name IS NOT NULL
          AND c.name != ''
          AND m.timestamp >= '2026-08-23T06:30:00'
          AND (c.card_type IS NULL OR LOWER(c.card_type) NOT LIKE '%token%')
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // 3.3 Battlefield Stalwarts (Non-land cards cast/played the most times)
    let top_stalwarts = sqlx::query(
        r#"
        SELECT e.grp_id, COALESCE(NULLIF(c.alt_name, ''), c.name) as card_name, c.mana_cost, c.card_type, c.rarity, c.set_code,
               COUNT(*) as record_value
        FROM match_turn_events e
        JOIN matches m ON e.match_id = m.id
        JOIN cards_cache c ON e.grp_id = c.grp_id
        WHERE e.seat_id = m.hero_seat_id
          AND e.event_type = 'play'
          AND c.name IS NOT NULL
          AND c.name != ''
          AND (c.card_type IS NULL OR (LOWER(c.card_type) NOT LIKE '%land%' AND LOWER(c.card_type) NOT LIKE '%token%'))
          AND (c.rarity IS NULL OR LOWER(c.rarity) != 'token')
          AND (c.name IS NULL OR LOWER(c.name) NOT LIKE '%token%')
          AND NOT (LOWER(COALESCE(c.card_type, '')) LIKE '%creature%' AND (c.mana_cost IS NULL OR c.mana_cost = ''))
        GROUP BY c.name
        ORDER BY record_value DESC, card_name ASC
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    fn map_leaderboard_rows(rows: Vec<sqlx::sqlite::SqliteRow>, unit: &str) -> Vec<serde_json::Value> {
        rows.into_iter().enumerate().map(|(idx, r)| {
            let grp_id: i64 = r.get("grp_id");
            let card_name: String = r.try_get("card_name").unwrap_or_else(|_| format!("Card #{}", grp_id));
            let mana_cost: Option<String> = r.try_get("mana_cost").ok();
            let card_type: Option<String> = r.try_get("card_type").ok();
            let rarity: Option<String> = r.try_get("rarity").ok();
            let set_code: Option<String> = r.try_get("set_code").ok();
            let record_value: i64 = r.get("record_value");

            serde_json::json!({
                "rank": idx + 1,
                "grp_id": grp_id,
                "card_name": card_name,
                "mana_cost": mana_cost,
                "card_type": card_type,
                "rarity": rarity,
                "set_code": set_code,
                "value": record_value,
                "unit": unit
            })
        }).collect()
    }

    Ok(serde_json::json!({
        // Row 1: Combat
        "combat_single_hit": map_leaderboard_rows(combat_single_hit, "Dmg Single Hit"),
        "combat_match_damage": map_leaderboard_rows(combat_match_damage, "Combat Dmg / Match"),
        "combat_lifetime_damage": map_leaderboard_rows(combat_lifetime_damage, "Lifetime Combat Dmg"),
        // Row 2: Spell & Abilities
        "spell_single_hit": map_leaderboard_rows(spell_single_hit, "Dmg Single Cast"),
        "spell_match_damage": map_leaderboard_rows(spell_match_damage, "Spell Dmg / Match"),
        "spell_lifetime_damage": map_leaderboard_rows(spell_lifetime_damage, "Lifetime Spell Dmg"),
        // Row 3: Honors & Mastery
        "most_decorated": most_decorated_json,
        "card_draw_engines": map_leaderboard_rows(top_draw_engines, "Cards Drawn"),
        "battlefield_stalwarts": map_leaderboard_rows(top_stalwarts, "Times Cast"),
    }))
}

// ============================================================================
// Leaderboard snapshot cache, data-revision check & change diffing
// ============================================================================

const LEADERBOARD_SCHEMA_VERSION: i64 = 1;
const LEADERBOARD_REVISION_KEY: &str = "leaderboard_revision";
const LEADERBOARD_SLOT_LIVE: &str = "live";
const LEADERBOARD_SLOT_PAGE: &str = "page";

static LEADERBOARD_REFRESH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct LeaderboardSnapshot {
    schema_version: i64,
    revision: i64,
    payload: serde_json::Value,
    computed_at: String,
}

fn empty_leaderboard_changes() -> serde_json::Value {
    serde_json::json!({ "changed": false, "categories": {} })
}

async fn get_leaderboard_revision(pool: &Pool<Sqlite>) -> Result<i64, String> {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM app_meta WHERE key = ?")
        .bind(LEADERBOARD_REVISION_KEY)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(raw.and_then(|v| v.parse::<i64>().ok()).unwrap_or(0))
}

async fn load_leaderboard_snapshot(
    pool: &Pool<Sqlite>,
    slot: &str,
) -> Result<Option<LeaderboardSnapshot>, String> {
    let row = sqlx::query(
        "SELECT schema_version, revision, payload_json, computed_at FROM leaderboard_snapshots WHERE slot = ?",
    )
    .bind(slot)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    let Some(row) = row else { return Ok(None) };
    let schema_version: i64 = row.get("schema_version");
    if schema_version != LEADERBOARD_SCHEMA_VERSION {
        return Ok(None);
    }
    let payload_json: String = row.get("payload_json");
    let payload: serde_json::Value = match serde_json::from_str::<serde_json::Value>(&payload_json) {
        Ok(v) if v.is_object() => v,
        _ => return Ok(None), // corrupt cache: treat as absent and recompute
    };
    Ok(Some(LeaderboardSnapshot {
        schema_version,
        revision: row.get("revision"),
        payload,
        computed_at: row.get("computed_at"),
    }))
}

async fn save_leaderboard_snapshot(
    pool: &Pool<Sqlite>,
    slot: &str,
    snapshot: &LeaderboardSnapshot,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO leaderboard_snapshots (slot, schema_version, revision, payload_json, computed_at) \
         VALUES (?, ?, ?, ?, ?) \
         ON CONFLICT(slot) DO UPDATE SET \
           schema_version = excluded.schema_version, \
           revision = excluded.revision, \
           payload_json = excluded.payload_json, \
           computed_at = excluded.computed_at",
    )
    .bind(slot)
    .bind(snapshot.schema_version)
    .bind(snapshot.revision)
    .bind(snapshot.payload.to_string())
    .bind(&snapshot.computed_at)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Returns the cached `live` snapshot, recomputing it only when the database
/// revision moved past the cached revision (or when `force` is set).
async fn ensure_live_leaderboard_snapshot(
    pool: &Pool<Sqlite>,
    force: bool,
) -> Result<LeaderboardSnapshot, String> {
    let revision = get_leaderboard_revision(pool).await?;
    if !force {
        if let Some(live) = load_leaderboard_snapshot(pool, LEADERBOARD_SLOT_LIVE).await? {
            if live.revision == revision {
                return Ok(live);
            }
        }
    }
    let payload = compute_leaderboards(pool).await?;
    let snapshot = LeaderboardSnapshot {
        schema_version: LEADERBOARD_SCHEMA_VERSION,
        revision,
        payload,
        computed_at: chrono::Utc::now().to_rfc3339(),
    };
    save_leaderboard_snapshot(pool, LEADERBOARD_SLOT_LIVE, &snapshot).await?;
    Ok(snapshot)
}

fn leaderboard_json_i64(value: &serde_json::Value, key: &str) -> Option<i64> {
    value.get(key).and_then(|v| {
        v.as_i64()
            .or_else(|| v.as_f64().filter(|f| f.is_finite()).map(|f| f as i64))
    })
}

fn leaderboard_item_key(item: &serde_json::Value) -> String {
    if let Some(name) = item.get("card_name").and_then(|v| v.as_str()) {
        let normalized = name.trim().to_lowercase();
        if !normalized.is_empty() {
            return format!("name:{normalized}");
        }
    }
    if let Some(grp_id) = leaderboard_json_i64(item, "grp_id") {
        return format!("grp:{grp_id}");
    }
    String::new()
}

struct LeaderboardDiffItem {
    rank: i64,
    value: i64,
    card_name: String,
    grp_id: Option<i64>,
}

fn index_leaderboard_items(items: &[serde_json::Value]) -> std::collections::HashMap<String, LeaderboardDiffItem> {
    let mut map = std::collections::HashMap::new();
    for (idx, item) in items.iter().enumerate() {
        let key = leaderboard_item_key(item);
        if key.is_empty() {
            continue;
        }
        let rank = leaderboard_json_i64(item, "rank").unwrap_or((idx + 1) as i64);
        let value = leaderboard_json_i64(item, "value").unwrap_or(0);
        let card_name = item
            .get("card_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let grp_id = leaderboard_json_i64(item, "grp_id");
        map.entry(key).or_insert(LeaderboardDiffItem {
            rank,
            value,
            card_name,
            grp_id,
        });
    }
    map
}

/// Compares two leaderboard payloads and returns per-category moves for every
/// card whose rank or value changed, plus new entrants and dropped cards.
/// `rank_delta` is positive when a card moved UP (e.g. 4 -> 2 => +2).
fn diff_leaderboards(
    old_payload: &serde_json::Value,
    new_payload: &serde_json::Value,
) -> serde_json::Value {
    let mut category_keys: Vec<String> = Vec::new();
    if let Some(obj) = new_payload.as_object() {
        category_keys.extend(obj.keys().cloned());
    }
    if let Some(obj) = old_payload.as_object() {
        for key in obj.keys() {
            if !category_keys.contains(key) {
                category_keys.push(key.clone());
            }
        }
    }
    category_keys.sort();

    let mut categories = serde_json::Map::new();
    for category in category_keys {
        let old_value = old_payload
            .get(&category)
            .cloned()
            .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));
        let new_value = new_payload
            .get(&category)
            .cloned()
            .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));
        if old_value == new_value {
            continue;
        }
        let old_items = old_value.as_array().cloned().unwrap_or_default();
        let new_items = new_value.as_array().cloned().unwrap_or_default();
        let old_map = index_leaderboard_items(&old_items);
        let new_map = index_leaderboard_items(&new_items);

        let mut moves: Vec<serde_json::Value> = Vec::new();
        for (idx, item) in new_items.iter().enumerate() {
            let key = leaderboard_item_key(item);
            if key.is_empty() {
                continue;
            }
            let to_rank = leaderboard_json_i64(item, "rank").unwrap_or((idx + 1) as i64);
            let to_value = leaderboard_json_i64(item, "value").unwrap_or(0);
            let card_name = item
                .get("card_name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let grp_id = item.get("grp_id").cloned().unwrap_or(serde_json::Value::Null);

            if let Some(prev) = old_map.get(&key) {
                let rank_delta = prev.rank - to_rank;
                let value_delta = to_value - prev.value;
                if rank_delta != 0 || value_delta != 0 {
                    moves.push(serde_json::json!({
                        "key": key,
                        "card_name": card_name,
                        "grp_id": grp_id,
                        "from_rank": prev.rank,
                        "to_rank": to_rank,
                        "rank_delta": rank_delta,
                        "from_value": prev.value,
                        "to_value": to_value,
                        "value_delta": value_delta,
                        "is_new": false,
                        "dropped": false,
                    }));
                }
            } else {
                moves.push(serde_json::json!({
                    "key": key,
                    "card_name": card_name,
                    "grp_id": grp_id,
                    "from_rank": serde_json::Value::Null,
                    "to_rank": to_rank,
                    "rank_delta": serde_json::Value::Null,
                    "from_value": serde_json::Value::Null,
                    "to_value": to_value,
                    "value_delta": serde_json::Value::Null,
                    "is_new": true,
                    "dropped": false,
                }));
            }
        }
        for (key, prev) in old_map.iter() {
            if !new_map.contains_key(key) {
                moves.push(serde_json::json!({
                    "key": key,
                    "card_name": prev.card_name,
                    "grp_id": prev.grp_id,
                    "from_rank": prev.rank,
                    "to_rank": serde_json::Value::Null,
                    "rank_delta": serde_json::Value::Null,
                    "from_value": prev.value,
                    "to_value": serde_json::Value::Null,
                    "value_delta": serde_json::Value::Null,
                    "is_new": false,
                    "dropped": true,
                }));
            }
        }
        categories.insert(
            category,
            serde_json::json!({
                "changed": true,
                "moves": moves,
            }),
        );
    }

    serde_json::json!({
        "changed": old_payload != new_payload,
        "categories": serde_json::Value::Object(categories),
    })
}

/// Instant `live` snapshot read for dashboard widgets (never computes).
#[tauri::command]
pub async fn get_leaderboard_live_snapshot() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let live = load_leaderboard_snapshot(db.pool(), LEADERBOARD_SLOT_LIVE).await?;
    Ok(serde_json::json!({
        "snapshot": live.as_ref().map(|s| s.payload.clone()),
        "computed_at": live.as_ref().map(|s| s.computed_at.clone()),
        "revision": live.as_ref().map(|s| s.revision),
    }))
}

/// Instant `page` snapshot read for the Leaderboards page. If the page has
/// never been opened but another surface warmed the `live` snapshot, that
/// snapshot is returned and seeded as the page baseline so the first refresh
/// can still diff and animate against what the user actually saw.
#[tauri::command]
pub async fn get_leaderboards_page_snapshot() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let pool = db.pool();
    if let Some(page) = load_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE).await? {
        return Ok(serde_json::json!({
            "snapshot": page.payload,
            "computed_at": page.computed_at,
            "source": "page",
        }));
    }
    if let Some(live) = load_leaderboard_snapshot(pool, LEADERBOARD_SLOT_LIVE).await? {
        let seeded = LeaderboardSnapshot {
            schema_version: LEADERBOARD_SCHEMA_VERSION,
            revision: live.revision,
            payload: live.payload.clone(),
            computed_at: live.computed_at.clone(),
        };
        save_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE, &seeded).await?;
        return Ok(serde_json::json!({
            "snapshot": live.payload,
            "computed_at": live.computed_at,
            "source": "live",
        }));
    }
    Ok(serde_json::json!({
        "snapshot": null,
        "computed_at": null,
        "source": null,
    }))
}

/// Background-safe live snapshot refresh used by dashboard widgets. It only
/// updates the `live` slot and never consumes the page's pending animation.
#[tauri::command]
pub async fn refresh_leaderboard_live(force: bool) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    refresh_leaderboard_live_impl(db.pool(), force).await
}

async fn refresh_leaderboard_live_impl(
    pool: &Pool<Sqlite>,
    force: bool,
) -> Result<serde_json::Value, String> {
    let _guard = LEADERBOARD_REFRESH_LOCK.lock().await;
    let live = ensure_live_leaderboard_snapshot(pool, force).await?;
    Ok(serde_json::json!({
        "snapshot": live.payload,
        "computed_at": live.computed_at,
        "revision": live.revision,
    }))
}

/// Refresh used by the Leaderboards page: reuses fresh `live` data when
/// possible, diffs it against the last page snapshot, commits the new page
/// snapshot, and returns movement metadata for the one-time animation.
#[tauri::command]
pub async fn refresh_leaderboards_page(force: bool) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    refresh_leaderboards_page_impl(db.pool(), force).await
}

async fn refresh_leaderboards_page_impl(
    pool: &Pool<Sqlite>,
    force: bool,
) -> Result<serde_json::Value, String> {
    let _guard = LEADERBOARD_REFRESH_LOCK.lock().await;
    let live = ensure_live_leaderboard_snapshot(pool, force).await?;
    let page = load_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE).await?;

    let Some(previous) = page else {
        // Truly first-ever load: commit silently, no movement arrows.
        save_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE, &live).await?;
        return Ok(serde_json::json!({
            "snapshot": live.payload,
            "changed": false,
            "changes": empty_leaderboard_changes(),
            "computed_at": live.computed_at,
        }));
    };

    if previous.payload == live.payload {
        if previous.revision != live.revision
            || previous.computed_at != live.computed_at
            || previous.schema_version != live.schema_version
        {
            let synced = LeaderboardSnapshot {
                schema_version: LEADERBOARD_SCHEMA_VERSION,
                revision: live.revision,
                payload: live.payload.clone(),
                computed_at: live.computed_at.clone(),
            };
            save_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE, &synced).await?;
        }
        return Ok(serde_json::json!({
            "snapshot": live.payload,
            "changed": false,
            "changes": empty_leaderboard_changes(),
            "computed_at": live.computed_at,
        }));
    }

    let changes = diff_leaderboards(&previous.payload, &live.payload);
    save_leaderboard_snapshot(pool, LEADERBOARD_SLOT_PAGE, &live).await?;
    Ok(serde_json::json!({
        "snapshot": live.payload,
        "changed": true,
        "changes": changes,
        "computed_at": live.computed_at,
    }))
}

#[cfg(test)]
mod leaderboard_cache_tests {
    use super::*;

    async fn test_pool() -> Pool<Sqlite> {
        let db = DatabaseManager::init().await.expect("db init");
        db.pool().clone()
    }

    async fn add_card(pool: &Pool<Sqlite>, grp_id: i64, name: &str) {
        sqlx::query(
            "INSERT OR REPLACE INTO cards_cache (grp_id, name, alt_name, mana_cost, cmc, rarity, set_code, card_type, last_updated) \
             VALUES (?, ?, NULL, '{1}{R}', 1, 4, 'TST', 'Creature', '2026-01-01')",
        )
        .bind(grp_id)
        .bind(name)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn add_match(pool: &Pool<Sqlite>, match_id: &str, timestamp: &str) {
        sqlx::query(
            "INSERT INTO matches (id, timestamp, date_str, format, result, duration_seconds, turns, going_first, hero_seat_id, hero_deck_name) \
             VALUES (?, ?, ?, 'Standard', 'win', 60, 5, 1, 1, 'Test')",
        )
        .bind(match_id)
        .bind(timestamp)
        .bind(timestamp)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn add_impact(pool: &Pool<Sqlite>, match_id: &str, grp_id: i64, combat_damage: i64) {
        sqlx::query(
            "INSERT INTO match_impactful_cards (match_id, grp_id, seat_id, max_hit, max_hit_combat, damage_combat, cards_drawn, titles) \
             VALUES (?, ?, 1, ?, ?, ?, 1, '[\"Honor\"]')",
        )
        .bind(match_id)
        .bind(grp_id)
        .bind(combat_damage)
        .bind(combat_damage)
        .bind(combat_damage)
        .execute(pool)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn triggers_bump_revision_only_for_relevant_changes() {
        let pool = test_pool().await;
        add_card(&pool, 101, "Goblin Guide").await;
        add_match(&pool, "m1", "2026-09-01T10:00:00").await;
        add_impact(&pool, "m1", 101, 7).await;
        let rev1 = get_leaderboard_revision(&pool).await.unwrap();
        assert!(rev1 > 0, "inserts should bump leaderboard revision");

        // Non-leaderboard match column update should not bump.
        sqlx::query("UPDATE matches SET opponent_name = 'Bob' WHERE id = 'm1'")
            .execute(&pool)
            .await
            .unwrap();
        let rev2 = get_leaderboard_revision(&pool).await.unwrap();
        assert_eq!(rev1, rev2);

        // Relevant update bumps.
        sqlx::query("UPDATE match_impactful_cards SET max_hit_combat = 9 WHERE grp_id = 101")
            .execute(&pool)
            .await
            .unwrap();
        let rev3 = get_leaderboard_revision(&pool).await.unwrap();
        assert!(rev3 > rev2);

        // No-op legacy migration-style update (same values) should not bump.
        sqlx::query("UPDATE match_impactful_cards SET max_hit = max_hit WHERE grp_id = 101")
            .execute(&pool)
            .await
            .unwrap();
        let rev4 = get_leaderboard_revision(&pool).await.unwrap();
        assert_eq!(rev3, rev4);
    }

    #[tokio::test]
    async fn snapshot_cache_skips_recompute_and_diffs_changes() {
        let pool = test_pool().await;
        add_card(&pool, 101, "Goblin Guide").await;
        add_match(&pool, "m1", "2026-09-01T10:00:00").await;
        add_impact(&pool, "m1", 101, 7).await;

        // First page refresh: no page baseline yet -> silent commit.
        let first = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert_eq!(first["changed"], false);
        assert_eq!(first["snapshot"]["combat_single_hit"][0]["value"], 7);
        let first_ts = first["computed_at"].as_str().unwrap().to_string();

        // Second refresh with no DB changes: instant cache path, same computed_at.
        let second = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert_eq!(second["changed"], false);
        assert_eq!(second["computed_at"].as_str().unwrap(), first_ts);

        // Add a match with cards that reorder the leaderboard.
        add_match(&pool, "m2", "2026-09-02T10:00:00").await;
        add_card(&pool, 102, "Lightning Bolt").await;
        add_card(&pool, 103, "Lava Spike").await;
        add_impact(&pool, "m2", 102, 20).await;
        add_impact(&pool, "m2", 103, 12).await;

        let third = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert_eq!(third["changed"], true);
        let moves = third["changes"]["categories"]["combat_single_hit"]["moves"]
            .as_array()
            .unwrap();
        let goblin = moves
            .iter()
            .find(|m| m["card_name"] == "Goblin Guide")
            .expect("Goblin Guide should have moved down");
        assert_eq!(goblin["from_rank"], 1);
        assert_eq!(goblin["to_rank"], 3);
        assert_eq!(goblin["rank_delta"], -2);
        let bolt = moves
            .iter()
            .find(|m| m["card_name"] == "Lightning Bolt")
            .expect("Lightning Bolt should be a new entrant");
        assert_eq!(bolt["is_new"], true);
        assert_eq!(bolt["to_rank"], 1);

        // Returning without changes: snapshot committed, no diff, no recompute.
        let fourth = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert_eq!(fourth["changed"], false);
        assert_eq!(
            fourth["changes"]["categories"].as_object().unwrap().len(),
            0
        );
        assert_eq!(fourth["computed_at"].as_str().unwrap(), third["computed_at"].as_str().unwrap());

        // Revision bumps but payload is identical (match outside cutoff):
        let old_match = "INSERT INTO matches (id, timestamp, date_str, format, result, duration_seconds, turns, going_first, hero_seat_id, hero_deck_name) \
                         VALUES ('old', '2020-01-01T00:00:00', '2020-01-01', 'Standard', 'win', 60, 5, 1, 1, 'Test')";
        sqlx::query(old_match).execute(&pool).await.unwrap();
        let fifth = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert_eq!(fifth["changed"], false);

        // Corrupt cache is treated as absent and transparently rebuilt.
        sqlx::query("UPDATE leaderboard_snapshots SET payload_json = '{broken' WHERE slot = 'live'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(load_leaderboard_snapshot(&pool, LEADERBOARD_SLOT_LIVE)
            .await
            .unwrap()
            .is_none());
        let sixth = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
        assert!(sixth["snapshot"]["combat_single_hit"].is_array());
    }

    #[test]
    fn diff_reports_rank_value_and_dropped_changes() {
        let old = serde_json::json!({
            "cat": [
                {"rank": 1, "grp_id": 1, "card_name": "Alpha", "value": 100},
                {"rank": 2, "grp_id": 2, "card_name": "Beta", "value": 80},
                {"rank": 3, "grp_id": 3, "card_name": "Gamma", "value": 50}
            ]
        });
        let new = serde_json::json!({
            "cat": [
                {"rank": 1, "grp_id": 2, "card_name": "Beta", "value": 120},
                {"rank": 2, "grp_id": 1, "card_name": "Alpha", "value": 100},
                {"rank": 3, "grp_id": 4, "card_name": "Delta", "value": 60}
            ]
        });
        let diff = diff_leaderboards(&old, &new);
        assert_eq!(diff["changed"], true);
        let moves = diff["categories"]["cat"]["moves"].as_array().unwrap();
        let beta = moves.iter().find(|m| m["card_name"] == "Beta").unwrap();
        assert_eq!(beta["rank_delta"], 1);
        assert_eq!(beta["value_delta"], 40);
        let alpha = moves.iter().find(|m| m["card_name"] == "Alpha").unwrap();
        assert_eq!(alpha["rank_delta"], -1);
        let delta = moves.iter().find(|m| m["card_name"] == "Delta").unwrap();
        assert_eq!(delta["is_new"], true);
        let gamma = moves.iter().find(|m| m["card_name"] == "Gamma").unwrap();
        assert_eq!(gamma["dropped"], true);
    }

    #[test]
    fn live_widget_refresh_does_not_consume_page_snapshot() {
        // Ensures the two-slot design preserves a pending page diff when the
        // dashboard refreshes the live slot first.
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let pool = test_pool().await;
            add_card(&pool, 101, "Goblin Guide").await;
            add_match(&pool, "m1", "2026-09-01T10:00:00").await;
            add_impact(&pool, "m1", 101, 7).await;
            let first = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
            assert_eq!(first["changed"], false);

            // New data arrives; dashboard refreshes the live slot only.
            add_match(&pool, "m2", "2026-09-02T10:00:00").await;
            add_card(&pool, 102, "Lightning Bolt").await;
            add_impact(&pool, "m2", 102, 20).await;
            let live = refresh_leaderboard_live_impl(&pool, false).await.unwrap();
            assert_eq!(live["snapshot"]["combat_single_hit"][0]["card_name"], "Lightning Bolt");

            // Leaderboards page still sees the old page baseline and animates the diff.
            let page = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
            assert_eq!(page["changed"], true);
            let moves = page["changes"]["categories"]["combat_single_hit"]["moves"]
                .as_array()
                .unwrap();
            assert!(moves.iter().any(|m| m["card_name"] == "Lightning Bolt" && m["is_new"] == true));

            // Next visit is clean.
            let again = refresh_leaderboards_page_impl(&pool, false).await.unwrap();
            assert_eq!(again["changed"], false);
        });
    }
}
