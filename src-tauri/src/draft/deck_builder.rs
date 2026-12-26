//! End-of-Draft 40-Card Automatic Deck Builder.
//!
//! Takes a completed (or in-progress) draft pool, evaluates feasible 2-colour
//! and 2-colour+splash builds using cached 17Lands CC BY 4.0 ratings, ranks up
//! to 3 suggested decks with auto-names and estimated deck win rates, selects
//! the optimal 23 playables (or 24/22 based on curve pace) balancing GIH WR +
//! curve + creature/spell targets, computes hybrid-aware pip-weighted basic
//! land splits, and formats a ready-to-import MTG Arena decklist.

use super::ratings::{
    self, card_color_set, estimate_deck_style, is_card_on_color_pair, is_card_splashable,
    DeckCompositionTargetView, DeckStyleEstimate, StoredCardRating,
};
use super::DraftCardInfo;
use crate::db::DatabaseManager;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};

const GUILD_PAIRS: [&str; 10] = ["WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU"];
const MIN_FEASIBLE_PLAYABLES: usize = 18;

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
pub struct SuggestedBuildCardPreview {
    pub grp_id: u32,
    pub name: String,
    pub set_code: Option<String>,
    pub mana_cost: Option<String>,
    pub letter_grade: Option<String>,
    pub gih_wr: Option<f64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SuggestedDeckOption {
    /// Stable option key, e.g. "RG" or "RG+U"
    pub id: String,
    /// Auto-generated name based on colours, style, and land count (e.g. "RG Aggro (16L)")
    pub name: String,
    /// Core two-colour pair (e.g. "RG")
    pub color_pair: String,
    /// Any splashed colour(s) outside `color_pair` (e.g. ["U"])
    pub splash_colors: Vec<String>,
    pub allow_splash: bool,
    /// Detected macro style ("Aggro", "Midrange", "Tempo", etc.)
    pub style: String,
    pub primary_theme: Option<String>,
    pub maindeck_nonlands: usize,
    pub total_lands: u8,
    pub creature_count: usize,
    /// Estimated deck win rate (0.0..=1.0, e.g. 0.594 = 59.4%), explicitly an estimate.
    pub estimated_win_rate: f64,
    /// Difference vs the #1 recommended build (0.0 for #1, negative for lower-ranked builds).
    pub wr_delta_vs_best: f64,
    /// Concise summary (e.g. "Clean 2-colour · 15 Cr" or "Splashes The Traveler (A)")
    pub summary: String,
    /// Top 3 headline cards in this suggested build (for overlay/card previews).
    pub top_cards: Vec<SuggestedBuildCardPreview>,
    pub is_recommended: bool,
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
    pub estimated_win_rate: f64,
    pub suggested_builds: Vec<SuggestedDeckOption>,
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

/// Extract non-hybrid (mandatory) coloured mana pips from a card's mana cost.
fn non_hybrid_required_colors(card: &DraftCardInfo) -> HashSet<char> {
    let mut req = HashSet::new();
    let mut saw_any_symbol = false;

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
                saw_any_symbol = true;
                if !inner.contains('/') {
                    for c in inner.chars() {
                        if matches!(c, 'W' | 'U' | 'B' | 'R' | 'G') {
                            req.insert(c);
                        }
                    }
                }
                i = if end < chars.len() { end + 1 } else { end };
            } else if chars[i] == 'O' && i + 1 < chars.len() {
                let next = chars[i + 1];
                if matches!(next, 'W' | 'U' | 'B' | 'R' | 'G') {
                    req.insert(next);
                    saw_any_symbol = true;
                    i += 2;
                } else {
                    i += 1;
                }
            } else {
                i += 1;
            }
        }
    }

    if !saw_any_symbol {
        for c in card_color_set(card) {
            req.insert(c);
        }
    }
    req
}

