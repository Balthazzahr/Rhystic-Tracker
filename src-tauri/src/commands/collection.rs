use crate::db::DatabaseManager;
use crate::card_db;
use sqlx::Row;
use tauri::Manager;

#[tauri::command]
pub async fn get_card_info(grp_id: i64) -> Result<Option<card_db::CardMetadata>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    card_db::get_card_metadata(db.pool(), grp_id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_card_info_by_name(name: String) -> Result<Option<card_db::CardMetadata>, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    card_db::get_card_metadata_by_name(db.pool(), &name).await.map_err(|e| e.to_string())
}

/// Every printing of a card (by name) with per-printing set info, plus stats
/// aggregated across all printings: how many decks contain it, how often it was
/// an impactful card, and total/max damage dealt. Used by the card viewer's
/// set/art selector and the stats sidebar.
#[tauri::command]
pub async fn get_card_printings(name: String) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    card_printings_for_pool(db.pool(), name).await
}

/// Core of `get_card_printings` split out so tests can pass their own pool.
pub async fn card_printings_for_pool(
    pool: &sqlx::Pool<sqlx::Sqlite>,
    name: String,
) -> Result<serde_json::Value, String> {
    // Resolve alternate-title inputs (e.g. "Kirk, Alluring Upstart") to the
    // canonical card name shared by all printings of the card.
    let canonical_name: Option<String> = sqlx::query_scalar(
        r#"
        SELECT name FROM cards_cache
        WHERE name = ? OR alt_name = ?
        ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END, grp_id ASC
        LIMIT 1
        "#
    )
    .bind(&name)
    .bind(&name)
    .bind(&name)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    let lookup_name = canonical_name.as_deref().unwrap_or(name.as_str());

    // All printings of this card name in the local cache, joined with set metadata.
    // Each printing carries both its canonical primary_name (rules name) and the
    // per-printing display name (alt_name for Universes Beyond renamed printings),
    // plus that printing's owned count so the inspector can pick a sensible default.
    let printings_rows = sqlx::query(
        r#"
        SELECT c.grp_id, c.name as primary_name,
               NULLIF(c.alt_name, '') as alt_name,
               COALESCE(NULLIF(c.alt_name, ''), c.name) as name,
               COALESCE(cc.owned_count, 0) as printing_owned,
               c.mana_cost, c.cmc, c.colors, c.color_identity,
               c.set_code, c.rarity, c.card_type, c.collector_number,
               sm.name as set_name, sm.released_at as set_released_at
        FROM cards_cache c
        LEFT JOIN sets_metadata sm ON c.set_code = sm.set_code
        LEFT JOIN collection_cards cc ON cc.grp_id = c.grp_id
        WHERE c.name = ?
        ORDER BY sm.released_at DESC, c.set_code ASC, c.grp_id ASC
        "#
    )
    .bind(lookup_name)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    if printings_rows.is_empty() {
        return Ok(serde_json::json!({ "primary_name": lookup_name, "printings": [], "stats": null }));
    }

    let grp_ids: Vec<i64> = printings_rows.iter().map(|r| r.get::<i64, _>("grp_id")).collect();
    let placeholders = grp_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");

    // Decks containing this card (any printing), deduplicated when a deck holds
    // multiple printings of the same card. Keep decklist metadata so each row
    // in the inspector can show color identity + overall/cast game counts.
    let decks_sql = format!(
        r#"
        SELECT DISTINCT dl.deck_name as deck_name,
                        dl.commander_grp_id as commander_grp_id,
                        dl.cards_json as cards_json
        FROM deck_lists dl, json_each(dl.cards_json) je
        WHERE CAST(je.value->>'grp_id' AS INTEGER) IN ({})
        ORDER BY dl.deck_name
        "#,
        placeholders
    );
    let mut decks_q = sqlx::query(&decks_sql);
    for id in &grp_ids {
        decks_q = decks_q.bind(*id);
    }
    let deck_db_rows = decks_q.fetch_all(pool).await.map_err(|e| e.to_string())?;

    let mut deck_card_grps: std::collections::HashMap<String, Vec<i64>> =
        std::collections::HashMap::new();
    let mut needed_card_ids: std::collections::HashSet<i64> = std::collections::HashSet::new();
    for row in &deck_db_rows {
        let deck_name: String = row.get("deck_name");
        let commander_grp_id: Option<i64> = row.try_get("commander_grp_id").unwrap_or(None);
        if let Some(cmd) = commander_grp_id {
            if cmd > 0 {
                needed_card_ids.insert(cmd);
            }
        }
        let cards_json: String = row.try_get("cards_json").unwrap_or_default();
        let entries: Vec<serde_json::Value> =
            serde_json::from_str(&cards_json).unwrap_or_default();
        let grps: Vec<i64> = entries
            .iter()
            .filter_map(|e| e.get("grp_id").and_then(|v| v.as_i64()).filter(|g| *g > 0))
            .collect();
        if commander_grp_id.is_none() {
            for g in &grps {
                needed_card_ids.insert(*g);
            }
        }
        deck_card_grps.insert(deck_name, grps);
    }

    // Fetch color identities for commanders + cards needed by non-commander decks.
    let mut card_identity_map: std::collections::HashMap<i64, String> =
        std::collections::HashMap::new();
    let needed_ids: Vec<i64> = needed_card_ids.into_iter().collect();
    for chunk in needed_ids.chunks(400) {
        let chunk_placeholders = chunk.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT grp_id, COALESCE(color_identity, '') as color_identity              FROM cards_cache WHERE grp_id IN ({})",
            chunk_placeholders
        );
        let mut q = sqlx::query(&sql);
        for id in chunk {
            q = q.bind(*id);
        }
        for row in q.fetch_all(pool).await.map_err(|e| e.to_string())? {
            let gid: i64 = row.get("grp_id");
            let ci: String = row.try_get("color_identity").unwrap_or_default();
            card_identity_map.insert(gid, ci);
        }
    }

    let deck_names: Vec<String> = deck_db_rows
        .iter()
        .map(|row| row.get::<String, _>("deck_name"))
        .collect();
    let decks_list: Vec<String> = deck_names.clone();

    // Overall finished games + wins per deck (independent of whether this card was cast).
    let mut games_played_by_deck: std::collections::HashMap<String, (i64, i64)> =
        std::collections::HashMap::new();
    for row in sqlx::query(
        r#"
        SELECT hero_deck_name, COUNT(DISTINCT id) as games,
               COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0) as wins
        FROM matches
        WHERE result IN ('win', 'loss')
          AND hero_deck_name IS NOT NULL AND TRIM(hero_deck_name) != ''
        GROUP BY hero_deck_name
        "#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?
    {
        let name: String = row.get("hero_deck_name");
        let games: i64 = row.get("games");
        let wins: i64 = row.get("wins");
        games_played_by_deck.insert(name, (games, wins));
    }

    // Per-deck cast games / wins / total cast events for this card.
    let cast_rows_sql = format!(
        r#"
        SELECT m.hero_deck_name, m.id, m.result, COUNT(*) as casts
        FROM match_turn_events e
        JOIN matches m ON m.id = e.match_id AND e.seat_id = m.hero_seat_id
        WHERE e.event_type = 'play'
          AND e.grp_id IN ({})
          AND m.result IN ('win', 'loss')
          AND m.hero_deck_name IS NOT NULL AND TRIM(m.hero_deck_name) != ''
        GROUP BY m.hero_deck_name, m.id, m.result
        "#,
        placeholders
    );
    let mut cast_rows_q = sqlx::query(&cast_rows_sql);
    for id in &grp_ids {
        cast_rows_q = cast_rows_q.bind(*id);
    }
    let mut cast_by_deck: std::collections::HashMap<String, (i64, i64, i64)> =
        std::collections::HashMap::new();
    for row in cast_rows_q.fetch_all(pool).await.map_err(|e| e.to_string())? {
        let name: String = row.get("hero_deck_name");
        let result: String = row.get("result");
        let casts: i64 = row.get("casts");
        let entry = cast_by_deck.entry(name).or_insert((0, 0, 0));
        entry.0 += 1; // games with at least one cast
        if result == "win" {
            entry.1 += 1;
        }
        entry.2 += casts; // total cast events (including recasts)
    }

    let to_color_vec = |present: [bool; 5]| -> Vec<String> {
        ["W", "U", "B", "R", "G"]
            .iter()
            .enumerate()
            .filter(|(i, _)| present[*i])
            .map(|(_, c)| c.to_string())
            .collect()
    };
    let mut deck_rows: Vec<serde_json::Value> = Vec::new();
    let mut deck_overall_games: i64 = 0;
    let mut deck_overall_wins: i64 = 0;
    for row in &deck_db_rows {
        let deck_name: String = row.get("deck_name");
        let commander_grp_id: Option<i64> = row.try_get("commander_grp_id").unwrap_or(None);
        let mut present = [false; 5];
        if let Some(cmd) = commander_grp_id {
            if let Some(ci) = card_identity_map.get(&cmd) {
                for ch in ci.chars() {
                    match ch {
                        '1' | 'W' | 'w' => present[0] = true,
                        '2' | 'U' | 'u' => present[1] = true,
                        '3' | 'B' | 'b' => present[2] = true,
                        '4' | 'R' | 'r' => present[3] = true,
                        '5' | 'G' | 'g' => present[4] = true,
                        _ => {}
                    }
                }
            }
        } else if let Some(grps) = deck_card_grps.get(&deck_name) {
            for gid in grps {
                if let Some(ci) = card_identity_map.get(gid) {
                    for ch in ci.chars() {
                        match ch {
                            '1' | 'W' | 'w' => present[0] = true,
                            '2' | 'U' | 'u' => present[1] = true,
                            '3' | 'B' | 'b' => present[2] = true,
                            '4' | 'R' | 'r' => present[3] = true,
                            '5' | 'G' | 'g' => present[4] = true,
                            _ => {}
                        }
                    }
                }
            }
        }
        let colors = to_color_vec(present);
        let (games_played, games_won) = games_played_by_deck
            .get(&deck_name)
            .copied()
            .unwrap_or((0, 0));
        deck_overall_games += games_played;
        deck_overall_wins += games_won;
        let (cast_games, cast_wins, times_cast) = cast_by_deck
            .get(&deck_name)
            .copied()
            .unwrap_or((0, 0, 0));
        let cast_win_rate = if cast_games > 0 {
            ((cast_wins as f64 / cast_games as f64) * 100.0).round() as i64
        } else {
            0
        };
        deck_rows.push(serde_json::json!({
            "name": deck_name,
            "colors": colors,
            "games_played": games_played,
            "wins": games_won,
            "losses": (games_played - games_won).max(0),
            "times_cast": times_cast,
            "cast_games": cast_games,
            "cast_wins": cast_wins,
            "cast_losses": cast_games - cast_wins,
            "cast_win_rate": cast_win_rate,
        }));
    }
    let deck_overall_losses = (deck_overall_games - deck_overall_wins).max(0);
    let deck_overall_win_rate = if deck_overall_games > 0 {
        ((deck_overall_wins as f64 / deck_overall_games as f64) * 100.0).round() as i64
    } else {
        0
    };
    // Most-played decks first; tie-break by most casts of this card, then name.
    deck_rows.sort_by(|a, b| {
        let ag = a["games_played"].as_i64().unwrap_or(0);
        let bg = b["games_played"].as_i64().unwrap_or(0);
        let ac = a["times_cast"].as_i64().unwrap_or(0);
        let bc = b["times_cast"].as_i64().unwrap_or(0);
        let an = a["name"].as_str().unwrap_or("");
        let bn = b["name"].as_str().unwrap_or("");
        bg.cmp(&ag)
            .then_with(|| bc.cmp(&ac))
            .then_with(|| an.cmp(bn))
    });

    // Damage stats aggregated across all printings (PLAYER ONLY). Kept separate
    // from the finished/played impactful-match condition so repeated turn events
    // can never duplicate damage rows.
    let impactful_sql = format!(
        r#"
        SELECT COALESCE(SUM(i.total_damage), 0) as total_damage,
               COALESCE(MAX(i.max_hit), 0) as max_hit,
               COALESCE(SUM(i.damage_to_player), 0) as damage_to_player,
               COALESCE(SUM(i.damage_to_permanents), 0) as damage_to_permanents,
               COALESCE(SUM(i.damage_combat), 0) as damage_combat,
               COALESCE(SUM(i.damage_spell), 0) as damage_spell
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        WHERE i.grp_id IN ({}) AND i.seat_id = m.hero_seat_id
        "#,
        placeholders
    );
    let mut impactful_q = sqlx::query_as::<_, (i64, i64, i64, i64, i64, i64)>(&impactful_sql);
    for id in &grp_ids {
        impactful_q = impactful_q.bind(*id);
    }
    let impactful = impactful_q.fetch_one(pool).await.map_err(|e| e.to_string())?;

    // Distinct finished matches where the player played the card and it was
    // impactful. Uses EXISTS for the played condition so impactful rows/damage
    // are never multiplied by repeated cast events.
    let impactful_matches_sql = format!(
        r#"
        SELECT COUNT(DISTINCT i.match_id) as times_impactful
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        WHERE i.grp_id IN ({}) AND i.seat_id = m.hero_seat_id
          AND m.result IN ('win', 'loss')
          AND EXISTS (
              SELECT 1
              FROM match_turn_events e
              WHERE e.match_id = m.id
                AND e.event_type = 'play'
                AND e.grp_id IN ({})
                AND e.seat_id = m.hero_seat_id
          )
        "#,
        placeholders, placeholders
    );
    let mut impactful_matches_q = sqlx::query_scalar::<_, i64>(&impactful_matches_sql);
    for id in &grp_ids {
        impactful_matches_q = impactful_matches_q.bind(*id);
    }
    for id in &grp_ids {
        impactful_matches_q = impactful_matches_q.bind(*id);
    }
    let times_impactful = impactful_matches_q
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;

    // Matches played + win rate when played (PLAYER ONLY): count distinct
    // finished matches where this card was played by the player, and how many
    // of those were wins. Deduplicate casts before aggregating.
    let played_sql = format!(
        r#"
        SELECT COUNT(*) as matches_played,
               COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0) as wins_when_played
        FROM (
            SELECT DISTINCT m.id, m.result
            FROM matches m
            JOIN match_turn_events e ON m.id = e.match_id
            WHERE e.event_type = 'play' AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
              AND m.result IN ('win', 'loss')
        ) played
        "#,
        placeholders
    );
    let mut played_q = sqlx::query_as::<_, (i64, i64)>(&played_sql);
    for id in &grp_ids {
        played_q = played_q.bind(*id);
    }
    let (matches_played, wins_when_played) = played_q.fetch_one(pool).await.unwrap_or((0, 0));

    // Turn cast distribution (rounds 1 through 6+) (PLAYER ONLY):
    // In MTGA, turn_number is incremented for every half-turn (Turn 1 = Player 1 Turn 1, Turn 2 = Player 2 Turn 1, etc.).
    // We map this to game rounds: round = (turn_number + 1) / 2 so "Turn 3" matches Player Round 3.
    let turn_dist_sql = format!(
        r#"
        SELECT ((e.turn_number + 1) / 2) as game_round, COUNT(*) as cnt
        FROM match_turn_events e
        JOIN matches m ON e.match_id = m.id
        WHERE e.event_type = 'play' AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
        GROUP BY game_round
        ORDER BY game_round ASC
        "#,
        placeholders
    );
    let mut turn_dist_q = sqlx::query_as::<_, (i64, i64)>(&turn_dist_sql);
    for id in &grp_ids {
        turn_dist_q = turn_dist_q.bind(*id);
    }
    let turn_rows = turn_dist_q.fetch_all(pool).await.unwrap_or_default();
    let mut turn_distribution: Vec<serde_json::Value> = Vec::new();
    let mut total_cast_turns = 0f64;
    let mut total_casts = 0f64;
    for (rnd, cnt) in turn_rows {
        total_cast_turns += (rnd as f64) * (cnt as f64);
        total_casts += cnt as f64;
        turn_distribution.push(serde_json::json!({
            "turn": rnd,
            "count": cnt,
        }));
    }
    let avg_cast_turn = if total_casts > 0.0 {
        (total_cast_turns / total_casts * 10.0).round() / 10.0
    } else {
        0.0
    };

    // Best performing deck (PLAYER ONLY):
    let best_deck_sql = format!(
        r#"
        SELECT m.hero_deck_name,
               COUNT(DISTINCT m.id) as deck_matches,
               COUNT(DISTINCT CASE WHEN m.result = 'win' THEN m.id END) as deck_wins
        FROM matches m
        JOIN match_turn_events e ON m.id = e.match_id
        WHERE e.event_type = 'play' AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
          AND m.hero_deck_name IS NOT NULL AND m.hero_deck_name != ''
          AND m.result IN ('win', 'loss')
        GROUP BY m.hero_deck_name
        HAVING deck_matches >= 1
        ORDER BY (CAST(deck_wins AS FLOAT) / deck_matches) DESC, deck_matches DESC
        LIMIT 1
        "#,
        placeholders
    );
    let mut best_deck_q = sqlx::query_as::<_, (String, i64, i64)>(&best_deck_sql);
    for id in &grp_ids {
        best_deck_q = best_deck_q.bind(*id);
    }
    let best_deck = match best_deck_q.fetch_optional(pool).await {
        Ok(row) => row.map(|(name, m_cnt, w_cnt)| {
            let wr = if m_cnt > 0 { (w_cnt as f64 / m_cnt as f64) * 100.0 } else { 0.0 };
            serde_json::json!({
                "name": name,
                "matches": m_cnt,
                "wins": w_cnt,
                "win_rate": wr.round() as i64,
            })
        }),
        Err(e) => {
            eprintln!("[CARD_INSPECTOR] best deck query failed: {e}");
            None
        }
    };

    let printings: Vec<serde_json::Value> = printings_rows.iter().map(|r| {
        let raw_cmc: i64 = r.get("cmc");
        let mana_cost: Option<String> = r.get("mana_cost");
        let cmc = if raw_cmc == 0 { card_db::parse_mtga_cmc(mana_cost.as_deref().unwrap_or("")) } else { raw_cmc };
        serde_json::json!({
            "grp_id": r.get::<i64, _>("grp_id"),
            "name": r.get::<Option<String>, _>("name"),
            "primary_name": r.get::<Option<String>, _>("primary_name"),
            "alt_name": r.get::<Option<String>, _>("alt_name"),
            "owned_count": r.get::<i64, _>("printing_owned").clamp(0, 4),
            "mana_cost": mana_cost,
            "cmc": cmc,
            "colors": r.get::<Option<String>, _>("colors"),
            "color_identity": r.get::<Option<String>, _>("color_identity"),
            "set_code": r.get::<Option<String>, _>("set_code"),
            "set_name": r.get::<Option<String>, _>("set_name"),
            "set_released_at": r.get::<Option<String>, _>("set_released_at"),
            "rarity": r.get::<i64, _>("rarity"),
            "card_type": r.get::<Option<String>, _>("card_type"),
            "collector_number": r.get::<Option<String>, _>("collector_number"),
        })
    }).collect();

    let win_rate = if matches_played > 0 {
        ((wins_when_played as f64 / matches_played as f64) * 100.0).round() as i64
    } else {
        0
    };

    // Owned copies across printings (capped at 4)
    let owned_sql = format!(
        r#"
        SELECT COALESCE(SUM(owned_count), 0) as total_owned
        FROM collection_cards
        WHERE grp_id IN ({})
        "#,
        placeholders
    );
    let mut owned_q = sqlx::query_as::<_, (i64,)>(&owned_sql);
    for id in &grp_ids {
        owned_q = owned_q.bind(*id);
    }
    let (total_owned,) = owned_q.fetch_one(pool).await.unwrap_or((0,));
    let owned_count = total_owned.min(4);

    // Mulligan statistics (PLAYER ONLY)
    let mulligan_stats_sql = format!(
        r#"
        SELECT
            COALESCE(SUM(CASE WHEN e.event_type = 'draw' AND e.turn_number = 0 THEN 1 ELSE 0 END), 0) as times_kept,
            COALESCE(SUM(CASE WHEN e.event_type = 'mulligan' THEN 1 ELSE 0 END), 0) as times_mulliganed,
            COALESCE(SUM(CASE WHEN e.event_type = 'bottom' THEN 1 ELSE 0 END), 0) as times_bottomed
        FROM match_turn_events e
        JOIN matches m ON e.match_id = m.id
        WHERE e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
        "#,
        placeholders
    );
    let mut mul_q = sqlx::query_as::<_, (i64, i64, i64)>(&mulligan_stats_sql);
    for id in &grp_ids {
        mul_q = mul_q.bind(*id);
    }
    let (times_kept, times_mulliganed, times_bottomed) = mul_q.fetch_one(pool).await.unwrap_or((0, 0, 0));

    let total_seen_openers = times_kept + times_mulliganed;
    let keep_rate = if total_seen_openers > 0 {
        ((times_kept as f64 / total_seen_openers as f64) * 100.0).round() as i64
    } else {
        0
    };

    // Opening hand win rate (wins when card was kept in turn 0)
    let opener_wr_sql = format!(
        r#"
        SELECT COUNT(*) as opener_matches,
               COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0) as opener_wins
        FROM (
            SELECT DISTINCT m.id, m.result
            FROM matches m
            JOIN match_turn_events e ON m.id = e.match_id
            WHERE e.event_type = 'draw' AND e.turn_number = 0
              AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
              AND m.result IN ('win', 'loss')
        ) opener
        "#,
        placeholders
    );
    let mut op_wr_q = sqlx::query_as::<_, (i64, i64)>(&opener_wr_sql);
    for id in &grp_ids {
        op_wr_q = op_wr_q.bind(*id);
    }
    let (opener_matches, opener_wins) = op_wr_q.fetch_one(pool).await.unwrap_or((0, 0));
    let opener_win_rate = if opener_matches > 0 {
        ((opener_wins as f64 / opener_matches as f64) * 100.0).round() as i64
    } else {
        0
    };

    // Lifetime achievement titles from match_impactful_cards
    let titles_sql = format!(
        r#"
        SELECT i.titles, m.timestamp as match_timestamp, m.id as match_id
        FROM match_impactful_cards i
        JOIN matches m ON i.match_id = m.id
        WHERE i.grp_id IN ({}) AND i.seat_id = m.hero_seat_id AND m.timestamp >= '2026-08-23T06:30:00' AND i.titles IS NOT NULL AND i.titles != '' AND i.titles != '[]'
        ORDER BY m.timestamp ASC
        "#,
        placeholders
    );
    let mut titles_q = sqlx::query_as::<_, (String, Option<String>, Option<String>)>(&titles_sql);
    for id in &grp_ids {
        titles_q = titles_q.bind(*id);
    }
    let title_rows = titles_q.fetch_all(pool).await.unwrap_or_default();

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

    let mut lifetime_titles: std::collections::HashMap<String, serde_json::Value> = std::collections::HashMap::new();
    for (t_json, match_timestamp, match_id) in title_rows {
        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&t_json) {
            for raw in parsed {
                if raw.is_empty() { continue; }
                let (clean_title, tier) = parse_title_and_tier(&raw);
                let key = if raw.contains('(') {
                    raw.clone()
                } else {
                    let mut chars = tier.chars();
                    let tier_cap = match chars.next() {
                        None => String::new(),
                        Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
                    };
                    format!("{} ({})", clean_title, tier_cap)
                };

                if !lifetime_titles.contains_key(&key) && !lifetime_titles.contains_key(&raw) {
                    lifetime_titles.insert(key, serde_json::json!({
                        "count": 1,
                        "title": clean_title,
                        "tier": tier,
                        "achieved_at": match_timestamp,
                        "match_id": match_id
                    }));
                }
            }
        }
    }

    Ok(serde_json::json!({
        "primary_name": lookup_name,
        "printings": printings,
        "stats": {
            "owned_count": owned_count,
            "deck_count": decks_list.len(),
            "decks": decks_list,
            "deck_rows": deck_rows,
            "deck_overall_win_rate": {
                "wins": deck_overall_wins,
                "losses": deck_overall_losses,
                "total": deck_overall_games,
                "win_rate": deck_overall_win_rate,
            },
            "matches_played": matches_played,
            "wins_when_played": wins_when_played,
            "losses_when_played": matches_played.saturating_sub(wins_when_played),
            "win_rate": win_rate,
            "times_impactful": times_impactful,
            "total_damage": impactful.0,
            "max_hit": impactful.1,
            "damage_to_player": impactful.2,
            "damage_to_permanents": impactful.3,
            "damage_combat": impactful.4,
            "damage_spell": impactful.5,
            "turn_distribution": turn_distribution,
            "avg_cast_turn": avg_cast_turn,
            "best_deck": best_deck,
            "mulligan_stats": {
                "times_kept": times_kept,
                "times_mulliganed": times_mulliganed,
                "keep_rate": keep_rate,
                "times_bottomed": times_bottomed,
                "opener_matches": opener_matches,
                "opener_wins": opener_wins,
                "opener_win_rate": opener_win_rate,
            },
            "lifetime_titles": lifetime_titles,
        },
    }))
}


