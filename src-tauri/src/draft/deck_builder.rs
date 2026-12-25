//! End-of-Draft 40-Card Automatic Deck Builder.
//!
//! Takes a completed (or in-progress) draft pool, ranks the strongest 2-colour
//! builds using cached 17Lands CC BY 4.0 ratings, selects the optimal 23
//! playables (or 24/22 based on curve pace) balancing GIH WR + curve +
//! creature/spell targets, computes pip-weighted basic land splits, and
//! formats a ready-to-import MTG Arena decklist.

use super::ratings::{
    self, card_color_set, estimate_deck_style, is_card_on_color_pair, is_card_splashable,
    DeckCompositionTargetView, DeckStyleEstimate, StoredCardRating,
};
use super::DraftCardInfo;
use crate::db::DatabaseManager;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;

const GUILD_PAIRS: [&str; 10] = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BasicLandRecommendation {
    pub name: String,
    pub color: String,
    pub count: u8,
    pub pip_count: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BuiltDeckCard {
    /// Unique index within the drafted pool so duplicate copies can be moved individually.
    pub instance_id: usize,
    pub card: DraftCardInfo,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
    pub deck_score: f64,
    pub in_maindeck: bool,
    pub role_note: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct DraftDeckBuildView {
    pub set_code: String,
    pub format: String,
    pub color_pair: String,
    pub candidate_pairs: Vec<String>,
    pub allow_splash: bool,
    pub total_pool_cards: usize,
    pub maindeck_nonlands: usize,
    pub maindeck_nonbasic_lands: usize,
    pub total_lands: u8,
    pub total_deck_size: usize,
    pub basic_lands: Vec<BasicLandRecommendation>,
    pub cards: Vec<BuiltDeckCard>,
    pub deck_style: Option<DeckStyleEstimate>,
    pub deck_target: Option<DeckCompositionTargetView>,
    pub mtga_export: String,
}

fn basic_land_name(color: char) -> &'static str {
    match color {
        'W' => "Plains",
        'U' => "Island",
        'B' => "Swamp",
        'R' => "Mountain",
        'G' => "Forest",
        _ => "Wastes",
    }
}

/// Count coloured mana pips per W/U/B/R/G in a card's mana cost (with hybrid
/// symbols contributing 0.5 to each of their two colours, and 1–2 MV early
/// plays weighted slightly higher so the mana base casts early plays on curve).
pub fn count_colored_pips(card: &DraftCardInfo) -> HashMap<char, f64> {
    let mut pips: HashMap<char, f64> = HashMap::new();
    let early_weight = if card.cmc <= 2 { 1.25 } else { 1.0 };

    if let Some(ref mc) = card.mana_cost {
        let up = mc.to_ascii_uppercase();
        let chars: Vec<char> = up.chars().collect();
        let mut i = 0usize;
        while i < chars.len() {
            if chars[i] == '(' || chars[i] == '{' {
                let close = if chars[i] == '(' { ')' } else { '}' };
                let start = i + 1;
                let mut end = start;
                while end < chars.len() && chars[end] != close {
                    end += 1;
                }
                let inner: String = chars[start..end].iter().collect();
                if inner.contains('/') {
                    let cols: Vec<char> = inner
                        .chars()
                        .filter(|c| matches!(c, 'W' | 'U' | 'B' | 'R' | 'G'))
                        .collect();
                    let w = if cols.len() >= 2 { 0.5 } else { 1.0 };
                    for c in cols {
                        *pips.entry(c).or_insert(0.0) += w * early_weight;
                    }
                } else {
                    for c in inner.chars() {
                        if matches!(c, 'W' | 'U' | 'B' | 'R' | 'G') {
                            *pips.entry(c).or_insert(0.0) += early_weight;
                        }
                    }
                }
                i = if end < chars.len() { end + 1 } else { end };
            } else if chars[i] == 'O' && i + 1 < chars.len() {
                let next = chars[i + 1];
                if matches!(next, 'W' | 'U' | 'B' | 'R' | 'G') {
                    *pips.entry(next).or_insert(0.0) += early_weight;
                    i += 2;
                } else {
                    i += 1;
                }
            } else {
                i += 1;
            }
        }
    }

    if pips.is_empty() {
        for c in card_color_set(card) {
            *pips.entry(c).or_insert(0.0) += early_weight;
        }
    }
    pips
}

/// Compute proportional basic land counts from the maindeck non-land cards'
/// coloured pip counts.
pub fn compute_basic_lands(
    maindeck_nonlands: &[&DraftCardInfo],
    color_pair: &str,
    basic_slots: u8,
) -> Vec<BasicLandRecommendation> {
    if basic_slots == 0 {
        return Vec::new();
    }
    let mut weighted_pips: HashMap<char, f64> = HashMap::new();
    let mut raw_pips: HashMap<char, usize> = HashMap::new();

    for card in maindeck_nonlands {
        for (c, w) in count_colored_pips(card) {
            *weighted_pips.entry(c).or_insert(0.0) += w;
            *raw_pips.entry(c).or_insert(0) += w.ceil() as usize;
        }
    }

    // Ensure both core colours in `color_pair` are represented even if pool is small.
    for ch in color_pair.chars() {
        if matches!(ch, 'W' | 'U' | 'B' | 'R' | 'G') {
            weighted_pips.entry(ch).or_insert(1.0);
        }
    }

    let order = ['W', 'U', 'B', 'R', 'G'];
    let active: Vec<char> = order
        .iter()
        .copied()
        .filter(|c| weighted_pips.get(c).copied().unwrap_or(0.0) > 0.0)
        .collect();
    if active.is_empty() {
        return Vec::new();
    }

    let total_weight: f64 = active.iter().map(|c| weighted_pips[c]).sum::<f64>().max(1.0);
    let mut counts: HashMap<char, u8> = HashMap::new();
    let mut remainders: Vec<(char, f64)> = Vec::new();
    let mut allocated: u8 = 0;

    for &c in &active {
        let exact = (weighted_pips[&c] / total_weight) * (basic_slots as f64);
        let floor_cnt = (exact.floor() as u8).max(1);
        counts.insert(c, floor_cnt);
        allocated = allocated.saturating_add(floor_cnt);
        remainders.push((c, exact - exact.floor()));
    }

    // If rounding minimums exceeded basic_slots (rare), trim smallest-pip colours.
    while allocated > basic_slots {
        if let Some((&min_c, _)) = counts
            .iter()
            .filter(|(_, &v)| v > 1)
            .min_by(|(ca, _), (cb, _)| {
                weighted_pips[ca]
                    .partial_cmp(&weighted_pips[cb])
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
        {
            *counts.get_mut(&min_c).unwrap() -= 1;
            allocated -= 1;
        } else {
            break;
        }
    }

    // Distribute remaining slots to largest fractional remainders.
    remainders.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let mut idx = 0usize;
    while allocated < basic_slots && !remainders.is_empty() {
        let c = remainders[idx % remainders.len()].0;
        *counts.get_mut(&c).unwrap() += 1;
        allocated += 1;
        idx += 1;
    }

    active
        .into_iter()
        .filter_map(|c| {
            let cnt = counts.get(&c).copied().unwrap_or(0);
            if cnt == 0 {
                return None;
            }
            Some(BasicLandRecommendation {
                name: basic_land_name(c).to_string(),
                color: c.to_string(),
                count: cnt,
                pip_count: raw_pips.get(&c).copied().unwrap_or(0),
            })
        })
        .collect()
}

pub fn format_mtga_export(
    cards: &[BuiltDeckCard],
    basic_lands: &[BasicLandRecommendation],
) -> String {
    let mut main_counts: HashMap<String, usize> = HashMap::new();
    let mut side_counts: HashMap<String, usize> = HashMap::new();
    for entry in cards {
        if !entry.card.known {
            continue;
        }
        if entry.in_maindeck {
            *main_counts.entry(entry.card.name.clone()).or_insert(0) += 1;
        } else {
            *side_counts.entry(entry.card.name.clone()).or_insert(0) += 1;
        }
    }

    let mut main_lines: Vec<String> = main_counts
        .into_iter()
        .map(|(name, qty)| format!("{qty} {name}"))
        .collect();
    main_lines.sort();
    for bl in basic_lands {
        if bl.count > 0 {
            main_lines.push(format!("{} {}", bl.count, bl.name));
        }
    }

    let mut side_lines: Vec<String> = side_counts
        .into_iter()
        .map(|(name, qty)| format!("{qty} {name}"))
        .collect();
    side_lines.sort();

    let mut out = String::from("Deck\n");
    for line in main_lines {
        out.push_str(&line);
        out.push('\n');
    }
    if !side_lines.is_empty() {
        out.push_str("\nSideboard\n");
        for line in side_lines {
            out.push_str(&line);
            out.push('\n');
        }
    }
    out
}

fn card_base_power(card: &DraftCardInfo, rating: Option<&StoredCardRating>) -> f64 {
    if let Some(r) = rating {
        return r.rank_score + 2.5;
    }
    match card.rarity {
        5 => 3.4,
        4 => 3.0,
        3 => 2.5,
        _ => 2.0,
    }
}

/// Pure 40-card Limited auto-builder (unit-testable without SQLite).
pub fn auto_build_pure(
    pool: &[DraftCardInfo],
    set_code: &str,
    format: &str,
    requested_pair: Option<&str>,
    allow_splash: bool,
    requested_lands: Option<u8>,
    all_ratings: &HashMap<u32, StoredCardRating>,
    deck_target: Option<DeckCompositionTargetView>,
) -> DraftDeckBuildView {
    // 1. Score all 10 guild pairs by sum of their best 23 on-colour non-land cards.
    let mut pair_scores: Vec<(String, f64, usize)> = GUILD_PAIRS
        .iter()
        .map(|&pair| {
            let mut powers: Vec<f64> = pool
                .iter()
                .filter(|c| {
                    c.known
                        && !c.card_type.as_deref().unwrap_or("").to_ascii_lowercase().contains("land")
                        && is_card_on_color_pair(c, pair)
                })
                .map(|c| card_base_power(c, all_ratings.get(&c.grp_id)))
                .collect();
            powers.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
            let count = powers.len();
            let top23_sum: f64 = powers.into_iter().take(23).sum();
            (pair.to_string(), top23_sum, count)
        })
        .collect();
    pair_scores.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let candidate_pairs: Vec<String> = pair_scores
        .iter()
        .filter(|(_, _, cnt)| *cnt >= 4)
        .take(5)
        .map(|(p, _, _)| p.clone())
        .collect();

    let chosen_pair = requested_pair
        .map(|p| p.trim().to_ascii_uppercase())
        .filter(|p| GUILD_PAIRS.contains(&p.as_str()))
        .unwrap_or_else(|| {
            pair_scores
                .first()
                .map(|(p, _, _)| p.clone())
                .unwrap_or_else(|| "WU".to_string())
        });

    // 2. Preliminary land target from the on-colour core curve (16/17/18).
    let on_color_pool: Vec<DraftCardInfo> = pool
        .iter()
        .filter(|c| c.known && is_card_on_color_pair(c, &chosen_pair))
        .cloned()
        .collect();
    let prelim_style = estimate_deck_style(&on_color_pool, all_ratings, Some(set_code), Some(&chosen_pair));
    let total_lands: u8 = requested_lands
        .map(|l| l.clamp(14, 20))
        .unwrap_or_else(|| {
            prelim_style
                .as_ref()
                .map(|s| s.suggested_lands)
                .or_else(|| deck_target.as_ref().map(|t| t.target_lands.clamp(15, 19) as u8))
                .unwrap_or(17)
        });
    let target_nonlands = (40usize).saturating_sub(total_lands as usize);

    // 3. Separate non-basic drafted lands vs non-land spells.
    let mut selected_indices: Vec<usize> = Vec::new();
    let mut role_notes: HashMap<usize, String> = HashMap::new();
    let mut maindeck_nonbasic_lands = 0usize;

    for (idx, card) in pool.iter().enumerate() {
        if !card.known {
            role_notes.insert(idx, "Unknown card".to_string());
            continue;
        }
        let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        if t.contains("land") {
            if t.contains("basic") {
                role_notes.insert(idx, "Basic land (auto-allocated)".to_string());
            } else if is_card_on_color_pair(card, &chosen_pair) && maindeck_nonbasic_lands < 4 {
                selected_indices.push(idx);
                maindeck_nonbasic_lands += 1;
                role_notes.insert(idx, "On-colour non-basic land".to_string());
            } else {
                role_notes.insert(idx, "Off-colour land".to_string());
            }
        }
    }

    // 4. Greedy curve- and creature-target-aware selection for `target_nonlands` (typically 23).
    let (tgt_creatures, tgt_curve): (usize, [f64; 6]) = match deck_target.as_ref() {
        Some(t) => {
            let mut arr = [2.0, 6.0, 5.5, 4.0, 3.0, 2.0];
            for (i, v) in t.curve.iter().take(6).enumerate() {
                arr[i] = (*v).max(0.5);
            }
            (((t.target_creatures_min + t.target_creatures_max) / 2).max(12) as usize, arr)
        }
        None => (15, [2.0, 6.5, 5.5, 3.5, 2.5, 1.5]),
    };

    let mut remaining_nonlands: Vec<(usize, bool, bool)> = Vec::new();
    for (idx, card) in pool.iter().enumerate() {
        if !card.known {
            continue;
        }
        let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        if t.contains("land") {
            continue;
        }
        let on_col = is_card_on_color_pair(card, &chosen_pair);
        let splash_bomb = !on_col
            && allow_splash
            && is_card_splashable(card, &chosen_pair)
            && all_ratings
                .get(&card.grp_id)
                .is_some_and(|r| r.rank_score >= 0.9 || r.letter_grade.as_deref().is_some_and(|g| g.starts_with('A')));
        remaining_nonlands.push((idx, on_col, splash_bomb));
    }

    let mut picked_nonland_count = 0usize;
    let mut picked_creatures = 0usize;
    let mut picked_curve = [0usize; 6];
    let mut picked_by_grp: HashMap<u32, usize> = HashMap::new();
    let mut card_scores: HashMap<usize, f64> = HashMap::new();

    while picked_nonland_count < target_nonlands {
        let mut best_pos: Option<usize> = None;
        let mut best_score = f64::NEG_INFINITY;
        let mut best_note = String::new();

        for (pos, &(idx, on_col, splash_bomb)) in remaining_nonlands.iter().enumerate() {
            if !on_col && !splash_bomb {
                continue;
            }
            let card = &pool[idx];
            let rating = all_ratings.get(&card.grp_id);
            let mut score = card_base_power(card, rating);

            let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
            let is_creature = t.contains("creature");
            let b = if card.cmc <= 1 {
                0
            } else if card.cmc >= 6 {
                5
            } else {
                (card.cmc - 1) as usize
            };

            // Curve balance bonus/penalty
            if (picked_curve[b] as f64) < tgt_curve[b] {
                score += if b == 1 || b == 2 { 0.35 } else { 0.18 };
            } else if (picked_curve[b] as f64) >= tgt_curve[b] + 2.0 {
                score -= 0.25;
            }

            // Creature vs spell balance (protect creature floor in Limited!)
            let slots_left = target_nonlands.saturating_sub(picked_nonland_count);
            let creatures_needed = tgt_creatures.saturating_sub(picked_creatures);
            if is_creature && creatures_needed > 0 {
                score += if slots_left <= creatures_needed + 2 { 0.85 } else { 0.30 };
            } else if !is_creature && picked_nonland_count >= 12 && picked_creatures < tgt_creatures.saturating_sub(2) {
                score -= 0.35;
            }

            // Diminishing returns on 3rd+ copy of the same non-creature spell
            let dup_cnt = picked_by_grp.get(&card.grp_id).copied().unwrap_or(0);
            if !is_creature && dup_cnt >= 2 {
                score -= 0.45 * (dup_cnt - 1) as f64;
            }

            let note = if splash_bomb {
                score -= 0.35; // slight mana-consistency tax for splashing
                "Splash bomb".to_string()
            } else if is_creature {
                "Core creature".to_string()
            } else {
                "Core spell".to_string()
            };

            if score > best_score {
                best_score = score;
                best_pos = Some(pos);
                best_note = note;
            }
        }

        let Some(pos) = best_pos else {
            break;
        };
        let (idx, _, _) = remaining_nonlands.remove(pos);
        let card = &pool[idx];
        selected_indices.push(idx);
        card_scores.insert(idx, best_score);
        role_notes.insert(idx, best_note);

        let t = card.card_type.as_deref().unwrap_or("").to_ascii_lowercase();
        if t.contains("creature") {
            picked_creatures += 1;
        }
        let b = if card.cmc <= 1 {
            0
        } else if card.cmc >= 6 {
            5
        } else {
            (card.cmc - 1) as usize
        };
        picked_curve[b] += 1;
        *picked_by_grp.entry(card.grp_id).or_insert(0) += 1;
        picked_nonland_count += 1;
    }

    // Label remaining uncuttable/cut sideboard cards clearly.
    for &(idx, on_col, _) in &remaining_nonlands {
        let card = &pool[idx];
        let score = card_base_power(card, all_ratings.get(&card.grp_id));
        card_scores.insert(idx, score);
        let dup_cnt = picked_by_grp.get(&card.grp_id).copied().unwrap_or(0);
        let note = if !on_col {
            "Off-colour".to_string()
        } else if dup_cnt >= 2 {
            "Cut (extra copy)".to_string()
        } else {
            "Cut (lower rating / curve)".to_string()
        };
        role_notes.insert(idx, note);
    }

    let selected_set: std::collections::HashSet<usize> = selected_indices.into_iter().collect();
    let built_cards: Vec<BuiltDeckCard> = pool
        .iter()
        .enumerate()
        .map(|(idx, card)| {
            let rating = all_ratings.get(&card.grp_id);
            BuiltDeckCard {
                instance_id: idx,
                card: card.clone(),
                letter_grade: rating.and_then(|r| r.letter_grade.clone()),
                gih_wr: rating.and_then(|r| r.gih_wr),
                deck_score: card_scores.get(&idx).copied().unwrap_or(0.0),
                in_maindeck: selected_set.contains(&idx),
                role_note: role_notes
                    .get(&idx)
                    .cloned()
                    .unwrap_or_else(|| "Sideboard".to_string()),
            }
        })
        .collect();

    let maindeck_nonland_refs: Vec<&DraftCardInfo> = built_cards
        .iter()
        .filter(|c| {
            c.in_maindeck
                && !c
                    .card
                    .card_type
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains("land")
        })
        .map(|c| &c.card)
        .collect();

    let basic_slots = total_lands.saturating_sub(maindeck_nonbasic_lands as u8);
    let basic_lands = compute_basic_lands(&maindeck_nonland_refs, &chosen_pair, basic_slots);
    let actual_basics: usize = basic_lands.iter().map(|b| b.count as usize).sum();

    let maindeck_owned: Vec<DraftCardInfo> = maindeck_nonland_refs.into_iter().cloned().collect();
    let deck_style = estimate_deck_style(&maindeck_owned, all_ratings, Some(set_code), Some(&chosen_pair));
    let mtga_export = format_mtga_export(&built_cards, &basic_lands);

    DraftDeckBuildView {
        set_code: set_code.to_ascii_uppercase(),
        format: format.to_string(),
        color_pair: chosen_pair,
        candidate_pairs,
        allow_splash,
        total_pool_cards: pool.len(),
        maindeck_nonlands: picked_nonland_count,
        maindeck_nonbasic_lands,
        total_lands: (maindeck_nonbasic_lands + actual_basics) as u8,
        total_deck_size: picked_nonland_count + maindeck_nonbasic_lands + actual_basics,
        basic_lands,
        cards: built_cards,
        deck_style,
        deck_target,
        mtga_export,
    }
}

/// Load cached 17Lands ratings & deck targets from SQLite and run `auto_build_pure`.
pub async fn build_draft_deck_from_db(
    db: &DatabaseManager,
    pool: &[DraftCardInfo],
    set_code: &str,
    format: &str,
    requested_pair: Option<&str>,
    allow_splash: bool,
    requested_lands: Option<u8>,
) -> DraftDeckBuildView {
    let exp = set_code.trim().to_ascii_uppercase();
    let eval = ratings::evaluate_pack_from_db(
        db,
        &exp,
        format,
        requested_pair.unwrap_or("ALL"),
        3,
        pool,
        pool,
    )
    .await;

    let mut ratings_map: HashMap<u32, StoredCardRating> = HashMap::new();
    for sc in &eval.cards {
        ratings_map.insert(
            sc.grp_id,
            StoredCardRating {
                grp_id: sc.grp_id,
                card_name: pool
                    .iter()
                    .find(|c| c.grp_id == sc.grp_id)
                    .map(|c| c.name.clone())
                    .unwrap_or_default(),
                gih_wr: sc.gih_wr,
                gih_games: sc.gih_games,
                oh_wr: sc.gih_wr,
                alsa: sc.alsa,
                ata: sc.ata,
                iwd: sc.iwd,
                letter_grade: sc.letter_grade.clone(),
                rank_score: sc.overall_score,
                rank_method: sc.rank_method.clone(),
            },
        );
    }

    auto_build_pure(
        pool,
        &exp,
        format,
        requested_pair,
        allow_splash,
        requested_lands,
        &ratings_map,
        eval.deck_target,
    )
}

pub async fn save_built_deck_json(
    db: &DatabaseManager,
    draft_id: &str,
    built_deck_json: &str,
) -> Result<(), String> {
    sqlx::query("UPDATE draft_sessions SET built_deck_json = ? WHERE draft_id = ?")
        .bind(built_deck_json)
        .bind(draft_id)
        .execute(db.pool())
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn load_saved_pool_for_draft(
    db: &DatabaseManager,
    draft_id: &str,
) -> Result<(String, String, Vec<DraftCardInfo>), String> {
    let row = sqlx::query(
        "SELECT set_code, format, picked_pool_json FROM draft_sessions WHERE draft_id = ?",
    )
    .bind(draft_id)
    .fetch_optional(db.pool())
    .await
    .map_err(|e| e.to_string())?
    .ok_or_else(|| format!("Draft session '{draft_id}' not found"))?;

    let set_code: String = row.get("set_code");
    let format: String = row.get("format");
    let pool_json: String = row.get("picked_pool_json");
    let pool_ids: Vec<u32> = serde_json::from_str(&pool_json).unwrap_or_default();
    let map = super::load_cards_metadata(db, &pool_ids).await;
    let pool: Vec<DraftCardInfo> = pool_ids
        .iter()
        .map(|id| {
            map.get(id).cloned().unwrap_or_else(|| DraftCardInfo {
                grp_id: *id,
                name: format!("Unknown Card (#{id})"),
                mana_cost: None,
                cmc: 0,
                card_type: None,
                subtypes: None,
                rules_text: None,
                colors: String::new(),
                set_code: None,
                rarity: 0,
                owned_count: 0,
                known: false,
            })
        })
        .collect();
    Ok((set_code, format, pool))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_pool_card(
        id: u32,
        name: &str,
        mana_cost: &str,
        cmc: i32,
        card_type: &str,
        colors: &str,
        rarity: i32,
    ) -> DraftCardInfo {
        DraftCardInfo {
            grp_id: id,
            name: name.to_string(),
            mana_cost: Some(mana_cost.to_string()),
            cmc,
            card_type: Some(card_type.to_string()),
            subtypes: None,
            rules_text: None,
            colors: colors.to_string(),
            set_code: Some("TRK".into()),
            rarity,
            owned_count: 0,
            known: true,
        }
    }

    #[test]
    fn auto_builds_40_card_rg_deck_cuts_off_color_and_computes_pip_lands() {
        let mut pool = Vec::new();
        // 15 Green creatures (cmc 2-4)
        for i in 0..15 {
            pool.push(mk_pool_card(
                100 + i,
                &format!("Green Creature {i}"),
                "o1oG",
                2 + (i as i32 % 3),
                "Creature",
                "5",
                2,
            ));
        }
        // 12 Red creatures & spells (including 1 hybrid RG card!)
        for i in 0..7 {
            pool.push(mk_pool_card(
                200 + i,
                &format!("Red Creature {i}"),
                "o1oR",
                2 + (i as i32 % 2),
                "Creature",
                "4",
                2,
            ));
        }
        pool.push(mk_pool_card(299, "The Duras Sisters", "o(R/G)o(R/G)", 2, "Creature", "4,5", 4));
        // 5 duplicate copies of a non-creature spell
        for _ in 0..5 {
            pool.push(mk_pool_card(300, "First Contact", "o1oG", 2, "Sorcery", "5", 2));
        }
        // 6 stray Blue/Black off-colour picks
        for i in 0..6 {
            pool.push(mk_pool_card(
                400 + i,
                &format!("Off Color {i}"),
                "o2oU",
                3,
                "Creature",
                "2",
                2,
            ));
        }

        let built = auto_build_pure(&pool, "TRK", "Quick Draft", None, false, None, &HashMap::new(), None);
        assert_eq!(built.color_pair, "RG");
        assert_eq!(built.total_deck_size, 40);
        assert_eq!(built.maindeck_nonlands + built.total_lands as usize, 40);
        // Every Blue off-colour card must be cut to Sideboard!
        for c in &built.cards {
            if c.card.grp_id >= 400 {
                assert!(!c.in_maindeck, "off-colour card should be cut: {}", c.card.name);
            }
        }
        // Hybrid card The Duras Sisters should be recognized as on-colour RG and included!
        let duras = built.cards.iter().find(|c| c.card.grp_id == 299).unwrap();
        assert!(duras.in_maindeck, "hybrid rare should be in RG maindeck");
        // Basic lands should be Mountain + Forest summing to built.total_lands
        let land_names: Vec<&str> = built.basic_lands.iter().map(|b| b.name.as_str()).collect();
        assert!(land_names.contains(&"Mountain") && land_names.contains(&"Forest"));
        assert!(built.mtga_export.starts_with("Deck\n"));
        assert!(built.mtga_export.contains("Sideboard\n"));
    }
}