/// Count coloured mana pips per W/U/B/R/G in a card's mana cost, resolving
/// hybrid pips `(A/B)` cleanly into the deck's active required colours so a
/// pure hybrid card like `{B/R}{B/R}` in an `RG` deck counts as pure Red pips
/// and never injects unneeded Swamps.
pub fn count_colored_pips_for_deck(
    card: &DraftCardInfo,
    active_colors: &HashSet<char>,
) -> HashMap<char, f64> {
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
                    if cols.len() >= 2 && !active_colors.is_empty() {
                        let matched: Vec<char> = cols
                            .iter()
                            .copied()
                            .filter(|c| active_colors.contains(c))
                            .collect();
                        if matched.len() == 1 {
                            // Purely satisfiable by the single in-deck colour!
                            *pips.entry(matched[0]).or_insert(0.0) += early_weight;
                        } else if matched.len() >= 2 {
                            let w = 1.0 / (matched.len() as f64);
                            for c in matched {
                                *pips.entry(c).or_insert(0.0) += w * early_weight;
                            }
                        } else {
                            let w = 1.0 / (cols.len() as f64);
                            for c in cols {
                                *pips.entry(c).or_insert(0.0) += w * early_weight;
                            }
                        }
                    } else {
                        let w = if cols.len() >= 2 { 0.5 } else { 1.0 };
                        for c in cols {
                            *pips.entry(c).or_insert(0.0) += w * early_weight;
                        }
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
            if active_colors.is_empty() || active_colors.contains(&c) {
                *pips.entry(c).or_insert(0.0) += early_weight;
            }
        }
    }
    pips
}

/// Backwards-compatible pip counter without deck-colour context.
#[allow(dead_code)]
pub fn count_colored_pips(card: &DraftCardInfo) -> HashMap<char, f64> {
    count_colored_pips_for_deck(card, &HashSet::new())
}