fn canonical_color_key(colors: &str) -> String {
    let mut present = [false; 5];
    for token in colors.split(|c: char| c == ',' || c.is_whitespace()) {
        let t = token.trim().to_ascii_uppercase();
        if t.is_empty() {
            continue;
        }
        match t.as_str() {
            "1" => present[0] = true,
            "2" => present[1] = true,
            "3" => present[2] = true,
            "4" => present[3] = true,
            "5" => present[4] = true,
            _ => {
                for ch in t.chars() {
                    match ch {
                        'W' => present[0] = true,
                        'U' => present[1] = true,
                        'B' => present[2] = true,
                        'R' => present[3] = true,
                        'G' => present[4] = true,
                        _ => {}
                    }
                }
            }
        }
    }
    let order = ['W', 'U', 'B', 'R', 'G'];
    let mut key = String::new();
    for (i, ch) in order.iter().enumerate() {
        if present[i] {
            key.push(*ch);
        }
    }
    key
}

fn color_key_label(key: &str) -> String {
    match key {
        "" => "Colorless".to_string(),
        "W" => "White".to_string(),
        "U" => "Blue".to_string(),
        "B" => "Black".to_string(),
        "R" => "Red".to_string(),
        "G" => "Green".to_string(),
        _ => "Multicolor".to_string(),
    }
}

fn rarity_label(rarity: i64) -> String {
    match rarity {
        1 => "Land",
        2 => "Common",
        3 => "Uncommon",
        4 => "Rare",
        5 => "Mythic",
        _ => "Unknown",
    }
    .to_string()
}

fn is_basic_land_type(card_type: &str) -> bool {
    let lower = card_type.to_ascii_lowercase();
    lower.contains("basic") && lower.contains("land")
}

fn wildcard_rarity_key(rarity: i64, is_basic_land: bool) -> Option<&'static str> {
    if is_basic_land {
        return None;
    }
    match rarity {
        1 | 2 => Some("common"),
        3 => Some("uncommon"),
        4 => Some("rare"),
        5 => Some("mythic"),
        _ => None,
    }
}

fn guild_name_for_pair(pair: &str) -> &'static str {
    match pair.to_ascii_uppercase().as_str() {
        "WU" | "UW" => "Azorius",
        "UB" | "BU" => "Dimir",
        "BR" | "RB" => "Rakdos",
        "RG" | "GR" => "Gruul",
        "GW" | "WG" => "Selesnya",
        "WB" | "BW" => "Orzhov",
        "UR" | "RU" => "Izzet",
        "BG" | "GB" => "Golgari",
        "RW" | "WR" => "Boros",
        "GU" | "UG" => "Simic",
        _ => "Pair",
    }
}

fn wl_json(wins: i64, games: i64) -> serde_json::Value {
    let losses = (games - wins).max(0);
    let wr = if games > 0 {
        ((wins as f64 / games as f64) * 100.0).round() as i64
    } else {
        0
    };
    serde_json::json!({
        "games": games,
        "wins": wins,
        "losses": losses,
        "win_rate": wr,
    })
}

