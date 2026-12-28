//! Human-readable metadata and client-style grouping for MTGA native
//! achievements. Resolves node IDs against `Raw_ClientLocalization` and adds
//! display names, descriptions, categories/sub-categories, progress targets
//! and hides internal non-player graphs.

use sqlx::{Row, SqlitePool};
use std::collections::HashMap;

fn alias_loc_key(node_id: &str) -> Option<&'static str> {
    Some(match node_id {
        // Core — Milestones
        "CollectCardsTier1" => "Achievements/Core/Milestones/SetComplete_1",
        "CollectCardsTier2" => "Achievements/Core/Milestones/SetComplete_2",
        "CraftmasterTier1" => "Achievements/Core/Milestones/CraftCards_1",
        "CraftmasterTier2" => "Achievements/Core/Milestones/CraftCards_2",
        "CraftmasterTier3" => "Achievements/Core/Milestones/CraftCards_3",
        "LeaderOfThePackTier1" => "Achievements/Core/Milestones/Packs_1",
        "LeaderOfThePackTier2" => "Achievements/Core/Milestones/Packs_2",
        "LeaderOfThePackTier3" => "Achievements/Core/Milestones/Packs_3",
        "VisitTheShoresOfImaginationTier1" => "Achievements/Core/Milestones/GamesPlayed_1",
        "VisitTheShoresOfImaginationTier2" => "Achievements/Core/Milestones/GamesPlayed_2",
        "VisitTheShoresOfImaginationTier3" => "Achievements/Core/Milestones/GamesPlayed_3",
        // Core — Beginner (Welcome to MTG Arena!)
        "DailyQuestReroll" => "Achievements/Core/Beginner/Reroll",
        "EventHorizon" => "Achievements/Core/Beginner/Events",
        "FavoriteBasics" => "Achievements/Core/Beginner/Favorites",
        "GoingForGold" => "Achievements/Core/Beginner/Gold",
        "SimpleMastery" => "Achievements/Core/Beginner/Mastery",
        "SpellsWithStyle" => "Achievements/Core/Beginner/Cosmetics",
        "WeekSpot" => "Achievements/Core/Beginner/MWM",
        // Core — Formats
        "MidweekMageTier1" => "Achievements/Core/Formats/MWM_1",
        "MidweekMageTier2" => "Achievements/Core/Formats/MWM_2",
        "MidweekMageTier3" => "Achievements/Core/Formats/MWM_3",
        // Core — Advanced
        "BestOf3Comeback" => "Achievements/Core/Advanced/Comeback",
        "KeywordSoup" => "Achievements/Core/Advanced/KeywordSoup",
        "MasteryMaster" => "Achievements/Core/Advanced/MaxMastery",
        "MillVictory" => "Achievements/Core/Advanced/MillOut",
        "MythicChampion" => "Achievements/Core/Advanced/MythicChampion",
        "NoCreaturesWin" => "Achievements/Core/Advanced/NoCreatures",
        "NoRaresWin" => "Achievements/Core/Advanced/NoRares",
        "OpenTenPacks" => "Achievements/Core/Advanced/TenPacks",
        "PlaneswalkerUltimate" => "Achievements/Core/Advanced/PlaneswalkerUlt",
        "PoisonVictory" => "Achievements/Core/Advanced/PoisonWin",
        "PowerNine" => "Achievements/Core/Advanced/Power9",
        "RareDrafter" => "Achievements/Core/Advanced/RareDraft",
        "RuleOfFive" => "Achievements/Core/Advanced/Draft5",
        "UndefeatedLimited" => "Achievements/Core/Advanced/Undefeated",
        "VaultCracker" => "Achievements/Core/Advanced/Vault",
        // Set achievements with non-obvious keys
        "CollectorFRA" => "Achievements/FRA/General/Conquering_Collector_–_Reality_Fracture",
        "BoldlyGoWhere" => "Achievements/TRK/Brawl/Boldly_Go_Where_No_One_Has_Gone_Before",
        _ => return None,
    })
}