/// Compute proportional basic land counts from the maindeck non-land cards'
/// coloured pip counts, resolving hybrid symbols strictly into the deck's
/// active colours so unneeded basic types are never injected.
pub fn compute_basic_lands(
    maindeck_nonlands: &[&DraftCardInfo],
    color_pair: &str,
    basic_slots: u8,
) -> Vec<BasicLandRecommendation> {
    if basic_slots == 0 {
        return Vec::new();
    }

    // Pass 1: Determine colours actually required by the deck (core pair + any non-hybrid pips).
    let mut required_colors: HashSet<char> = color_pair
        .chars()
        .filter(|c| matches!(c, 'W' | 'U' | 'B' | 'R' | 'G'))
        .collect();
    for card in maindeck_nonlands {
        for c in non_hybrid_required_colors(card) {
            required_colors.insert(c);
        }
    }

    // Pass 2: Sum weighted & raw pips with hybrid symbols resolved to `required_colors`.
    let mut weighted_pips: HashMap<char, f64> = HashMap::new();
    let mut raw_pips: HashMap<char, usize> = HashMap::new();

    for card in maindeck_nonlands {
        for (c, w) in count_colored_pips_for_deck(card, &required_colors) {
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

struct SingleBuildOutput {
    color_pair: String,
    allow_splash: bool,
    splash_colors: Vec<String>,
    splashed_names: Vec<String>,
    maindeck_nonlands: usize,
    maindeck_nonbasic_lands: usize,
    creature_count: usize,
    total_lands: u8,
    total_deck_size: usize,
    estimated_win_rate: f64,
    basic_lands: Vec<BasicLandRecommendation>,
    cards: Vec<BuiltDeckCard>,
    deck_style: Option<DeckStyleEstimate>,
    mtga_export: String,
}

fn estimate_deck_win_rate(
    maindeck_nonlands: &[&BuiltDeckCard],
    target_nonlands: usize,
    creature_count: usize,
    color_pair: &str,
    splash_color_count: usize,
    maindeck_nonbasic_lands: usize,
    style_name: Option<&str>,
    archetype_wrs: &HashMap<String, f64>,
) -> f64 {
    if maindeck_nonlands.is_empty() {
        return 0.50;
    }

    let mut wr_sum = 0.0;
    for entry in maindeck_nonlands {
        let card_wr = entry.gih_wr.unwrap_or_else(|| {
            // Convert rank_score-based power into an approximate 17Lands GIH WR scale (mean ~53%, σ ~3.2%).
            (0.53 + (entry.deck_score - 2.5) * 0.030).clamp(0.45, 0.62)
        });
        wr_sum += card_wr;
    }
    let avg_card_wr = wr_sum / (maindeck_nonlands.len() as f64);

    let mut est = if let Some(&arch_wr) = archetype_wrs.get(color_pair) {
        0.78 * avg_card_wr + 0.22 * arch_wr
    } else {
        avg_card_wr
    };

    // Penalty for not having enough playables to fill out a 40-card deck cleanly.
    if maindeck_nonlands.len() < target_nonlands {
        let missing = (target_nonlands - maindeck_nonlands.len()) as f64;
        est -= missing * 0.012;
    }

    // Honest mana-consistency tax when splashing off-colour bombs.
    if splash_color_count > 0 {
        let per_color_tax = if maindeck_nonbasic_lands > 0 {
            0.004
        } else {
            0.009
        };
        est -= (splash_color_count as f64) * per_color_tax;
    }

    // Creature floor consistency check (except Spellslinger / Control decks).
    let spell_heavy_ok = matches!(style_name, Some("Control") | Some("Combo"));
    if !spell_heavy_ok && maindeck_nonlands.len() >= 18 && creature_count < 11 {
        est -= ((11 - creature_count) as f64) * 0.004;
    }

    est.clamp(0.38, 0.68)
}

fn build_single_deck(
    pool: &[DraftCardInfo],
    set_code: &str,
    chosen_pair: &str,
    allow_splash: bool,
    requested_lands: Option<u8>,
    all_ratings: &HashMap<u32, StoredCardRating>,
    deck_target: Option<&DeckCompositionTargetView>,
    archetype_wrs: &HashMap<String, f64>,
) -> SingleBuildOutput {
    // 1. Preliminary land target from the on-colour core curve (16/17/18).
    let on_color_pool: Vec<DraftCardInfo> = pool
        .iter()
        .filter(|c| c.known && is_card_on_color_pair(c, chosen_pair))
        .cloned()
        .collect();
    let prelim_style = estimate_deck_style(&on_color_pool, all_ratings, Some(set_code), Some(chosen_pair));
    let is_prelim_aggro = prelim_style
        .as_ref()
        .is_some_and(|s| s.style == "Aggro");
    let mut total_lands: u8 = requested_lands
        .map(|l| l.clamp(14, 20))
        .unwrap_or_else(|| {
            prelim_style
                .as_ref()
                .map(|s| s.suggested_lands)
                .or_else(|| deck_target.map(|t| t.target_lands.clamp(15, 19) as u8))
                .unwrap_or(17)
        });
    // Splashing a 3rd colour generally wants at least 17 lands for smooth mana.
    if allow_splash && requested_lands.is_none() && total_lands < 17 {
        total_lands = 17;
    }
    let target_nonlands = (40usize).saturating_sub(total_lands as usize);

    // 2. Separate non-basic drafted lands vs non-land spells.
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
            } else if is_card_on_color_pair(card, chosen_pair) && maindeck_nonbasic_lands < 4 {
                selected_indices.push(idx);
                maindeck_nonbasic_lands += 1;
                role_notes.insert(idx, "On-colour non-basic land".to_string());
            } else {
                role_notes.insert(idx, "Off-colour land".to_string());
            }
        }
    }

    // 3. Greedy curve- and creature-target-aware selection for `target_nonlands` (typically 23 or 24).
    let (tgt_creatures, tgt_curve): (usize, [f64; 6]) = match deck_target {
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
        let on_col = is_card_on_color_pair(card, chosen_pair);
        let splash_bomb = !on_col
            && allow_splash
            && is_card_splashable(card, chosen_pair)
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
    let mut splashed_names: Vec<String> = Vec::new();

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
                score -= 0.22;
            }

            // In lean 16-land Aggro decks, slightly trim clunky 5+ MV non-bombs so low-curve power shines.
            let rank_score = rating.map(|r| r.rank_score).unwrap_or(0.0);
            if (is_prelim_aggro || total_lands <= 16) && card.cmc >= 5 && rank_score < 0.95 {
                score -= 0.22;
            }

            // Creature vs spell balance (protect creature floor in Limited!)
            let slots_left = target_nonlands.saturating_sub(picked_nonland_count);
            let creatures_needed = tgt_creatures.saturating_sub(picked_creatures);
            if is_creature && creatures_needed > 0 {
                score += if slots_left <= creatures_needed + 2 { 0.85 } else { 0.28 };
            } else if !is_creature
                && picked_nonland_count >= 12
                && picked_creatures < tgt_creatures.saturating_sub(2)
            {
                score -= 0.32;
            }

            // Quality-scaled diminishing returns on duplicate non-creature spells:
            // never over-penalize A-/A/B+ premium spells below B- filler.
            let dup_cnt = picked_by_grp.get(&card.grp_id).copied().unwrap_or(0);
            if !is_creature {
                if rank_score >= 0.90 {
                    // A-tier spells: only very mild taper at 4th+ copy
                    if dup_cnt >= 3 {
                        score -= 0.10 * (dup_cnt - 2) as f64;
                    }
                } else if rank_score >= 0.55 {
                    // B+ spells: light taper starting at 3rd copy
                    if dup_cnt >= 2 {
                        score -= 0.18 * (dup_cnt - 1) as f64;
                    }
                } else if dup_cnt >= 2 {
                    score -= 0.35 * (dup_cnt - 1) as f64;
                }
            }

            let note = if splash_bomb {
                score -= 0.28; // slight mana-consistency tax for splashing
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
        let (idx, _, is_splash) = remaining_nonlands.remove(pos);
        let card = &pool[idx];
        selected_indices.push(idx);
        card_scores.insert(idx, best_score);
        role_notes.insert(idx, best_note);
        if is_splash && !splashed_names.contains(&card.name) {
            splashed_names.push(card.name.clone());
        }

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

    // Label remaining sideboard cards clearly.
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

    let selected_set: HashSet<usize> = selected_indices.into_iter().collect();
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

    let maindeck_nonland_entries: Vec<&BuiltDeckCard> = built_cards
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
        .collect();
    let maindeck_nonland_refs: Vec<&DraftCardInfo> =
        maindeck_nonland_entries.iter().map(|c| &c.card).collect();

    // Detect any colours genuinely splashed outside `chosen_pair` (using non-hybrid requirements).
    let pair_chars: HashSet<char> = chosen_pair.chars().collect();
    let mut splash_set: HashSet<char> = HashSet::new();
    for card in &maindeck_nonland_refs {
        for c in non_hybrid_required_colors(card) {
            if !pair_chars.contains(&c) {
                splash_set.insert(c);
            }
        }
    }
    let splash_colors: Vec<String> = ['W', 'U', 'B', 'R', 'G']
        .iter()
        .filter(|c| splash_set.contains(c))
        .map(|c| c.to_string())
        .collect();

    let basic_slots = total_lands.saturating_sub(maindeck_nonbasic_lands as u8);
    let basic_lands = compute_basic_lands(&maindeck_nonland_refs, chosen_pair, basic_slots);
    let actual_basics: usize = basic_lands.iter().map(|b| b.count as usize).sum();

    let maindeck_owned: Vec<DraftCardInfo> = maindeck_nonland_refs.into_iter().cloned().collect();
    let deck_style = estimate_deck_style(&maindeck_owned, all_ratings, Some(set_code), Some(chosen_pair));
    let estimated_win_rate = estimate_deck_win_rate(
        &maindeck_nonland_entries,
        target_nonlands,
        picked_creatures,
        chosen_pair,
        splash_colors.len(),
        maindeck_nonbasic_lands,
        deck_style.as_ref().map(|s| s.style.as_str()),
        archetype_wrs,
    );
    let mtga_export = format_mtga_export(&built_cards, &basic_lands);

    SingleBuildOutput {
        color_pair: chosen_pair.to_string(),
        allow_splash,
        splash_colors,
        splashed_names,
        maindeck_nonlands: picked_nonland_count,
        maindeck_nonbasic_lands,
        creature_count: picked_creatures,
        total_lands: (maindeck_nonbasic_lands + actual_basics) as u8,
        total_deck_size: picked_nonland_count + maindeck_nonbasic_lands + actual_basics,
        estimated_win_rate,
        basic_lands,
        cards: built_cards,
        deck_style,
        mtga_export,
    }
}

fn guild_or_tri_name(color_pair: &str, splash_colors: &[String]) -> String {
    let mut cols: HashSet<char> = color_pair.chars().collect();
    for s in splash_colors {
        for ch in s.chars() {
            cols.insert(ch);
        }
    }
    let has = |c: char| cols.contains(&c);
    if cols.len() == 3 {
        if has('W') && has('U') && has('G') {
            return "Bant".to_string();
        }
        if has('W') && has('U') && has('B') {
            return "Esper".to_string();
        }
        if has('U') && has('B') && has('R') {
            return "Grixis".to_string();
        }
        if has('B') && has('R') && has('G') {
            return "Jund".to_string();
        }
        if has('R') && has('G') && has('W') {
            return "Naya".to_string();
        }
        if has('W') && has('B') && has('G') {
            return "Abzan".to_string();
        }
        if has('U') && has('R') && has('W') {
            return "Jeskai".to_string();
        }
        if has('B') && has('G') && has('U') {
            return "Sultai".to_string();
        }
        if has('R') && has('W') && has('B') {
            return "Mardu".to_string();
        }
        if has('G') && has('U') && has('R') {
            return "Temur".to_string();
        }
    }
    match color_pair {
        "WU" | "UW" => "Azorius".to_string(),
        "UB" | "BU" => "Dimir".to_string(),
        "BR" | "RB" => "Rakdos".to_string(),
        "RG" | "GR" => "Gruul".to_string(),
        "GW" | "WG" => "Selesnya".to_string(),
        "WB" | "BW" => "Orzhov".to_string(),
        "UR" | "RU" => "Izzet".to_string(),
        "BG" | "GB" => "Golgari".to_string(),
        "RW" | "WR" => "Boros".to_string(),
        "GU" | "UG" => "Simic".to_string(),
        other => other.to_string(),
    }
}

fn short_theme_label(theme: &str) -> &str {
    match theme {
        "Landfall / Lands" => "Landfall",
        "Tokens (Go-Wide)" => "Tokens",
        "Reanimator / Graveyard" => "Graveyard",
        "Auras / Voltron" => "Auras",
        "Multicolor / Splash" => "Multicolor",
        other => other,
    }
}

fn to_suggested_option(out: &SingleBuildOutput) -> SuggestedDeckOption {
    let style = out
        .deck_style
        .as_ref()
        .map(|s| s.style.clone())
        .unwrap_or_else(|| "Limited".to_string());
    let primary_theme = out
        .deck_style
        .as_ref()
        .and_then(|s| s.themes.first())
        .map(|t| t.name.clone());

    let color_title = guild_or_tri_name(&out.color_pair, &out.splash_colors);
    let id = if out.splash_colors.is_empty() {
        out.color_pair.clone()
    } else {
        format!("{}+{}", out.color_pair, out.splash_colors.join(""))
    };
    let name = match primary_theme.as_deref().map(short_theme_label) {
        Some(theme) if !theme.eq_ignore_ascii_case(&style) && theme != "Multicolor" => {
            format!("{color_title} {style} ({theme})")
        }
        _ => format!("{color_title} {style}"),
    };

    let summary = if !out.splashed_names.is_empty() {
        let first = &out.splashed_names[0];
        if out.splashed_names.len() > 1 {
            format!(
                "Splashes {first} +{} · {} Cr",
                out.splashed_names.len() - 1,
                out.creature_count
            )
        } else {
            format!("Splashes {first} · {} Cr", out.creature_count)
        }
    } else if let Some(ref theme) = primary_theme {
        format!("2-colour · {} Cr · {theme}", out.creature_count)
    } else {
        format!("Clean 2-colour · {} Cr", out.creature_count)
    };

    // Pick top 3 distinct headline maindeck non-land cards (ordered by GIH WR, then deck_score).
    let mut ranked_main: Vec<&BuiltDeckCard> = out
        .cards
        .iter()
        .filter(|c| {
            c.in_maindeck
                && c.card.known
                && !c
                    .card
                    .card_type
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains("land")
        })
        .collect();
    ranked_main.sort_by(|a, b| {
        b.gih_wr
            .unwrap_or(-1.0)
            .partial_cmp(&a.gih_wr.unwrap_or(-1.0))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                b.deck_score
                    .partial_cmp(&a.deck_score)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| a.card.name.cmp(&b.card.name))
    });
    let mut seen_top: HashSet<u32> = HashSet::new();
    let mut top_cards: Vec<SuggestedBuildCardPreview> = Vec::new();
    for entry in ranked_main {
        if seen_top.insert(entry.card.grp_id) {
            top_cards.push(SuggestedBuildCardPreview {
                grp_id: entry.card.grp_id,
                name: entry.card.name.clone(),
                set_code: entry.card.set_code.clone(),
                mana_cost: entry.card.mana_cost.clone(),
                letter_grade: entry.letter_grade.clone(),
                gih_wr: entry.gih_wr,
            });
            if top_cards.len() >= 3 {
                break;
            }
        }
    }

    SuggestedDeckOption {
        id,
        name,
        color_pair: out.color_pair.clone(),
        splash_colors: out.splash_colors.clone(),
        allow_splash: !out.splash_colors.is_empty(),
        style,
        primary_theme,
        maindeck_nonlands: out.maindeck_nonlands,
        total_lands: out.total_lands,
        creature_count: out.creature_count,
        estimated_win_rate: out.estimated_win_rate,
        wr_delta_vs_best: 0.0,
        summary,
        top_cards,
        is_recommended: false,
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
    auto_build_pure_with_archetypes(
        pool,
        set_code,
        format,
        requested_pair,
        allow_splash,
        requested_lands,
        all_ratings,
        deck_target,
        &HashMap::new(),
    )
}

pub fn auto_build_pure_with_archetypes(
    pool: &[DraftCardInfo],
    set_code: &str,
    format: &str,
    requested_pair: Option<&str>,
    allow_splash: bool,
    requested_lands: Option<u8>,
    all_ratings: &HashMap<u32, StoredCardRating>,
    deck_target: Option<DeckCompositionTargetView>,
    archetype_wrs: &HashMap<String, f64>,
) -> DraftDeckBuildView {
    // 1. Score all 10 guild pairs by sum of their best 23 on-colour non-land cards.
    let mut pair_scores: Vec<(String, f64, usize)> = GUILD_PAIRS
        .iter()
        .map(|&pair| {
            let mut powers: Vec<f64> = pool
                .iter()
                .filter(|c| {
                    c.known
                        && !c
                            .card_type
                            .as_deref()
                            .unwrap_or("")
                            .to_ascii_lowercase()
                            .contains("land")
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

    // 2. Generate up to 3 genuinely feasible suggested builds ranked by estimated win rate.
    let mut feasible_pairs: Vec<String> = pair_scores
        .iter()
        .filter(|(_, _, cnt)| *cnt >= MIN_FEASIBLE_PLAYABLES)
        .take(3)
        .map(|(p, _, _)| p.clone())
        .collect();
    if feasible_pairs.is_empty() {
        if let Some((top_p, _, cnt)) = pair_scores.first() {
            if *cnt > 0 {
                feasible_pairs.push(top_p.clone());
            }
        }
    }

    let mut raw_suggestions: Vec<SuggestedDeckOption> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    for (rank_idx, pair) in feasible_pairs.iter().enumerate() {
        let base_out = build_single_deck(
            pool,
            set_code,
            pair,
            false,
            None,
            all_ratings,
            deck_target.as_ref(),
            archetype_wrs,
        );
        let base_opt = to_suggested_option(&base_out);
        if seen_ids.insert(base_opt.id.clone()) {
            raw_suggestions.push(base_opt);
        }

        // For the #1 (and #2 if feasible) colour pair, also check if a splash variant genuinely adds an A-tier bomb.
        if rank_idx < 2 {
            let splash_out = build_single_deck(
                pool,
                set_code,
                pair,
                true,
                None,
                all_ratings,
                deck_target.as_ref(),
                archetype_wrs,
            );
            if !splash_out.splash_colors.is_empty() {
                let splash_opt = to_suggested_option(&splash_out);
                if seen_ids.insert(splash_opt.id.clone()) {
                    raw_suggestions.push(splash_opt);
                }
            }
        }
    }

    raw_suggestions.sort_by(|a, b| {
        b.estimated_win_rate
            .partial_cmp(&a.estimated_win_rate)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.splash_colors.len().cmp(&b.splash_colors.len()))
    });
    raw_suggestions.truncate(3);

    if let Some(best_wr) = raw_suggestions.first().map(|s| s.estimated_win_rate) {
        for (i, opt) in raw_suggestions.iter_mut().enumerate() {
            opt.is_recommended = i == 0;
            opt.wr_delta_vs_best = if i == 0 {
                0.0
            } else {
                opt.estimated_win_rate - best_wr
            };
        }
    }

    // 3. Determine active build parameters (defaulting to #1 suggested build when none explicitly requested).
    let (chosen_pair, chosen_splash) = match requested_pair
        .map(|p| p.trim().to_ascii_uppercase())
        .filter(|p| GUILD_PAIRS.contains(&p.as_str()))
    {
        Some(p) => (p, allow_splash),
        None => raw_suggestions
            .first()
            .map(|s| (s.color_pair.clone(), s.allow_splash || allow_splash))
            .unwrap_or_else(|| {
                (
                    pair_scores
                        .first()
                        .map(|(p, _, _)| p.clone())
                        .unwrap_or_else(|| "WU".to_string()),
                    allow_splash,
                )
            }),
    };

    let active = build_single_deck(
        pool,
        set_code,
        &chosen_pair,
        chosen_splash,
        requested_lands,
        all_ratings,
        deck_target.as_ref(),
        archetype_wrs,
    );

    DraftDeckBuildView {
        set_code: set_code.to_ascii_uppercase(),
        format: format.to_string(),
        color_pair: active.color_pair,
        candidate_pairs,
        allow_splash: active.allow_splash,
        total_pool_cards: pool.len(),
        maindeck_nonlands: active.maindeck_nonlands,
        maindeck_nonbasic_lands: active.maindeck_nonbasic_lands,
        total_lands: active.total_lands,
        total_deck_size: active.total_deck_size,
        estimated_win_rate: active.estimated_win_rate,
        suggested_builds: raw_suggestions,
        basic_lands: active.basic_lands,
        cards: active.cards,
        deck_style: active.deck_style,
        deck_target,
        mtga_export: active.mtga_export,
    }
}

/// Load cached 17Lands ratings, archetype win rates & deck targets from SQLite and run the auto-builder.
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
    let archetype_wrs = ratings::load_archetype_win_rates_from_db(db, &exp, format).await;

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

    auto_build_pure_with_archetypes(
        pool,
        &exp,
        format,
        requested_pair,
        allow_splash,
        requested_lands,
        &ratings_map,
        eval.deck_target,
        &archetype_wrs,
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

    fn mk_rating(grp_id: u32, name: &str, grade: &str, gih_wr: f64, rank_score: f64) -> StoredCardRating {
        StoredCardRating {
            grp_id,
            card_name: name.to_string(),
            gih_wr: Some(gih_wr),
            gih_games: 1500,
            oh_wr: Some(gih_wr),
            alsa: Some(3.0),
            ata: Some(3.0),
            iwd: Some(0.03),
            letter_grade: Some(grade.to_string()),
            rank_score,
            rank_method: "all_decks_gih_wr".to_string(),
        }
    }

    #[test]
    fn auto_builds_40_card_rg_deck_cuts_off_color_and_computes_pip_lands() {
        let mut pool = Vec::new();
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
        pool.push(mk_pool_card(299, "The Duras Sisters", "o(B/R)o(B/R)", 2, "Creature", "3,4", 4));
        for _ in 0..5 {
            pool.push(mk_pool_card(300, "First Contact", "o1oG", 2, "Sorcery", "5", 2));
        }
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
        for c in &built.cards {
            if c.card.grp_id >= 400 {
                assert!(!c.in_maindeck, "off-colour card should be cut: {}", c.card.name);
            }
        }
        // Pure hybrid {B/R}{B/R} (The Duras Sisters) should be in RG maindeck with ZERO Swamps!
        let duras = built.cards.iter().find(|c| c.card.grp_id == 299).unwrap();
        assert!(duras.in_maindeck, "hybrid rare should be in RG maindeck");
        let land_names: Vec<&str> = built.basic_lands.iter().map(|b| b.name.as_str()).collect();
        assert!(land_names.contains(&"Mountain") && land_names.contains(&"Forest"));
        assert!(
            !land_names.contains(&"Swamp"),
            "hybrid {{B/R}}{{B/R}} in RG must NEVER allocate Swamps: {:?}",
            built.basic_lands
        );
        assert!(built.mtga_export.starts_with("Deck\n"));
        assert!(built.mtga_export.contains("Sideboard\n"));
    }

    #[test]
    fn suggested_builds_include_splash_variant_and_rank_by_predicted_wr() {
        let mut pool = Vec::new();
        let mut ratings = HashMap::new();

        for i in 0..12 {
            let id = 100 + i;
            let name = format!("Red Aggro {i}");
            pool.push(mk_pool_card(id, &name, "o1oR", 2, "Creature", "4", 2));
            ratings.insert(id, mk_rating(id, &name, "B", 0.575, 0.45));
        }
        for i in 0..12 {
            let id = 200 + i;
            let name = format!("Green Aggro {i}");
            pool.push(mk_pool_card(id, &name, "o1oG", 2, "Creature", "5", 2));
            ratings.insert(id, mk_rating(id, &name, "B+", 0.585, 0.70));
        }
        // Secondary viable Blue cards so GU also reaches >= 18 playables (12 G + 7 U = 19)
        for i in 0..7 {
            let id = 300 + i;
            let name = format!("Blue Tempo {i}");
            pool.push(mk_pool_card(id, &name, "o2oU", 3, "Creature", "2", 2));
            ratings.insert(id, mk_rating(id, &name, "C", 0.535, -0.35));
        }
        // Splashable A-tier bomb in GU: The Traveler {G}{U}
        pool.push(mk_pool_card(999, "The Traveler", "oGoU", 2, "Creature", "2,5", 4));
        ratings.insert(999, mk_rating(999, "The Traveler", "A", 0.620, 1.45));

        let built = auto_build_pure(&pool, "TRK", "Quick Draft", None, false, None, &ratings, None);
        assert!(
            built.suggested_builds.len() >= 2 && built.suggested_builds.len() <= 3,
            "expected 2-3 feasible builds, got {:?}",
            built.suggested_builds
        );
        // Must have #1 marked recommended and sorted descending by estimated_win_rate
        assert!(built.suggested_builds[0].is_recommended);
        assert_eq!(built.suggested_builds[0].wr_delta_vs_best, 0.0);
        for w in built.suggested_builds.windows(2) {
            assert!(w[0].estimated_win_rate >= w[1].estimated_win_rate);
        }
        // Should offer RG+u splash option featuring The Traveler
        assert!(
            built.suggested_builds.iter().any(|b| b.id == "RG+U"),
            "expected RG+U splash build in {:?}",
            built.suggested_builds
        );
        // Explicit splash build must allocate Islands for The Traveler
        let splash_build = auto_build_pure(&pool, "TRK", "Quick Draft", Some("RG"), true, None, &ratings, None);
        let splash_lands: Vec<&str> = splash_build.basic_lands.iter().map(|b| b.name.as_str()).collect();
        assert!(
            splash_lands.contains(&"Island"),
            "genuine GU splash card should allocate Island: {:?}",
            splash_build.basic_lands
        );
    }

    #[test]
    fn high_grade_duplicate_spells_are_not_cut_below_b_minus_filler() {
        let mut pool = Vec::new();
        let mut ratings = HashMap::new();

        // 15 solid creatures
        for i in 0..15 {
            let id = 100 + i;
            let name = format!("Creature {i}");
            pool.push(mk_pool_card(id, &name, "o1oR", 2, "Creature", "4", 2));
            ratings.insert(id, mk_rating(id, &name, "B+", 0.585, 0.70));
        }
        // 4 copies of A- sorcery (Common Goal)
        for _ in 0..4 {
            pool.push(mk_pool_card(500, "Common Goal", "o1oG", 2, "Sorcery", "5", 3));
        }
        ratings.insert(500, mk_rating(500, "Common Goal", "A-", 0.599, 1.05));
        // 3 copies of B+ instant (Plasma Cascade)
        for _ in 0..3 {
            pool.push(mk_pool_card(501, "Plasma Cascade", "o2oR", 3, "Instant", "4", 3));
        }
        ratings.insert(501, mk_rating(501, "Plasma Cascade", "B+", 0.591, 0.80));
        // 4 weaker B- creatures + clunky 5-drop
        for i in 0..4 {
            let id = 600 + i;
            let name = format!("Filler Creature {i}");
            pool.push(mk_pool_card(id, &name, "o2oG", 3, "Creature", "5", 2));
            ratings.insert(id, mk_rating(id, &name, "B-", 0.558, 0.15));
        }
        pool.push(mk_pool_card(699, "Clunky Five Drop", "o5", 5, "Artifact", "", 3));
        ratings.insert(699, mk_rating(699, "Clunky Five Drop", "B", 0.568, 0.35));

        let built = auto_build_pure(&pool, "TRK", "Quick Draft", Some("RG"), false, Some(16), &ratings, None);
        let common_goal_in = built
            .cards
            .iter()
            .filter(|c| c.card.grp_id == 500 && c.in_maindeck)
            .count();
        let plasma_in = built
            .cards
            .iter()
            .filter(|c| c.card.grp_id == 501 && c.in_maindeck)
            .count();
        assert_eq!(common_goal_in, 4, "all 4 copies of A- Common Goal should make the maindeck");
        assert_eq!(plasma_in, 3, "all 3 copies of B+ Plasma Cascade should make the maindeck");
    }
}