/// New Card Inspector aggregate stats (Stage 4). Every query is bounded by the
/// card's printing grp_ids; the list is not capped (cards can have many printings).
pub async fn card_inspector_stats_for_pool(
    pool: &sqlx::Pool<sqlx::Sqlite>,
    grp_ids: Vec<i64>,
    include_details: bool,
    include_play_stats: bool,
) -> Result<serde_json::Value, String> {
    let mut ids: Vec<i64> = grp_ids.into_iter().filter(|id| *id > 0).collect();
    ids.sort_unstable();
    ids.dedup();
    let placeholders = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");

    // ---- Card column lightweight data: First seen + Wildcard help ----------
    let first_seen: Option<String> = if ids.is_empty() {
        None
    } else {
        let sql = format!(
            "SELECT MIN(first_seen_at) FROM collection_cards \
             WHERE grp_id IN ({}) AND first_seen_at IS NOT NULL AND first_seen_at != ''",
            placeholders
        );
        let mut q = sqlx::query_scalar::<_, Option<String>>(&sql);
        for id in &ids {
            q = q.bind(*id);
        }
        q.fetch_one(pool).await.map_err(|e| e.to_string())?
    };

    let mut owned_count = 0i64;
    let mut is_basic_land = false;
    let mut card_rarity = 0i64;
    let mut card_colors = String::new();
    if !ids.is_empty() {
        let owned_sql = format!(
            "SELECT COALESCE(SUM(owned_count), 0) FROM collection_cards WHERE grp_id IN ({})",
            placeholders
        );
        let mut owned_q = sqlx::query_scalar::<_, i64>(&owned_sql);
        for id in &ids {
            owned_q = owned_q.bind(*id);
        }
        let total_owned = owned_q.fetch_one(pool).await.map_err(|e| e.to_string())?;
        owned_count = total_owned.clamp(0, 4);

        let meta_sql = format!(
            "SELECT rarity, card_type, COALESCE(colors, '') as colors \
             FROM cards_cache WHERE grp_id IN ({}) ORDER BY grp_id ASC LIMIT 1",
            placeholders
        );
        let mut meta_q = sqlx::query(&meta_sql);
        for id in &ids {
            meta_q = meta_q.bind(*id);
        }
        if let Some(row) = meta_q.fetch_optional(pool).await.map_err(|e| e.to_string())? {
            card_rarity = row.try_get::<i64, _>("rarity").unwrap_or(0);
            let card_type = row.try_get::<Option<String>, _>("card_type").unwrap_or(None).unwrap_or_default();
            is_basic_land = is_basic_land_type(&card_type);
            card_colors = row.try_get::<String, _>("colors").unwrap_or_default();
        }
    }

    let wildcard_rarity = wildcard_rarity_key(card_rarity, is_basic_land);
    let wildcards_held: Option<i64> = if wildcard_rarity.is_some() {
        let row = sqlx::query(
            "SELECT wc_common, wc_uncommon, wc_rare, wc_mythic \
             FROM player_economy_snapshots ORDER BY id DESC LIMIT 1",
        )
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;
        row.and_then(|r| match wildcard_rarity {
            Some("common") => r.try_get::<i64, _>("wc_common").ok(),
            Some("uncommon") => r.try_get::<i64, _>("wc_uncommon").ok(),
            Some("rare") => r.try_get::<i64, _>("wc_rare").ok(),
            Some("mythic") => r.try_get::<i64, _>("wc_mythic").ok(),
            _ => None,
        })
    } else {
        None
    };
    let wildcard_help = serde_json::json!({
        "owned_count": owned_count,
        "copies_missing": (4 - owned_count).max(0),
        "is_basic_land": is_basic_land,
        "rarity": wildcard_rarity,
        "wildcards_held": wildcards_held,
    });

    // ---- Details/play stats data ------------------------------------------
    let mut total_deck_count = 0i64;
    let mut deck_stats: Vec<serde_json::Value> = Vec::new();
    let mut mvp_deck: Option<serde_json::Value> = None;
    let mut overall = serde_json::json!({"wins": 0, "losses": 0, "total": 0, "win_rate": 0});
    let mut last_results: Vec<serde_json::Value> = Vec::new();
    let mut last_played: Option<String> = None;
    let mut play_vs_draw = serde_json::json!({
        "going_first": wl_json(0, 0),
        "going_second": wl_json(0, 0),
    });
    let mut faced_against = wl_json(0, 0);
    let mut not_cast = wl_json(0, 0);
    let mut draft_picks = serde_json::json!({
        "count": 0,
        "average_pick": serde_json::Value::Null,
    });
    let mut draft_contexts: Vec<serde_json::Value> = Vec::new();

    if !ids.is_empty() && (include_details || include_play_stats) {
        total_deck_count = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM deck_lists")
            .fetch_one(pool)
            .await
            .map_err(|e| e.to_string())?;

        let deck_stats_sql = format!(
            r#"
            SELECT hero_deck_name, COUNT(*) as games,
                   CAST(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS INTEGER) as wins
            FROM (
                SELECT DISTINCT m.id, m.result, m.hero_deck_name
                FROM matches m
                WHERE m.result IN ('win', 'loss')
                  AND m.hero_deck_name IS NOT NULL AND TRIM(m.hero_deck_name) != ''
                  AND EXISTS (
                      SELECT 1 FROM match_turn_events e
                      WHERE e.match_id = m.id AND e.event_type = 'play'
                        AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
                  )
            ) played
            GROUP BY hero_deck_name
            ORDER BY (CAST(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS FLOAT) / COUNT(*)) DESC,
                     COUNT(*) DESC, hero_deck_name ASC
            "#,
            placeholders
        );
        let mut dq = sqlx::query_as::<_, (String, i64, i64)>(&deck_stats_sql);
        for id in &ids {
            dq = dq.bind(*id);
        }
        for (name, games, wins) in dq.fetch_all(pool).await.map_err(|e| e.to_string())? {
            let losses = (games - wins).max(0);
            let win_rate = if games > 0 {
                ((wins as f64 / games as f64) * 100.0).round() as i64
            } else {
                0
            };
            let entry = serde_json::json!({
                "name": name,
                "games": games,
                "wins": wins,
                "losses": losses,
                "win_rate": win_rate,
                "small_sample": games < 5,
            });
            if games >= 5 && mvp_deck.is_none() {
                mvp_deck = Some(entry.clone());
            }
            deck_stats.push(entry);
        }
    }

    if !ids.is_empty() && include_play_stats {
        // Overall win rate (all finished matches)
        let (overall_wins, overall_losses) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0), \
                    COALESCE(SUM(CASE WHEN result = 'loss' THEN 1 ELSE 0 END), 0) \
             FROM matches WHERE result IN ('win', 'loss')",
        )
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;
        let overall_total = overall_wins + overall_losses;
        let overall_wr = if overall_total > 0 {
            ((overall_wins as f64 / overall_total as f64) * 100.0).round() as i64
        } else {
            0
        };
        overall = serde_json::json!({
            "wins": overall_wins,
            "losses": overall_losses,
            "total": overall_total,
            "win_rate": overall_wr,
        });

        // Last 10 results + last played (distinct finished matches where played)
        let last_sql = format!(
            r#"
            SELECT m.id, m.result, m.timestamp, m.going_first, m.hero_deck_name
            FROM matches m
            WHERE m.result IN ('win', 'loss')
              AND EXISTS (
                  SELECT 1 FROM match_turn_events e
                  WHERE e.match_id = m.id AND e.event_type = 'play'
                    AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
              )
            GROUP BY m.id
            ORDER BY m.timestamp DESC, m.id DESC
            LIMIT 10
            "#,
            placeholders
        );
        let mut lq = sqlx::query(&last_sql);
        for id in &ids {
            lq = lq.bind(*id);
        }
        for row in lq.fetch_all(pool).await.map_err(|e| e.to_string())? {
            let timestamp: String = row.try_get("timestamp").unwrap_or_default();
            if last_played.is_none() {
                last_played = Some(timestamp.clone());
            }
            let going_first_raw: Option<i64> = row.try_get("going_first").unwrap_or(None);
            last_results.push(serde_json::json!({
                "match_id": row.try_get::<String, _>("id").unwrap_or_default(),
                "result": row.try_get::<String, _>("result").unwrap_or_default(),
                "timestamp": timestamp,
                "going_first": going_first_raw.map(|v| v != 0),
                "hero_deck_name": row.try_get::<Option<String>, _>("hero_deck_name").unwrap_or(None),
            }));
        }

        // Play vs draw win rate (finished played matches)
        let pvd_sql = format!(
            r#"
            SELECT
                COALESCE(SUM(CASE WHEN going_first = 1 THEN 1 ELSE 0 END), 0) as first_games,
                COALESCE(SUM(CASE WHEN going_first = 1 AND result = 'win' THEN 1 ELSE 0 END), 0) as first_wins,
                COALESCE(SUM(CASE WHEN going_first = 0 THEN 1 ELSE 0 END), 0) as second_games,
                COALESCE(SUM(CASE WHEN going_first = 0 AND result = 'win' THEN 1 ELSE 0 END), 0) as second_wins
            FROM (
                SELECT DISTINCT m.id, m.result, m.going_first
                FROM matches m
                WHERE m.result IN ('win', 'loss')
                  AND EXISTS (
                      SELECT 1 FROM match_turn_events e
                      WHERE e.match_id = m.id AND e.event_type = 'play'
                        AND e.grp_id IN ({}) AND e.seat_id = m.hero_seat_id
                  )
            ) played
            "#,
            placeholders
        );
        let mut pq = sqlx::query_as::<_, (i64, i64, i64, i64)>(&pvd_sql);
        for id in &ids {
            pq = pq.bind(*id);
        }
        let (first_games, first_wins, second_games, second_wins) =
            pq.fetch_one(pool).await.map_err(|e| e.to_string())?;
        play_vs_draw = serde_json::json!({
            "going_first": wl_json(first_wins, first_games),
            "going_second": wl_json(second_wins, second_games),
        });

        // Faced against you (opponent card)
        let faced_sql = format!(
            "SELECT COUNT(DISTINCT m.id), \
                    COUNT(DISTINCT CASE WHEN m.result = 'win' THEN m.id END) \
             FROM match_cards mc JOIN matches m ON m.id = mc.match_id \
             WHERE mc.is_opponent = 1 AND mc.grp_id IN ({}) \
               AND m.result IN ('win', 'loss')",
            placeholders
        );
        let mut fq = sqlx::query_as::<_, (i64, i64)>(&faced_sql);
        for id in &ids {
            fq = fq.bind(*id);
        }
        let (faced_games, faced_wins) = fq.fetch_one(pool).await.map_err(|e| e.to_string())?;
        faced_against = wl_json(faced_wins, faced_games);

        // WR not cast: finished matches whose hero decklist contains this card
        // but where the player never cast/played it in that match.
        //
        // Restrict to matches with hero turn-event coverage. Legacy matches
        // imported before match_turn_events existed (or any match where the
        // play-by-play tracker was not active for the hero) have no event rows
        // at all, so treating a missing play event as "not cast" would misclassify
        // every untracked historical game as a non-cast game.
        let not_cast_sql = format!(
            r#"
            SELECT COUNT(*), COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0)
            FROM (
                SELECT DISTINCT m.id, m.result
                FROM matches m
                JOIN deck_lists dl ON m.hero_deck_name = dl.deck_name
                JOIN json_each(dl.cards_json) je
                WHERE m.result IN ('win', 'loss')
                  AND CAST(je.value->>'grp_id' AS INTEGER) IN ({})
                  AND EXISTS (
                      SELECT 1 FROM match_turn_events tracked
                      WHERE tracked.match_id = m.id
                        AND tracked.seat_id = m.hero_seat_id
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM match_turn_events e
                      WHERE e.match_id = m.id AND e.event_type = 'play'
                        AND e.seat_id = m.hero_seat_id AND e.grp_id IN ({})
                  )
            ) not_cast
            "#,
            placeholders, placeholders
        );
        let mut ncq = sqlx::query_as::<_, (i64, i64)>(&not_cast_sql);
        for id in &ids {
            ncq = ncq.bind(*id);
        }
        for id in &ids {
            ncq = ncq.bind(*id);
        }
        let (not_cast_games, not_cast_wins) =
            ncq.fetch_one(pool).await.map_err(|e| e.to_string())?;
        not_cast = wl_json(not_cast_wins, not_cast_games);

        // Your draft picks (excluding simulated sessions)
        let picks_sql = format!(
            "SELECT COUNT(*), AVG(p.pick_number) \
             FROM draft_picks p JOIN draft_sessions s ON s.draft_id = p.draft_id \
             WHERE s.is_simulated = 0 \
               AND EXISTS ( \
                   SELECT 1 FROM json_each(p.picked_grp_ids_json) je \
                   WHERE CAST(je.value AS INTEGER) IN ({}) \
               )",
            placeholders
        );
        let mut pkq = sqlx::query_as::<_, (i64, Option<f64>)>(&picks_sql);
        for id in &ids {
            pkq = pkq.bind(*id);
        }
        let (pick_count, avg_pick) = pkq.fetch_one(pool).await.map_err(|e| e.to_string())?;
        draft_picks = serde_json::json!({
            "count": pick_count,
            "average_pick": avg_pick,
        });

        // Draft contexts (set average, rank among same color+rarity, per-pair card GIH WR)
        let ctx_sql = format!(
            r#"
            SELECT DISTINCT s.id, s.expansion, s.format, s.dataset_date,
                   s.is_test_fixture, s.mean_gih_wr
            FROM draft_ratings_snapshots s
            JOIN draft_card_ratings r ON r.snapshot_id = s.id
            WHERE s.color_filter = 'ALL' AND r.grp_id IN ({})
            ORDER BY s.is_test_fixture ASC, s.dataset_date DESC, s.expansion ASC, s.format ASC
            "#,
            placeholders
        );
        let mut cq = sqlx::query(&ctx_sql);
        for id in &ids {
            cq = cq.bind(*id);
        }
        let snapshots = cq.fetch_all(pool).await.map_err(|e| e.to_string())?;
        for snap in snapshots {
            let snap_id: i64 = snap.try_get("id").unwrap_or(0);
            let expansion: String = snap.try_get("expansion").unwrap_or_default();
            let format: String = snap.try_get("format").unwrap_or_default();
            let dataset_date: String = snap.try_get("dataset_date").unwrap_or_default();
            let is_test_fixture: bool = snap.try_get::<i64, _>("is_test_fixture").unwrap_or(0) != 0;
            let mean_gih_wr: Option<f64> = snap.try_get("mean_gih_wr").unwrap_or(None);

            let target_sql = format!(
                r#"
                SELECT r.grp_id, r.gih_wr, r.gih_games, c.colors, c.rarity, c.card_type
                FROM draft_card_ratings r
                LEFT JOIN cards_cache c ON c.grp_id = r.grp_id
                WHERE r.snapshot_id = ? AND r.grp_id IN ({})
                ORDER BY CASE WHEN UPPER(COALESCE(c.set_code, '')) = UPPER(?) THEN 0 ELSE 1 END,
                         CASE WHEN r.gih_wr IS NULL THEN 1 ELSE 0 END,
                         r.grp_id ASC
                LIMIT 1
                "#,
                placeholders
            );
            let mut tq = sqlx::query(&target_sql).bind(snap_id);
            for id in &ids {
                tq = tq.bind(*id);
            }
            tq = tq.bind(&expansion);
            let Some(target_row) = tq.fetch_optional(pool).await.map_err(|e| e.to_string())? else {
                continue;
            };
            let target_gih_wr: Option<f64> = target_row.try_get("gih_wr").unwrap_or(None);
            let target_colors: Option<String> = target_row.try_get("colors").unwrap_or(None);
            let target_rarity: Option<i64> = target_row.try_get("rarity").unwrap_or(None);
            let target_color_key = canonical_color_key(target_colors.as_deref().unwrap_or(""));
            let color_label = color_key_label(&target_color_key);
            let rarity_label_str = target_rarity.map(rarity_label);

            let mut rank: Option<i64> = None;
            let mut ranked_total = 0i64;
            if let (Some(twr), Some(tr)) = (target_gih_wr, target_rarity) {
                let rows = sqlx::query(
                    "SELECT r.gih_wr, c.colors, c.rarity \
                     FROM draft_card_ratings r \
                     LEFT JOIN cards_cache c ON c.grp_id = r.grp_id \
                     WHERE r.snapshot_id = ? AND r.gih_wr IS NOT NULL",
                )
                .bind(snap_id)
                .fetch_all(pool)
                .await
                .map_err(|e| e.to_string())?;
                let mut greater = 0i64;
                let mut total = 0i64;
                for row in rows {
                    let r_rarity: Option<i64> = row.try_get("rarity").unwrap_or(None);
                    if r_rarity != Some(tr) {
                        continue;
                    }
                    let r_colors: Option<String> = row.try_get("colors").unwrap_or(None);
                    if canonical_color_key(r_colors.as_deref().unwrap_or("")) != target_color_key {
                        continue;
                    }
                    let r_wr: Option<f64> = row.try_get("gih_wr").unwrap_or(None);
                    if let Some(wr) = r_wr {
                        total += 1;
                        if wr > twr + 1e-9 {
                            greater += 1;
                        }
                    }
                }
                ranked_total = total;
                rank = Some(greater + 1);
            }

            // Best color pairs: this card's own GIH WR from each pair snapshot
            let all_pairs = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"];
            let candidate_pairs: Vec<&str> = if target_color_key.is_empty() {
                all_pairs.to_vec()
            } else {
                let matching: Vec<&str> = all_pairs
                    .iter()
                    .copied()
                    .filter(|pair| {
                        target_color_key.chars().all(|ch| pair.contains(ch))
                    })
                    .collect();
                if matching.is_empty() {
                    all_pairs.to_vec()
                } else {
                    matching
                }
            };
            let mut color_pairs: Vec<serde_json::Value> = Vec::new();
            for pair in candidate_pairs {
                let pair_sql = format!(
                    "SELECT r.gih_wr, r.gih_games \
                     FROM draft_ratings_snapshots s \
                     JOIN draft_card_ratings r ON r.snapshot_id = s.id \
                     WHERE s.expansion = ? AND s.format = ? AND s.color_filter = ? \
                       AND r.grp_id IN ({}) \
                     ORDER BY CASE WHEN r.gih_wr IS NULL THEN 1 ELSE 0 END, r.gih_wr DESC \
                     LIMIT 1",
                    placeholders
                );
                let mut pq = sqlx::query(&pair_sql)
                    .bind(&expansion)
                    .bind(&format)
                    .bind(pair);
                for id in &ids {
                    pq = pq.bind(*id);
                }
                if let Some(row) = pq.fetch_optional(pool).await.map_err(|e| e.to_string())? {
                    let wr: Option<f64> = row.try_get("gih_wr").unwrap_or(None);
                    let games: i64 = row.try_get::<i64, _>("gih_games").unwrap_or(0);
                    if let Some(wr) = wr {
                        color_pairs.push(serde_json::json!({
                            "pair": pair,
                            "guild": guild_name_for_pair(pair),
                            "gih_wr": wr,
                            "gih_games": games,
                        }));
                    }
                }
            }
            color_pairs.sort_by(|a, b| {
                let aw = a.get("gih_wr").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let bw = b.get("gih_wr").and_then(|v| v.as_f64()).unwrap_or(0.0);
                bw.partial_cmp(&aw).unwrap_or(std::cmp::Ordering::Equal)
            });

            draft_contexts.push(serde_json::json!({
                "expansion": expansion,
                "format": format,
                "dataset_date": dataset_date,
                "is_test_fixture": is_test_fixture,
                "mean_gih_wr": mean_gih_wr,
                "target_gih_wr": target_gih_wr,
                "rank": rank,
                "ranked_total": ranked_total,
                "color_label": color_label,
                "rarity_label": rarity_label_str,
                "color_pairs": color_pairs,
            }));
        }
    }

    let _ = card_colors;
    Ok(serde_json::json!({
        "first_seen": first_seen,
        "wildcard_help": wildcard_help,
        "total_deck_count": total_deck_count,
        "deck_stats": deck_stats,
        "mvp_deck": mvp_deck,
        "overall_win_rate": overall,
        "last_results": last_results,
        "last_played": last_played,
        "play_vs_draw": play_vs_draw,
        "faced_against": faced_against,
        "not_cast": not_cast,
        "draft_picks": draft_picks,
        "draft_contexts": draft_contexts,
    }))
}