fn norm_token(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn strip_variant_suffix(key: &str) -> &str {
    let leaf = key.rsplit('/').next().unwrap_or(key);
    let lower = leaf.to_lowercase();
    for suffix in ["_desc", "_alt", "_icon", "_extra", "_rewardkey"] {
        if let Some(pos) = lower.find(suffix) {
            return &leaf[..pos];
        }
    }
    leaf
}

fn is_display_loc_key(key: &str) -> bool {
    if !key.starts_with("Achievements/") {
        return false;
    }
    if key.contains("/Header")
        || key.contains("/Description")
        || key.contains("/HoverTooltip")
        || key.contains("/Rewards/")
        || key.contains("/Paranthetical/")
        || key.contains("/ToastLoc")
    {
        return false;
    }
    let leaf = key.rsplit('/').next().unwrap_or("");
    let lower = leaf.to_lowercase();
    if leaf.is_empty()
        || lower.starts_with("description")
        || lower.starts_with("header")
        || lower.starts_with("hovertooltip")
        || lower.starts_with("toastloc")
    {
        return false;
    }
    !(lower.contains("_desc")
        || lower.contains("_alt")
        || lower.contains("_icon")
        || lower.contains("_extra")
        || lower.contains("_rewardkey"))
}

fn candidate_norms(node_id: &str) -> Vec<String> {
    let mut out = Vec::new();
    out.push(norm_token(node_id));
    if let Some(pos) = node_id.find("Tier") {
        let base = &node_id[..pos];
        let num = &node_id[pos + 4..];
        out.push(norm_token(&format!("{base}_{num}")));
        out.push(norm_token(&format!("{base}{num}")));
        for suffix in ["Mage", "Player"] {
            if let Some(stripped) = base.strip_suffix(suffix) {
                out.push(norm_token(&format!("{stripped}_{num}")));
            }
        }
    }
    for suffix in ["Win", "Victory", "Player", "Mage"] {
        if let Some(stripped) = node_id.strip_suffix(suffix) {
            out.push(norm_token(stripped));
        }
    }
    out.sort();
    out.dedup();
    out
}

fn humanize_node_id(node_id: &str) -> String {
    let mut spaced = String::new();
    let chars: Vec<char> = node_id.chars().collect();
    for (i, &ch) in chars.iter().enumerate() {
        if i > 0 {
            let prev = chars[i - 1];
            let next_lower = chars.get(i + 1).map(|c| c.is_lowercase()).unwrap_or(false);
            if (ch.is_uppercase() && prev.is_lowercase())
                || (ch.is_uppercase() && prev.is_uppercase() && next_lower)
                || (ch.is_ascii_digit() && !prev.is_ascii_digit())
            {
                spaced.push(' ');
            }
        }
        spaced.push(if ch == '_' { ' ' } else { ch });
    }
    let roman = |n: &str| match n {
        "1" => "I".to_string(),
        "2" => "II".to_string(),
        "3" => "III".to_string(),
        "4" => "IV".to_string(),
        _ => n.to_string(),
    };
    let mut words: Vec<String> = Vec::new();
    let mut after_tier = false;
    for w in spaced.split_whitespace() {
        if after_tier {
            after_tier = false;
            words.push(roman(w));
        } else if w.eq_ignore_ascii_case("Tier") {
            after_tier = true;
        } else {
            words.push(w.to_string());
        }
    }
    words.join(" ")
}

fn parse_target_from_description(desc: &str) -> Option<i64> {
    let bytes: Vec<char> = desc.chars().collect();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let mut num = String::new();
            while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == ',') {
                if bytes[i].is_ascii_digit() {
                    num.push(bytes[i]);
                }
                i += 1;
            }
            if let Ok(v) = num.parse::<i64>() {
                if v > 0 && v <= 1_000_000 {
                    return Some(v);
                }
            }
        } else {
            i += 1;
        }
    }
    None
}

