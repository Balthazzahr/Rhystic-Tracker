//! Local 17Lands CC BY 4.0 draft ratings store, shared pick-scoring engine,
//! emerging colour-pair detector, off-colour pivot flagging, and winning-deck
//! composition targets.
//!
//! Shared between the Draft section (Stage C) and the Live Draft Overlay
//! (Stage D) so both surfaces always produce identical scores and reasons.

use super::DraftCardInfo;
use crate::db::DatabaseManager;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};

pub const MIN_SAMPLE_GAMES: i32 = 500;
pub const GUILD_PAIRS: [&str; 10] = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"];
pub const ATTRIBUTION: &str =
    "Data aggregated from 17Lands Public Data Sets (CC BY 4.0). Not endorsed by 17Lands.";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DatasetCardRow {
    pub grp_id: Option<u32>,
    pub card_name: String,
    pub gih_wr: Option<f64>,
    pub gih_games: i32,
    pub oh_wr: Option<f64>,
    pub alsa: Option<f64>,
    pub ata: Option<f64>,
    pub iwd: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DatasetDeckTarget {
    pub games: i32,
    pub archetype_win_rate: Option<f64>,
    pub target_creatures_min: i32,
    pub target_creatures_max: i32,
    pub target_spells_min: i32,
    pub target_spells_max: i32,
    pub target_lands: i32,
    pub curve: Vec<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DatasetFilterBlock {
    pub mean_gih_wr: Option<f64>,
    pub std_gih_wr: Option<f64>,
    pub cards: Vec<DatasetCardRow>,
    pub deck_target: Option<DatasetDeckTarget>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DraftDatasetPayload {
    pub schema_version: u32,
    pub expansion: String,
    pub format: String,
    pub dataset_date: String,
    pub total_games: i32,
    #[serde(default = "default_min_sample")]
    pub min_sample_games: i32,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub attribution: String,
    pub filters: HashMap<String, DatasetFilterBlock>,
}

fn default_min_sample() -> i32 {
    MIN_SAMPLE_GAMES
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct StoredCardRating {
    pub grp_id: u32,
    pub card_name: String,
    pub gih_wr: Option<f64>,
    pub gih_games: i32,
    pub oh_wr: Option<f64>,
    pub alsa: Option<f64>,
    pub ata: Option<f64>,
    pub iwd: Option<f64>,
    pub letter_grade: Option<String>,
    pub rank_score: f64,
    /// "color_gih_wr" | "all_decks_gih_wr" | "ata" | "unrated"
    pub rank_method: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DeckCompositionTargetView {
    pub color_filter: String,
    pub games: i32,
    pub archetype_win_rate: Option<f64>,
    pub target_creatures_min: i32,
    pub target_creatures_max: i32,
    pub target_spells_min: i32,
    pub target_spells_max: i32,
    pub target_lands: i32,
    /// 6 buckets: [1, 2, 3, 4, 5, 6+]
    pub curve: Vec<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DraftRatingsDatasetSummary {
    pub expansion: String,
    pub format: String,
    pub dataset_date: String,
    pub fetched_at: String,
    pub card_count: i32,
    pub is_test_fixture: bool,
    pub fallback_label: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct EmergingColorPair {
    pub pair: String,
    pub score: f64,
    pub pool_matches: usize,
    pub archetype_win_rate: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ScoredPackCard {
    pub grp_id: u32,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
    pub gih_games: i32,
    pub alsa: Option<f64>,
    pub ata: Option<f64>,
    pub iwd: Option<f64>,
    /// True when the active filter has < 500 games for this card.
    pub low_sample: bool,
    /// "color_gih_wr" | "all_decks_gih_wr" | "ata" | "unrated"
    pub rank_method: String,
    /// Raw power score (for "Best overall").
    pub overall_score: f64,
    /// Colour-weighted score (for "Best for your colours").
    pub color_score: f64,
    pub is_on_color: bool,
    pub is_pivot_candidate: bool,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PickHighlight {
    pub grp_id: u32,
    pub card_name: String,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DeckThemeTag {
    /// e.g. "Artifacts", "Officer Tribal", "Tokens (Go-Wide)", "Aristocrats", "Spellslinger"
    pub name: String,
    /// Number of cards in the picked pool contributing to this theme.
    pub count: usize,
    /// True if anchored by a high-rated bomb / build-around direction card.
    pub has_anchor: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DeckDirectionCard {
    pub grp_id: u32,
    pub card_name: String,
    pub letter_grade: Option<String>,
    /// Themes this build-around / bomb points toward.
    pub themes: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DeckStyleEstimate {
    /// "Aggro" | "Tempo" | "Midrange" | "Ramp" | "Control" | "Combo" | "Building Around"
    pub style: String,
    /// "Early Signal" (1–3 with direction bomb) | "Early Estimate" (4–8) | "Moderate Estimate" (9–16) | "Strong Estimate" (17+)
    pub confidence: String,
    pub nonland_count: usize,
    pub avg_mana_value: f64,
    /// Percentage of non-land cards that are creatures (0.0..=100.0).
    pub creature_ratio: f64,
    pub early_plays: usize,
    pub top_end: usize,
    pub suggested_lands: u8,
    /// Up to 3 detected deck synergy / theme tags (Tribal, Artifacts, Aristocrats, Blink, etc.).
    pub themes: Vec<DeckThemeTag>,
    /// High-rated bombs / build-around direction cards steering the draft toward a deck type.
    pub direction_cards: Vec<DeckDirectionCard>,
    /// Optional set-specific two-colour signpost theme (when set & emerging pair match).
    pub set_theme_hint: Option<String>,
    pub summary: String,
    pub advice: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PackEvaluationView {
    pub has_data: bool,
    pub no_data_reason: Option<String>,
    pub dataset: Option<DraftRatingsDatasetSummary>,
    pub attribution: String,
    pub active_color_filter: String,
    pub commitment_weight: f64,
    pub emerging_pairs: Vec<EmergingColorPair>,
    pub deck_target: Option<DeckCompositionTargetView>,
    pub deck_style: Option<DeckStyleEstimate>,
    pub best_overall: Option<PickHighlight>,
    pub best_for_colors: Option<PickHighlight>,
    pub pivot_flag: Option<PickHighlight>,
    pub cards: Vec<ScoredPackCard>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CardInspectorDraftRating {
    pub expansion: String,
    pub format: String,
    pub dataset_date: String,
    pub is_test_fixture: bool,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
    pub gih_games: i32,
    pub oh_wr: Option<f64>,
    pub alsa: Option<f64>,
    pub ata: Option<f64>,
    pub iwd: Option<f64>,
    pub rank_method: String,
}

/// Deterministic Limited Grades style letter grade from GIH WR z-score.
pub fn z_score_to_letter_grade(z: f64) -> &'static str {
    if z >= 1.65 {
        "A+"
    } else if z >= 1.30 {
        "A"
    } else if z >= 0.95 {
        "A-"
    } else if z >= 0.65 {
        "B+"
    } else if z >= 0.35 {
        "B"
    } else if z >= 0.05 {
        "B-"
    } else if z >= -0.25 {
        "C+"
    } else if z >= -0.55 {
        "C"
    } else if z >= -0.85 {
        "C-"
    } else if z >= -1.15 {
        "D+"
    } else if z >= -1.45 {
        "D"
    } else if z >= -1.75 {
        "D-"
    } else {
        "F"
    }
}

/// Map ATA (Average Taken At, 1.0..=14.0) onto a z-score scale so low-sample
/// cards taken early (e.g. ATA 1.7) rank near the top rather than at the bottom.
pub fn ata_to_rank_score(ata: f64) -> f64 {
    // Typical draft pack: ATA 1.5 -> +1.55σ (A/A+), ATA 5.5 -> +0.25σ (B-), ATA 10.5 -> -1.15σ (D+)
    (6.2 - ata.clamp(1.0, 14.0)) * 0.32
}

/// Progressive colour commitment weight: starts near 0 on P1P1 and grows
/// smoothly as the pool commits, reaching 1.0 around pick 11+.
pub fn color_commitment_weight(pool_len: usize) -> f64 {
    match pool_len {
        0 => 0.0,
        1 => 0.05,
        2 => 0.12,
        3 => 0.22,
        4 => 0.35,
        5 => 0.48,
        6 => 0.60,
        7 => 0.72,
        8 => 0.82,
        9 => 0.90,
        10 => 0.96,
        _ => 1.0,
    }
}

/// Decode MTGA colour strings (`"1,5"`, `"R,G"`, `"WU"`) and mana cost strings
/// (including hybrid symbols like `o(R/G)` or `{R/G}`) into a set of W/U/B/R/G chars.
pub(crate) fn card_color_set(card: &DraftCardInfo) -> HashSet<char> {
    let mut set = HashSet::new();
    for token in card.colors.split(|c: char| c == ',' || c.is_whitespace()) {
        let t = token.trim().to_ascii_uppercase();
        match t.as_str() {
            "1" => { set.insert('W'); }
            "2" => { set.insert('U'); }
            "3" => { set.insert('B'); }
            "4" => { set.insert('R'); }
            "5" => { set.insert('G'); }
            _ => {
                for ch in t.chars() {
                    if matches!(ch, 'W' | 'U' | 'B' | 'R' | 'G') {
                        set.insert(ch);
                    }
                }
            }
        }
    }
    if set.is_empty() {
        if let Some(ref mc) = card.mana_cost {
            let up = mc.to_ascii_uppercase();
            // Match {W}, oW, (R/G), R/G, etc.
            let bytes = up.as_bytes();
            for i in 0..bytes.len() {
                let ch = bytes[i] as char;
                if matches!(ch, 'W' | 'U' | 'B' | 'R' | 'G') {
                    let prev = if i > 0 { bytes[i - 1] as char } else { ' ' };
                    if matches!(prev, 'O' | '{' | '(' | '/') {
                        set.insert(ch);
                    }
                }
            }
        }
    }
    set
}

/// True if every coloured pip in `card.mana_cost` is a hybrid symbol (e.g. `o(R/G)o(R/G)`),
/// meaning the card can be cast in a deck playing EITHER colour of the hybrid pair.
fn is_pure_hybrid_cost(card: &DraftCardInfo) -> bool {
    let Some(ref mc) = card.mana_cost else {
        return false;
    };
    let up = mc.to_ascii_uppercase();
    if !up.contains('/') {
        return false;
    }
    // Strip parenthesized/braced hybrid groups like (R/G) or {R/G}; if no standalone
    // coloured pips remain, the card is purely hybrid-castable.
    let mut cleaned = String::with_capacity(up.len());
    let mut depth = 0usize;
    for ch in up.chars() {
        match ch {
            '(' | '{' => depth += 1,
            ')' | '}' => depth = depth.saturating_sub(1),
            _ if depth == 0 => cleaned.push(ch),
            _ => {}
        }
    }
    !cleaned.chars().any(|c| matches!(c, 'W' | 'U' | 'B' | 'R' | 'G'))
}

pub(crate) fn is_card_on_color_pair(card: &DraftCardInfo, pair: &str) -> bool {
    let colors = card_color_set(card);
    if colors.is_empty() {
        return true; // Colorless / artifacts fit any colour pair
    }
    if is_pure_hybrid_cost(card) {
        return colors.iter().any(|c| pair.contains(*c));
    }
    colors.iter().all(|c| pair.contains(*c))
}

pub(crate) fn is_card_splashable(card: &DraftCardInfo, pair: &str) -> bool {
    let colors = card_color_set(card);
    if colors.is_empty() {
        return true;
    }
    let off_count = colors.iter().filter(|c| !pair.contains(**c)).count();
    off_count == 1
}

fn normalize_card_name(name: &str) -> String {
    name.split("//")
        .next()
        .unwrap_or(name)
        .trim()
        .to_ascii_lowercase()
}

/// Ingest a compact 17Lands CC BY 4.0 dataset JSON into SQLite, resolving
/// missing `grp_id`s from `cards_cache` by `(name, set_code)`.
pub async fn ingest_dataset_json(
    db: &DatabaseManager,
    json_str: &str,
    source_sha256: Option<&str>,
    is_test_fixture: bool,
) -> Result<DraftRatingsDatasetSummary, String> {
    let payload: DraftDatasetPayload =
        serde_json::from_str(json_str).map_err(|e| format!("invalid draft dataset JSON: {e}"))?;
    let expansion = payload.expansion.trim().to_ascii_uppercase();
    let format = payload.format.trim().to_string();
    let fetched_at = chrono::Utc::now().to_rfc3339();

    // Load name -> grp_id lookup for this expansion from cards_cache.
    let cache_rows = sqlx::query(
        "SELECT grp_id, name, alt_name FROM cards_cache WHERE UPPER(set_code) = ?",
    )
    .bind(&expansion)
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    let mut name_to_grp: HashMap<String, u32> = HashMap::new();
    for r in cache_rows {
        let gid = r.get::<i64, _>("grp_id") as u32;
        let name: String = r.get("name");
        name_to_grp.entry(normalize_card_name(&name)).or_insert(gid);
        if let Some(alt) = r.get::<Option<String>, _>("alt_name") {
            name_to_grp.entry(normalize_card_name(&alt)).or_insert(gid);
        }
    }

    let mut tx = db.pool().begin().await.map_err(|e| e.to_string())?;
    let mut all_card_count = 0i32;

    for (color_filter, block) in &payload.filters {
        let cf = color_filter.trim().to_ascii_uppercase();
        let mean = block.mean_gih_wr;
        let std = block.std_gih_wr.filter(|&s| s > 0.0001);

        // Delete any existing snapshot for (expansion, format, cf) so ON DELETE CASCADE cleans child rows.
        sqlx::query(
            "DELETE FROM draft_ratings_snapshots WHERE expansion = ? AND format = ? AND color_filter = ?",
        )
        .bind(&expansion)
        .bind(&format)
        .bind(&cf)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        let res = sqlx::query(
            "INSERT INTO draft_ratings_snapshots \
             (expansion, format, color_filter, dataset_date, fetched_at, mean_gih_wr, std_gih_wr, card_count, source_sha256, is_test_fixture) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&expansion)
        .bind(&format)
        .bind(&cf)
        .bind(&payload.dataset_date)
        .bind(&fetched_at)
        .bind(mean)
        .bind(std)
        .bind(block.cards.len() as i32)
        .bind(source_sha256)
        .bind(if is_test_fixture { 1 } else { 0 })
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
        let snap_id = res.last_insert_rowid();

        let mut inserted = 0i32;
        for row in &block.cards {
            let Some(grp_id) = row
                .grp_id
                .or_else(|| name_to_grp.get(&normalize_card_name(&row.card_name)).copied())
            else {
                continue;
            };

            let (letter_grade, rank_score, rank_method) = match (row.gih_wr, mean, std) {
                (Some(wr), Some(m), Some(s)) if row.gih_games >= payload.min_sample_games => {
                    let z = (wr - m) / s;
                    (
                        Some(z_score_to_letter_grade(z).to_string()),
                        z,
                        if cf == "ALL" {
                            "all_decks_gih_wr"
                        } else {
                            "color_gih_wr"
                        },
                    )
                }
                _ => {
                    if let Some(ata) = row.ata.or(row.alsa) {
                        (None, ata_to_rank_score(ata), "ata")
                    } else {
                        (None, -2.0, "unrated")
                    }
                }
            };

            sqlx::query(
                "INSERT OR REPLACE INTO draft_card_ratings \
                 (snapshot_id, grp_id, card_name, gih_wr, gih_games, oh_wr, alsa, ata, iwd, letter_grade, rank_score, rank_method) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(snap_id)
            .bind(grp_id as i64)
            .bind(&row.card_name)
            .bind(row.gih_wr)
            .bind(row.gih_games)
            .bind(row.oh_wr)
            .bind(row.alsa)
            .bind(row.ata)
            .bind(row.iwd)
            .bind(letter_grade)
            .bind(rank_score)
            .bind(rank_method)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
            inserted += 1;
        }

        if cf == "ALL" {
            all_card_count = inserted;
        }

        if let Some(ref target) = block.deck_target {
            let curve_json = serde_json::to_string(&target.curve).unwrap_or_else(|_| "[2,5,5,4,3,2]".into());
            sqlx::query(
                "INSERT OR REPLACE INTO draft_deck_targets \
                 (expansion, format, color_filter, games, archetype_win_rate, target_creatures_min, target_creatures_max, target_spells_min, target_spells_max, target_lands, curve_json) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&expansion)
            .bind(&format)
            .bind(&cf)
            .bind(target.games)
            .bind(target.archetype_win_rate)
            .bind(target.target_creatures_min)
            .bind(target.target_creatures_max)
            .bind(target.target_spells_min)
            .bind(target.target_spells_max)
            .bind(target.target_lands)
            .bind(curve_json)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;

    Ok(DraftRatingsDatasetSummary {
        expansion,
        format,
        dataset_date: payload.dataset_date,
        fetched_at,
        card_count: all_card_count,
        is_test_fixture,
        fallback_label: None,
    })
}

/// Test-Environment–only helper: generate a clearly labelled synthetic ratings
/// dataset for a set from `cards_cache` so the user can test every Stage C
/// feature (grades, All Decks -> ATA low-sample fallback, emerging colour pairs,
/// off-colour pivot flags, and winning-deck targets) against the fake draft.
pub async fn seed_test_sample_ratings(
    db: &DatabaseManager,
    expansion: &str,
) -> Result<DraftRatingsDatasetSummary, String> {
    let exp = expansion.trim().to_ascii_uppercase();
    let rows = sqlx::query(
        "SELECT grp_id, COALESCE(alt_name, name) AS display_name, rarity, cmc, COALESCE(colors, '') AS colors \
         FROM cards_cache \
         WHERE UPPER(set_code) = ? \
           AND rarity >= 2 \
           AND COALESCE(card_type, '') NOT LIKE '%Basic Land%' \
           AND COALESCE(card_type, '') NOT LIKE '%Token%' \
           AND COALESCE(card_type, '') NOT LIKE '%Emblem%' \
         ORDER BY grp_id ASC",
    )
    .bind(&exp)
    .fetch_all(db.pool())
    .await
    .map_err(|e| e.to_string())?;

    if rows.is_empty() {
        return Err(format!("No cards found in cards_cache for set {exp}"));
    }

    let mut all_cards = Vec::with_capacity(rows.len());
    let mut pair_cards: HashMap<&str, Vec<DatasetCardRow>> = HashMap::new();
    for pair in GUILD_PAIRS {
        pair_cards.insert(pair, Vec::new());
    }

    for (idx, r) in rows.iter().enumerate() {
        let grp_id = r.get::<i64, _>("grp_id") as u32;
        let name: String = r.get("display_name");
        let rarity: i32 = r.get("rarity");
        let cmc: i32 = r.get("cmc");
        let colors: String = r.get("colors");

        // Deterministic spread by rarity + hash so Mythics/Rares tend high, with
        // realistic variance and a few intentional low-sample (< 500g) cards.
        let hash = (grp_id.wrapping_mul(2654435761) >> 24) as f64 / 255.0; // 0.0..1.0
        let base_wr = match rarity {
            5 => 0.595 + (hash - 0.35) * 0.09,
            4 => 0.575 + (hash - 0.40) * 0.09,
            3 => 0.550 + (hash - 0.45) * 0.07,
            _ => 0.525 + (hash - 0.50) * 0.06,
        };
        let is_low_sample_all = idx % 13 == 0;
        let gih_games = if is_low_sample_all { 180 + (idx as i32 % 200) } else { 1200 + (idx as i32 * 37 % 4500) };
        let gih_wr = if gih_games >= MIN_SAMPLE_GAMES {
            Some((base_wr * 10000.0).round() / 10000.0)
        } else {
            None
        };
        let ata = match rarity {
            5 => 1.4 + hash * 1.8,
            4 => 1.8 + hash * 2.6,
            3 => 3.5 + hash * 4.0,
            _ => 5.5 + hash * 6.0,
        };
        let alsa = (ata - 0.65).max(1.0);
        let iwd = gih_wr.map(|wr| ((wr - 0.54) * 0.75 * 10000.0).round() / 10000.0);

        all_cards.push(DatasetCardRow {
            grp_id: Some(grp_id),
            card_name: name.clone(),
            gih_wr,
            gih_games,
            oh_wr: gih_wr.map(|w| ((w - 0.005) * 10000.0).round() / 10000.0),
            alsa: Some((alsa * 100.0).round() / 100.0),
            ata: Some((ata * 100.0).round() / 100.0),
            iwd,
        });

        for pair in GUILD_PAIRS {
            let pair_bonus = if !colors.is_empty() && colors.chars().all(|c| pair.contains(c)) {
                0.012 + (if cmc == 2 { 0.006 } else { 0.0 })
            } else {
                -0.018
            };
            // Make some cards low-sample inside a colour pair (to test All Decks fallback!).
            let p_games = if idx % 5 == 0 { 220 } else { 650 + (idx as i32 * 19 % 1200) };
            let p_wr = if p_games >= MIN_SAMPLE_GAMES {
                Some(((base_wr + pair_bonus) * 10000.0).round() / 10000.0)
            } else {
                None
            };
            pair_cards.get_mut(pair).unwrap().push(DatasetCardRow {
                grp_id: Some(grp_id),
                card_name: name.clone(),
                gih_wr: p_wr,
                gih_games: p_games,
                oh_wr: p_wr,
                alsa: Some((alsa * 100.0).round() / 100.0),
                ata: Some((ata * 100.0).round() / 100.0),
                iwd: p_wr.map(|wr| ((wr - 0.54) * 0.75 * 10000.0).round() / 10000.0),
            });
        }
    }

    let mut filters = HashMap::new();
    filters.insert(
        "ALL".to_string(),
        DatasetFilterBlock {
            mean_gih_wr: Some(0.550),
            std_gih_wr: Some(0.035),
            cards: all_cards,
            deck_target: Some(DatasetDeckTarget {
                games: 45_000,
                archetype_win_rate: Some(0.552),
                target_creatures_min: 15,
                target_creatures_max: 17,
                target_spells_min: 6,
                target_spells_max: 8,
                target_lands: 17,
                curve: vec![2.0, 6.0, 5.5, 4.0, 3.0, 2.5],
            }),
        },
    );

    for (i, pair) in GUILD_PAIRS.iter().enumerate() {
        let aggro = matches!(*pair, "RW" | "BR" | "RG");
        filters.insert(
            (*pair).to_string(),
            DatasetFilterBlock {
                mean_gih_wr: Some(0.554),
                std_gih_wr: Some(0.036),
                cards: pair_cards.remove(pair).unwrap_or_default(),
                deck_target: Some(DatasetDeckTarget {
                    games: 4_200 + (i as i32 * 310),
                    archetype_win_rate: Some(0.545 + (i as f64 % 5.0) * 0.008),
                    target_creatures_min: if aggro { 16 } else { 14 },
                    target_creatures_max: if aggro { 18 } else { 16 },
                    target_spells_min: if aggro { 5 } else { 7 },
                    target_spells_max: if aggro { 7 } else { 9 },
                    target_lands: if aggro { 16 } else { 17 },
                    curve: if aggro {
                        vec![3.5, 7.5, 5.5, 4.0, 2.0, 1.5]
                    } else {
                        vec![1.5, 5.5, 5.5, 4.5, 3.5, 2.5]
                    },
                }),
            },
        );
    }

    let payload = DraftDatasetPayload {
        schema_version: 1,
        expansion: exp,
        format: "TestFixture".to_string(),
        dataset_date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
        total_games: 45_000,
        min_sample_games: MIN_SAMPLE_GAMES,
        license: "Test Fixture (synthetic — not real 17Lands data)".to_string(),
        attribution: "Synthetic Test Fixture — load real 17Lands CC BY 4.0 datasets via Refresh Ratings.".to_string(),
        filters,
    };
    let json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
    ingest_dataset_json(db, &json, Some("test-fixture"), true).await
}

/// Resolve the best available cached dataset format for `(expansion, requested_format)`.
/// Never assumes `QuickDraft` exists — falls back automatically to PremierDraft /
/// PremierDraftCombined (and TestFixture in Test Environment if loaded).
async fn resolve_snapshot_format(
    db: &DatabaseManager,
    expansion: &str,
    requested_format: &str,
) -> Option<(String, Option<String>, DraftRatingsDatasetSummary)> {
    let exp = expansion.trim().to_ascii_uppercase();
    let req_norm = match requested_format.to_ascii_lowercase().as_str() {
        s if s.contains("quick") => "QuickDraft",
        s if s.contains("trad") => "TradDraft",
        s if s.contains("pick two") || s.contains("picktwo") => "PickTwoDraft",
        _ => "PremierDraft",
    };

    let candidates: Vec<&str> = match req_norm {
        "QuickDraft" => vec!["QuickDraft", "PremierDraft", "PremierDraftCombined", "TestFixture"],
        "TradDraft" => vec!["TradDraft", "PremierDraft", "PremierDraftCombined", "TestFixture"],
        "PickTwoDraft" => vec!["PickTwoDraft", "PremierDraft", "PremierDraftCombined", "TestFixture"],
        _ => vec!["PremierDraft", "PremierDraftCombined", "TestFixture"],
    };

    for cand in candidates {
        if let Ok(Some(row)) = sqlx::query(
            "SELECT expansion, format, dataset_date, fetched_at, card_count, is_test_fixture \
             FROM draft_ratings_snapshots \
             WHERE expansion = ? AND format = ? AND color_filter = 'ALL' \
             LIMIT 1",
        )
        .bind(&exp)
        .bind(cand)
        .fetch_optional(db.pool())
        .await
        {
            let fmt: String = row.get("format");
            let is_test: i64 = row.get("is_test_fixture");
            let fallback_label = if fmt != req_norm {
                if is_test != 0 {
                    Some("Test Fixture (synthetic)".to_string())
                } else {
                    Some(format!("Fallback: {fmt}"))
                }
            } else {
                None
            };
            let summary = DraftRatingsDatasetSummary {
                expansion: row.get("expansion"),
                format: fmt.clone(),
                dataset_date: row.get("dataset_date"),
                fetched_at: row.get("fetched_at"),
                card_count: row.get("card_count"),
                is_test_fixture: is_test != 0,
                fallback_label: fallback_label.clone(),
            };
            return Some((fmt, fallback_label, summary));
        }
    }
    None
}

async fn load_filter_ratings(
    db: &DatabaseManager,
    expansion: &str,
    format: &str,
    color_filter: &str,
) -> HashMap<u32, StoredCardRating> {
    let mut map = HashMap::new();
    let Ok(rows) = sqlx::query(
        "SELECT r.grp_id, r.card_name, r.gih_wr, r.gih_games, r.oh_wr, r.alsa, r.ata, r.iwd, \
         r.letter_grade, r.rank_score, r.rank_method \
         FROM draft_card_ratings r \
         JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
         WHERE s.expansion = ? AND s.format = ? AND s.color_filter = ?",
    )
    .bind(expansion)
    .bind(format)
    .bind(color_filter)
    .fetch_all(db.pool())
    .await
    else {
        return map;
    };

    for r in rows {
        let gid = r.get::<i64, _>("grp_id") as u32;
        map.insert(
            gid,
            StoredCardRating {
                grp_id: gid,
                card_name: r.get("card_name"),
                gih_wr: r.get("gih_wr"),
                gih_games: r.get("gih_games"),
                oh_wr: r.get("oh_wr"),
                alsa: r.get("alsa"),
                ata: r.get("ata"),
                iwd: r.get("iwd"),
                letter_grade: r.get("letter_grade"),
                rank_score: r.get("rank_score"),
                rank_method: r.get("rank_method"),
            },
        );
    }
    map
}

async fn load_deck_target(
    db: &DatabaseManager,
    expansion: &str,
    format: &str,
    color_filter: &str,
) -> Option<DeckCompositionTargetView> {
    let row = sqlx::query(
        "SELECT color_filter, games, archetype_win_rate, target_creatures_min, target_creatures_max, \
         target_spells_min, target_spells_max, target_lands, curve_json \
         FROM draft_deck_targets \
         WHERE expansion = ? AND format = ? AND color_filter = ?",
    )
    .bind(expansion)
    .bind(format)
    .bind(color_filter)
    .fetch_optional(db.pool())
    .await
    .ok()
    .flatten()?;

    let curve_str: String = row.get("curve_json");
    let curve: Vec<f64> = serde_json::from_str(&curve_str).unwrap_or_else(|_| vec![2.0, 5.0, 5.0, 4.0, 3.0, 2.0]);
    Some(DeckCompositionTargetView {
        color_filter: row.get("color_filter"),
        games: row.get("games"),
        archetype_win_rate: row.get("archetype_win_rate"),
        target_creatures_min: row.get("target_creatures_min"),
        target_creatures_max: row.get("target_creatures_max"),
        target_spells_min: row.get("target_spells_min"),
        target_spells_max: row.get("target_spells_max"),
        target_lands: row.get("target_lands"),
        curve,
    })
}

/// Optional per-set two-colour signpost archetype lookup for recent Arena Limited sets.
fn lookup_set_signpost_theme(set_code: &str, pair: &str) -> Option<&'static str> {
    match (set_code.to_ascii_uppercase().as_str(), pair) {
        // Foundations (FDN)
        ("FDN", "WU") => Some("WU Flyers"),
        ("FDN", "UB") => Some("UB Threshold / Graveyard"),
        ("FDN", "BR") => Some("BR Raid / Sacrifice"),
        ("FDN", "RG") => Some("RG 4+ Power Stompy"),
        ("FDN", "GW") => Some("GW +1/+1 Counters"),
        ("FDN", "WB") => Some("WB Lifegain"),
        ("FDN", "UR") => Some("UR Spellslinger"),
        ("FDN", "BG") => Some("BG Morbid / Graveyard"),
        ("FDN", "RW") => Some("RW Go-Wide Aggro"),
        ("FDN", "GU") => Some("GU Ramp"),
        // Duskmourn (DSK)
        ("DSK", "WU") => Some("WU Eerie Enchantments"),
        ("DSK", "UB") => Some("UB Eerie Control"),
        ("DSK", "BR") => Some("BR Aristocrats / Sacrifice"),
        ("DSK", "RG") => Some("RG Delirium"),
        ("DSK", "GW") => Some("GW Survival"),
        ("DSK", "WB") => Some("WB Reanimator"),
        ("DSK", "UR") => Some("UR Rooms / Enchantments"),
        ("DSK", "BG") => Some("BG Delirium Graveyard"),
        ("DSK", "RW") => Some("RW Low-Power Aggro"),
        ("DSK", "GU") => Some("GU Manifest Dread Ramp"),
        // Bloomburrow (BLB)
        ("BLB", "WU") => Some("WU Bird Tribal"),
        ("BLB", "UB") => Some("UB Rat Tribal / Threshold"),
        ("BLB", "BR") => Some("BR Lizard Tribal Aggro"),
        ("BLB", "RG") => Some("RG Raccoon Tribal / Expend"),
        ("BLB", "GW") => Some("GW Rabbit Tribal Tokens"),
        ("BLB", "WB") => Some("WB Bat Tribal Lifegain"),
        ("BLB", "UR") => Some("UR Otter Tribal Spellslinger"),
        ("BLB", "BG") => Some("BG Squirrel Tribal Forage"),
        ("BLB", "RW") => Some("RW Mouse Tribal Valiant"),
        ("BLB", "GU") => Some("GU Frog Tribal Blink"),
        // Tarkir: Dragonstorm (TDM)
        ("TDM", "WU") => Some("WU Flurry Tempo"),
        ("TDM", "UB") => Some("UB Control / Graveyard"),
        ("TDM", "BR") => Some("BR Mobilize Sacrifice"),
        ("TDM", "RG") => Some("RG Dragon Ramp"),
        ("TDM", "GW") => Some("GW Endure Counters"),
        ("TDM", "WB") => Some("WB Mobilize Tokens"),
        ("TDM", "UR") => Some("UR Flurry Spellslinger"),
        ("TDM", "BG") => Some("BG Renew Graveyard"),
        ("TDM", "RW") => Some("RW Mobilize Aggro"),
        ("TDM", "GU") => Some("GU Harmonize Ramp"),
        // Aetherdrift (DFT)
        ("DFT", "WU") => Some("WU Artifacts"),
        ("DFT", "UB") => Some("UB Artifacts Control"),
        ("DFT", "BR") => Some("BR Start Your Engines Aggro"),
        ("DFT", "RG") => Some("RG Exhaust Ramp"),
        ("DFT", "GW") => Some("GW Mounts & Vehicles"),
        ("DFT", "WB") => Some("WB Start Your Engines"),
        ("DFT", "UR") => Some("UR Cycling / Discard"),
        ("DFT", "BG") => Some("BG Graveyard"),
        ("DFT", "RW") => Some("RW Vehicles Aggro"),
        ("DFT", "GU") => Some("GU Exhaust Ramp"),
        _ => None,
    }
}

/// Detect specific Limited theme signals carried by an individual card from its
/// type line, subtypes, and local Arena rules text.
fn card_theme_signals(card: &DraftCardInfo) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    let mut push_tag = |tag: &str| {
        if !tags.iter().any(|t| t == tag) {
            tags.push(tag.to_string());
        }
    };

    let ctype = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
    let sub = card.subtypes.as_deref().unwrap_or("").to_ascii_lowercase();
    let text = card.rules_text.as_deref().unwrap_or("").to_ascii_lowercase();

    if ctype.contains("artifact")
        || text.contains("artifact you control")
        || text.contains("artifact enters")
        || text.contains("affinity for artifacts")
        || text.contains("improvise")
        || text.contains("artifact creature")
    {
        push_tag("Artifacts");
    }

    if ctype.contains("enchantment")
        || text.contains("enchantment enters")
        || text.contains("enchantment you control")
        || text.contains("constellation")
        || text.contains("eerie")
    {
        push_tag("Enchantments");
    }

    if sub.contains("equipment")
        || text.contains("equip ")
        || text.contains("equip{")
        || text.contains("equipped creature")
    {
        push_tag("Equipment");
    }

    if sub.contains("aura")
        || text.contains("enchant creature")
        || text.contains("enchanted creature")
        || (text.contains("hexproof") && text.contains("aura"))
    {
        push_tag("Auras / Voltron");
    }

    if text.contains("sacrifice a ")
        || text.contains("sacrifice another")
        || text.contains("whenever another creature you control dies")
        || text.contains("whenever a creature you control dies")
        || text.contains("whenever you sacrifice")
        || (text.contains("sacrifice") && text.contains("loses 1 life"))
    {
        push_tag("Aristocrats");
    }

    if text.contains("from your graveyard to the battlefield")
        || text.contains("from a graveyard to the battlefield")
        || text.contains("mill ")
        || text.contains("mills ")
        || text.contains("delirium")
        || text.contains("threshold")
        || text.contains("flashback")
        || text.contains("unearth")
        || text.contains("escape")
        || text.contains("surveil")
        || text.contains("card from your graveyard")
    {
        push_tag("Reanimator / Graveyard");
    }

    if text.contains("landfall")
        || text.contains("whenever a land you control enters")
        || text.contains("whenever a land enters")
        || text.contains("play an additional land")
        || text.contains("lands you control")
        || text.contains("return target land card from your graveyard")
    {
        push_tag("Landfall / Lands");
    }

    if text.contains("search your library for a basic land")
        || text.contains("search your library for a land")
        || text.contains("create a treasure")
        || text.contains("treasure token")
        || (ctype.contains("creature") && text.contains("add {"))
        || text.contains("play an additional land")
    {
        push_tag("Ramp");
    }

    if text.contains("instant or sorcery")
        || text.contains("noncreature spell")
        || text.contains("prowess")
        || text.contains("magecraft")
        || text.contains("copy target instant")
        || text.contains("copy that spell")
    {
        push_tag("Spellslinger");
    }

    if (text.contains("exile target") || text.contains("exile up to") || text.contains("exile another"))
        && (text.contains("return it to the battlefield")
            || text.contains("return that card to the battlefield")
            || text.contains("return them to the battlefield"))
    {
        push_tag("Blink");
    }

    if (text.contains("create a ") && text.contains(" token"))
        || text.contains("create two ")
        || text.contains("create three ")
        || text.contains("creatures you control get +")
        || text.contains("other creatures you control get +")
        || text.contains("convoke")
        || text.contains("populate")
    {
        push_tag("Tokens (Go-Wide)");
    }

    if text.contains("whenever you gain life")
        || text.contains("if you gained life")
        || text.contains("lifelink")
        || (text.contains("you gain ") && text.contains(" life"))
    {
        push_tag("Lifegain");
    }

    if text.contains("you win the game")
        || text.contains("storm")
        || text.contains("without paying their mana cost")
        || text.contains("without paying its mana cost")
        || text.contains("take an extra turn")
    {
        push_tag("Combo");
    }

    if text.contains("counter target")
        || (text.contains("return target") && text.contains("to its owner's hand"))
    {
        push_tag("_tempo");
    }

    tags
}

/// Extract creature subtypes from `card.subtypes` (ignoring non-creature artifact/enchantment subtypes).
fn creature_subtypes(card: &DraftCardInfo) -> Vec<String> {
    let ctype = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
    if !ctype.contains("creature") {
        return Vec::new();
    }
    let Some(raw) = card.subtypes.as_deref() else {
        return Vec::new();
    };
    const IGNORE: &[&str] = &[
        "equipment",
        "aura",
        "vehicle",
        "saga",
        "food",
        "treasure",
        "clue",
        "blood",
        "spacecraft",
        "room",
        "case",
        "role",
        "shard",
        "powerstone",
        "map",
        "junk",
    ];
    raw.split_whitespace()
        .map(|s| s.trim_matches(|c: char| !c.is_alphanumeric() && c != '-'))
        .filter(|s| s.len() >= 3 && !IGNORE.contains(&s.to_ascii_lowercase().as_str()))
        .map(|s| s.to_string())
        .collect()
}

/// Estimate Limited deck style (Aggro / Tempo / Midrange / Ramp / Control / Combo /
/// Building Around), synergy themes (Tribal, Artifacts, Aristocrats, Blink, etc.),
/// and build-around Direction Cards from the picked pool.
pub fn estimate_deck_style(
    pool: &[DraftCardInfo],
    all_ratings: &HashMap<u32, StoredCardRating>,
    set_code: Option<&str>,
    emerging_pair: Option<&str>,
) -> Option<DeckStyleEstimate> {
    let mut nonland_count = 0usize;
    let mut creatures = 0usize;
    let mut spells = 0usize;
    let mut instants_sorceries = 0usize;
    let mut early_plays = 0usize;
    let mut top_end = 0usize;
    let mut total_mv = 0.0f64;
    let mut tempo_signals = 0usize;
    let mut ramp_signals = 0usize;
    let mut combo_signals = 0usize;

    let mut color_counts: HashMap<char, usize> = HashMap::new();
    let mut theme_scores: HashMap<String, (f64, usize, bool)> = HashMap::new();
    let mut tribe_counts: HashMap<String, usize> = HashMap::new();
    let mut tribe_anchors: HashMap<String, bool> = HashMap::new();
    let mut direction_cards: Vec<DeckDirectionCard> = Vec::new();

    // When the pool has grown large (>= 18 cards) and an emerging 2-colour core
    // already holds >= 12 non-land playables, evaluate Deck Style on the active
    // on-colour core so stray Pick 12-14 sideboard cards don't distort the curve
    // or trigger false "3+ colours detected" warnings.
    let eval_slice: Vec<&DraftCardInfo> = if let Some(pair) = emerging_pair {
        if pool.len() >= 18 {
            let on_color: Vec<&DraftCardInfo> = pool
                .iter()
                .filter(|c| c.known && is_card_on_color_pair(c, pair))
                .collect();
            let on_color_nonlands = on_color
                .iter()
                .filter(|c| !c.card_type.as_deref().unwrap_or("").to_ascii_lowercase().contains("land"))
                .count();
            if on_color_nonlands >= 12 {
                on_color
            } else {
                pool.iter().collect()
            }
        } else {
            pool.iter().collect()
        }
    } else {
        pool.iter().collect()
    };

    for card in eval_slice {
        if !card.known {
            continue;
        }
        let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        let is_land = t.contains("land");

        for c in card_color_set(card) {
            *color_counts.entry(c).or_insert(0) += 1;
        }

        if !is_land {
            nonland_count += 1;
            if t.contains("creature") {
                creatures += 1;
            } else {
                spells += 1;
            }
            if t.contains("instant") || t.contains("sorcery") {
                instants_sorceries += 1;
            }
            let mv = card.cmc.max(0) as f64;
            total_mv += mv;
            if card.cmc <= 2 {
                early_plays += 1;
            }
            if card.cmc >= 5 {
                top_end += 1;
            }
        }

        let rating = all_ratings.get(&card.grp_id);
        let grade = rating.and_then(|r| r.letter_grade.clone());
        let is_high_rated = rating
            .map(|r| {
                r.rank_score >= 0.75
                    || r.letter_grade
                        .as_deref()
                        .is_some_and(|g| g.starts_with('A') || g == "B+")
            })
            .unwrap_or(false);
        // Build-around / Direction card: Rare or Mythic, OR high-rated B+/A bomb.
        let is_direction_candidate = card.rarity >= 4 || is_high_rated;
        let weight = if is_direction_candidate { 2.2 } else { 1.0 };

        let mut card_themes = card_theme_signals(card);
        if card_themes.iter().any(|x| x == "_tempo") {
            tempo_signals += 1;
            card_themes.retain(|x| x != "_tempo");
        }
        if card_themes.iter().any(|x| x == "Ramp") {
            ramp_signals += 1;
        }
        if card_themes.iter().any(|x| x == "Combo") {
            combo_signals += 1;
        }

        // Count creature subtypes for Tribal detection, plus tribal payoff references in rules text.
        let subs = creature_subtypes(card);
        for st in &subs {
            *tribe_counts.entry(st.clone()).or_insert(0) += 1;
        }
        let rules_lower = card.rules_text.as_deref().unwrap_or("").to_ascii_lowercase();
        let mut card_tribal_tags: Vec<String> = Vec::new();
        for st in &subs {
            let stl = st.to_ascii_lowercase();
            let plural = format!("{stl}s");
            if rules_lower.contains(&format!("other {plural}"))
                || rules_lower.contains(&format!("{plural} you control"))
                || rules_lower.contains(&format!("each {stl}"))
                || rules_lower.contains(&format!("a {stl} "))
                || rules_lower.contains(&format!("{stl} creature token"))
            {
                let tribal_name = format!("{st} Tribal");
                *tribe_anchors.entry(st.clone()).or_insert(false) = true;
                if !card_tribal_tags.contains(&tribal_name) {
                    card_tribal_tags.push(tribal_name);
                }
            }
        }

        for tag in &card_themes {
            let entry = theme_scores.entry(tag.clone()).or_insert((0.0, 0, false));
            entry.0 += weight;
            entry.1 += 1;
            if is_direction_candidate {
                entry.2 = true;
            }
        }

        if is_direction_candidate {
            let mut dir_themes: Vec<String> = Vec::new();
            for tt in &card_tribal_tags {
                dir_themes.push(tt.clone());
            }
            for tag in &card_themes {
                if !dir_themes.contains(tag) {
                    dir_themes.push(tag.clone());
                }
            }
            if !dir_themes.is_empty() {
                dir_themes.truncate(2);
                direction_cards.push(DeckDirectionCard {
                    grp_id: card.grp_id,
                    card_name: card.name.clone(),
                    letter_grade: grade,
                    themes: dir_themes,
                });
            }
        }
    }

    // Add strongest Tribal theme (never "Typal" — always "Tribal").
    if let Some((best_tribe, best_cnt)) = tribe_counts
        .iter()
        .max_by(|(ta, ca), (tb, cb)| {
            let aa = *tribe_anchors.get(*ta).unwrap_or(&false) as usize * 2 + **ca;
            let ab = *tribe_anchors.get(*tb).unwrap_or(&false) as usize * 2 + **cb;
            aa.cmp(&ab)
        })
    {
        let anchored = *tribe_anchors.get(best_tribe).unwrap_or(&false);
        if *best_cnt >= 3 || (anchored && *best_cnt >= 2) {
            let score = *best_cnt as f64 * 1.15 + if anchored { 2.5 } else { 0.0 };
            theme_scores.insert(format!("{best_tribe} Tribal"), (score, *best_cnt, anchored));
        }
    }

    if nonland_count >= 5 && (instants_sorceries as f64 / nonland_count as f64) >= 0.40 {
        let entry = theme_scores
            .entry("Spellslinger".to_string())
            .or_insert((0.0, 0, false));
        entry.0 = entry.0.max(instants_sorceries as f64 * 0.9);
        entry.1 = entry.1.max(instants_sorceries);
    }

    // Only flag Multicolor / Splash when a 3rd colour is a real commitment (>= 3 cards
    // AND >= 18% of non-land cards, and not just stray late-pick sideboard cards).
    let mut sorted_color_counts: Vec<usize> = color_counts.values().copied().collect();
    sorted_color_counts.sort_unstable_by(|a, b| b.cmp(a));
    let third_color_count = sorted_color_counts.get(2).copied().unwrap_or(0);
    let is_true_multicolor = nonland_count >= 6
        && third_color_count >= 3
        && (third_color_count as f64 / nonland_count.max(1) as f64) >= 0.18;
    if is_true_multicolor {
        theme_scores.insert(
            "Multicolor / Splash".to_string(),
            (3.2, sorted_color_counts.iter().filter(|&&c| c >= 3).count(), false),
        );
    }

    let mut ranked_themes: Vec<(String, f64, usize, bool)> = theme_scores
        .into_iter()
        .filter(|(name, (score, count, anchored))| {
            if name == "Multicolor / Splash" {
                return true;
            }
            if *anchored && *score >= 2.2 {
                return true;
            }
            if name.ends_with("Tribal") {
                return *count >= 3;
            }
            if name == "Artifacts" || name == "Enchantments" {
                return *count >= 4 || (nonland_count >= 5 && (*count as f64 / nonland_count as f64) >= 0.35);
            }
            *count >= 2 && *score >= 2.0
        })
        .map(|(name, (score, count, anchored))| (name, score, count, anchored))
        .collect();
    ranked_themes.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    ranked_themes.truncate(3);

    let themes: Vec<DeckThemeTag> = ranked_themes
        .into_iter()
        .map(|(name, _, count, has_anchor)| DeckThemeTag {
            name,
            count,
            has_anchor,
        })
        .collect();

    direction_cards.truncate(2);

    let set_theme_hint = match (set_code, emerging_pair) {
        (Some(sc), Some(pair)) => lookup_set_signpost_theme(sc, pair).map(|s| s.to_string()),
        _ => None,
    };

    if nonland_count < 4 {
        let anchor = direction_cards.first()?;
        let avg_mv = if nonland_count > 0 {
            ((total_mv / nonland_count as f64) * 100.0).round() / 100.0
        } else {
            0.0
        };
        let creature_ratio = if nonland_count > 0 {
            ((creatures as f64 / nonland_count as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };
        let heading = anchor.themes.join(" / ");
        return Some(DeckStyleEstimate {
            style: "Building Around".to_string(),
            confidence: "Early Signal".to_string(),
            nonland_count,
            avg_mana_value: avg_mv,
            creature_ratio,
            early_plays,
            top_end,
            suggested_lands: 17,
            themes,
            direction_cards: direction_cards.clone(),
            set_theme_hint,
            summary: format!("Early build-around bomb: {} ({heading})", anchor.card_name),
            advice: format!(
                "Possible direction: {} — anchored by {}. Watch for enablers in the next packs.",
                heading, anchor.card_name
            ),
        });
    }

    let n = nonland_count as f64;
    let avg_mv = ((total_mv / n) * 100.0).round() / 100.0;
    let creature_share = creatures as f64 / n;
    let creature_ratio = ((creature_share * 1000.0).round()) / 10.0;
    let early_share = early_plays as f64 / n;
    let top_share = top_end as f64 / n;
    let inst_sorc_share = instants_sorceries as f64 / n;

    let confidence = if nonland_count >= 17 {
        "Strong Estimate"
    } else if nonland_count >= 9 {
        "Moderate Estimate"
    } else {
        "Early Estimate"
    }
    .to_string();

    let is_combo = combo_signals >= 2
        || (combo_signals >= 1 && themes.iter().any(|t| t.name == "Combo" && t.has_anchor));

    let is_tempo = !is_combo
        && avg_mv <= 3.05
        && (inst_sorc_share >= 0.34 || tempo_signals >= 2)
        && creature_share >= 0.35
        && creature_share <= 0.68
        && early_share >= 0.32;

    let is_aggro = !is_combo
        && !is_tempo
        && ((avg_mv <= 2.75 && creature_share >= 0.55)
            || (avg_mv <= 2.95 && creature_share >= 0.65 && early_share >= 0.42 && top_share <= 0.15));

    let is_ramp = !is_combo
        && !is_tempo
        && !is_aggro
        && ((ramp_signals >= 2 && (top_end >= 2 || avg_mv >= 3.25))
            || (avg_mv >= 3.55 && creature_share > 0.58 && top_share >= 0.22));

    let is_control = !is_combo
        && !is_tempo
        && !is_aggro
        && !is_ramp
        && ((avg_mv >= 3.45 && creature_share <= 0.58)
            || (creature_share <= 0.45 && avg_mv >= 2.85)
            || (top_share >= 0.28 && early_share <= 0.25));

    let (style, suggested_lands, summary, mut advice) = if is_combo {
        let lands: u8 = 17;
        let summary = format!(
            "Combo / payoff engine detected ({combo_signals} combo pieces, avg MV {:.2})",
            avg_mv
        );
        let advice = "Prioritize card draw, tutors, and defensive 2-drops so you reliably assemble your payoff.".to_string();
        ("Combo", lands, summary, advice)
    } else if is_tempo {
        let lands: u8 = if avg_mv <= 2.65 && top_end <= 1 { 16 } else { 17 };
        let summary = format!(
            "Low-to-mid curve (avg MV {:.2}) with {:.0}% instants/sorceries & interaction",
            avg_mv,
            inst_sorc_share * 100.0
        );
        let advice = if creature_share < 0.45 {
            "Add cheap evasive threats (1–3 MV) so your bounce/counterspells have a clock to protect.".to_string()
        } else {
            "Pair cheap threats with bounce, removal, and counterspells to stay ahead on tempo.".to_string()
        };
        ("Tempo", lands, summary, advice)
    } else if is_aggro {
        let lands: u8 = if avg_mv <= 2.55 && top_end <= 2 { 16 } else { 17 };
        let summary = format!(
            "Low curve (avg MV {:.2}) and creature-heavy ({:.0}% creatures, {} early plays)",
            avg_mv, creature_ratio, early_plays
        );
        let advice = if early_plays < 6 && early_share < 0.38 {
            "Prioritize 1–2 MV creatures so you consistently curve out early.".to_string()
        } else if spells * 5 < nonland_count {
            "Add cheap removal or combat tricks to push damage past blockers.".to_string()
        } else if top_end > 3 {
            "Trim expensive 5+ MV cards to keep your curve fast and low.".to_string()
        } else if lands == 16 {
            "Lean curve — favor cheap threats/interaction and consider running 16 lands.".to_string()
        } else {
            "Keep adding efficient 1–3 MV threats and cheap interaction to close games quickly.".to_string()
        };
        ("Aggro", lands, summary, advice)
    } else if is_ramp {
        let lands: u8 = if avg_mv >= 3.8 || top_share >= 0.30 { 18 } else { 17 };
        let summary = format!(
            "Big-mana top-end (avg MV {:.2}, {} 5+ drops, {} ramp cards)",
            avg_mv, top_end, ramp_signals
        );
        let advice = if early_plays < 4 {
            "Pick up early mana dorks, Treasures, or defensive 2-drops so you survive to your bombs.".to_string()
        } else {
            "Balance early ramp/fixing with high-impact 5–6+ MV payoffs; lean 17–18 lands.".to_string()
        };
        ("Ramp", lands, summary, advice)
    } else if is_control {
        let lands: u8 = if avg_mv >= 3.85 || top_share >= 0.34 { 18 } else { 17 };
        let summary = format!(
            "Higher curve (avg MV {:.2}) or spell-heavy mix ({:.0}% creatures, {} top-end)",
            avg_mv, creature_ratio, top_end
        );
        let advice = if early_plays < 4 {
            "Pick up early blockers or 1–2 MV removal so faster decks don't run you over.".to_string()
        } else if creatures * 3 < nonland_count {
            "Draft a few stabilizing creatures or resilient finishers to close out late games.".to_string()
        } else if lands == 18 {
            "Heavy top-end — prioritize removal, card draw, fixing, and consider 18 lands.".to_string()
        } else {
            "Prioritize removal, card advantage, and mana fixing to take over the late game.".to_string()
        };
        ("Control", lands, summary, advice)
    } else {
        let lands: u8 = 17;
        let summary = format!(
            "Balanced curve (avg MV {:.2}) and creature/spell mix ({:.0}% creatures)",
            avg_mv, creature_ratio
        );
        let advice = if early_plays < 5 && early_share < 0.30 {
            "Fill out 2-drop plays so you don't stumble against aggressive starts.".to_string()
        } else if creature_share < 0.52 {
            "Add efficient 2–4 MV creatures to keep reliable board presence.".to_string()
        } else if creature_share > 0.78 {
            "Pick up flexible removal or interaction to answer opponent bombs.".to_string()
        } else if top_end == 0 && nonland_count >= 12 {
            "Look for 1–2 impactful 5+ MV curve-toppers to break board stalls.".to_string()
        } else {
            "Balanced Limited shell — prioritize flexible removal, strong 2–4 MV threats, and 17 lands.".to_string()
        };
        ("Midrange", lands, summary, advice)
    };

    if is_true_multicolor {
        advice = format!("3+ colours detected — prioritize fixing/dual lands. {advice}");
    }

    Some(DeckStyleEstimate {
        style: style.to_string(),
        confidence,
        nonland_count,
        avg_mana_value: avg_mv,
        creature_ratio,
        early_plays,
        top_end,
        suggested_lands,
        themes,
        direction_cards,
        set_theme_hint,
        summary,
        advice,
    })
}

/// Pure scoring & highlight evaluator (shared by DraftView & Stage D Overlay).
pub fn evaluate_pack_pure(
    pack: &[DraftCardInfo],
    pool: &[DraftCardInfo],
    pack_number: u8,
    requested_color_filter: &str,
    all_ratings: &HashMap<u32, StoredCardRating>,
    pair_ratings: &HashMap<u32, StoredCardRating>,
    archetype_wrs: &HashMap<String, f64>,
    dataset: Option<DraftRatingsDatasetSummary>,
    deck_target: Option<DeckCompositionTargetView>,
) -> PackEvaluationView {
    let set_code_hint: Option<String> = dataset
        .as_ref()
        .map(|d| d.expansion.clone())
        .or_else(|| pool.iter().find_map(|c| c.set_code.clone()));

    let Some(ds) = dataset else {
        let deck_style = estimate_deck_style(pool, all_ratings, set_code_hint.as_deref(), None);
        return PackEvaluationView {
            has_data: false,
            no_data_reason: Some("No 17Lands public dataset cached for this set yet.".to_string()),
            dataset: None,
            attribution: ATTRIBUTION.to_string(),
            active_color_filter: "ALL".to_string(),
            commitment_weight: color_commitment_weight(pool.len()),
            emerging_pairs: Vec::new(),
            deck_target: None,
            deck_style,
            best_overall: None,
            best_for_colors: None,
            pivot_flag: None,
            cards: Vec::new(),
        };
    };

    // 1. Detect top 1–2 emerging colour pairs when pool has 4+ picks.
    let mut emerging_pairs: Vec<EmergingColorPair> = Vec::new();
    if pool.len() >= 4 {
        for pair in GUILD_PAIRS {
            let mut score = 0.0;
            let mut matches = 0usize;
            for card in pool {
                let colors = card_color_set(card);
                if colors.is_empty() {
                    continue;
                }
                if colors.iter().all(|c| pair.contains(*c)) {
                    matches += 1;
                    let card_power = all_ratings
                        .get(&card.grp_id)
                        .map(|r| (r.rank_score + 2.0).max(0.2))
                        .unwrap_or(1.0);
                    score += card_power;
                }
            }
            if matches > 0 {
                let arch_wr = archetype_wrs.get(pair).copied();
                if let Some(wr) = arch_wr {
                    score += (wr - 0.50) * 8.0;
                }
                emerging_pairs.push(EmergingColorPair {
                    pair: pair.to_string(),
                    score: (score * 100.0).round() / 100.0,
                    pool_matches: matches,
                    archetype_win_rate: arch_wr,
                });
            }
        }
        emerging_pairs.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
        emerging_pairs.truncate(2);
    }

    let active_cf = requested_color_filter.trim().to_ascii_uppercase();
    // Reference colour pair for "Best for your colours": explicit filter if not ALL,
    // else the top emerging pair from the picked pool.
    let target_pair: Option<String> = if active_cf != "ALL" && GUILD_PAIRS.contains(&active_cf.as_str()) {
        Some(active_cf.clone())
    } else {
        emerging_pairs.first().map(|p| p.pair.clone())
    };
    let commitment = color_commitment_weight(pool.len());

    // Precompute pool composition metrics (creature/spell counts + 6-bucket non-land curve)
    // so "Best for your deck" weighs colours + mana curve holes + creature/spell needs.
    let mut pool_creatures = 0usize;
    let mut pool_spells = 0usize;
    let mut pool_curve = [0usize; 6];
    for c in pool {
        let t = c.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        if t.contains("land") {
            continue;
        }
        if t.contains("creature") {
            pool_creatures += 1;
        } else {
            pool_spells += 1;
        }
        let b = if c.cmc <= 1 {
            0
        } else if c.cmc >= 6 {
            5
        } else {
            (c.cmc - 1) as usize
        };
        pool_curve[b] += 1;
    }
    let pool_nonlands = (pool_creatures + pool_spells).max(1) as f64;
    let (tgt_c_mid, tgt_s_mid, tgt_curve_arr): (f64, f64, [f64; 6]) = match deck_target.as_ref() {
        Some(t) => {
            let mut arr = [2.0, 6.0, 5.5, 4.0, 3.0, 2.5];
            for (i, v) in t.curve.iter().take(6).enumerate() {
                arr[i] = *v;
            }
            (
                (t.target_creatures_min + t.target_creatures_max) as f64 / 2.0,
                (t.target_spells_min + t.target_spells_max) as f64 / 2.0,
                arr,
            )
        }
        None => (16.0, 7.0, [2.0, 6.0, 5.5, 4.0, 3.0, 2.5]),
    };
    let tgt_total_nonlands = (tgt_c_mid + tgt_s_mid).max(1.0);
    let tgt_creature_ratio = tgt_c_mid / tgt_total_nonlands;
    let cur_creature_ratio = pool_creatures as f64 / pool_nonlands;
    let curve_sum: f64 = tgt_curve_arr.iter().sum::<f64>().max(1.0);

    // Compute Deck Style, detected themes, Tribal signals, and Direction Bombs BEFORE
    // scoring the pack so "Best For Your Deck" actively builds around your deck's themes!
    let deck_style = estimate_deck_style(
        pool,
        all_ratings,
        set_code_hint.as_deref(),
        target_pair.as_deref(),
    );

    let mut active_themes: HashMap<String, bool> = HashMap::new();
    let mut active_tribes: Vec<(String, bool)> = Vec::new();
    let mut active_macro_style: Option<String> = None;
    let mut macro_ready = false;
    if let Some(ref ds) = deck_style {
        active_macro_style = Some(ds.style.clone());
        macro_ready = ds.nonland_count >= 6;
        for t in &ds.themes {
            let entry = active_themes.entry(t.name.clone()).or_insert(false);
            *entry = *entry || t.has_anchor;
            if let Some(tribe) = t.name.strip_suffix(" Tribal") {
                if !active_tribes.iter().any(|(tr, _)| tr.eq_ignore_ascii_case(tribe)) {
                    active_tribes.push((tribe.to_string(), t.has_anchor));
                }
            }
        }
        for dir in &ds.direction_cards {
            for tname in &dir.themes {
                active_themes.insert(tname.clone(), true);
                if let Some(tribe) = tname.strip_suffix(" Tribal") {
                    if let Some(existing) = active_tribes
                        .iter_mut()
                        .find(|(tr, _)| tr.eq_ignore_ascii_case(tribe))
                    {
                        existing.1 = true;
                    } else {
                        active_tribes.push((tribe.to_string(), true));
                    }
                }
            }
        }
    }

    // 2. Score every card in the current pack.
    let mut scored: Vec<ScoredPackCard> = Vec::with_capacity(pack.len());
    let mut deck_reasons: HashMap<u32, Vec<String>> = HashMap::new();
    for card in pack {
        let all_r = all_ratings.get(&card.grp_id);
        let pair_r = if active_cf != "ALL" {
            pair_ratings.get(&card.grp_id)
        } else {
            None
        };

        // Low-sample fallback chain:
        // Within a colour pair -> pair GIH WR (>=500g) -> All Decks GIH WR (>=500g) -> ATA -> unrated.
        let (letter_grade, gih_wr, gih_games, alsa, ata, iwd, low_sample, rank_method, overall_score) =
            if let Some(pr) = pair_r.filter(|r| r.gih_wr.is_some() && r.gih_games >= MIN_SAMPLE_GAMES) {
                (
                    pr.letter_grade.clone(),
                    pr.gih_wr,
                    pr.gih_games,
                    pr.alsa.or_else(|| all_r.and_then(|a| a.alsa)),
                    pr.ata.or_else(|| all_r.and_then(|a| a.ata)),
                    pr.iwd,
                    false,
                    "color_gih_wr".to_string(),
                    pr.rank_score,
                )
            } else if let Some(ar) = all_r.filter(|r| r.gih_wr.is_some() && r.gih_games >= MIN_SAMPLE_GAMES) {
                let is_pair_low = active_cf != "ALL";
                (
                    ar.letter_grade.clone(),
                    ar.gih_wr,
                    if is_pair_low {
                        pair_r.map(|p| p.gih_games).unwrap_or(0)
                    } else {
                        ar.gih_games
                    },
                    ar.alsa,
                    ar.ata,
                    ar.iwd,
                    is_pair_low,
                    "all_decks_gih_wr".to_string(),
                    ar.rank_score,
                )
            } else if let Some(ata_val) = pair_r
                .and_then(|r| r.ata.or(r.alsa))
                .or_else(|| all_r.and_then(|r| r.ata.or(r.alsa)))
            {
                (
                    None,
                    None,
                    pair_r.map(|r| r.gih_games).or_else(|| all_r.map(|r| r.gih_games)).unwrap_or(0),
                    all_r.and_then(|r| r.alsa),
                    all_r.and_then(|r| r.ata),
                    None,
                    true,
                    "ata".to_string(),
                    ata_to_rank_score(ata_val),
                )
            } else {
                (None, None, 0, None, None, None, true, "unrated".to_string(), -2.5)
            };

        let mut fit_reasons: Vec<String> = Vec::new();
        let (is_on_color, color_adj) = match target_pair.as_deref() {
            Some(pair) => {
                if is_card_on_color_pair(card, pair) {
                    fit_reasons.push(format!("fits {pair}"));
                    (true, 0.35 * commitment)
                } else if is_card_splashable(card, pair) {
                    (false, -0.45 * commitment)
                } else {
                    (false, -1.05 * commitment)
                }
            }
            None => (true, 0.0),
        };

        // Deck composition adjustment (curve holes + creature/spell balance), scaled by commitment.
        let mut comp_adj = 0.0;
        if pool.len() >= 3 && card.known {
            let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
            let is_land = t.contains("land");
            let is_creature = t.contains("creature");
            if !is_land {
                // 1. Creature vs non-creature spell balance
                let creature_deficit = tgt_creature_ratio - cur_creature_ratio;
                if is_creature && creature_deficit > 0.08 {
                    comp_adj += (creature_deficit * 0.65).min(0.22) * commitment;
                    fit_reasons.push(format!("fills creature need ({pool_creatures}/{:.0})", tgt_c_mid));
                } else if !is_creature && creature_deficit < -0.08 {
                    comp_adj += ((-creature_deficit) * 0.55).min(0.18) * commitment;
                    fit_reasons.push(format!("adds needed spell ({pool_spells}/{:.0})", tgt_s_mid));
                }

                // 2. Mana curve hole fill (especially 2-3 drops)
                let b = if card.cmc <= 1 {
                    0
                } else if card.cmc >= 6 {
                    5
                } else {
                    (card.cmc - 1) as usize
                };
                let target_share = tgt_curve_arr[b] / curve_sum;
                let cur_share = pool_curve[b] as f64 / pool_nonlands;
                let curve_deficit = target_share - cur_share;
                if curve_deficit > 0.05 && (pool_curve[b] as f64) < tgt_curve_arr[b] {
                    let priority = if b == 1 || b == 2 { 1.25 } else { 0.85 };
                    comp_adj += (curve_deficit * 0.9 * priority).min(0.22) * commitment;
                    let mv_lbl = if b == 5 { "6+".to_string() } else { format!("{}", b + 1) };
                    fit_reasons.push(format!("fills {mv_lbl}-drop curve slot"));
                } else if (pool_curve[b] as f64) > tgt_curve_arr[b] + 2.0 {
                    comp_adj -= 0.12 * commitment;
                }

                // 3. Diminishing returns on excessive duplicate non-creature spells (e.g. 4th/5th copy)
                if !is_creature {
                    let existing_copies = pool.iter().filter(|p| p.grp_id == card.grp_id).count();
                    if existing_copies >= 3 {
                        comp_adj -= (0.14 * (existing_copies - 2) as f64).min(0.40);
                    } else if existing_copies == 2 {
                        comp_adj -= 0.08 * commitment;
                    }
                }
            }
        }

        // Theme, Tribal, Direction-Bomb & Macro-Style synergy adjustment so
        // "Best For Your Deck" actively builds around your emerging archetype.
        let mut synergy_adj = 0.0;
        if card.known && (!active_themes.is_empty() || !active_tribes.is_empty() || macro_ready) {
            let syn_scale = 0.65 + 0.35 * commitment;
            let mut card_signals = card_theme_signals(card);
            let has_tempo_sig = card_signals.iter().any(|x| x == "_tempo");
            card_signals.retain(|x| x != "_tempo");

            let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
            let rules_l = card.rules_text.as_deref().unwrap_or("").to_ascii_lowercase();
            let is_land = t.contains("land");
            let is_creature = t.contains("creature");

            // Non-basic lands naturally support Landfall/Lands and Multicolor/Splash fixing.
            if is_land && !t.contains("basic") {
                if active_themes.contains_key("Landfall / Lands")
                    && !card_signals.iter().any(|x| x == "Landfall / Lands")
                {
                    card_signals.push("Landfall / Lands".to_string());
                }
                if active_themes.contains_key("Multicolor / Splash")
                    && !card_signals.iter().any(|x| x == "Multicolor / Splash")
                {
                    card_signals.push("Multicolor / Splash".to_string());
                }
            }

            let mut matched_theme_names: Vec<String> = Vec::new();
            for sig in &card_signals {
                if let Some(&is_anchored) = active_themes.get(sig) {
                    let boost = if matched_theme_names.is_empty() {
                        if is_anchored { 0.32 } else { 0.22 }
                    } else {
                        0.14
                    };
                    synergy_adj += boost * syn_scale;
                    if !matched_theme_names.contains(sig) {
                        matched_theme_names.push(sig.clone());
                    }
                }
            }

            // Tribal match (subtype match or explicit tribal payoff in rules text)
            let card_subs = creature_subtypes(card);
            for (tribe, is_anchored) in &active_tribes {
                let tl = tribe.to_ascii_lowercase();
                let matches_sub = card_subs.iter().any(|s| s.eq_ignore_ascii_case(tribe));
                let matches_rules = rules_l.contains(&format!("{tl}s"))
                    || rules_l.contains(&format!(" {tl} "));
                if matches_sub || matches_rules {
                    let label = format!("{tribe} Tribal");
                    synergy_adj += (if *is_anchored { 0.28 } else { 0.20 }) * syn_scale;
                    if !matched_theme_names.contains(&label) {
                        matched_theme_names.push(label);
                    }
                    break;
                }
            }

            synergy_adj = synergy_adj.min(0.46);
            if !matched_theme_names.is_empty() {
                matched_theme_names.truncate(2);
                fit_reasons.push(format!("synergizes with {}", matched_theme_names.join(" & ")));
            }

            // Macro style alignment once pool has 6+ non-land cards
            if macro_ready && !is_land {
                match active_macro_style.as_deref() {
                    Some("Aggro") => {
                        if is_creature && card.cmc <= 2 {
                            synergy_adj += 0.16 * commitment;
                            fit_reasons.push("fits Aggro curve".to_string());
                        } else if card.cmc >= 5 {
                            synergy_adj -= 0.14 * commitment;
                        }
                    }
                    Some("Tempo") => {
                        if has_tempo_sig
                            || ((t.contains("instant") || t.contains("sorcery")) && card.cmc <= 3)
                        {
                            synergy_adj += 0.16 * commitment;
                            fit_reasons.push("fits Tempo plan".to_string());
                        }
                    }
                    Some("Ramp") => {
                        if card_signals.iter().any(|s| s == "Ramp")
                            || (card.cmc >= 5 && overall_score >= 0.0)
                        {
                            synergy_adj += 0.16 * commitment;
                            fit_reasons.push("fits Ramp plan".to_string());
                        }
                    }
                    Some("Control") => {
                        if t.contains("instant")
                            || t.contains("sorcery")
                            || rules_l.contains("destroy target")
                            || rules_l.contains("exile target")
                            || rules_l.contains("draw ")
                        {
                            synergy_adj += 0.14 * commitment;
                            fit_reasons.push("fits Control plan".to_string());
                        }
                    }
                    _ => {}
                }
            }
        }

        let color_score = overall_score + color_adj + comp_adj + synergy_adj;
        deck_reasons.insert(card.grp_id, fit_reasons.clone());

        let grade_txt = letter_grade.as_deref().unwrap_or("Low Sample");
        let wr_txt = gih_wr
            .map(|w| format!("{:.1}% GIH WR", w * 100.0))
            .or_else(|| ata.map(|a| format!("ATA {:.1}", a)))
            .unwrap_or_else(|| "Unrated".to_string());
        let reason = if !fit_reasons.is_empty() {
            format!("{grade_txt} ({wr_txt}) — {}", fit_reasons.join(", "))
        } else if let Some(pair) = target_pair.as_deref() {
            if !is_on_color {
                format!("{grade_txt} ({wr_txt}) — off-colour for {pair}")
            } else {
                format!("{grade_txt} ({wr_txt})")
            }
        } else if rank_method == "ata" {
            format!("Low Sample ({wr_txt}) — ranked by average pick")
        } else {
            format!("{grade_txt} ({wr_txt})")
        };

        scored.push(ScoredPackCard {
            grp_id: card.grp_id,
            letter_grade,
            gih_wr,
            gih_games,
            alsa,
            ata,
            iwd,
            low_sample,
            rank_method,
            overall_score,
            color_score,
            is_on_color,
            is_pivot_candidate: false,
            reason,
        });
    }

    // 3. Pick highlights: "Best overall", "Best for your colours", and strong off-colour pivot flag.
    let name_of = |gid: u32| -> String {
        pack.iter()
            .find(|c| c.grp_id == gid)
            .map(|c| c.name.clone())
            .unwrap_or_else(|| format!("#{gid}"))
    };

    let best_overall_card = scored
        .iter()
        .max_by(|a, b| a.overall_score.partial_cmp(&b.overall_score).unwrap_or(std::cmp::Ordering::Equal))
        .cloned();

    let best_for_colors_card = scored
        .iter()
        .max_by(|a, b| a.color_score.partial_cmp(&b.color_score).unwrap_or(std::cmp::Ordering::Equal))
        .cloned();

    let best_on_color_card = scored
        .iter()
        .filter(|c| c.is_on_color)
        .max_by(|a, b| a.overall_score.partial_cmp(&b.overall_score).unwrap_or(std::cmp::Ordering::Equal))
        .cloned();

    // Flag a strong off-colour card worth switching for:
    // - Pack 1: full pivot window for genuine B+/A-tier bombs.
    // - Early Pack 2 (pool.len() <= 18, i.e. <= ~43% through draft): only fire if it's a
    //   true A-tier bomb OR your pool already has >= 3 supporting cards in that colour.
    // - Mid Pack 2 onward (pool.len() > 18) & Pack 3: NEVER suggest switching colours — too late to rebuild.
    let mut pivot_flag: Option<PickHighlight> = None;
    if let (Some(pair), Some(best_ov), Some(best_on)) =
        (target_pair.as_deref(), best_overall_card.as_ref(), best_on_color_card.as_ref())
    {
        let is_a_tier_bomb = best_ov.overall_score >= 0.95
            && match best_ov.rank_method.as_str() {
                "unrated" => false,
                "ata" => best_ov.ata.is_some_and(|a| a <= 1.8),
                _ => best_ov
                    .letter_grade
                    .as_deref()
                    .is_some_and(|g| g.starts_with('A')),
            };
        let is_genuine_bomb = best_ov.overall_score >= 0.75
            && match best_ov.rank_method.as_str() {
                "unrated" => false,
                "ata" => best_ov.ata.is_some_and(|a| a <= 2.5),
                _ => best_ov
                    .letter_grade
                    .as_deref()
                    .is_some_and(|g| g.starts_with('A') || g == "B+"),
            };

        let ov_card = pack.iter().find(|c| c.grp_id == best_ov.grp_id);
        let pair_chars: HashSet<char> = pair.chars().collect();
        let off_colors: Vec<char> = ov_card
            .map(|c| {
                let mut cols: Vec<char> = card_color_set(c)
                    .into_iter()
                    .filter(|ch| !pair_chars.contains(ch))
                    .collect();
                cols.sort();
                cols
            })
            .unwrap_or_default();

        // Count how many non-land cards in the pool already support those off-colour(s).
        let support_count = if off_colors.is_empty() {
            0
        } else {
            pool.iter()
                .filter(|c| {
                    c.known
                        && !c
                            .card_type
                            .as_deref()
                            .unwrap_or("")
                            .to_ascii_lowercase()
                            .contains("land")
                        && card_color_set(c).iter().any(|ch| off_colors.contains(ch))
                })
                .count()
        };
        let splashable = ov_card.is_some_and(|c| is_card_splashable(c, pair));

        let within_pivot_window = match pack_number {
            1 => true,
            2 => pool.len() <= 18 && (is_a_tier_bomb || support_count >= 3),
            _ => false,
        };

        if !best_ov.is_on_color
            && within_pivot_window
            && is_genuine_bomb
            && (best_ov.overall_score - best_on.overall_score) >= 0.65
        {
            if let Some(entry) = scored.iter_mut().find(|c| c.grp_id == best_ov.grp_id) {
                entry.is_pivot_candidate = true;
            }
            let delta_str = match (best_ov.gih_wr, best_on.gih_wr) {
                (Some(ov_w), Some(on_w)) => {
                    format!("+{:.1}% WR over best {pair} card", (ov_w - on_w) * 100.0)
                }
                _ => format!("much stronger than best {pair} card"),
            };

            let off_color_name = |c: char| -> &'static str {
                match c {
                    'W' => "White",
                    'U' => "Blue",
                    'B' => "Black",
                    'R' => "Red",
                    'G' => "Green",
                    _ => "off-colour",
                }
            };
            let off_label = if off_colors.is_empty() {
                "off-colour".to_string()
            } else {
                off_colors
                    .iter()
                    .map(|&c| off_color_name(c))
                    .collect::<Vec<_>>()
                    .join("/")
            };

            // Check if the bomb matches any active synergy theme or tribe in the pool.
            let matching_theme: Option<String> = ov_card.and_then(|c| {
                let mut sigs = card_theme_signals(c);
                sigs.retain(|s| s != "_tempo");
                if let Some(t) = sigs.into_iter().find(|s| active_themes.contains_key(s)) {
                    return Some(t);
                }
                let subs = creature_subtypes(c);
                for (tribe, _) in &active_tribes {
                    if subs.iter().any(|s| s.eq_ignore_ascii_case(tribe)) {
                        return Some(format!("{tribe} Tribal"));
                    }
                }
                None
            });

            let support_str = if support_count >= 3 {
                format!("You already have {support_count} {off_label} cards to pivot into")
            } else if support_count >= 1 {
                if splashable {
                    format!(
                        "Only {support_count} {off_label} card{} in pool — consider splashing over a full switch",
                        if support_count == 1 { "" } else { "s" }
                    )
                } else {
                    format!(
                        "Only {support_count} {off_label} card{} in pool — early pivot risk",
                        if support_count == 1 { "" } else { "s" }
                    )
                }
            } else if splashable {
                format!("0 {off_label} cards in pool — splash candidate, not a full switch")
            } else {
                format!("0 {off_label} cards in pool — hard colour pivot")
            };

            let theme_part = matching_theme
                .map(|t| format!(" · matches {t}"))
                .unwrap_or_default();
            let window_part = if pack_number == 2 {
                " (early P2 cutoff)"
            } else {
                ""
            };

            pivot_flag = Some(PickHighlight {
                grp_id: best_ov.grp_id,
                card_name: name_of(best_ov.grp_id),
                letter_grade: best_ov.letter_grade.clone(),
                gih_wr: best_ov.gih_wr,
                reason: format!("{delta_str} · {support_str}{theme_part}{window_part}"),
            });
        }
    }

    let best_overall = best_overall_card.map(|c| {
        let wr_part = c
            .gih_wr
            .map(|w| format!("{:.1}% GIH WR", w * 100.0))
            .or_else(|| c.ata.map(|a| format!("ATA {:.1}", a)))
            .unwrap_or_else(|| "Unrated".to_string());
        PickHighlight {
            grp_id: c.grp_id,
            card_name: name_of(c.grp_id),
            letter_grade: c.letter_grade.clone(),
            gih_wr: c.gih_wr,
            reason: format!(
                "{} ({wr_part}) — highest rated card in pack",
                c.letter_grade.as_deref().unwrap_or("Low Sample")
            ),
        }
    });

    let best_for_colors = best_for_colors_card.map(|c| {
        let reasons = deck_reasons.get(&c.grp_id).cloned().unwrap_or_default();
        let grade = c.letter_grade.as_deref().unwrap_or("Low Sample");
        let flex_suffix = if commitment < 0.40 {
            " · staying flexible early"
        } else {
            ""
        };
        let reason = if !reasons.is_empty() {
            format!("{grade} — {}{flex_suffix}", reasons.join(" · "))
        } else if let Some(pair) = target_pair.as_deref() {
            format!("{grade} — Strongest pick even off-colour for {pair} (still open early)")
        } else {
            "Open pool — matches Best Overall until colours & curve commit".to_string()
        };
        PickHighlight {
            grp_id: c.grp_id,
            card_name: name_of(c.grp_id),
            letter_grade: c.letter_grade.clone(),
            gih_wr: c.gih_wr,
            reason,
        }
    });

    PackEvaluationView {
        has_data: true,
        no_data_reason: None,
        dataset: Some(ds.clone()),
        attribution: if ds.is_test_fixture {
            "Synthetic Test Fixture — click Refresh Ratings to load real 17Lands CC BY 4.0 datasets.".to_string()
        } else {
            ATTRIBUTION.to_string()
        },
        active_color_filter: active_cf,
        commitment_weight: commitment,
        emerging_pairs,
        deck_target,
        deck_style,
        best_overall,
        best_for_colors,
        pivot_flag,
        cards: scored,
    }
}

/// Evaluate the current pack against SQLite-cached 17Lands datasets.
pub async fn evaluate_pack_from_db(
    db: &DatabaseManager,
    expansion: &str,
    requested_format: &str,
    color_filter: &str,
    pack_number: u8,
    pack: &[DraftCardInfo],
    pool: &[DraftCardInfo],
) -> PackEvaluationView {
    let exp = expansion.trim().to_ascii_uppercase();
    let Some((resolved_fmt, _fallback, summary)) =
        resolve_snapshot_format(db, &exp, requested_format).await
    else {
        return PackEvaluationView {
            has_data: false,
            no_data_reason: Some(format!("No 17Lands public dataset cached for {exp} yet.")),
            dataset: None,
            attribution: ATTRIBUTION.to_string(),
            active_color_filter: "ALL".to_string(),
            commitment_weight: color_commitment_weight(pool.len()),
            emerging_pairs: Vec::new(),
            deck_target: None,
            deck_style: estimate_deck_style(pool, &HashMap::new(), Some(&exp), None),
            best_overall: None,
            best_for_colors: None,
            pivot_flag: None,
            cards: Vec::new(),
        };
    };

    let all_ratings = load_filter_ratings(db, &exp, &resolved_fmt, "ALL").await;
    let cf = color_filter.trim().to_ascii_uppercase();
    let pair_ratings = if cf != "ALL" {
        load_filter_ratings(db, &exp, &resolved_fmt, &cf).await
    } else {
        HashMap::new()
    };

    let mut archetype_wrs = HashMap::new();
    for pair in GUILD_PAIRS {
        if let Some(t) = load_deck_target(db, &exp, &resolved_fmt, pair).await {
            if let Some(wr) = t.archetype_win_rate {
                archetype_wrs.insert(pair.to_string(), wr);
            }
        }
    }

    let deck_target = load_deck_target(db, &exp, &resolved_fmt, &cf)
        .await
        .or(load_deck_target(db, &exp, &resolved_fmt, "ALL").await);

    evaluate_pack_pure(
        pack,
        pool,
        pack_number,
        &cf,
        &all_ratings,
        &pair_ratings,
        &archetype_wrs,
        Some(summary),
        deck_target,
    )
}

/// Load cached 17Lands archetype win rates (per guild pair) for the resolved dataset format.
pub(crate) async fn load_archetype_win_rates_from_db(
    db: &DatabaseManager,
    expansion: &str,
    requested_format: &str,
) -> HashMap<String, f64> {
    let exp = expansion.trim().to_ascii_uppercase();
    let Some((resolved_fmt, _, _)) = resolve_snapshot_format(db, &exp, requested_format).await
    else {
        return HashMap::new();
    };
    let mut archetype_wrs = HashMap::new();
    for pair in GUILD_PAIRS {
        if let Some(t) = load_deck_target(db, &exp, &resolved_fmt, pair).await {
            if let Some(wr) = t.archetype_win_rate {
                archetype_wrs.insert(pair.to_string(), wr);
            }
        }
    }
    archetype_wrs
}

async fn fetch_card_draft_rating_rows_by_name(
    db: &DatabaseManager,
    name: &str,
) -> Vec<sqlx::sqlite::SqliteRow> {
    sqlx::query(
        "SELECT s.expansion, s.format, s.dataset_date, s.is_test_fixture, \
         r.letter_grade, r.gih_wr, r.gih_games, r.oh_wr, r.alsa, r.ata, r.iwd, r.rank_method \
         FROM draft_card_ratings r \
         JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
         WHERE s.color_filter = 'ALL' AND LOWER(r.card_name) = LOWER(?) \
         ORDER BY s.is_test_fixture ASC, s.dataset_date DESC,
             CASE s.format
               WHEN 'PremierDraftCombined' THEN 0
               WHEN 'PremierDraft' THEN 1
               WHEN 'PickTwoDraft' THEN 2
               WHEN 'TradDraft' THEN 3
               WHEN 'QuickDraft' THEN 4
               ELSE 5
             END ASC,
             s.expansion ASC",
    )
    .bind(name)
    .fetch_all(db.pool())
    .await
    .unwrap_or_default()
}

/// Fetch cached 17Lands Limited ratings for a card (for `CardInspectorModal`).
pub async fn get_card_draft_ratings(
    db: &DatabaseManager,
    grp_id: Option<u32>,
    card_name: Option<&str>,
) -> Vec<CardInspectorDraftRating> {
    let rows = if let Some(gid) = grp_id {
        let by_id = sqlx::query(
            "SELECT s.expansion, s.format, s.dataset_date, s.is_test_fixture, \
             r.letter_grade, r.gih_wr, r.gih_games, r.oh_wr, r.alsa, r.ata, r.iwd, r.rank_method \
             FROM draft_card_ratings r \
             JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
             WHERE s.color_filter = 'ALL' AND r.grp_id = ? \
             ORDER BY s.is_test_fixture ASC, s.dataset_date DESC,
             CASE s.format
               WHEN 'PremierDraftCombined' THEN 0
               WHEN 'PremierDraft' THEN 1
               WHEN 'PickTwoDraft' THEN 2
               WHEN 'TradDraft' THEN 3
               WHEN 'QuickDraft' THEN 4
               ELSE 5
             END ASC,
             s.expansion ASC",
        )
        .bind(gid as i64)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default();
        if !by_id.is_empty() {
            by_id
        } else if let Some(name) = card_name {
            fetch_card_draft_rating_rows_by_name(db, name).await
        } else {
            Vec::new()
        }
    } else if let Some(name) = card_name {
        fetch_card_draft_rating_rows_by_name(db, name).await
    } else {
        Vec::new()
    };

    rows.into_iter()
        .map(|r| CardInspectorDraftRating {
            expansion: r.get("expansion"),
            format: r.get("format"),
            dataset_date: r.get("dataset_date"),
            is_test_fixture: r.get::<i64, _>("is_test_fixture") != 0,
            letter_grade: r.get("letter_grade"),
            gih_wr: r.get("gih_wr"),
            gih_games: r.get("gih_games"),
            oh_wr: r.get("oh_wr"),
            alsa: r.get("alsa"),
            ata: r.get("ata"),
            iwd: r.get("iwd"),
            rank_method: r.get("rank_method"),
        })
        .collect()
}

pub async fn list_cached_datasets(db: &DatabaseManager) -> Vec<DraftRatingsDatasetSummary> {
    let rows = sqlx::query(
        "SELECT expansion, format, dataset_date, fetched_at, card_count, is_test_fixture \
         FROM draft_ratings_snapshots \
         WHERE color_filter = 'ALL' \
         ORDER BY is_test_fixture ASC, fetched_at DESC",
    )
    .fetch_all(db.pool())
    .await
    .unwrap_or_default();

    rows.into_iter()
        .map(|r| DraftRatingsDatasetSummary {
            expansion: r.get("expansion"),
            format: r.get("format"),
            dataset_date: r.get("dataset_date"),
            fetched_at: r.get("fetched_at"),
            card_count: r.get("card_count"),
            is_test_fixture: r.get::<i64, _>("is_test_fixture") != 0,
            fallback_label: None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_card(id: u32, name: &str, colors: &str) -> DraftCardInfo {
        DraftCardInfo {
            grp_id: id,
            name: name.to_string(),
            mana_cost: Some(format!("o2o{colors}")),
            cmc: 3,
            card_type: Some("Creature".to_string()),
            subtypes: None,
            rules_text: None,
            colors: colors.to_string(),
            set_code: Some("TRK".to_string()),
            rarity: 4,
            owned_count: 0,
            known: true,
        }
    }

    fn mk_rating(
        id: u32,
        name: &str,
        wr: Option<f64>,
        games: i32,
        ata: Option<f64>,
        grade: Option<&str>,
        score: f64,
        method: &str,
    ) -> StoredCardRating {
        StoredCardRating {
            grp_id: id,
            card_name: name.to_string(),
            gih_wr: wr,
            gih_games: games,
            oh_wr: wr,
            alsa: ata.map(|a| (a - 0.5).max(1.0)),
            ata,
            iwd: wr.map(|w| w - 0.55),
            letter_grade: grade.map(str::to_string),
            rank_score: score,
            rank_method: method.to_string(),
        }
    }

    #[test]
    fn low_sample_in_color_pair_falls_back_to_all_decks_then_ata() {
        let pack = vec![
            mk_card(1, "Pair Low Sample", "U"),
            mk_card(2, "Global Low Sample Bomb", "B"),
            mk_card(3, "Filler Common", "U"),
        ];
        let mut all = HashMap::new();
        all.insert(1, mk_rating(1, "Pair Low Sample", Some(0.59), 1500, Some(3.0), Some("B+"), 1.0, "all_decks_gih_wr"));
        all.insert(2, mk_rating(2, "Global Low Sample Bomb", None, 120, Some(1.5), None, ata_to_rank_score(1.5), "ata"));
        all.insert(3, mk_rating(3, "Filler Common", Some(0.51), 2000, Some(9.5), Some("D+"), -1.1, "all_decks_gih_wr"));

        let mut pair = HashMap::new();
        // Card 1 has < 500 games in UB -> must fall back to All Decks GIH WR first!
        pair.insert(1, mk_rating(1, "Pair Low Sample", None, 180, Some(3.0), None, ata_to_rank_score(3.0), "ata"));

        let ds = DraftRatingsDatasetSummary {
            expansion: "TRK".into(),
            format: "PremierDraftCombined".into(),
            dataset_date: "2026-12-25".into(),
            fetched_at: "2026-12-25T00:00:00Z".into(),
            card_count: 3,
            is_test_fixture: false,
            fallback_label: None,
        };

        let eval = evaluate_pack_pure(&pack, &[], 1, "UB", &all, &pair, &HashMap::new(), Some(ds), None);
        let c1 = eval.cards.iter().find(|c| c.grp_id == 1).unwrap();
        let c2 = eval.cards.iter().find(|c| c.grp_id == 2).unwrap();
        let c3 = eval.cards.iter().find(|c| c.grp_id == 3).unwrap();

        assert_eq!(c1.rank_method, "all_decks_gih_wr");
        assert!(c1.low_sample);
        assert_eq!(c2.rank_method, "ata");
        // Low-sample bomb taken at ATA 1.5 MUST rank above Filler Common, NOT last!
        assert!(c2.overall_score > c3.overall_score);
    }

    #[test]
    fn flags_strong_off_color_pivot_and_gives_distinct_highlights() {
        let pack = vec![
            mk_card(10, "Off-Color Green Bomb", "G"),
            mk_card(11, "Solid Blue-Black Card", "U"),
        ];
        // Pool heavily committed to UB (8 picks)
        let pool: Vec<DraftCardInfo> = (100..108)
            .map(|i| mk_card(i, &format!("UB Card {i}"), if i % 2 == 0 { "U" } else { "B" }))
            .collect();

        let mut all = HashMap::new();
        all.insert(10, mk_rating(10, "Off-Color Green Bomb", Some(0.64), 2500, Some(1.4), Some("A+"), 1.9, "all_decks_gih_wr"));
        all.insert(11, mk_rating(11, "Solid Blue-Black Card", Some(0.57), 2500, Some(4.2), Some("B"), 0.5, "all_decks_gih_wr"));

        let ds = DraftRatingsDatasetSummary {
            expansion: "TRK".into(),
            format: "PremierDraftCombined".into(),
            dataset_date: "2026-12-25".into(),
            fetched_at: "2026-12-25T00:00:00Z".into(),
            card_count: 2,
            is_test_fixture: false,
            fallback_label: None,
        };

        let eval = evaluate_pack_pure(&pack, &pool, 1, "ALL", &all, &HashMap::new(), &HashMap::new(), Some(ds), None);
        assert_eq!(eval.emerging_pairs.first().map(|p| p.pair.as_str()), Some("UB"));
        assert_eq!(eval.best_overall.as_ref().unwrap().grp_id, 10);
        // With 8 picks in UB, colour weighting favors UB card 11 OR flags card 10 as pivot!
        assert!(eval.pivot_flag.is_some());
        assert_eq!(eval.pivot_flag.as_ref().unwrap().grp_id, 10);
        let pivot_reason = &eval.pivot_flag.as_ref().unwrap().reason;
        assert!(
            pivot_reason.contains("over best UB card") && pivot_reason.contains("Green"),
            "expected WR delta and Green pool support context, got: {pivot_reason}"
        );
    }

    #[test]
    fn estimates_aggro_midrange_and_control_from_curve_and_creatures() {
        let mk = |id: u32, cmc: i32, card_type: &str, subtypes: Option<&str>, rules: Option<&str>, rarity: i32| DraftCardInfo {
            grp_id: id,
            name: format!("Card {id}"),
            mana_cost: None,
            cmc,
            card_type: Some(card_type.to_string()),
            subtypes: subtypes.map(|s| s.to_string()),
            rules_text: rules.map(|s| s.to_string()),
            colors: "R".to_string(),
            set_code: Some("TRK".into()),
            rarity,
            owned_count: 0,
            known: true,
        };
        let empty = HashMap::new();

        // Too few non-land cards with no build-around bomb -> None
        assert!(estimate_deck_style(
            &[mk(1, 2, "Creature", None, None, 2), mk(2, 2, "Creature", None, None, 2)],
            &empty,
            Some("TRK"),
            None
        )
        .is_none());

        // Pick 1 build-around Mythic bomb -> early "Building Around" direction signal + Tribal (never "Typal")
        let bomb_pick = vec![mk(
            100,
            3,
            "Legendary Creature",
            Some("Human Officer"),
            Some("Whenever you cast a creature spell, create a 1/1 red Officer creature token. Other Officers you control get +1/+1."),
            5,
        )];
        let early_dir = estimate_deck_style(&bomb_pick, &empty, Some("TRK"), None).unwrap();
        assert_eq!(early_dir.style, "Building Around");
        assert_eq!(early_dir.confidence, "Early Signal");
        assert_eq!(early_dir.direction_cards.len(), 1);
        assert!(early_dir.direction_cards[0].themes.iter().any(|t| t == "Officer Tribal"));
        assert!(!early_dir.direction_cards[0].themes.iter().any(|t| t.contains("Typal")));

        // Low-curve creature-heavy pool -> Aggro + Tribal + set theme hint
        let aggro_pool = vec![
            mk(1, 1, "Creature", Some("Goblin"), None, 2),
            mk(2, 1, "Creature", Some("Goblin"), None, 2),
            mk(3, 2, "Creature", Some("Goblin"), None, 2),
            mk(4, 2, "Creature", Some("Goblin"), None, 2),
            mk(5, 2, "Creature", None, None, 2),
            mk(6, 2, "Instant", None, None, 2),
            mk(7, 3, "Creature", None, None, 2),
            mk(8, 3, "Creature", None, None, 2),
            mk(9, 2, "Sorcery", None, None, 2),
            mk(10, 3, "Creature", None, None, 2),
        ];
        let aggro = estimate_deck_style(&aggro_pool, &empty, Some("FDN"), Some("RW")).unwrap();
        assert_eq!(aggro.style, "Aggro");
        assert_eq!(aggro.confidence, "Moderate Estimate");
        assert_eq!(aggro.suggested_lands, 16);
        assert!(aggro.themes.iter().any(|t| t.name == "Goblin Tribal"));
        assert_eq!(aggro.set_theme_hint.as_deref(), Some("RW Go-Wide Aggro"));

        // Tempo: low curve + bounce/counterspells + threats + Spellslinger
        let tempo_pool = vec![
            mk(1, 1, "Creature", None, None, 2),
            mk(2, 2, "Creature", None, None, 2),
            mk(3, 2, "Instant", None, Some("Counter target spell."), 2),
            mk(4, 2, "Instant", None, Some("Return target creature to its owner's hand."), 2),
            mk(5, 3, "Creature", None, Some("Prowess"), 2),
            mk(6, 2, "Instant", None, Some("Whenever you cast an instant or sorcery spell, draw a card."), 3),
            mk(7, 3, "Creature", None, None, 2),
            mk(8, 2, "Sorcery", None, None, 2),
        ];
        let tempo = estimate_deck_style(&tempo_pool, &empty, Some("FDN"), Some("UR")).unwrap();
        assert_eq!(tempo.style, "Tempo");
        assert!(tempo.themes.iter().any(|t| t.name == "Spellslinger"));

        // Ramp: mana dorks / land search + big top-end
        let ramp_pool = vec![
            mk(1, 1, "Creature", Some("Elf"), Some("{T}: Add {G}."), 2),
            mk(2, 2, "Sorcery", None, Some("Search your library for a basic land card."), 2),
            mk(3, 3, "Creature", None, Some("Create a Treasure token."), 2),
            mk(4, 5, "Creature", None, None, 3),
            mk(5, 6, "Creature", None, None, 4),
            mk(6, 5, "Creature", None, None, 2),
            mk(7, 4, "Creature", None, None, 2),
            mk(8, 6, "Creature", None, None, 3),
        ];
        let ramp = estimate_deck_style(&ramp_pool, &empty, Some("FDN"), Some("GU")).unwrap();
        assert_eq!(ramp.style, "Ramp");

        // Balanced curve & mix -> Midrange + Aristocrats detection
        let midrange_pool = vec![
            mk(1, 2, "Creature", None, Some("Sacrifice a creature: Target opponent loses 1 life."), 3),
            mk(2, 2, "Creature", None, Some("Whenever another creature you control dies, draw a card."), 3),
            mk(3, 3, "Creature", None, Some("Create a 1/1 token."), 2),
            mk(4, 3, "Creature", None, None, 2),
            mk(5, 3, "Instant", None, None, 2),
            mk(6, 4, "Creature", None, None, 2),
            mk(7, 4, "Creature", None, None, 2),
            mk(8, 4, "Sorcery", None, None, 2),
            mk(9, 5, "Creature", None, None, 2),
            mk(10, 2, "Instant", None, None, 2),
        ];
        let midrange = estimate_deck_style(&midrange_pool, &empty, Some("DSK"), Some("BR")).unwrap();
        assert_eq!(midrange.style, "Midrange");
        assert_eq!(midrange.suggested_lands, 17);
        assert!(midrange.themes.iter().any(|t| t.name == "Aristocrats"));

        // High-curve / spell-heavy pool -> Control
        let control_pool = vec![
            mk(1, 2, "Instant", None, None, 2),
            mk(2, 3, "Instant", None, None, 2),
            mk(3, 3, "Sorcery", None, None, 2),
            mk(4, 4, "Sorcery", None, None, 2),
            mk(5, 4, "Creature", None, None, 2),
            mk(6, 5, "Creature", None, None, 2),
            mk(7, 5, "Enchantment", None, None, 2),
            mk(8, 6, "Creature", None, None, 2),
            mk(9, 6, "Sorcery", None, None, 2),
            mk(10, 3, "Instant", None, None, 2),
        ];
        let control = estimate_deck_style(&control_pool, &empty, Some("TRK"), None).unwrap();
        assert_eq!(control.style, "Control");
        assert!(control.suggested_lands >= 17);
    }

    #[test]
    fn best_for_your_deck_boosts_cards_synergizing_with_direction_bomb() {
        // Pool has a Landfall + Lifegain direction bomb (like Jake Sisko)
        let pool = vec![DraftCardInfo {
            grp_id: 200,
            name: "Jake Sisko, War Correspondent".into(),
            mana_cost: Some("o1oG".into()),
            cmc: 2,
            card_type: Some("Legendary Creature".into()),
            subtypes: Some("Human".into()),
            rules_text: Some("Whenever a land you control enters, you gain 2 life.".into()),
            colors: "G".into(),
            set_code: Some("TRK".into()),
            rarity: 4,
            owned_count: 0,
            known: true,
        }];

        // Pack has a slightly higher raw-WR generic card vs an on-theme Landfall card
        let pack = vec![
            DraftCardInfo {
                grp_id: 201,
                name: "Generic Green Hill Giant".into(),
                mana_cost: Some("o3oG".into()),
                cmc: 4,
                card_type: Some("Creature".into()),
                subtypes: Some("Giant".into()),
                rules_text: Some("Trample".into()),
                colors: "G".into(),
                set_code: Some("TRK".into()),
                rarity: 2,
                owned_count: 0,
                known: true,
            },
            DraftCardInfo {
                grp_id: 202,
                name: "Landfall Scout".into(),
                mana_cost: Some("o2oG".into()),
                cmc: 3,
                card_type: Some("Creature".into()),
                subtypes: Some("Scout".into()),
                rules_text: Some("Landfall — Whenever a land you control enters, put a +1/+1 counter on this creature.".into()),
                colors: "G".into(),
                set_code: Some("TRK".into()),
                rarity: 2,
                owned_count: 0,
                known: true,
            },
        ];

        let mut all = HashMap::new();
        all.insert(201, mk_rating(201, "Generic Green Hill Giant", Some(0.562), 1500, Some(5.0), Some("C+"), 0.25, "all_decks_gih_wr"));
        all.insert(202, mk_rating(202, "Landfall Scout", Some(0.555), 1500, Some(5.5), Some("C+"), 0.15, "all_decks_gih_wr"));

        let ds = DraftRatingsDatasetSummary {
            expansion: "TRK".into(),
            format: "PremierDraftCombined".into(),
            dataset_date: "2026-12-25".into(),
            fetched_at: "2026-12-25T00:00:00Z".into(),
            card_count: 2,
            is_test_fixture: false,
            fallback_label: None,
        };

        let eval = evaluate_pack_pure(&pack, &pool, 1, "ALL", &all, &HashMap::new(), &HashMap::new(), Some(ds), None);
        // Best Overall stays raw 17Lands power (Hill Giant)
        assert_eq!(eval.best_overall.as_ref().unwrap().grp_id, 201);
        // Best For Your Deck picks Landfall Scout and explains the Landfall synergy!
        let best_deck = eval.best_for_colors.as_ref().unwrap();
        assert_eq!(best_deck.grp_id, 202);
        assert!(
            best_deck.reason.contains("synergizes with Landfall / Lands"),
            "expected synergy reason, got: {}",
            best_deck.reason
        );
    }

    #[test]
    fn late_pick_mediocre_off_color_common_never_triggers_worth_switching_for() {
        // Regression test: P1P12 with an off-colour ATA 6.7 Low-Sample common vs a D+ on-colour card
        // must NEVER flag "Worth Switching For" as a bomb.
        let pool: Vec<DraftCardInfo> = (100..110)
            .map(|i| mk_card(i, &format!("UB Card {i}"), if i % 2 == 0 { "U" } else { "B" }))
            .collect();
        let pack = vec![
            mk_card(301, "Captain's Tutelage", "R"),
            mk_card(302, "Fugitive Listener", "B"),
        ];
        let mut all = HashMap::new();
        all.insert(
            301,
            mk_rating(301, "Captain's Tutelage", None, 323, Some(6.7), None, ata_to_rank_score(6.7), "ata"),
        );
        all.insert(
            302,
            mk_rating(302, "Fugitive Listener", Some(0.515), 1800, Some(6.9), Some("D+"), -0.95, "all_decks_gih_wr"),
        );
        let ds = DraftRatingsDatasetSummary {
            expansion: "TRK".into(),
            format: "PremierDraftCombined".into(),
            dataset_date: "2026-12-25".into(),
            fetched_at: "2026-12-25T00:00:00Z".into(),
            card_count: 2,
            is_test_fixture: false,
            fallback_label: None,
        };
        let eval = evaluate_pack_pure(&pack, &pool, 1, "ALL", &all, &HashMap::new(), &HashMap::new(), Some(ds), None);
        assert!(
            eval.pivot_flag.is_none(),
            "late common should not trigger pivot_flag: {:?}",
            eval.pivot_flag
        );
    }

    #[test]
    fn mid_pack2_cutoff_blocks_late_worth_switching_for() {
        // Past pool.len() > 18 in Pack 2 (~45% through draft), never suggest switching colours.
        let pool: Vec<DraftCardInfo> = (100..120)
            .map(|i| mk_card(i, &format!("UR Card {i}"), if i % 2 == 0 { "U" } else { "R" }))
            .collect();
        let pack = vec![
            mk_card(401, "Green Bomb", "G"),
            mk_card(402, "Red Filler", "R"),
        ];
        let mut all = HashMap::new();
        all.insert(401, mk_rating(401, "Green Bomb", Some(0.62), 2000, Some(1.6), Some("A"), 1.5, "all_decks_gih_wr"));
        all.insert(402, mk_rating(402, "Red Filler", Some(0.54), 2000, Some(7.0), Some("C"), -0.3, "all_decks_gih_wr"));
        let ds = DraftRatingsDatasetSummary {
            expansion: "TRK".into(),
            format: "PremierDraftCombined".into(),
            dataset_date: "2026-12-25".into(),
            fetched_at: "2026-12-25T00:00:00Z".into(),
            card_count: 2,
            is_test_fixture: false,
            fallback_label: None,
        };
        let eval = evaluate_pack_pure(&pack, &pool, 2, "ALL", &all, &HashMap::new(), &HashMap::new(), Some(ds), None);
        assert!(
            eval.pivot_flag.is_none(),
            "past pool.len() > 18 in Pack 2 must not suggest switching colours: {:?}",
            eval.pivot_flag
        );
    }

    #[tokio::test]
    async fn card_draft_ratings_falls_back_to_name_when_grp_id_has_no_rows() {
        let db = DatabaseManager::init().await.expect("db init");
        let snap = sqlx::query(
            "INSERT INTO draft_ratings_snapshots \
             (expansion, format, color_filter, dataset_date, fetched_at, mean_gih_wr, std_gih_wr, card_count, is_test_fixture) \
             VALUES ('TRK', 'PremierDraftCombined', 'ALL', '2026-12-25', '2026-12-25T00:00:00Z', 0.55, 0.05, 2, 0)",
        )
        .execute(db.pool())
        .await
        .unwrap();
        let snap_id = snap.last_insert_rowid();
        for (grp_id, name, wr) in [(777i64, "Fallback Card", 0.55f64), (888, "Other Name", 0.60)] {
            sqlx::query(
                "INSERT INTO draft_card_ratings \
                 (snapshot_id, grp_id, card_name, gih_wr, gih_games, oh_wr, alsa, ata, iwd, letter_grade, rank_score, rank_method) \
                 VALUES (?, ?, ?, ?, 1200, ?, 5.0, 5.5, ?, 'C+', 0.2, 'all_decks_gih_wr')",
            )
            .bind(snap_id)
            .bind(grp_id)
            .bind(name)
            .bind(wr)
            .bind(wr)
            .bind(wr - 0.54)
            .execute(db.pool())
            .await
            .unwrap();
        }

        // Missing grp_id falls back to the name match.
        let fallback = get_card_draft_ratings(&db, Some(999_999), Some("Fallback Card")).await;
        assert_eq!(fallback.len(), 1);
        assert_eq!(fallback[0].expansion, "TRK");
        assert_eq!(fallback[0].gih_wr, Some(0.55));

        // Existing grp_id takes precedence even if a different name is passed.
        let by_grp = get_card_draft_ratings(&db, Some(888), Some("Fallback Card")).await;
        assert_eq!(by_grp.len(), 1);
        assert_eq!(by_grp[0].gih_wr, Some(0.60));

        // No grp_id still uses the name query.
        let by_name = get_card_draft_ratings(&db, None, Some("Other Name")).await;
        assert_eq!(by_name.len(), 1);
        assert_eq!(by_name[0].gih_wr, Some(0.60));
    }
}