/// Aggregate Card Inspector stats for the given card printings.
#[tauri::command]
pub async fn get_card_inspector_stats(
    grp_ids: Vec<i64>,
    include_details: Option<bool>,
    include_play_stats: Option<bool>,
) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    card_inspector_stats_for_pool(
        db.pool(),
        grp_ids,
        include_details.unwrap_or(true),
        include_play_stats.unwrap_or(true),
    )
    .await
}

/// Manual collection correction. Sets a card's owned_count to an explicit
/// value clamped to [0,4]. A value of 0 removes the card from the collection.
#[tauri::command]
pub async fn update_collection_card_count(grp_id: i64, count: i64) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.set_collection_card_count(grp_id, count).await.map_err(|e| e.to_string())?;
    clear_universe_cache();
    let owned = db.is_card_owned(grp_id).await.map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "grp_id": grp_id, "owned": owned }))
}

type CollectionQuery<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>>;

#[derive(Clone, Debug, PartialEq)]
pub enum QBind {
    Str(String),
    Int(i64),
}

fn apply_binds<'q>(q: CollectionQuery<'q>, binds: &'q [QBind]) -> CollectionQuery<'q> {
    let mut q = q;
    for b in binds {
        match b {
            QBind::Str(s) => { q = q.bind(s.as_str()); }
            QBind::Int(i) => { q = q.bind(i); }
        }
    }
    q
}

/// grp_id -> owned_count for every owned card. Ownership is monotonic from
/// draws/decklist uploads, so `owned_count > 0` is the single owned predicate.
pub async fn owned_counts(pool: &sqlx::Pool<sqlx::Sqlite>) -> Result<std::collections::HashMap<i64, i64>, String> {
    let rows = sqlx::query("SELECT grp_id, owned_count FROM collection_cards WHERE owned_count > 0")
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?;
    let mut map = std::collections::HashMap::new();
    for r in rows {
        map.insert(r.get::<i64, _>("grp_id"), r.get::<i64, _>("owned_count"));
    }
    Ok(map)
}

/// All grp_ids currently owned, as a set (for membership checks).
pub async fn owned_grp_ids(pool: &sqlx::Pool<sqlx::Sqlite>) -> Result<std::collections::HashSet<i64>, String> {
    Ok(owned_counts(pool).await?.into_keys().collect())
}

/// Card-level ownership of a deck: how many of its distinct grp_ids are owned.
/// Returns (owned_cards, total_cards, pct). pct is 0.0 when total is 0.
pub fn ownership_stats(
    deck_grps: &std::collections::HashSet<i64>,
    owned: &std::collections::HashSet<i64>,
) -> (i64, i64, f64) {
    let total = deck_grps.len() as i64;
    let owned_cards = deck_grps.iter().filter(|g| owned.contains(g)).count() as i64;
    let pct = if total > 0 { (owned_cards as f64 / total as f64) * 100.0 } else { 0.0 };
    (owned_cards, total, pct)
}

/// Dynamic WHERE clauses + bind values for the collection query over cards_cache
/// (`c.` alias). Supports multi-select sets, multi-select colors (incl. colorless
/// "C"), multi-select rarities, card type substring, name search, and an exact
/// mana value (CMC) filter.
pub fn collection_filter_clauses(
    sets: &[String],
    colors: &[String],
    rarities: &[i64],
    types: &[String],
    search: &Option<String>,
    cmc: &Option<i64>,
) -> (Vec<String>, Vec<QBind>) {
    let mut clauses: Vec<String> = Vec::new();
    let mut binds: Vec<QBind> = Vec::new();

    if !sets.is_empty() {
        let placeholders = sets.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        clauses.push(format!("c.set_code IN ({})", placeholders));
        for s in sets { binds.push(QBind::Str(s.clone())); }
    }

    // color_identity stores MTGA numeric codes (1=W 2=U 3=B 4=R 5=G), wrapped
    // in commas so a single-letter match can't hit multi-digit codes. Colorless
    // "C" matches empty/null identity.
    let mut color_clauses: Vec<String> = Vec::new();
    for color in colors {
        match color.as_str() {
            "W" => { color_clauses.push("instr(',' || COALESCE(c.color_identity, '') || ',', ',1,') > 0".to_string()); }
            "U" => { color_clauses.push("instr(',' || COALESCE(c.color_identity, '') || ',', ',2,') > 0".to_string()); }
            "B" => { color_clauses.push("instr(',' || COALESCE(c.color_identity, '') || ',', ',3,') > 0".to_string()); }
            "R" => { color_clauses.push("instr(',' || COALESCE(c.color_identity, '') || ',', ',4,') > 0".to_string()); }
            "G" => { color_clauses.push("instr(',' || COALESCE(c.color_identity, '') || ',', ',5,') > 0".to_string()); }
            "C" => { color_clauses.push("(c.color_identity IS NULL OR c.color_identity = '')".to_string()); }
            _ => {}
        }
    }
    if !color_clauses.is_empty() {
        // Multi-select colors behave like Deck Library: OR across selected
        // colors (a card matching any selected identity color is shown).
        clauses.push(format!("({})", color_clauses.join(" OR ")));
    }

    if !rarities.is_empty() {
        let placeholders = rarities.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        clauses.push(format!("c.rarity IN ({})", placeholders));
        for r in rarities { binds.push(QBind::Int(*r)); }
    }

    if !types.is_empty() {
        let mut type_clauses: Vec<String> = Vec::new();
        for t in types {
            type_clauses.push("LOWER(COALESCE(c.card_type, '')) LIKE ?".to_string());
            binds.push(QBind::Str(format!("%{}%", t.to_lowercase())));
        }
        clauses.push(format!("({})", type_clauses.join(" OR ")));
    }

    if let Some(search) = search {
        clauses.push("LOWER(c.name) LIKE ?".to_string());
        binds.push(QBind::Str(format!("%{}%", search.to_lowercase())));
    }

    // Exact mana value (CMC). The cache's cmc column is reliable (backfilled).
    // "8+" (cmc value 8) means 8 or more.
    if let Some(mv) = cmc {
        if *mv >= 8 {
            clauses.push("c.cmc >= ?".to_string());
            binds.push(QBind::Int(*mv));
        } else {
            clauses.push("c.cmc = ?".to_string());
            binds.push(QBind::Int(*mv));
        }
    }

    (clauses, binds)
}

fn collection_name_key(v: &serde_json::Value) -> String {
    v.get("name").and_then(|n| n.as_str()).unwrap_or("").to_lowercase()
}

fn sort_collection_cards(cards: &mut Vec<serde_json::Value>, sort: &str, sort_dir: &str) {
    match sort {
        "cmc" => cards.sort_by(|a, b| {
            a.get("cmc").and_then(|v| v.as_i64()).unwrap_or(0)
                .cmp(&b.get("cmc").and_then(|v| v.as_i64()).unwrap_or(0))
                .then_with(|| collection_name_key(a).cmp(&collection_name_key(b)))
        }),
        "rarity" => cards.sort_by(|a, b| {
            a.get("rarity").and_then(|v| v.as_i64()).unwrap_or(0)
                .cmp(&b.get("rarity").and_then(|v| v.as_i64()).unwrap_or(0))
                .then_with(|| collection_name_key(a).cmp(&collection_name_key(b)))
        }),
        "set" | "released" => cards.sort_by(|a, b| {
            a.get("set_released_at").and_then(|v| v.as_str()).unwrap_or("")
                .cmp(b.get("set_released_at").and_then(|v| v.as_str()).unwrap_or(""))
                .then_with(|| a.get("set_name").and_then(|v| v.as_str()).unwrap_or("").cmp(b.get("set_name").and_then(|v| v.as_str()).unwrap_or("")))
                .then_with(|| collection_name_key(a).cmp(&collection_name_key(b)))
        }),
        "count" => cards.sort_by(|a, b| {
            b.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0)
                .cmp(&a.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0))
                .then_with(|| collection_name_key(a).cmp(&collection_name_key(b)))
        }),
        _ => cards.sort_by(|a, b| collection_name_key(a).cmp(&collection_name_key(b))),
    }
    if sort_dir.eq_ignore_ascii_case("desc") {
        cards.reverse();
    }
}

/// Full collection browse/filter query, shared by the IPC command and tests.
///
/// Universe: every card in the local MTGA card database (cards_cache). This is
/// the full set of Arena cards (incl. all printings across sets), so filtering
/// by "Not Collected" + a set shows every card that set contains, not just the
/// ones that appear in uploaded True Decklists. `owned_count` comes from
/// collection_cards (0 when a card has no ownership signal).
///
/// `owned` filter: "all" = every cached card, "owned" = owned_count > 0,
/// "unowned" = cached cards with owned_count = 0.
///
/// Multi-select filters: `sets` (Vec<String> set codes), `colors`
/// A single printing's card metadata (no ownership — that's joined per-query).
#[derive(Clone)]
pub struct UniverseCard {
    grp_id: i64,
    name: String,
    mana_cost: Option<String>,
    cmc: i64,
    colors: Option<String>,
    color_identity: Option<String>,
    set_code: Option<String>,
    set_name: Option<String>,
    set_released_at: Option<String>,
    rarity: i64,
    card_type: Option<String>,
    collector_number: Option<String>,
}

/// Process-wide cache of the full card universe (every printing in cards_cache,
/// ~26k rows), keyed by database filename so parallel tests (each with their own
/// temp DB) never collide. cards_cache is static during a run, so the cache only
/// needs invalidating when set metadata changes.
static UNIVERSE_CACHE: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<Vec<UniverseCard>>>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::HashMap::new()));

/// Identity of a pool's database file (cache key).
fn universe_db_key(pool: &sqlx::Pool<sqlx::Sqlite>) -> String {
    pool.connect_options().as_ref().clone().get_filename().to_string_lossy().to_string()
}

/// Load every printing's metadata from cards_cache (joined to sets_metadata for
/// set display names / release dates). This is the slow query — cached after the
/// first build so subsequent collection queries run entirely in memory.
async fn build_universe(pool: &sqlx::Pool<sqlx::Sqlite>) -> Result<Vec<UniverseCard>, String> {
    let rows = sqlx::query(
        r#"
        SELECT c.grp_id, c.name, c.mana_cost, c.cmc, c.colors, c.color_identity,
               c.set_code, c.rarity, c.card_type, c.collector_number,
               sm.name as set_name, sm.released_at as set_released_at
        FROM cards_cache c
        LEFT JOIN sets_metadata sm ON c.set_code = sm.set_code
        WHERE (c.card_type IS NULL OR c.card_type NOT LIKE '%Token%')
        "#
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    let mut raw_cards = Vec::with_capacity(rows.len());
    for r in rows {
        let raw_cmc: i64 = r.get("cmc");
        let mana_cost: Option<String> = r.get("mana_cost");
        let cmc = if raw_cmc == 0 { card_db::parse_mtga_cmc(mana_cost.as_deref().unwrap_or("")) } else { raw_cmc };
        raw_cards.push(UniverseCard {
            grp_id: r.get("grp_id"),
            name: r.get::<String, _>("name"),
            mana_cost,
            cmc,
            colors: r.get("colors"),
            color_identity: r.get("color_identity"),
            set_code: r.get("set_code"),
            set_name: r.get("set_name"),
            set_released_at: r.get("set_released_at"),
            rarity: r.get("rarity"),
            card_type: r.get("card_type"),
            collector_number: r.get("collector_number"),
        });
    }

    // Identify subordinate split-card face entries (e.g. 'Appeal' or 'Authority'
    // when 'Appeal /// Authority' or 'Appeal // Authority' exists for the same set+collector_number).
    let mut split_subparts: std::collections::HashSet<(String, String, String)> = std::collections::HashSet::new();
    for c in &raw_cards {
        let s_code = c.set_code.as_deref().unwrap_or("").to_string();
        let c_num = c.collector_number.as_deref().unwrap_or("").to_string();
        if c.name.contains("///") {
            for part in c.name.split("///") {
                split_subparts.insert((s_code.clone(), c_num.clone(), part.trim().to_string()));
            }
        } else if c.name.contains(" // ") {
            for part in c.name.split(" // ") {
                split_subparts.insert((s_code.clone(), c_num.clone(), part.trim().to_string()));
            }
        }
    }

    // Identify Alchemy "Specialize" / in-game variant faces (e.g. Alora, Ambergris, Skanos variants sharing the same set+collector_number)
    // where multiple cards in the same set+collector_number group share the same base name prefix.
    let mut cn_groups: std::collections::HashMap<(String, String), Vec<(i64, String)>> = std::collections::HashMap::new();
    for c in &raw_cards {
        let s_code = c.set_code.as_deref().unwrap_or("").to_string();
        let c_num = c.collector_number.as_deref().unwrap_or("").to_string();
        cn_groups.entry((s_code, c_num)).or_default().push((c.grp_id, c.name.clone()));
    }

    let mut specialize_subs: std::collections::HashSet<i64> = std::collections::HashSet::new();
    for ((_s, _cn), members) in cn_groups {
        if members.len() > 1 {
            let base_name = &members[0].1;
            let root = base_name.split(',').next().unwrap_or("").split_whitespace().next().unwrap_or("");
            if !root.is_empty() {
                let matching: Vec<_> = members.iter().filter(|m| m.1.starts_with(root)).collect();
                if matching.len() > 1 {
                    for m in matching.iter().skip(1) {
                        specialize_subs.insert(m.0);
                    }
                }
            }
        }
    }

    let out: Vec<UniverseCard> = raw_cards
        .into_iter()
        .filter(|c| {
            let s_code = c.set_code.as_deref().unwrap_or("").to_string();
            let c_num = c.collector_number.as_deref().unwrap_or("").to_string();
            if split_subparts.contains(&(s_code, c_num, c.name.clone())) {
                return false;
            }
            if specialize_subs.contains(&c.grp_id) {
                return false;
            }
            true
        })
        .collect();

    Ok(out)
}

/// Return the cached card universe, building it lazily on first call. The build
/// (a 26k-row query) happens at most once per process; pre-warmed at startup so
/// the first Card Library visit is instant.
pub async fn get_universe(pool: &sqlx::Pool<sqlx::Sqlite>) -> Result<std::sync::Arc<Vec<UniverseCard>>, String> {
    let key = universe_db_key(pool);
    {
        let guard = UNIVERSE_CACHE.lock().unwrap();
        if let Some(u) = guard.get(&key) {
            return Ok(u.clone());
        }
    }
    let built = std::sync::Arc::new(build_universe(pool).await?);
    let mut guard = UNIVERSE_CACHE.lock().unwrap();
    guard.entry(key).or_insert_with(|| built.clone());
    Ok(built)
}

/// Drop the cached universe for every database. Used when set metadata is
/// refreshed and by tests that seed their own cards_cache.
pub fn clear_universe_cache() {
    UNIVERSE_CACHE.lock().unwrap().clear();
}

/// Merge per-printing card entries by name into a single row per card (like
/// Arena's collection). Owned copies sum across printings, capped at 4; the
/// representative keeps the newest printing's set/art.
fn merge_collection_by_name(cards: Vec<serde_json::Value>) -> Vec<serde_json::Value> {
    let mut merged: Vec<serde_json::Value> = Vec::new();
    let mut index: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for card in cards {
        let name = card.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if let Some(&i) = index.get(&name) {
            let existing = &mut merged[i];
            let have = existing.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0);
            let add = card.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0);
            existing["owned_count"] = serde_json::json!((have + add).min(4));
            // Keep the newer printing (higher release date) for set/art.
            let cur_rel = existing.get("set_released_at").and_then(|v| v.as_str()).unwrap_or("");
            let new_rel = card.get("set_released_at").and_then(|v| v.as_str()).unwrap_or("");
            if new_rel > cur_rel {
                *existing = card;
                existing["owned_count"] = serde_json::json!((have + add).min(4));
            }
        } else {
            index.insert(name.clone(), merged.len());
            merged.push(card);
        }
    }
    merged
}