fn humanize_set_segment(seg: &str) -> String {
    match seg {
        "Archetypes" => "Starfleet Academy".to_string(),
        "CardQuest" => "Card Quest".to_string(),
        "AntiJace" => "Something Worth Saving".to_string(),
        "Brawl" => "Brawl".to_string(),
        "Collection" => "Collection".to_string(),
        "General" => "General".to_string(),
        "Formats" => "MTG Arena Formats".to_string(),
        "Advanced" => "Advanced Achievements".to_string(),
        "Milestones" => "MTG Arena Milestones".to_string(),
        "Beginner" => "Welcome to MTG Arena!".to_string(),
        other => other.replace('_', " "),
    }
}

fn category_for_loc_key(key: &str) -> (String, String, Option<String>) {
    if let Some(rest) = key.strip_prefix("Achievements/Core/") {
        let seg = rest.split('/').next().unwrap_or("");
        match seg {
            "White" | "Blue" | "Black" | "Red" | "Green" => {
                let letter = match seg {
                    "White" => "W",
                    "Blue" => "U",
                    "Black" => "B",
                    "Red" => "R",
                    _ => "G",
                };
                (
                    "Color Masteries".to_string(),
                    format!("Color Mastery: {seg}"),
                    Some(letter.to_string()),
                )
            }
            _ => (
                "Core Achievements".to_string(),
                humanize_set_segment(seg),
                None,
            ),
        }
    } else if let Some(rest) = key.strip_prefix("Achievements/TRK/") {
        let seg = rest.split('/').next().unwrap_or("General");
        (
            "Star Trek™ Achievements".to_string(),
            humanize_set_segment(seg),
            None,
        )
    } else if let Some(rest) = key.strip_prefix("Achievements/FRA/") {
        let seg = rest.split('/').next().unwrap_or("General");
        (
            "Reality Fracture Achievements".to_string(),
            humanize_set_segment(seg),
            None,
        )
    } else if let Some(rest) = key.strip_prefix("Achievements/WPN/") {
        let seg = rest.split('/').next().unwrap_or("General");
        (
            "Wizards Play Network Achievements".to_string(),
            humanize_set_segment(seg),
            None,
        )
    } else {
        ("Other Achievements".to_string(), String::new(), None)
    }
}

struct LocCatalog {
    names: HashMap<String, String>,
    descs: HashMap<String, String>,
    leaf_index: HashMap<String, String>,
}

