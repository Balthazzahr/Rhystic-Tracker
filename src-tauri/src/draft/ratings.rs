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
pub struct DeckStyleEstimate {
    /// "Aggro" | "Midrange" | "Control"
    pub style: String,
    /// "Early Estimate" (4–8 spells) | "Moderate Estimate" (9–16) | "Strong Estimate" (17+)
    pub confidence: String,
    pub nonland_count: usize,
    pub avg_mana_value: f64,
    /// Percentage of non-land cards that are creatures (0.0..=100.0).
    pub creature_ratio: f64,
    pub early_plays: usize,
    pub top_end: usize,
    pub suggested_lands: u8,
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

fn card_color_set(card: &DraftCardInfo) -> HashSet<char> {
    let mut set = HashSet::new();
    for c in card.colors.to_ascii_uppercase().chars() {
        if matches!(c, 'W' | 'U' | 'B' | 'R' | 'G') {
            set.insert(c);
        }
    }
    if set.is_empty() {
        if let Some(ref mc) = card.mana_cost {
            let up = mc.to_ascii_uppercase();
            for c in ['W', 'U', 'B', 'R', 'G'] {
                if up.contains(&format!("{{{c}}}")) || up.contains(&format!("O{c}")) {
                    set.insert(c);
                }
            }
        }
    }
    set
}

fn is_card_on_color_pair(card: &DraftCardInfo, pair: &str) -> bool {
    let colors = card_color_set(card);
    if colors.is_empty() {
        return true; // Colorless / artifacts fit any colour pair
    }
    colors.iter().all(|c| pair.contains(*c))
}

fn is_card_splashable(card: &DraftCardInfo, pair: &str) -> bool {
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

/// Estimate Limited deck style (Aggro / Midrange / Control) purely from the
/// picked pool's non-land mana curve and creature/spell mix.
/// Returns `None` until at least 4 non-land cards have been picked.
pub fn estimate_deck_style(pool: &[DraftCardInfo]) -> Option<DeckStyleEstimate> {
    let mut nonland_count = 0usize;
    let mut creatures = 0usize;
    let mut spells = 0usize;
    let mut early_plays = 0usize;
    let mut top_end = 0usize;
    let mut total_mv = 0.0f64;

    for card in pool {
        if !card.known {
            continue;
        }
        let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        if t.contains("land") {
            continue;
        }
        nonland_count += 1;
        if t.contains("creature") {
            creatures += 1;
        } else {
            spells += 1;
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

    if nonland_count < 4 {
        return None;
    }

    let n = nonland_count as f64;
    let avg_mv = ((total_mv / n) * 100.0).round() / 100.0;
    let creature_share = creatures as f64 / n;
    let creature_ratio = ((creature_share * 1000.0).round()) / 10.0;
    let early_share = early_plays as f64 / n;
    let top_share = top_end as f64 / n;

    let confidence = if nonland_count >= 17 {
        "Strong Estimate"
    } else if nonland_count >= 9 {
        "Moderate Estimate"
    } else {
        "Early Estimate"
    }
    .to_string();

    let is_aggro = (avg_mv <= 2.75 && creature_share >= 0.55)
        || (avg_mv <= 2.95 && creature_share >= 0.65 && early_share >= 0.42 && top_share <= 0.15);

    let is_control = !is_aggro
        && ((avg_mv >= 3.45 && creature_share <= 0.60)
            || (creature_share <= 0.45 && avg_mv >= 2.85)
            || (top_share >= 0.28 && early_share <= 0.25));

    let (style, suggested_lands, summary, advice) = if is_aggro {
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

    Some(DeckStyleEstimate {
        style: style.to_string(),
        confidence,
        nonland_count,
        avg_mana_value: avg_mv,
        creature_ratio,
        early_plays,
        top_end,
        suggested_lands,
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
    let deck_style = estimate_deck_style(pool);

    let Some(ds) = dataset else {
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
            }
        }

        let color_score = overall_score + color_adj + comp_adj;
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

    // Flag a strong off-colour card worth switching for (Pack 1 or Pack 2, beats best on-colour by >= 0.65σ).
    let mut pivot_flag: Option<PickHighlight> = None;
    if let (Some(pair), Some(best_ov), Some(best_on)) =
        (target_pair.as_deref(), best_overall_card.as_ref(), best_on_color_card.as_ref())
    {
        if !best_ov.is_on_color && pack_number <= 2 && (best_ov.overall_score - best_on.overall_score) >= 0.65 {
            if let Some(entry) = scored.iter_mut().find(|c| c.grp_id == best_ov.grp_id) {
                entry.is_pivot_candidate = true;
            }
            let delta_str = match (best_ov.gih_wr, best_on.gih_wr) {
                (Some(ov_w), Some(on_w)) => format!("+{:.1}% WR over best {pair} card", (ov_w - on_w) * 100.0),
                _ => format!("much stronger than best {pair} card"),
            };
            pivot_flag = Some(PickHighlight {
                grp_id: best_ov.grp_id,
                card_name: name_of(best_ov.grp_id),
                letter_grade: best_ov.letter_grade.clone(),
                gih_wr: best_ov.gih_wr,
                reason: format!("Strong off-colour bomb ({delta_str}) — worth switching for"),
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
        let reason = if !reasons.is_empty() {
            format!("{grade} — {} (deck weight {:.0}%)", reasons.join(" · "), commitment * 100.0)
        } else if let Some(pair) = target_pair.as_deref() {
            format!("{grade} — strongest pick even off-colour for {pair} (early weight {:.0}%)", commitment * 100.0)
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
            deck_style: estimate_deck_style(pool),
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

/// Fetch cached 17Lands Limited ratings for a card (for `CardInspectorModal`).
pub async fn get_card_draft_ratings(
    db: &DatabaseManager,
    grp_id: Option<u32>,
    card_name: Option<&str>,
) -> Vec<CardInspectorDraftRating> {
    let rows = if let Some(gid) = grp_id {
        sqlx::query(
            "SELECT s.expansion, s.format, s.dataset_date, s.is_test_fixture, \
             r.letter_grade, r.gih_wr, r.gih_games, r.oh_wr, r.alsa, r.ata, r.iwd, r.rank_method \
             FROM draft_card_ratings r \
             JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
             WHERE s.color_filter = 'ALL' AND r.grp_id = ? \
             ORDER BY s.is_test_fixture ASC, s.dataset_date DESC",
        )
        .bind(gid as i64)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
    } else if let Some(name) = card_name {
        sqlx::query(
            "SELECT s.expansion, s.format, s.dataset_date, s.is_test_fixture, \
             r.letter_grade, r.gih_wr, r.gih_games, r.oh_wr, r.alsa, r.ata, r.iwd, r.rank_method \
             FROM draft_card_ratings r \
             JOIN draft_ratings_snapshots s ON s.id = r.snapshot_id \
             WHERE s.color_filter = 'ALL' AND LOWER(r.card_name) = LOWER(?) \
             ORDER BY s.is_test_fixture ASC, s.dataset_date DESC",
        )
        .bind(name)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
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
        assert!(eval.pivot_flag.as_ref().unwrap().reason.contains("worth switching for"));
    }

    #[test]
    fn estimates_aggro_midrange_and_control_from_curve_and_creatures() {
        let mk = |id: u32, cmc: i32, card_type: &str| DraftCardInfo {
            grp_id: id,
            name: format!("Card {id}"),
            mana_cost: None,
            cmc,
            card_type: Some(card_type.to_string()),
            colors: "R".to_string(),
            set_code: Some("TRK".into()),
            rarity: 2,
            owned_count: 0,
            known: true,
        };

        // Too few non-land cards -> None
        assert!(estimate_deck_style(&[mk(1, 2, "Creature"), mk(2, 2, "Creature")]).is_none());

        // Low-curve creature-heavy pool -> Aggro
        let aggro_pool = vec![
            mk(1, 1, "Creature"),
            mk(2, 1, "Creature"),
            mk(3, 2, "Creature"),
            mk(4, 2, "Creature"),
            mk(5, 2, "Creature"),
            mk(6, 2, "Instant"),
            mk(7, 3, "Creature"),
            mk(8, 3, "Creature"),
            mk(9, 2, "Sorcery"),
            mk(10, 3, "Creature"),
        ];
        let aggro = estimate_deck_style(&aggro_pool).unwrap();
        assert_eq!(aggro.style, "Aggro");
        assert_eq!(aggro.confidence, "Moderate Estimate");
        assert_eq!(aggro.suggested_lands, 16);

        // Balanced curve & mix -> Midrange
        let midrange_pool = vec![
            mk(1, 2, "Creature"),
            mk(2, 2, "Creature"),
            mk(3, 3, "Creature"),
            mk(4, 3, "Creature"),
            mk(5, 3, "Instant"),
            mk(6, 4, "Creature"),
            mk(7, 4, "Creature"),
            mk(8, 4, "Sorcery"),
            mk(9, 5, "Creature"),
            mk(10, 2, "Instant"),
        ];
        let midrange = estimate_deck_style(&midrange_pool).unwrap();
        assert_eq!(midrange.style, "Midrange");
        assert_eq!(midrange.suggested_lands, 17);

        // High-curve / spell-heavy pool -> Control
        let control_pool = vec![
            mk(1, 2, "Instant"),
            mk(2, 3, "Instant"),
            mk(3, 3, "Sorcery"),
            mk(4, 4, "Sorcery"),
            mk(5, 4, "Creature"),
            mk(6, 5, "Creature"),
            mk(7, 5, "Enchantment"),
            mk(8, 6, "Creature"),
            mk(9, 6, "Sorcery"),
            mk(10, 3, "Instant"),
        ];
        let control = estimate_deck_style(&control_pool).unwrap();
        assert_eq!(control.style, "Control");
        assert!(control.suggested_lands >= 17);
    }
}