/// (Vec<String> W/U/B/R/G/C), `rarities` (Vec<i64>), `types` (Vec<String>
/// card-type substrings), plus `search` (name substring). `sort` + `sort_dir`.
///
/// Returns the FULL filtered/sorted/merged list (no server-side pagination) so
/// the frontend can re-slice instantly on window resize. The card universe is
/// served from a process-wide cache built once (see `get_universe`), making
/// every query run in memory (milliseconds) instead of re-loading all ~26k
/// cards from SQLite.
pub async fn query_collection(
    pool: &sqlx::Pool<sqlx::Sqlite>,
    filters: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let owned_filter = filters.get("owned").and_then(|v| v.as_str()).unwrap_or("all").to_string();

    let sets: Vec<String> = filters.get("sets")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|s| s.as_str().map(|s| s.to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let colors: Vec<String> = filters.get("colors")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|s| s.as_str().map(|s| s.to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let rarities: Vec<i64> = filters.get("rarities")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|r| r.as_i64()).collect())
        .unwrap_or_default();
    let types: Vec<String> = filters.get("types")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|s| s.as_str().map(|s| s.to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let search_filter = filters.get("search").and_then(|v| v.as_str())
        .map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let cmc_filter = filters.get("cmc").and_then(|v| v.as_i64());
    let sort = filters.get("sort").and_then(|v| v.as_str()).unwrap_or("name").to_string();
    let sort_dir = filters.get("sort_dir").and_then(|v| v.as_str()).unwrap_or("asc").to_string();

    // Cached full card universe (all printings) + fresh owned counts.
    let universe = get_universe(pool).await?;
    let owned = owned_counts(pool).await?;

    // 1. Build a full metadata list with owned_count joined in.
    let mut cards: Vec<serde_json::Value> = Vec::with_capacity(universe.len());
    for uc in universe.iter() {
        let owned_count = owned.get(&uc.grp_id).copied().unwrap_or(0);
        cards.push(serde_json::json!({
            "grp_id": uc.grp_id,
            "name": uc.name,
            "mana_cost": uc.mana_cost,
            "cmc": uc.cmc,
            "colors": uc.colors,
            "color_identity": uc.color_identity,
            "set_code": uc.set_code,
            "set_name": uc.set_name,
            "set_released_at": uc.set_released_at,
            "rarity": uc.rarity,
            "card_type": uc.card_type,
            "collector_number": uc.collector_number,
            "owned_count": owned_count,
        }));
    }

    // 1b. Global collection stats over the FULL universe (every card in the
    //     client), independent of the current filters — the footer's
    //     "owned / all cards in client" figure. Merged by name so the counts
    //     reflect unique cards, like the collection grid.
    let global_merged = merge_collection_by_name(cards.clone());
    let total_cards_global = global_merged.len() as i64;
    let total_owned_cards_global = global_merged.iter()
        .filter(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) > 0)
        .count() as i64;
    let total_owned_copies_all_global: i64 = global_merged.iter()
        .filter_map(|c| c.get("owned_count").and_then(|v| v.as_i64()))
        .sum();

    // 2. Metadata filters in memory (mirrors the previous SQL WHERE clauses,
    //    applied per-printing BEFORE the by-name merge so results match).
    if !sets.is_empty() {
        cards.retain(|c| {
            c.get("set_code").and_then(|v| v.as_str())
                .map(|s| sets.iter().any(|x| x == s)).unwrap_or(false)
        });
    }
    if !colors.is_empty() {
        let has_c = colors.iter().any(|c| c == "C");
        let mut target_colors: Vec<String> = colors.iter().filter(|c| *c != "C").cloned().collect();
        target_colors.sort();

        cards.retain(|c| {
            let ci_str = c.get("color_identity").and_then(|v| v.as_str()).unwrap_or("");
            let col_str = c.get("colors").and_then(|v| v.as_str()).unwrap_or("");
            let mut card_colors: Vec<String> = Vec::new();
            for src in [ci_str, col_str] {
                for ch in src.chars() {
                    let letter = match ch {
                        '1' | 'W' => "W",
                        '2' | 'U' => "U",
                        '3' | 'B' => "B",
                        '4' | 'R' => "R",
                        '5' | 'G' => "G",
                        _ => "",
                    };
                    if !letter.is_empty() && !card_colors.contains(&letter.to_string()) {
                        card_colors.push(letter.to_string());
                    }
                }
            }
            card_colors.sort();

            if has_c && target_colors.is_empty() {
                card_colors.is_empty()
            } else if !has_c && !target_colors.is_empty() {
                card_colors == target_colors
            } else if has_c && !target_colors.is_empty() {
                card_colors.is_empty() || card_colors == target_colors
            } else {
                true
            }
        });
    }
    if !rarities.is_empty() {
        cards.retain(|c| {
            c.get("rarity").and_then(|v| v.as_i64())
                .map(|r| rarities.contains(&r)).unwrap_or(false)
        });
    }
    if !types.is_empty() {
        cards.retain(|c| {
            let ct = c.get("card_type").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            types.iter().any(|t| ct.contains(&t.to_lowercase()))
        });
    }
    if let Some(search) = &search_filter {
        let q = search.to_lowercase();
        cards.retain(|c| {
            c.get("name").and_then(|v| v.as_str())
                .map(|n| n.to_lowercase().contains(&q)).unwrap_or(false)
        });
    }
    if let Some(mv) = cmc_filter {
        cards.retain(|c| {
            let cmc = c.get("cmc").and_then(|v| v.as_i64()).unwrap_or(0);
            if mv >= 8 { cmc >= mv } else { cmc == mv }
        });
    }

    // 3. Merge duplicate printings of the same card name into a single entry
    //    (like Arena's collection: one row per card, not per printing). Copies
    //    sum across printings, capped at 4. The representative keeps the newest
    //    printing's set/art.
    cards = merge_collection_by_name(cards);

    // 4. Ownership filter. `owned` = collected (>=1), `unowned` = not collected.
    //    An exact `copies` value (1..=4) narrows to exactly that many copies.
    let copies = filters.get("copies").and_then(|v| v.as_u64());
    if owned_filter == "owned" {
        cards.retain(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) > 0);
    } else if owned_filter == "unowned" {
        cards.retain(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) == 0);
    }
    if let Some(n) = copies {
        let n = n.min(4) as i64;
        cards.retain(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) == n);
    }

    sort_collection_cards(&mut cards, &sort, &sort_dir);

    let filtered_count = cards.len() as i64;

    // Ownership stats over the filtered set (page-scoped, unused by the UI).
    let total_owned_cards_filtered = cards.iter()
        .filter(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) > 0)
        .count() as i64;
    let owned_grp_ids: Vec<i64> = cards.iter()
        .filter(|c| c.get("owned_count").and_then(|v| v.as_i64()).unwrap_or(0) > 0)
        .filter_map(|c| c.get("grp_id").and_then(|v| v.as_i64()))
        .collect();
    let total_owned_copies_filtered: i64 = cards.iter()
        .filter_map(|c| c.get("owned_count").and_then(|v| v.as_i64()))
        .sum();

    Ok(serde_json::json!({
        "cards": cards,
        "page": 1,
        "page_size": filtered_count,
        "total_pages": 1,
        "summary": {
            "total_cards": total_cards_global,
            "owned_cards": total_owned_cards_filtered,
            "owned_grp_ids": owned_grp_ids,
            "total_owned_copies": total_owned_copies_filtered,
            "total_owned_cards": total_owned_cards_global,
            "total_owned_copies_all": total_owned_copies_all_global,
        },
    }))
}