async fn load_catalog() -> LocCatalog {
    let mut catalog = LocCatalog {
        names: HashMap::new(),
        descs: HashMap::new(),
        leaf_index: HashMap::new(),
    };
    let Some(loc_path) = crate::client_loc::find_client_loc_db() else {
        return catalog;
    };
    let conn_str = format!("sqlite:{}?mode=ro", loc_path.to_string_lossy());
    let Ok(pool) = SqlitePool::connect(&conn_str).await else {
        return catalog;
    };
    let rows = sqlx::query(
        "SELECT Key, enUS FROM Loc WHERE Key LIKE 'Achievements/%' AND enUS IS NOT NULL",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();
    for r in rows {
        let key: String = r.try_get("Key").unwrap_or_default();
        let val: String = r.try_get("enUS").unwrap_or_default();
        if key.is_empty() || val.trim().is_empty() {
            continue;
        }
        catalog.names.insert(key.clone(), val.trim().to_string());
        if is_display_loc_key(&key) {
            let leaf = strip_variant_suffix(&key);
            let norm = norm_token(leaf);
            if !norm.is_empty() {
                catalog.leaf_index.entry(norm).or_insert_with(|| key.clone());
            }
        }
    }
    let descs = sqlx::query(
        "SELECT Key, enUS FROM Loc WHERE Key LIKE 'Achievements/%_desc%' AND enUS IS NOT NULL",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();
    for r in descs {
        let key: String = r.try_get("Key").unwrap_or_default();
        let val: String = r.try_get("enUS").unwrap_or_default();
        if !key.is_empty() && !val.trim().is_empty() {
            catalog.descs.insert(key, val.trim().to_string());
        }
    }
    pool.close().await;
    catalog
}

fn resolve_loc_key(catalog: &LocCatalog, node_id: &str) -> Option<String> {
    if let Some(k) = alias_loc_key(node_id) {
        return Some(k.to_string());
    }
    for norm in candidate_norms(node_id) {
        if let Some(k) = catalog.leaf_index.get(&norm) {
            return Some(k.clone());
        }
    }
    None
}

fn resolve_description(catalog: &LocCatalog, loc_key: &str) -> Option<String> {
    for suffix in ["_desc", "_desc_alt", "_desc_alt2", "_desc_alt3"] {
        if let Some(d) = catalog.descs.get(&format!("{loc_key}{suffix}")) {
            return Some(d.clone());
        }
    }
    // Some keys store descriptions in a sibling Description key.
    if let Some((prefix, leaf)) = loc_key.rsplit_once('/') {
        let _ = leaf;
        let _ = prefix;
    }
    None
}

/// Mutates serialized `ArenaAchievementRow[]` JSON, adding display metadata
/// and progress targets.
pub async fn enrich_arena_achievements_json(value: &mut serde_json::Value) {
    let catalog = load_catalog().await;
    let Some(rows) = value.as_array_mut() else {
        return;
    };
    for row in rows {
        let graph_id = row.get("graph_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let node_id = row.get("node_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let is_internal_graph = matches!(
            graph_id.as_str(),
            "NPE_StarterDeckUpdate_FDN" | "NewPlayerExperience" | "MagicAcademyRewards"
        );
        let loc_key = resolve_loc_key(&catalog, &node_id);

        let (mut category, mut sub_category, color_key) = if let Some(ref key) = loc_key {
            category_for_loc_key(key)
        } else if graph_id == "Achievements_Core" {
            let sub = if node_id.starts_with("RankedConstructedPlayer") || node_id.starts_with("RankedLimitedPlayer") {
                "MTG Arena Formats".to_string()
            } else {
                "MTG Arena Milestones".to_string()
            };
            ("Core Achievements".to_string(), sub, None)
        } else if graph_id == "Achievements_TRK" {
            ("Star Trek™ Achievements".to_string(), "General".to_string(), None)
        } else if graph_id == "Achievements_FRA" {
            ("Reality Fracture Achievements".to_string(), "General".to_string(), None)
        } else if graph_id.starts_with("Achievements_") {
            (
                format!("{} Achievements", graph_id.trim_start_matches("Achievements_").replace('_', " ")),
                "General".to_string(),
                None,
            )
        } else {
            ("Internal".to_string(), String::new(), None)
        };

        let display_name = loc_key
            .as_deref()
            .and_then(|k| catalog.names.get(k))
            .cloned()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| humanize_node_id(&node_id));
        let description = loc_key.as_deref().and_then(|k| resolve_description(&catalog, k));

        // Hide internal bookkeeping nodes in addition to internal graphs.
        let hidden = is_internal_graph
            || node_id.starts_with("CheckPrecon")
            || node_id.starts_with("GrantPrecon")
            || node_id.starts_with("PreconCardsGrant")
            || node_id.starts_with("CheckForceComplete")
            || node_id.starts_with("CheckFor")
            || node_id.starts_with("GrantDualColor")
            || node_id.starts_with("OpenDualColor")
            || node_id.starts_with("Unlock")
            || node_id.starts_with("Migrate")
            || node_id.ends_with("_Rewards");
        if hidden && category == "Other Achievements" {
            category = "Internal".to_string();
        }
        if sub_category.is_empty() {
            sub_category = "General".to_string();
        }

        let mut max_progress = row.get("max_progress").and_then(|v| v.as_i64());
        let progress_kind = row.get("progress_kind").and_then(|v| v.as_str()).unwrap_or("");
        if max_progress.is_none() && progress_kind != "threshold" {
            if let Some(desc) = description.as_deref() {
                if let Some(target) = parse_target_from_description(desc) {
                    max_progress = Some(target);
                }
            }
        }

        if let Some(obj) = row.as_object_mut() {
            obj.insert("display_name".to_string(), serde_json::Value::String(display_name));
            obj.insert(
                "description".to_string(),
                description.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null),
            );
            obj.insert("category".to_string(), serde_json::Value::String(category));
            obj.insert("sub_category".to_string(), serde_json::Value::String(sub_category));
            obj.insert(
                "color_key".to_string(),
                color_key.map(serde_json::Value::String).unwrap_or(serde_json::Value::Null),
            );
            obj.insert("hidden".to_string(), serde_json::Value::Bool(hidden));
            if let Some(mp) = max_progress {
                obj.insert("max_progress".to_string(), serde_json::Value::Number(mp.into()));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_known_aliases() {
        assert_eq!(alias_loc_key("AlchemyMageTier1"), None);
        assert_eq!(
            alias_loc_key("CollectCardsTier2"),
            Some("Achievements/Core/Milestones/SetComplete_2")
        );
        assert_eq!(
            alias_loc_key("PowerNine"),
            Some("Achievements/Core/Advanced/Power9")
        );
    }

    #[test]
    fn parses_progress_targets() {
        assert_eq!(parse_target_from_description("Play 25 matchmade games of Alchemy."), Some(25));
        assert_eq!(parse_target_from_description("Play 150 games of Standard."), Some(150));
        assert_eq!(parse_target_from_description("Play 1,000 games."), Some(1000));
        assert_eq!(parse_target_from_description("No numbers here"), None);
    }

    #[test]
    fn humanizes_unknown_nodes() {
        assert_eq!(humanize_node_id("AlchemyMageTier1"), "Alchemy Mage I");
        assert_eq!(humanize_node_id("RankedConstructedPlayerTier2"), "Ranked Constructed Player II");
    }

    #[test]
    fn maps_categories() {
        assert_eq!(
            category_for_loc_key("Achievements/Core/Formats/Alchemy_1").0,
            "Core Achievements"
        );
        assert_eq!(
            category_for_loc_key("Achievements/Core/Formats/Alchemy_1").1,
            "MTG Arena Formats"
        );
        let (cat, sub, color) = category_for_loc_key("Achievements/Core/White/ExileCumulative");
        assert_eq!(cat, "Color Masteries");
        assert_eq!(sub, "Color Mastery: White");
        assert_eq!(color.as_deref(), Some("W"));
        assert_eq!(
            category_for_loc_key("Achievements/TRK/CardQuest/Infinite_Combinations").0,
            "Star Trek™ Achievements"
        );
    }
    #[tokio::test]
    async fn live_catalog_resolves_known_nodes_when_available() {
        let Some(loc) = crate::client_loc::find_client_loc_db() else {
            return;
        };
        let _ = loc;
        let catalog = load_catalog().await;
        assert_eq!(
            resolve_loc_key(&catalog, "AlchemyMageTier1").as_deref(),
            Some("Achievements/Core/Formats/Alchemy_1")
        );
        assert_eq!(
            resolve_loc_key(&catalog, "CollectCardsTier2").as_deref(),
            Some("Achievements/Core/Milestones/SetComplete_2")
        );
        assert_eq!(
            catalog.names.get("Achievements/Core/Formats/Alchemy_1").map(|s| s.as_str()),
            Some("Alchemical Mage I")
        );
        assert!(resolve_description(&catalog, "Achievements/Core/Formats/Alchemy_1")
            .unwrap_or_default()
            .contains("Play 25"));
    }

}