#[tauri::command]
pub async fn get_cosmetics_inventory(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let response = db.get_cosmetics_inventory().await.map_err(|e| e.to_string())?;
    let mut value = serde_json::to_value(response).map_err(|e| e.to_string())?;

    // Set release dates for pet/sleeve catalog metadata.
    let date_rows = sqlx::query(
        "SELECT UPPER(set_code) AS set_code, released_at FROM sets_metadata \
         WHERE released_at IS NOT NULL AND TRIM(released_at) != ''",
    )
    .fetch_all(db.pool())
    .await
    .unwrap_or_default();
    let mut set_dates: std::collections::HashMap<String, String> =
        std::collections::HashMap::with_capacity(date_rows.len());
    for r in date_rows {
        if let (Ok(code), Ok(date)) = (
            r.try_get::<String, _>("set_code"),
            r.try_get::<Option<String>, _>("released_at"),
        ) {
            if let Some(d) = date.filter(|s| !s.trim().is_empty()) {
                set_dates.insert(code.to_uppercase(), d);
            }
        }
    }

    // Avatar cache stems lets us omit unowned catalog avatars whose art is not
    // present locally (prevents blank tiles in the gallery).
    let avatar_dir = app
        .path()
        .app_config_dir()
        .map(|d| d.join("avatars"))
        .unwrap_or_default();
    let available_avatars: std::collections::HashSet<String> =
        std::fs::read_dir(&avatar_dir)
            .ok()
            .map(|rd| {
                rd.filter_map(|e| e.ok())
                    .filter_map(|e| {
                        let p = e.path();
                        if p.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("png")).unwrap_or(false) {
                            p.file_stem().and_then(|s| s.to_str()).map(|s| s.to_string())
                        } else {
                            None
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();

    crate::cosmetic_meta::enrich_cosmetics_json(&mut value, &set_dates, Some(&available_avatars)).await;
    Ok(value)
}

#[tauri::command]
pub async fn get_collection_completion() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_collection_completion().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_set_completion_detail(set_code: String) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    db.get_set_completion_detail(&set_code).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_collection(filters: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let filters = filters.unwrap_or_else(|| serde_json::json!({}));
    query_collection(db.pool(), &filters).await
}

/// Set display metadata (name + release date) for sets present in the user's
/// collection (decklist-derived cards), sorted by release date (newest first).
/// Also reports how many sets are known locally and when they were last updated.
#[tauri::command]
pub async fn get_set_metadata() -> Result<serde_json::Value, String> {
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;

    let rows = sqlx::query(
        r#"
        SELECT DISTINCT c.set_code as set_code, sm.name as name, sm.released_at as released_at,
               sm.icon_svg_uri as icon_svg_uri, sm.set_type as set_type
        FROM cards_cache c
        JOIN (
            SELECT je.value->>'grp_id' as grp_id
            FROM deck_lists dl, json_each(dl.cards_json) je
        ) d ON c.grp_id = d.grp_id
        LEFT JOIN sets_metadata sm ON c.set_code = sm.set_code
        WHERE c.set_code IS NOT NULL AND c.set_code != ''
        ORDER BY sm.released_at DESC, sm.name ASC
        "#
    )
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    let sets: Vec<serde_json::Value> = rows.iter().map(|r| {
        serde_json::json!({
            "set_code": r.get::<Option<String>,_>("set_code"),
            "name": r.get::<Option<String>,_>("name"),
            "released_at": r.get::<Option<String>,_>("released_at"),
            "icon_svg_uri": r.get::<Option<String>,_>("icon_svg_uri"),
            "set_type": r.get::<Option<String>,_>("set_type"),
        })
    }).collect();

    let meta_row = sqlx::query_scalar::<_, Option<String>>(
        "SELECT MAX(updated_at) FROM sets_metadata"
    )
    .fetch_one(db.pool())
    .await
    .map_err(|e| e.to_string())?;
    let known_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sets_metadata")
        .fetch_one(db.pool())
        .await
        .map_err(|e| e.to_string())?;

    Ok(serde_json::json!({
        "sets": sets,
        "known_count": known_count,
        "last_updated": meta_row,
    }))
}

/// Persist Scryfall set metadata (name + release date) into sets_metadata.
/// The frontend fetches https://api.scryfall.com/sets and passes the list here.
#[tauri::command]
pub async fn refresh_set_metadata(sets: serde_json::Value) -> Result<serde_json::Value, String> {
    // Set names/release dates feed the cached card universe, so drop it so the
    // next collection query rebuilds with the fresh metadata.
    clear_universe_cache();
    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().to_rfc3339();

    let arr = sets.as_array().cloned().unwrap_or_default();
    let mut count = 0usize;
    for s in &arr {
        // Accept both scryfall field names and our normalised names.
        let code = s.get("code")
            .or_else(|| s.get("set_code"))
            .and_then(|v| v.as_str())
            .map(|c| c.to_uppercase())
            .unwrap_or_default();
        let name = s.get("name")
            .or_else(|| s.get("set_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("").to_string();
        let released_at = s.get("released_at").and_then(|v| v.as_str()).map(|s| s.to_string());
        let icon_svg_uri = s.get("icon_svg_uri").and_then(|v| v.as_str()).map(|s| s.to_string());
        let set_type = s.get("set_type").and_then(|v| v.as_str()).map(|s| s.to_string());
        if code.is_empty() || name.is_empty() {
            continue;
        }
        sqlx::query(
            r#"
            INSERT INTO sets_metadata (set_code, name, released_at, icon_svg_uri, set_type, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(set_code) DO UPDATE SET
                name = excluded.name,
                released_at = COALESCE(excluded.released_at, sets_metadata.released_at),
                icon_svg_uri = COALESCE(excluded.icon_svg_uri, sets_metadata.icon_svg_uri),
                set_type = COALESCE(excluded.set_type, sets_metadata.set_type),
                updated_at = excluded.updated_at
            "#
        )
        .bind(&code)
        .bind(&name)
        .bind(&released_at)
        .bind(&icon_svg_uri)
        .bind(&set_type)
        .bind(&now)
        .execute(db.pool())
        .await
        .map_err(|e| e.to_string())?;
        count += 1;
    }

    Ok(serde_json::json!({ "updated": count, "at": now }))
}

fn sanitize_set_code(set_code: &str) -> Result<String, String> {
    let code = set_code.trim().to_uppercase();
    if !(2..=10).contains(&code.len()) || !code.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("Invalid set code: {set_code:?}"));
    }
    Ok(code)
}

fn validate_svg_payload(svg: &str) -> Result<String, String> {
    let trimmed = svg.trim();
    if trimmed.is_empty() || trimmed.len() > 64 * 1024 {
        return Err("SVG payload is empty or exceeds 64 KB limit".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.contains("<svg") || !lower.contains("</svg>") {
        return Err("Payload is not a valid SVG document".to_string());
    }
    for forbidden in [
        "<script",
        "javascript:",
        "onload=",
        "onerror=",
        "onclick=",
        "<foreignobject",
    ] {
        if lower.contains(forbidden) {
            return Err(format!("SVG payload contained forbidden construct {forbidden}"));
        }
    }
    Ok(trimmed.to_string())
}

fn set_icon_cache_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let icon_dir = dir.join("seticons");
    std::fs::create_dir_all(&icon_dir).map_err(|e| e.to_string())?;
    Ok(icon_dir)
}

/// Look up a cached set SVG icon on disk, or return the Scryfall `icon_svg_uri`
/// stored in `sets_metadata` so the frontend can fetch and cache it once.
#[tauri::command]
pub async fn get_cached_set_icon(
    app: tauri::AppHandle,
    set_code: String,
) -> Result<serde_json::Value, String> {
    let code = sanitize_set_code(&set_code)?;
    let dir = set_icon_cache_dir(&app)?;
    let path = dir.join(format!("{code}.svg"));
    if path.is_file() {
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(valid) = validate_svg_payload(&raw) {
                return Ok(serde_json::json!({
                    "svg": valid,
                    "icon_svg_uri": serde_json::Value::Null,
                }));
            }
        }
    }

    let db = DatabaseManager::init().await.map_err(|e| e.to_string())?;
    let uri: Option<String> = sqlx::query_scalar(
        "SELECT icon_svg_uri FROM sets_metadata WHERE UPPER(set_code) = UPPER(?) LIMIT 1",
    )
    .bind(&code)
    .fetch_optional(db.pool())
    .await
    .map_err(|e| e.to_string())?
    .flatten();

    Ok(serde_json::json!({
        "svg": serde_json::Value::Null,
        "icon_svg_uri": uri,
    }))
}

/// Validate and persist a downloaded set SVG icon to disk so future renders
/// work offline without re-fetching from Scryfall.
#[tauri::command]
pub async fn save_set_icon_svg(
    app: tauri::AppHandle,
    set_code: String,
    svg: String,
) -> Result<bool, String> {
    let code = sanitize_set_code(&set_code)?;
    let clean = validate_svg_payload(&svg)?;
    let dir = set_icon_cache_dir(&app)?;
    let path = dir.join(format!("{code}.svg"));
    let tmp = dir.join(format!("{code}.svg.tmp"));
    std::fs::write(&tmp, clean.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Directory where downloaded Scryfall card images are cached locally so they
/// never need re-fetching (avoids the API rate limit on repeat renders).
/// Lives under Tauri's appConfigDir (~/.config/com.rhystic.tracker) so the
/// asset protocol scope ($APPCONFIG/cardimg/*) covers it.
pub fn card_img_cache_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let img_dir = dir.join("cardimg");
    std::fs::create_dir_all(&img_dir).map_err(|e| e.to_string())?;
    Ok(img_dir)
}

pub fn card_img_filename(name: &str, version: &str) -> String {
    // Sanitized name + version; stable across calls for the same card.
    let mut s: String = name.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    s.truncate(80);
    format!("{}_{}.img", s, version)
}

/// Save a downloaded card image (bytes) to the local cache. Returns the file
/// path the frontend can pass to convertFileSrc. If saved under a specific
/// printing (`Name|Set|CN`), also saves under the generic card name if that
/// does not yet exist.
#[tauri::command]
pub fn save_card_image(app: tauri::AppHandle, name: String, version: String, data: Vec<u8>) -> Result<String, String> {
    let dir = card_img_cache_dir(&app)?;
    let path = dir.join(card_img_filename(&name, &version));
    std::fs::write(&path, &data).map_err(|e| e.to_string())?;

    // If saved with a specific printing key (e.g. "Card Name|dom|16"), also ensure
    // the generic base name file exists so lookups without printing find it.
    if let Some(base_name) = name.split('|').next() {
        let trimmed_base = base_name.trim();
        if !trimmed_base.is_empty() && trimmed_base != name.as_str() {
            let generic_path = dir.join(card_img_filename(trimmed_base, &version));
            if !generic_path.exists() {
                let _ = std::fs::write(&generic_path, &data);
            }
        }
    }

    Ok(path.to_string_lossy().to_string())
}

/// If a card image is already cached locally, return its file path (for
/// convertFileSrc); otherwise null. Checks exact printing filename first, then
/// falls back to checking the generic card name on disk.
/// If requesting 'small' resolution and 'normal' is already cached on disk, returns 'normal'.
#[tauri::command]
pub fn has_card_image(app: tauri::AppHandle, name: String, version: String) -> Result<Option<String>, String> {
    let dir = card_img_cache_dir(&app)?;

    // 1. Exact match with requested version
    let exact_path = dir.join(card_img_filename(&name, &version));
    if exact_path.exists() {
        return Ok(Some(exact_path.to_string_lossy().to_string()));
    }

    // 2. If 'small' requested, check if higher-resolution 'normal' is already on disk
    if version == "small" {
        let exact_normal = dir.join(card_img_filename(&name, "normal"));
        if exact_normal.exists() {
            return Ok(Some(exact_normal.to_string_lossy().to_string()));
        }
    }

    Ok(None)
}

#[tauri::command]
pub async fn get_preferred_prints(
    db_manager: tauri::State<'_, std::sync::Arc<DatabaseManager>>,
) -> Result<std::collections::HashMap<String, (String, String, Option<i64>)>, String> {
    db_manager.get_preferred_prints().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_preferred_print(
    db_manager: tauri::State<'_, std::sync::Arc<DatabaseManager>>,
    card_name: String,
    set_code: String,
    collector_number: String,
    grp_id: Option<i64>,
) -> Result<(), String> {
    db_manager.set_preferred_print(&card_name, &set_code, &collector_number, grp_id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clear_preferred_print(
    db_manager: tauri::State<'_, std::sync::Arc<DatabaseManager>>,
    card_name: String,
) -> Result<(), String> {
    db_manager.clear_preferred_print(&card_name).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_card_printings_expose_primary_and_alt_names_per_printing() {
        let db = DatabaseManager::init().await.expect("db init");
        for (code, name, released) in [
            ("MH3", "Modern Horizons 3", "2024-06-14"),
            ("SDS", "Stardates", "2026-11-13"),
        ] {
            sqlx::query(
                "INSERT INTO sets_metadata (set_code, name, released_at, updated_at) VALUES (?, ?, ?, datetime('now'))",
            )
            .bind(code)
            .bind(name)
            .bind(released)
            .execute(db.pool())
            .await
            .unwrap();
        }
        for (grp_id, alt_name, set_code, cn, rarity) in [
            (91129i64, None::<&str>, "MH3", "303", 5i64),
            (106959, Some("Starfleet HQ, Under Assault"), "SDS", "29", 4),
        ] {
            sqlx::query(
                "INSERT INTO cards_cache (grp_id, name, alt_name, mana_cost, cmc, colors, color_identity, set_code, rarity, collector_number, card_type, last_updated) \
                 VALUES (?, 'Phyrexian Tower', ?, '{T}', 0, '', '', ?, ?, ?, 'Legendary Land', datetime('now'))",
            )
            .bind(grp_id)
            .bind(alt_name)
            .bind(set_code)
            .bind(rarity)
            .bind(cn)
            .execute(db.pool())
            .await
            .unwrap();
        }
        sqlx::query(
            "INSERT INTO collection_cards (grp_id, owned_count, provenance, first_seen_at, last_updated_at, draw_seen) \
             VALUES (91129, 1, 'inventory', datetime('now'), datetime('now'), 0)",
        )
        .execute(db.pool())
        .await
        .unwrap();

        let res = card_printings_for_pool(db.pool(), "Phyrexian Tower".to_string())
            .await
            .unwrap();
        assert_eq!(res["primary_name"], "Phyrexian Tower");
        let printings = res["printings"].as_array().unwrap();
        assert_eq!(printings.len(), 2);

        let sds = printings.iter().find(|p| p["grp_id"] == 106959).unwrap();
        assert_eq!(sds["name"], "Starfleet HQ, Under Assault");
        assert_eq!(sds["primary_name"], "Phyrexian Tower");
        assert_eq!(sds["alt_name"], "Starfleet HQ, Under Assault");
        assert_eq!(sds["owned_count"], 0);

        let mh3 = printings.iter().find(|p| p["grp_id"] == 91129).unwrap();
        assert_eq!(mh3["name"], "Phyrexian Tower");
        assert_eq!(mh3["primary_name"], "Phyrexian Tower");
        assert!(mh3["alt_name"].is_null());
        assert_eq!(mh3["owned_count"], 1);

        // Resolving from the alt title still returns the canonical primary name.
        let via_alt = card_printings_for_pool(db.pool(), "Starfleet HQ, Under Assault".to_string())
            .await
            .unwrap();
        assert_eq!(via_alt["primary_name"], "Phyrexian Tower");
        assert_eq!(via_alt["printings"].as_array().unwrap().len(), 2);
    }

    async fn seed_card_printing(db: &DatabaseManager, grp_id: i64, name: &str) {
        sqlx::query(
            "INSERT INTO cards_cache (grp_id, name, mana_cost, cmc, colors, color_identity, set_code, rarity, collector_number, card_type, last_updated) \
             VALUES (?, ?, '', 0, '', '', 'TST', 2, '1', 'Creature', datetime('now'))",
        )
        .bind(grp_id)
        .bind(name)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_match(db: &DatabaseManager, id: &str, result: &str, deck: &str, timestamp: &str) {
        sqlx::query(
            "INSERT INTO matches (id, timestamp, date_str, format, result, duration_seconds, turns, going_first, hero_seat_id, hero_deck_name) \
             VALUES (?, ?, '2027-01-01', 'Standard', ?, 300, 8, 1, 1, ?)",
        )
        .bind(id)
        .bind(timestamp)
        .bind(result)
        .bind(deck)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_turn_event(
        db: &DatabaseManager,
        match_id: &str,
        event_type: &str,
        grp_id: i64,
        turn_number: i64,
    ) {
        sqlx::query(
            "INSERT INTO match_turn_events (match_id, turn_number, seat_id, event_type, grp_id, timestamp) \
             VALUES (?, ?, 1, ?, ?, datetime('now'))",
        )
        .bind(match_id)
        .bind(turn_number)
        .bind(event_type)
        .bind(grp_id)
        .execute(db.pool())
        .await
        .unwrap();
    }

    #[allow(clippy::too_many_arguments)]
    async fn seed_impactful(
        db: &DatabaseManager,
        match_id: &str,
        grp_id: i64,
        total_damage: i64,
        max_hit: i64,
        damage_to_player: i64,
        damage_to_permanents: i64,
        damage_combat: i64,
        damage_spell: i64,
    ) {
        sqlx::query(
            "INSERT INTO match_impactful_cards \
             (match_id, grp_id, seat_id, total_damage, max_hit, damage_to_player, damage_to_permanents, damage_combat, damage_spell) \
             VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)",
        )
        .bind(match_id)
        .bind(grp_id)
        .bind(total_damage)
        .bind(max_hit)
        .bind(damage_to_player)
        .bind(damage_to_permanents)
        .bind(damage_combat)
        .bind(damage_spell)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_deck(db: &DatabaseManager, deck_name: &str, cards_json: &str) {
        sqlx::query(
            "INSERT INTO deck_lists (deck_name, cards_json, created_at, updated_at) \
             VALUES (?, ?, datetime('now'), datetime('now'))",
        )
        .bind(deck_name)
        .bind(cards_json)
        .execute(db.pool())
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn test_card_printings_distinct_match_stats_and_unfinished_excluded() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_printing(&db, 1001, "Stats Card").await;

        // One win with two casts and two opener draws, one loss with one cast and
        // one opener draw, plus unfinished results that must be ignored.
        seed_match(&db, "m-win", "win", "Deck Alpha", "2027-01-01T10:00:00Z").await;
        seed_turn_event(&db, "m-win", "play", 1001, 1).await;
        seed_turn_event(&db, "m-win", "play", 1001, 3).await;
        seed_turn_event(&db, "m-win", "draw", 1001, 0).await;
        seed_turn_event(&db, "m-win", "draw", 1001, 0).await;

        seed_match(&db, "m-loss", "loss", "Deck Alpha", "2027-01-02T10:00:00Z").await;
        seed_turn_event(&db, "m-loss", "play", 1001, 2).await;
        seed_turn_event(&db, "m-loss", "draw", 1001, 0).await;

        seed_match(&db, "m-unknown", "unknown", "Deck Alpha", "2027-01-03T10:00:00Z").await;
        seed_turn_event(&db, "m-unknown", "play", 1001, 1).await;
        seed_turn_event(&db, "m-unknown", "draw", 1001, 0).await;

        seed_match(&db, "m-progress", "in_progress", "Deck Beta", "2027-01-04T10:00:00Z").await;
        seed_turn_event(&db, "m-progress", "play", 1001, 1).await;
        seed_turn_event(&db, "m-progress", "draw", 1001, 0).await;

        let res = card_printings_for_pool(db.pool(), "Stats Card".to_string())
            .await
            .unwrap();
        let stats = &res["stats"];
        assert_eq!(stats["matches_played"], 2);
        assert_eq!(stats["wins_when_played"], 1);
        assert_eq!(stats["losses_when_played"], 1);
        assert_eq!(stats["win_rate"], 50);

        assert_eq!(stats["mulligan_stats"]["opener_matches"], 2);
        assert_eq!(stats["mulligan_stats"]["opener_wins"], 1);
        assert_eq!(stats["mulligan_stats"]["opener_win_rate"], 50);

        assert_eq!(stats["best_deck"]["name"], "Deck Alpha");
        assert_eq!(stats["best_deck"]["matches"], 2);
        assert_eq!(stats["best_deck"]["wins"], 1);
        assert_eq!(stats["best_deck"]["win_rate"], 50);
    }

    #[tokio::test]
    async fn test_card_printings_decks_are_distinct_per_deck() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_printing(&db, 2001, "Dual Print Card").await;
        seed_card_printing(&db, 2002, "Dual Print Card").await;
        seed_deck(
            &db,
            "Two Printings",
            r#"[{"count":2,"grp_id":2001},{"count":2,"grp_id":2002}]"#,
        )
        .await;
        seed_deck(&db, "Other Deck", r#"[{"count":1,"grp_id":2001}]"#).await;

        let res = card_printings_for_pool(db.pool(), "Dual Print Card".to_string())
            .await
            .unwrap();
        let stats = &res["stats"];
        let decks = stats["decks"].as_array().unwrap();
        assert_eq!(stats["deck_count"], 2);
        assert_eq!(decks.len(), 2);
        assert_eq!(
            decks.iter().filter(|d| d.as_str() == Some("Two Printings")).count(),
            1
        );
    }

    #[tokio::test]
    async fn test_card_printings_deck_rows_colors_games_casts_and_win_rate() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_printing(&db, 2101, "Deck Row Card").await;
        seed_card_printing(&db, 2102, "Green Commander").await;
        seed_card_printing(&db, 2104, "Blue Card").await;
        seed_card_printing(&db, 2105, "Black Card").await;
        seed_card_printing(&db, 2106, "White Card").await;
        for (gid, ci) in [(2102, "5"), (2104, "2"), (2105, "3"), (2106, "1")] {
            sqlx::query("UPDATE cards_cache SET color_identity = ? WHERE grp_id = ?")
                .bind(ci)
                .bind(gid)
                .execute(db.pool())
                .await
                .unwrap();
        }
        seed_deck(
            &db,
            "Commander Deck",
            r#"[{"count":1,"grp_id":2101},{"count":1,"grp_id":2102}]"#,
        )
        .await;
        sqlx::query("UPDATE deck_lists SET commander_grp_id = 2102 WHERE deck_name = 'Commander Deck'")
            .execute(db.pool())
            .await
            .unwrap();
        seed_deck(
            &db,
            "No Commander Deck",
            r#"[{"count":1,"grp_id":2101},{"count":1,"grp_id":2104},{"count":1,"grp_id":2105},{"count":1,"grp_id":2106}]"#,
        )
        .await;

        // Commander Deck: 3 finished games (1 win with two casts, 1 loss, 1 win without cast).
        seed_match(&db, "dr-win-cast", "win", "Commander Deck", "2027-01-01T10:00:00Z").await;
        seed_turn_event(&db, "dr-win-cast", "play", 2101, 1).await;
        seed_turn_event(&db, "dr-win-cast", "play", 2101, 4).await;
        seed_match(&db, "dr-loss", "loss", "Commander Deck", "2027-01-02T10:00:00Z").await;
        seed_match(&db, "dr-win", "win", "Commander Deck", "2027-01-03T10:00:00Z").await;
        // No Commander Deck: 4 finished games without casting the card.
        seed_match(&db, "dr-other-win", "win", "No Commander Deck", "2027-01-04T10:00:00Z").await;
        seed_match(&db, "dr-other-loss", "loss", "No Commander Deck", "2027-01-05T10:00:00Z").await;
        seed_match(&db, "dr-other-win2", "win", "No Commander Deck", "2027-01-07T10:00:00Z").await;
        seed_match(&db, "dr-other-loss2", "loss", "No Commander Deck", "2027-01-08T10:00:00Z").await;
        // Unfinished matches excluded from both game and cast counts.
        seed_match(&db, "dr-unknown", "unknown", "Commander Deck", "2027-01-06T10:00:00Z").await;
        seed_turn_event(&db, "dr-unknown", "play", 2101, 1).await;

        let res = card_printings_for_pool(db.pool(), "Deck Row Card".to_string())
            .await
            .unwrap();
        let rows = res["stats"]["deck_rows"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        // Aggregate across the decks containing the card: 3 + 4 games, 2 + 2 wins.
        assert_eq!(res["stats"]["deck_overall_win_rate"]["total"], 7);
        assert_eq!(res["stats"]["deck_overall_win_rate"]["wins"], 4);
        assert_eq!(res["stats"]["deck_overall_win_rate"]["losses"], 3);
        assert_eq!(res["stats"]["deck_overall_win_rate"]["win_rate"], 57);

        // Sorted by games played desc, then casts desc, then name.
        assert_eq!(rows[0]["name"], "No Commander Deck");
        assert_eq!(rows[1]["name"], "Commander Deck");

        let commander = rows.iter().find(|r| r["name"] == "Commander Deck").unwrap();
        assert_eq!(commander["colors"], serde_json::json!(["G"]));
        assert_eq!(commander["games_played"], 3);
        assert_eq!(commander["times_cast"], 2);
        assert_eq!(commander["cast_games"], 1);
        assert_eq!(commander["cast_wins"], 1);
        assert_eq!(commander["cast_losses"], 0);
        assert_eq!(commander["cast_win_rate"], 100);

        let no_cmd = rows.iter().find(|r| r["name"] == "No Commander Deck").unwrap();
        assert_eq!(no_cmd["colors"], serde_json::json!(["W", "U", "B"]));
        assert_eq!(no_cmd["games_played"], 4);
        assert_eq!(no_cmd["times_cast"], 0);
        assert_eq!(no_cmd["cast_games"], 0);
        assert_eq!(no_cmd["cast_wins"], 0);
        assert_eq!(no_cmd["cast_win_rate"], 0);
    }

    #[tokio::test]
    async fn test_card_printings_impactful_distinct_matches_and_damage_not_multiplied() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_printing(&db, 3001, "Twice Cast Card").await;
        seed_card_printing(&db, 3002, "Once Cast Card").await;

        seed_match(&db, "m-a", "win", "Deck A", "2027-01-01T10:00:00Z").await;
        seed_turn_event(&db, "m-a", "play", 3001, 1).await;
        seed_turn_event(&db, "m-a", "play", 3001, 4).await;
        seed_impactful(&db, "m-a", 3001, 5, 5, 3, 2, 4, 1).await;

        seed_match(&db, "m-b", "win", "Deck B", "2027-01-02T10:00:00Z").await;
        seed_turn_event(&db, "m-b", "play", 3002, 1).await;
        seed_impactful(&db, "m-b", 3002, 5, 5, 3, 2, 4, 1).await;

        let twice = card_printings_for_pool(db.pool(), "Twice Cast Card".to_string())
            .await
            .unwrap();
        let once = card_printings_for_pool(db.pool(), "Once Cast Card".to_string())
            .await
            .unwrap();
        for field in ["total_damage", "max_hit", "damage_to_player", "damage_to_permanents", "damage_combat", "damage_spell"] {
            assert_eq!(twice["stats"][field], once["stats"][field], "field {field}");
        }
        assert_eq!(twice["stats"]["total_damage"], 5);
        assert_eq!(twice["stats"]["times_impactful"], 1);

        // A second impactful row in the same finished played match still counts
        // as one game; unfinished/no-play matches are excluded from the count.
        seed_match(&db, "m-c", "loss", "Deck A", "2027-01-03T10:00:00Z").await;
        seed_turn_event(&db, "m-c", "play", 3001, 2).await;
        seed_impactful(&db, "m-c", 3001, 2, 2, 1, 1, 1, 1).await;
        seed_impactful(&db, "m-c", 3001, 2, 2, 1, 1, 1, 1).await;
        seed_match(&db, "m-unknown-imp", "unknown", "Deck A", "2027-01-04T10:00:00Z").await;
        seed_turn_event(&db, "m-unknown-imp", "play", 3001, 1).await;
        seed_impactful(&db, "m-unknown-imp", 3001, 50, 50, 50, 0, 50, 0).await;
        seed_match(&db, "m-no-play", "win", "Deck A", "2027-01-05T10:00:00Z").await;
        seed_impactful(&db, "m-no-play", 3001, 50, 50, 50, 0, 50, 0).await;

        let after = card_printings_for_pool(db.pool(), "Twice Cast Card".to_string())
            .await
            .unwrap();
        assert_eq!(after["stats"]["times_impactful"], 2);
        assert!(after["stats"]["times_impactful"].as_i64().unwrap() >= 0);
        assert!(after["stats"]["times_impactful"].as_i64().unwrap() <= after["stats"]["matches_played"].as_i64().unwrap());
    }
    async fn seed_card_full(
        db: &DatabaseManager,
        grp_id: i64,
        name: &str,
        set_code: &str,
        rarity: i64,
        colors: &str,
        card_type: &str,
    ) {
        sqlx::query(
            "INSERT INTO cards_cache (grp_id, name, mana_cost, cmc, colors, color_identity, set_code, rarity, collector_number, card_type, last_updated) \
             VALUES (?, ?, '', 0, ?, ?, ?, ?, '1', ?, datetime('now'))",
        )
        .bind(grp_id)
        .bind(name)
        .bind(colors)
        .bind(colors)
        .bind(set_code)
        .bind(rarity)
        .bind(card_type)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_collection(
        db: &DatabaseManager,
        grp_id: i64,
        owned_count: i64,
        first_seen_at: Option<&str>,
    ) {
        sqlx::query(
            "INSERT INTO collection_cards (grp_id, owned_count, provenance, first_seen_at, last_updated_at, draw_seen) \
             VALUES (?, ?, 'inventory', ?, datetime('now'), 0)",
        )
        .bind(grp_id)
        .bind(owned_count)
        .bind(first_seen_at)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_economy(
        db: &DatabaseManager,
        timestamp: &str,
        wc_common: i64,
        wc_uncommon: i64,
        wc_rare: i64,
        wc_mythic: i64,
    ) {
        sqlx::query(
            "INSERT INTO player_economy_snapshots \
             (timestamp, gold, gems, vault_progress_tenths, wc_track_pos, wc_common, wc_uncommon, wc_rare, wc_mythic) \
             VALUES (?, 0, 0, 0, 0, ?, ?, ?, ?)",
        )
        .bind(timestamp)
        .bind(wc_common)
        .bind(wc_uncommon)
        .bind(wc_rare)
        .bind(wc_mythic)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_match_gf(
        db: &DatabaseManager,
        id: &str,
        result: &str,
        deck: &str,
        timestamp: &str,
        going_first: i64,
    ) {
        sqlx::query(
            "INSERT INTO matches (id, timestamp, date_str, format, result, duration_seconds, turns, going_first, hero_seat_id, hero_deck_name) \
             VALUES (?, ?, '2027-01-01', 'Standard', ?, 300, 8, ?, 1, ?)",
        )
        .bind(id)
        .bind(timestamp)
        .bind(result)
        .bind(going_first)
        .bind(deck)
        .execute(db.pool())
        .await
        .unwrap();
    }

    async fn seed_snapshot(
        db: &DatabaseManager,
        expansion: &str,
        format: &str,
        color_filter: &str,
        dataset_date: &str,
        mean_gih_wr: Option<f64>,
        is_test_fixture: i64,
    ) -> i64 {
        sqlx::query(
            "INSERT INTO draft_ratings_snapshots \
             (expansion, format, color_filter, dataset_date, fetched_at, mean_gih_wr, card_count, is_test_fixture) \
             VALUES (?, ?, ?, ?, datetime('now'), ?, 0, ?)",
        )
        .bind(expansion)
        .bind(format)
        .bind(color_filter)
        .bind(dataset_date)
        .bind(mean_gih_wr)
        .bind(is_test_fixture)
        .execute(db.pool())
        .await
        .unwrap();
        sqlx::query_scalar::<_, i64>(
            "SELECT id FROM draft_ratings_snapshots WHERE expansion = ? AND format = ? AND color_filter = ?",
        )
        .bind(expansion)
        .bind(format)
        .bind(color_filter)
        .fetch_one(db.pool())
        .await
        .unwrap()
    }

    async fn seed_rating(
        db: &DatabaseManager,
        snapshot_id: i64,
        grp_id: i64,
        card_name: &str,
        gih_wr: Option<f64>,
        gih_games: i64,
    ) {
        sqlx::query(
            "INSERT INTO draft_card_ratings \
             (snapshot_id, grp_id, card_name, gih_wr, gih_games, rank_score, rank_method) \
             VALUES (?, ?, ?, ?, ?, 0.0, 'unrated')",
        )
        .bind(snapshot_id)
        .bind(grp_id)
        .bind(card_name)
        .bind(gih_wr)
        .bind(gih_games)
        .execute(db.pool())
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn test_card_inspector_stats_play_stats_decks_and_faced() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_full(&db, 5001, "Inspector Card", "TST", 4, "5", "Creature").await;
        seed_card_full(&db, 5002, "Inspector Card", "TS2", 4, "5", "Creature").await;

        // First seen across printings + owned copies + wildcard help.
        seed_collection(&db, 5001, 2, Some("2027-01-05T00:00:00")).await;
        seed_collection(&db, 5002, 1, Some("2026-12-01T00:00:00")).await;
        seed_economy(&db, "2027-01-01T00:00:00", 10, 5, 99, 2).await;
        seed_economy(&db, "2027-01-02T00:00:00", 10, 5, 7, 2).await;

        seed_deck(&db, "Deck Alpha", "[]").await;
        seed_deck(&db, "Deck Beta", "[]").await;
        seed_deck(&db, "Deck Gamma", "[]").await;
        seed_deck(&db, "Deck Unused", "[]").await;

        // Gamma: 4-0 (100%) but under 5 games -> not MVP.
        for (i, gf) in [(1, 1), (2, 1), (3, 0), (4, 0)] {
            let id = format!("far{i}");
            let ts = format!("2027-01-1{}T10:00:00Z", i + 1);
            seed_match_gf(&db, &id, "win", "Deck Gamma", &ts, gf).await;
            seed_turn_event(&db, &id, "play", 5002, 1).await;
        }
        // Beta: 4-1 (80%) with 5 games -> MVP.
        for (i, (result, gf)) in [
            ("win", 1),
            ("win", 1),
            ("win", 0),
            ("win", 0),
            ("loss", 0),
        ]
        .into_iter()
        .enumerate()
        {
            let id = format!("mb{}", i + 1);
            let ts = format!("2027-01-1{}T10:00:00Z", i + 4);
            seed_match_gf(&db, &id, result, "Deck Beta", &ts, gf).await;
            seed_turn_event(&db, &id, "play", 5001, 2).await;
        }
        // Alpha: 1-1 with unfinished rows that must be ignored, double cast in ma1.
        seed_match_gf(&db, "ma1", "win", "Deck Alpha", "2027-01-19T10:00:00Z", 1).await;
        seed_turn_event(&db, "ma1", "play", 5001, 1).await;
        seed_turn_event(&db, "ma1", "play", 5001, 4).await;
        seed_match_gf(&db, "ma2", "loss", "Deck Alpha", "2027-01-20T10:00:00Z", 0).await;
        seed_turn_event(&db, "ma2", "play", 5001, 2).await;
        seed_match_gf(&db, "ma3", "unknown", "Deck Alpha", "2027-01-21T10:00:00Z", 1).await;
        seed_turn_event(&db, "ma3", "play", 5001, 1).await;
        seed_match_gf(&db, "ma4", "in_progress", "Deck Alpha", "2027-01-22T10:00:00Z", 0).await;
        seed_turn_event(&db, "ma4", "play", 5001, 1).await;

        // Faced-against rows: finished opponent games only, distinct per match.
        seed_match_gf(&db, "opp-win", "win", "Some Deck", "2027-02-01T10:00:00Z", 1).await;
        sqlx::query("INSERT INTO match_cards (match_id, grp_id, is_opponent, count) VALUES ('opp-win', 5001, 1, 1), ('opp-win', 5002, 1, 1)").execute(db.pool()).await.unwrap();
        seed_match_gf(&db, "opp-loss", "loss", "Some Deck", "2027-02-02T10:00:00Z", 0).await;
        sqlx::query("INSERT INTO match_cards (match_id, grp_id, is_opponent, count) VALUES ('opp-loss', 5001, 1, 1)").execute(db.pool()).await.unwrap();
        seed_match_gf(&db, "opp-unknown", "unknown", "Some Deck", "2027-02-03T10:00:00Z", 1).await;
        sqlx::query("INSERT INTO match_cards (match_id, grp_id, is_opponent, count) VALUES ('opp-unknown', 5001, 1, 1)").execute(db.pool()).await.unwrap();
        seed_match_gf(&db, "opp-self", "win", "Some Deck", "2027-02-04T10:00:00Z", 1).await;
        sqlx::query("INSERT INTO match_cards (match_id, grp_id, is_opponent, count) VALUES ('opp-self', 5001, 0, 1)").execute(db.pool()).await.unwrap();

        let res = card_inspector_stats_for_pool(db.pool(), vec![5001, 5002], true, true)
            .await
            .unwrap();

        // Card column lightweight data.
        assert_eq!(res["first_seen"], "2026-12-01T00:00:00");
        assert_eq!(res["wildcard_help"]["owned_count"], 3);
        assert_eq!(res["wildcard_help"]["copies_missing"], 1);
        assert_eq!(res["wildcard_help"]["rarity"], "rare");
        assert_eq!(res["wildcard_help"]["wildcards_held"], 7);
        assert_eq!(res["wildcard_help"]["is_basic_land"], false);

        // Overall finished matches: 11 wins / 3 losses (unfinished excluded).
        assert_eq!(res["overall_win_rate"]["wins"], 11);
        assert_eq!(res["overall_win_rate"]["losses"], 3);
        assert_eq!(res["overall_win_rate"]["total"], 14);
        assert_eq!(res["overall_win_rate"]["win_rate"], 79);

        // Last 10 played finished matches, newest first.
        let last = res["last_results"].as_array().unwrap();
        assert_eq!(last.len(), 10);
        assert_eq!(last[0]["match_id"], "ma2");
        assert_eq!(last[1]["match_id"], "ma1");
        assert_eq!(last[9]["match_id"], "far2");
        assert_eq!(res["last_played"], "2027-01-20T10:00:00Z");
        assert_eq!(last[0]["going_first"], false);
        assert_eq!(last[1]["going_first"], true);

        // Play vs draw: first 5 games 5 wins; second 6 games 4 wins.
        assert_eq!(res["play_vs_draw"]["going_first"]["games"], 5);
        assert_eq!(res["play_vs_draw"]["going_first"]["wins"], 5);
        assert_eq!(res["play_vs_draw"]["going_first"]["win_rate"], 100);
        assert_eq!(res["play_vs_draw"]["going_second"]["games"], 6);
        assert_eq!(res["play_vs_draw"]["going_second"]["wins"], 4);
        assert_eq!(res["play_vs_draw"]["going_second"]["losses"], 2);
        assert_eq!(res["play_vs_draw"]["going_second"]["win_rate"], 67);

        // Per-deck stats and MVP threshold >= 5 games.
        assert_eq!(res["total_deck_count"], 4);
        let decks = res["deck_stats"].as_array().unwrap();
        assert_eq!(decks.len(), 3);
        assert_eq!(decks[0]["name"], "Deck Gamma");
        assert_eq!(decks[0]["games"], 4);
        assert_eq!(decks[0]["win_rate"], 100);
        assert_eq!(decks[0]["small_sample"], true);
        assert_eq!(decks[1]["name"], "Deck Beta");
        assert_eq!(decks[1]["games"], 5);
        assert_eq!(decks[1]["wins"], 4);
        assert_eq!(decks[1]["win_rate"], 80);
        assert_eq!(decks[1]["small_sample"], false);
        assert_eq!(decks[2]["name"], "Deck Alpha");
        assert_eq!(decks[2]["games"], 2);
        assert_eq!(res["mvp_deck"]["name"], "Deck Beta");

        // Faced against: finished opponent games only, distinct matches.
        assert_eq!(res["faced_against"]["games"], 2);
        assert_eq!(res["faced_against"]["wins"], 1);
        assert_eq!(res["faced_against"]["losses"], 1);
        assert_eq!(res["faced_against"]["win_rate"], 50);
    }

    #[tokio::test]
    async fn test_card_inspector_stats_picks_first_seen_and_wildcard_land_rules() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_full(&db, 7001, "Pick Card", "TST", 2, "", "Creature").await;
        seed_card_full(&db, 7101, "Island", "TST", 1, "", "Basic Land").await;
        seed_card_full(&db, 7102, "Wasteland", "TST", 1, "", "Land").await;
        seed_card_full(&db, 7103, "Snow-Covered Forest", "TST", 1, "", "Basic Snow Land").await;
        seed_collection(&db, 7102, 1, None).await;
        seed_economy(&db, "2027-01-01T00:00:00", 13, 4, 1, 0).await;

        // Draft picks: two real picks (1 and 4), simulated and non-matching ignored.
        sqlx::query(
            "INSERT INTO draft_sessions (draft_id, event_name, set_code, format, picks_per_step, is_simulated, started_at) \
             VALUES ('d-real', 'Event', 'TST', 'PremierDraftCombined', 1, 0, '2027-01-01T00:00:00'), \
                    ('d-sim', 'Event', 'TST', 'PremierDraftCombined', 1, 1, '2027-01-02T00:00:00')",
        )
        .execute(db.pool())
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO draft_picks (draft_id, pack_number, pick_number, picks_expected, pack_grp_ids_json, picked_grp_ids_json, timestamp) \
             VALUES ('d-real', 1, 1, 1, '[]', '[7001]', datetime('now')), \
                    ('d-real', 1, 2, 1, '[]', '[9999]', datetime('now')), \
                    ('d-real', 1, 4, 1, '[]', '[1234, 7001]', datetime('now')), \
                    ('d-sim', 1, 3, 1, '[]', '[7001]', datetime('now'))",
        )
        .execute(db.pool())
        .await
        .unwrap();

        let res = card_inspector_stats_for_pool(db.pool(), vec![7001], true, true)
            .await
            .unwrap();
        assert_eq!(res["first_seen"], serde_json::Value::Null);
        assert_eq!(res["wildcard_help"]["owned_count"], 0);
        assert_eq!(res["wildcard_help"]["copies_missing"], 4);
        assert_eq!(res["wildcard_help"]["rarity"], "common");
        assert_eq!(res["wildcard_help"]["wildcards_held"], 13);
        assert_eq!(res["draft_picks"]["count"], 2);
        assert!((res["draft_picks"]["average_pick"].as_f64().unwrap() - 2.5).abs() < 1e-9);

        // Basic lands skip wildcard help, nonbasic lands do not.
        let basic = card_inspector_stats_for_pool(db.pool(), vec![7101], true, true)
            .await
            .unwrap();
        assert_eq!(basic["wildcard_help"]["is_basic_land"], true);
        assert_eq!(basic["wildcard_help"]["rarity"], serde_json::Value::Null);
        assert_eq!(basic["wildcard_help"]["wildcards_held"], serde_json::Value::Null);

        let snow_basic = card_inspector_stats_for_pool(db.pool(), vec![7103], true, true)
            .await
            .unwrap();
        assert_eq!(snow_basic["wildcard_help"]["is_basic_land"], true);
        assert_eq!(snow_basic["wildcard_help"]["rarity"], serde_json::Value::Null);

        let nonbasic = card_inspector_stats_for_pool(db.pool(), vec![7102], true, true)
            .await
            .unwrap();
        assert_eq!(nonbasic["wildcard_help"]["is_basic_land"], false);
        assert_eq!(nonbasic["wildcard_help"]["rarity"], "common");
        assert_eq!(nonbasic["wildcard_help"]["copies_missing"], 3);
        assert_eq!(nonbasic["wildcard_help"]["wildcards_held"], 13);
        assert_eq!(nonbasic["first_seen"], serde_json::Value::Null);

        // Multiple printings: earliest first_seen wins.
        seed_card_full(&db, 7201, "Old Card", "TST", 3, "", "Creature").await;
        seed_card_full(&db, 7202, "Old Card", "TS2", 3, "", "Creature").await;
        seed_collection(&db, 7201, 1, Some("2026-07-01T00:00:00")).await;
        seed_collection(&db, 7202, 1, Some("2025-01-01T00:00:00")).await;
        let old = card_inspector_stats_for_pool(db.pool(), vec![7201, 7202], false, false)
            .await
            .unwrap();
        assert_eq!(old["first_seen"], "2025-01-01T00:00:00");
        assert_eq!(old["wildcard_help"]["rarity"], "uncommon");
        assert_eq!(old["wildcard_help"]["wildcards_held"], 4);
    }

    #[tokio::test]
    async fn test_card_inspector_stats_draft_contexts_rank_and_pairs() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_full(&db, 6001, "Green Rare", "TST", 4, "5", "Creature").await;
        seed_card_full(&db, 6006, "Other Green Rare", "TST", 4, "G", "Creature").await;
        seed_card_full(&db, 6002, "Green Common", "TST", 2, "5", "Creature").await;
        seed_card_full(&db, 6003, "Blue Rare", "TST", 4, "2", "Creature").await;
        seed_card_full(&db, 6004, "Third Green Rare", "TST", 4, "5", "Creature").await;
        seed_card_full(&db, 6005, "Colorless Rare", "TST", 4, "", "Creature").await;
        seed_card_full(&db, 6007, "Below Sample", "TST", 4, "5", "Creature").await;
        seed_card_full(&db, 6008, "Null Green Rare", "TST", 4, "5", "Creature").await;

        let all_snap = seed_snapshot(
            &db,
            "TST",
            "PremierDraftCombined",
            "ALL",
            "2027-01-15",
            Some(0.55),
            0,
        )
        .await;
        seed_rating(&db, all_snap, 6001, "Green Rare", Some(0.60), 500).await;
        seed_rating(&db, all_snap, 6006, "Other Green Rare", Some(0.65), 400).await;
        seed_rating(&db, all_snap, 6004, "Third Green Rare", Some(0.50), 300).await;
        seed_rating(&db, all_snap, 6008, "Null Green Rare", None, 100).await;
        seed_rating(&db, all_snap, 6002, "Green Common", Some(0.70), 200).await;
        seed_rating(&db, all_snap, 6003, "Blue Rare", Some(0.80), 200).await;
        seed_rating(&db, all_snap, 6005, "Colorless Rare", Some(0.70), 100).await;
        seed_rating(&db, all_snap, 6007, "Below Sample", None, 10).await;

        for pair in ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"] {
            let snap = seed_snapshot(
                &db,
                "TST",
                "PremierDraftCombined",
                pair,
                "2027-01-15",
                Some(0.50),
                0,
            )
            .await;
            match pair {
                "GW" => {
                    seed_rating(&db, snap, 6001, "Green Rare", Some(0.62), 120).await;
                    seed_rating(&db, snap, 6006, "Other Green Rare", Some(0.51), 90).await;
                }
                "RG" => {
                    seed_rating(&db, snap, 6001, "Green Rare", Some(0.58), 110).await;
                    seed_rating(&db, snap, 6006, "Other Green Rare", Some(0.49), 80).await;
                }
                "BG" => {
                    seed_rating(&db, snap, 6001, "Green Rare", None, 5).await;
                }
                "WU" => {
                    seed_rating(&db, snap, 6005, "Colorless Rare", Some(0.61), 70).await;
                }
                "BR" => {
                    seed_rating(&db, snap, 6005, "Colorless Rare", Some(0.59), 60).await;
                }
                "UB" => {
                    seed_rating(&db, snap, 6005, "Colorless Rare", Some(0.65), 80).await;
                }
                _ => {}
            }
        }

        // Target card rank 2 of 3 rated same-color (G == 5) same-rarity cards;
        // null gih_wr excluded, other colors/rarities excluded.
        let res = card_inspector_stats_for_pool(db.pool(), vec![6001], true, true)
            .await
            .unwrap();
        let ctx = &res["draft_contexts"].as_array().unwrap()[0];
        assert_eq!(ctx["expansion"], "TST");
        assert_eq!(ctx["format"], "PremierDraftCombined");
        assert_eq!(ctx["dataset_date"], "2027-01-15");
        assert_eq!(ctx["is_test_fixture"], false);
        assert_eq!(ctx["mean_gih_wr"], 0.55);
        assert_eq!(ctx["target_gih_wr"], 0.60);
        assert_eq!(ctx["rank"], 2);
        assert_eq!(ctx["ranked_total"], 3);
        assert_eq!(ctx["color_label"], "Green");
        assert_eq!(ctx["rarity_label"], "Rare");

        // Pairs contain the card's own GIH WR from each pair snapshot; null/missing hidden.
        let pairs = ctx["color_pairs"].as_array().unwrap();
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[0]["pair"], "GW");
        assert_eq!(pairs[0]["guild"], "Selesnya");
        assert_eq!(pairs[0]["gih_wr"], 0.62);
        assert_eq!(pairs[0]["gih_games"], 120);
        assert_eq!(pairs[1]["pair"], "RG");
        assert_eq!(pairs[1]["guild"], "Gruul");
        assert_eq!(pairs[1]["gih_wr"], 0.58);

        // Same-color card returns its own different pair values.
        let other = card_inspector_stats_for_pool(db.pool(), vec![6006], true, true)
            .await
            .unwrap();
        let other_ctx = &other["draft_contexts"].as_array().unwrap()[0];
        assert_eq!(other_ctx["rank"], 1);
        assert_eq!(other_ctx["target_gih_wr"], 0.65);
        let other_pairs = other_ctx["color_pairs"].as_array().unwrap();
        assert_eq!(other_pairs.len(), 2);
        assert_eq!(other_pairs[0]["pair"], "GW");
        assert_eq!(other_pairs[0]["gih_wr"], 0.51);
        assert_eq!(other_pairs[1]["pair"], "RG");
        assert_eq!(other_pairs[1]["gih_wr"], 0.49);

        // Colorless card compares all pairs, sorted by this card's own GIH WR.
        let colorless = card_inspector_stats_for_pool(db.pool(), vec![6005], true, true)
            .await
            .unwrap();
        let c_ctx = &colorless["draft_contexts"].as_array().unwrap()[0];
        assert_eq!(c_ctx["color_label"], "Colorless");
        assert_eq!(c_ctx["rank"], 1);
        assert_eq!(c_ctx["ranked_total"], 1);
        let c_pairs = c_ctx["color_pairs"].as_array().unwrap();
        assert_eq!(c_pairs.len(), 3);
        assert_eq!(c_pairs[0]["pair"], "UB");
        assert_eq!(c_pairs[0]["guild"], "Dimir");
        assert_eq!(c_pairs[0]["gih_wr"], 0.65);
        assert_eq!(c_pairs[1]["pair"], "WU");
        assert_eq!(c_pairs[1]["guild"], "Azorius");
        assert_eq!(c_pairs[1]["gih_wr"], 0.61);
        assert_eq!(c_pairs[2]["pair"], "BR");
        assert_eq!(c_pairs[2]["guild"], "Rakdos");
        assert_eq!(c_pairs[2]["gih_wr"], 0.59);

        // Unrated card: no rank, empty pair list (hide block).
        let below = card_inspector_stats_for_pool(db.pool(), vec![6007], true, true)
            .await
            .unwrap();
        let b_ctx = &below["draft_contexts"].as_array().unwrap()[0];
        assert!(b_ctx["target_gih_wr"].is_null());
        assert!(b_ctx["rank"].is_null());
        assert_eq!(b_ctx["ranked_total"], 0);
        assert_eq!(b_ctx["color_pairs"].as_array().unwrap().len(), 0);
    }

    #[tokio::test]
    async fn test_card_inspector_stats_lightweight_flags() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_full(&db, 8001, "Lazy Card", "TST", 4, "5", "Creature").await;
        seed_collection(&db, 8001, 1, Some("2027-01-01T00:00:00")).await;
        seed_economy(&db, "2027-01-01T00:00:00", 1, 1, 8, 1).await;
        seed_deck(&db, "Lazy Deck", "[]").await;
        seed_match_gf(&db, "lazy-m1", "win", "Lazy Deck", "2027-01-01T10:00:00Z", 1).await;
        seed_turn_event(&db, "lazy-m1", "play", 8001, 2).await;

        let light = card_inspector_stats_for_pool(db.pool(), vec![8001], false, false)
            .await
            .unwrap();
        assert_eq!(light["first_seen"], "2027-01-01T00:00:00");
        assert_eq!(light["wildcard_help"]["wildcards_held"], 8);
        assert_eq!(light["total_deck_count"], 0);
        assert_eq!(light["deck_stats"].as_array().unwrap().len(), 0);
        assert_eq!(light["last_results"].as_array().unwrap().len(), 0);
        assert_eq!(light["overall_win_rate"]["total"], 0);
        assert!(light["mvp_deck"].is_null());

        let details_only = card_inspector_stats_for_pool(db.pool(), vec![8001], true, false)
            .await
            .unwrap();
        assert_eq!(details_only["total_deck_count"], 1);
        assert_eq!(details_only["deck_stats"].as_array().unwrap().len(), 1);
        assert_eq!(details_only["mvp_deck"], serde_json::Value::Null);
        assert_eq!(details_only["last_results"].as_array().unwrap().len(), 0);
        assert_eq!(details_only["overall_win_rate"]["total"], 0);
    }

    #[tokio::test]
    async fn test_card_inspector_stats_not_cast_win_rate() {
        let db = DatabaseManager::init().await.expect("db init");
        seed_card_full(&db, 9001, "Uncast Card", "TST", 4, "5", "Creature").await;
        seed_deck(&db, "Cast Deck", r#"[{"grp_id":9001,"count":4},{"grp_id":9002,"count":2}]"#).await;
        seed_deck(&db, "Other Deck", r#"[{"grp_id":9999,"count":4}]"#).await;

        // In Cast Deck, tracked games where the card was never cast: a win with
        // only opening-hand draws recorded, a loss with a different card played,
        // and another win where a different card was played.
        seed_match_gf(&db, "nc-win", "win", "Cast Deck", "2027-01-01T10:00:00Z", 1).await;
        seed_turn_event(&db, "nc-win", "draw", 9002, 0).await;
        seed_match_gf(&db, "nc-loss", "loss", "Cast Deck", "2027-01-02T10:00:00Z", 0).await;
        seed_turn_event(&db, "nc-loss", "play", 9002, 2).await;
        seed_match_gf(&db, "nc-win2", "win", "Cast Deck", "2027-01-03T10:00:00Z", 1).await;
        seed_turn_event(&db, "nc-win2", "play", 9002, 2).await;
        // Legacy/untracked matches with no turn events must NOT be classified as
        // "not cast" - their missing play event is missing telemetry, not proof.
        seed_match_gf(&db, "nc-legacy-win", "win", "Cast Deck", "2027-01-08T10:00:00Z", 1).await;
        seed_match_gf(&db, "nc-legacy-loss", "loss", "Cast Deck", "2027-01-09T10:00:00Z", 0).await;
        // Opponent-only events do not prove hero play-by-play coverage.
        seed_match_gf(&db, "nc-opp-only", "win", "Cast Deck", "2027-01-10T10:00:00Z", 1).await;
        sqlx::query(
            "INSERT INTO match_turn_events (match_id, turn_number, seat_id, event_type, grp_id, timestamp) \
             VALUES ('nc-opp-only', 1, 2, 'play', 9002, datetime('now'))",
        )
        .execute(db.pool())
        .await
        .unwrap();
        // Cast: excluded from not-cast.
        seed_match_gf(&db, "nc-cast", "win", "Cast Deck", "2027-01-04T10:00:00Z", 1).await;
        seed_turn_event(&db, "nc-cast", "play", 9001, 2).await;
        // Unfinished and deck-without-card matches excluded.
        seed_match_gf(&db, "nc-unknown", "unknown", "Cast Deck", "2027-01-05T10:00:00Z", 1).await;
        seed_match_gf(&db, "nc-progress", "in_progress", "Cast Deck", "2027-01-06T09:00:00Z", 1).await;
        seed_match_gf(&db, "nc-other-deck", "win", "Other Deck", "2027-01-07T10:00:00Z", 1).await;

        let res = card_inspector_stats_for_pool(db.pool(), vec![9001], true, true)
            .await
            .unwrap();
        assert_eq!(res["not_cast"]["games"], 3);
        assert_eq!(res["not_cast"]["wins"], 2);
        assert_eq!(res["not_cast"]["losses"], 1);
        assert_eq!(res["not_cast"]["win_rate"], 67);
    }

}

