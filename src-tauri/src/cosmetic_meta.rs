//! Human-readable names, catalog entries, sticker classification and release
//! dates for MTGA cosmetics. Resolves raw client IDs against the local
//! ClientLocalization + Raw_CardDatabase SQLite files and builds owned/unowned
//! catalogs for avatars, pets, sleeves, titles, phrases and stickers.

use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Default)]
struct StyleMeta {
    name: String,
    set_code: Option<String>,
    collector_number: Option<String>,
}

#[derive(Default)]
struct CosmeticCatalog {
    avatar_names: HashMap<String, String>,
    pet_names: HashMap<String, String>,
    sleeve_names: HashMap<String, String>,
    title_names: HashMap<String, String>,
    emote_texts: HashMap<String, String>,
    style_meta: HashMap<u32, StyleMeta>,
    // Catalog lists for unowned entries
    avatar_catalog: Vec<(String, String)>,
    pet_catalog: Vec<(String, String)>,
    sleeve_catalog: Vec<(String, String)>,
    title_catalog: Vec<(String, String)>,
    emote_catalog: Vec<(String, String)>,
    sticker_catalog: Vec<(String, String)>,
}

fn humanize_token(raw: &str) -> String {
    let mut spaced = String::new();
    let chars: Vec<char> = raw.chars().collect();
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
        spaced.push(if ch == '_' || ch == '-' { ' ' } else { ch });
    }
    spaced
        .split_whitespace()
        .map(|w| {
            let mut c = w.chars();
            match c.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), c.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&nbsp;", " ")
        .replace("&quot;", "\"")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn clean_loc_text(raw: &str) -> Option<String> {
    let stripped = strip_html_tags(raw);
    let trimmed = stripped.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('$')
        || trimmed.to_uppercase().contains("PLACEHOLDER")
        || trimmed.to_uppercase().contains("SELECTOR")
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn fallback_name(kind: &str, item_id: &str, variant: Option<&str>) -> String {
    let trimmed = item_id.trim();
    let stripped = match kind {
        "avatar" => trimmed
            .strip_prefix("Avatar_Basic_")
            .or_else(|| trimmed.strip_prefix("Avatar_Portrait_"))
            .or_else(|| trimmed.strip_prefix("Avatar_Standard_"))
            .or_else(|| trimmed.strip_prefix("Avatar_"))
            .unwrap_or(trimmed),
        "pet" => trimmed,
        "sleeve" => trimmed
            .strip_prefix("CardBack_")
            .or_else(|| trimmed.strip_prefix("Cardback_"))
            .unwrap_or(trimmed),
        "sticker" => trimmed
            .strip_prefix("Sticker_")
            .or_else(|| trimmed.strip_prefix("Achievements_"))
            .or_else(|| trimmed.strip_prefix("Phrase_"))
            .unwrap_or(trimmed),
        "emote" => trimmed
            .strip_prefix("Phrase_")
            .and_then(|s| s.strip_prefix("Basic_").or(Some(s)))
            .or_else(|| trimmed.strip_prefix("Sticker_"))
            .or_else(|| trimmed.strip_prefix("Achievements_"))
            .unwrap_or(trimmed),
        "title" => trimmed.strip_prefix("Title_").unwrap_or(trimmed),
        _ => trimmed,
    };
    let base = if kind == "avatar" {
        let parts: Vec<&str> = stripped.split('_').collect();
        if parts.len() > 1 && parts.last().map(|p| p.len() <= 5).unwrap_or(false) {
            parts[..parts.len() - 1].join(" ")
        } else {
            stripped.replace('_', " ")
        }
    } else if kind == "pet" {
        format!("{} {}", stripped.replace(['_', '.'], " "), variant.unwrap_or(""))
    } else if kind == "title" {
        stripped.split('/').last().unwrap_or(stripped).replace('_', " ")
    } else {
        stripped.replace(['_', '.'], " ")
    };
    let human = humanize_token(base.trim());
    if human.is_empty() {
        item_id.to_string()
    } else {
        human
    }
}

fn clean_emote_name(raw: &str) -> String {
    let s = raw.trim();
    let s = s
        .strip_suffix(" Sticker Emote")
        .or_else(|| s.strip_suffix(" Phrase Emote"))
        .or_else(|| s.strip_suffix(" Emote"))
        .unwrap_or(s)
        .trim();
    s.trim_matches('"').trim().to_string()
}

fn is_sticker_key(key: &str) -> bool {
    let lower = key.to_lowercase();
    key.contains("/Sticker_")
        || key.contains("Sticker_")
        || key.contains("StickerEmote")
        || key.contains("/Sticker/")
        || lower.contains("_stickers")
        || lower.contains("stickers")
}

async fn build_catalog() -> CosmeticCatalog {
    let mut catalog = CosmeticCatalog::default();

    if let Some(loc_path) = crate::client_loc::find_client_loc_db() {
        let conn_str = format!("sqlite:{}?mode=ro", loc_path.to_string_lossy());
        if let Ok(pool) = SqlitePool::connect(&conn_str).await {
            let rows = sqlx::query(
                "SELECT Key, enUS FROM Loc WHERE enUS IS NOT NULL AND ( \
                    Key LIKE '%Profile/Avatars/%_Name' OR Key LIKE '%PetNames/%' \
                    OR Key LIKE '%DeckBuilder/Sleeves/%' OR Key LIKE 'Titles/%' \
                    OR Key LIKE 'Emotes/%' OR Key LIKE 'DuelScene/Emotes/%' \
                    OR Key LIKE 'Achievements/Core/Rewards/%' \
                    OR Key LIKE 'MainNav/EventRewards/%' )",
            )
            .fetch_all(&pool)
            .await
            .unwrap_or_default();

            let mut seen_catalog_names: HashMap<&'static str, HashSet<String>> = HashMap::new();
            for r in rows {
                let key: String = r.try_get("Key").unwrap_or_default();
                let raw_name: String = r.try_get("enUS").unwrap_or_default();
                if key.is_empty() {
                    continue;
                }
                let Some(name) = clean_loc_text(&raw_name) else {
                    continue;
                };

                if let Some(pos) = key.find("/Avatars/") {
                    let rest = &key[pos + "/Avatars/".len()..];
                    if let Some(id) = rest.strip_suffix("_Name") {
                        if !catalog.avatar_names.contains_key(id) {
                            catalog.avatar_catalog.push((id.to_string(), name.clone()));
                        }
                        catalog.avatar_names.insert(id.to_string(), name.clone());
                    }
                } else if let Some(pos) = key.find("/PetNames/") {
                    let rest = &key[pos + "/PetNames/".len()..];
                    catalog.pet_names.insert(rest.to_string(), name.clone());
                    catalog.pet_names.entry(rest.to_lowercase()).or_insert_with(|| name.clone());
                    if !catalog.pet_catalog.iter().any(|(k, _)| k == rest) {
                        catalog.pet_catalog.push((rest.to_string(), name.clone()));
                    }
                } else if let Some(pos) = key.find("/DeckBuilder/Sleeves/") {
                    let id = &key[pos + "/DeckBuilder/Sleeves/".len()..];
                    if id.is_empty() || id.eq_ignore_ascii_case("ApplySleevesInDeckbuilder") {
                        continue;
                    }
                    catalog.sleeve_names.insert(id.to_string(), name.clone());
                    catalog.sleeve_names.entry(id.to_lowercase()).or_insert_with(|| name.clone());
                    if !catalog.sleeve_catalog.iter().any(|(k, _)| k == id) {
                        catalog.sleeve_catalog.push((id.to_string(), name.clone()));
                    }
                } else if key.starts_with("Titles/") {
                    if key.contains("_RewardKey")
                        || key.contains("_Desc")
                        || key.contains("_desc")
                        || key.contains("/Description")
                    {
                        continue;
                    }
                    catalog.title_names.insert(key.clone(), name.clone());
                    let seen = seen_catalog_names.entry("title").or_default();
                    if seen.insert(name.clone()) {
                        catalog.title_catalog.push((key.clone(), name.clone()));
                    }
                } else if key.starts_with("DuelScene/Emotes/") {
                    if !key.contains("MessagingToggle") {
                        catalog.emote_texts.insert(key.clone(), name.clone());
                    }
                } else if key.starts_with("Emotes/") {
                    if key.contains("/Full/")
                        && !key.contains("_RewardKey")
                        && !key.contains("/Truncated/")
                        && !key.contains("_desc")
                    {
                        if !catalog.emote_texts.contains_key(&key) {
                            let sticker = is_sticker_key(&key);
                            let seen = seen_catalog_names.entry(if sticker { "sticker" } else { "emote" }).or_default();
                            if seen.insert(name.clone()) {
                                if sticker {
                                    catalog.sticker_catalog.push((key.clone(), name.clone()));
                                } else {
                                    catalog.emote_catalog.push((key.clone(), name.clone()));
                                }
                            }
                        }
                        catalog.emote_texts.insert(key.clone(), name.clone());
                    }
                } else if key.starts_with("Achievements/Core/Rewards/")
                    || key.starts_with("MainNav/EventRewards/")
                {
                    let cleaned = clean_emote_name(&name);
                    if cleaned.is_empty() {
                        continue;
                    }
                    let sticker = is_sticker_key(&key) || name.to_lowercase().contains("sticker") || name.to_lowercase().contains("emote");
                    if sticker && !key.contains("_RewardKey") {
                        let seen = seen_catalog_names.entry("sticker").or_default();
                        let key_for_catalog = key
                            .strip_prefix("Achievements/Core/Rewards/")
                            .map(|s| s.strip_suffix("_Sticker").unwrap_or(s).to_string())
                            .unwrap_or_else(|| key.clone());
                        if seen.insert(cleaned.clone()) {
                            catalog.sticker_catalog.push((key_for_catalog, cleaned.clone()));
                        }
                    }
                    catalog.emote_texts.insert(key.clone(), cleaned.clone());
                    if let Some(suffix) = key.strip_prefix("Achievements/Core/Rewards/") {
                        catalog
                            .emote_texts
                            .entry(suffix.to_string())
                            .or_insert_with(|| cleaned.clone());
                    }
                    if key.starts_with("MainNav/EventRewards/") {
                        if let Some(suffix) = key.strip_prefix("MainNav/EventRewards/") {
                            catalog
                                .emote_texts
                                .entry(suffix.to_string())
                                .or_insert_with(|| cleaned.clone());
                        }
                    }
                }
            }
            pool.close().await;
        }
    }

    if let Some(card_db_path) = crate::card_db::find_latest_raw_card_db() {
        let conn_str = format!("sqlite:{}?mode=ro", card_db_path.to_string_lossy());
        if let Ok(pool) = SqlitePool::connect(&conn_str).await {
            let rows = sqlx::query(
                "SELECT c.ArtId AS art_id, l.Loc AS name, c.ExpansionCode AS set_code, \
                        c.CollectorNumber AS collector_number \
                 FROM Cards c JOIN Localizations_enUS l ON l.LocId = c.TitleId \
                 WHERE c.ArtId > 0 AND l.Loc IS NOT NULL AND TRIM(l.Loc) != '' \
                 ORDER BY c.IsPrimaryCard DESC, c.ExpansionCode ASC, c.CollectorNumber ASC",
            )
            .fetch_all(&pool)
            .await
            .unwrap_or_default();
            for r in rows {
                let art_id: i64 = r.try_get("art_id").unwrap_or(0);
                let name: String = r.try_get("name").unwrap_or_default();
                if art_id > 0 && art_id <= 10_000_000 && !name.trim().is_empty() {
                    let entry = catalog.style_meta.entry(art_id as u32).or_default();
                    if entry.name.is_empty() {
                        entry.name = name.trim().to_string();
                        entry.set_code = r
                            .try_get::<Option<String>, _>("set_code")
                            .ok()
                            .flatten()
                            .filter(|s| !s.trim().is_empty());
                        entry.collector_number = r
                            .try_get::<Option<String>, _>("collector_number")
                            .ok()
                            .flatten()
                            .filter(|s| !s.trim().is_empty());
                    }
                }
            }
            pool.close().await;
        }
    }

    catalog
}

fn resolve_pet_entry(
    catalog: &CosmeticCatalog,
    item_id: &str,
    name: Option<&str>,
    variant: Option<&str>,
) -> Option<(String, String)> {
    let base = name.unwrap_or("").trim();
    let var = variant.unwrap_or("").trim();
    let mut candidates: Vec<String> = Vec::new();
    if !base.is_empty() && !var.is_empty() {
        let vnum = var.strip_prefix("Level").or_else(|| var.strip_prefix("level")).unwrap_or(var);
        candidates.push(format!("{base}_{vnum}"));
        candidates.push(format!("{base}_{var}"));
        candidates.push(format!("{}.{}", base, var));
    }
    candidates.push(item_id.to_string());
    candidates.push(item_id.replace('.', "_"));
    for c in candidates {
        if let Some(n) = catalog
            .pet_names
            .get(&c)
            .or_else(|| catalog.pet_names.get(&c.to_lowercase()))
        {
            return Some((c, n.clone()));
        }
    }
    None
}

fn resolve_emote_entry(catalog: &CosmeticCatalog, item_id: &str) -> Option<(String, String)> {
    let lookup = |key: &str| -> Option<(String, String)> {
        catalog.emote_texts.get(key).map(|t| (key.to_string(), t.clone()))
    };
    if let Some(hit) = lookup(item_id) {
        return Some(hit);
    }
    if let Some(rest) = item_id.strip_prefix("Phrase_Basic_") {
        let leaf = match rest {
            "GoodGame" => "GoodGame",
            "Hello" => "Hello",
            "Nice_Thanks" => "Thanks",
            "Oops_Sorry" => "Sorry",
            "Thinking_YourGo" => "YourGo",
            other => other,
        };
        for key in [format!("DuelScene/Emotes/{leaf}"), format!("DuelScene/Emotes/{rest}")] {
            if let Some(hit) = lookup(&key) {
                return Some(hit);
            }
        }
    }
    if let Some(rest) = item_id.strip_prefix("Phrase_") {
        // FDN reward phrases map to the core achievement phrase keys.
        let fdn_key = match rest {
            "FDN_AllDay" => Some("Emotes/Achievements/Core/Full/Phrase_AllDay"),
            "FDN_Catch" => Some("Emotes/Achievements/Core/Full/ColorMasteryR"),
            "FDN_GreatnessAnyCost" => Some("Emotes/Achievements/Core/Full/ColorMasteryB"),
            "FDN_HoleInPlan" => Some("Emotes/Achievements/Core/Full/ColorMasteryU"),
            "FDN_Lands" => Some("Emotes/Achievements/Core/Full/LandsAmirite"),
            "FDN_NatureCalls" => Some("Emotes/Achievements/Core/Full/ColorMasteryG"),
            "FDN_NeverDidntHaveIt" => Some("Emotes/Achievements/Core/Full/NeverDidnt"),
            "FDN_NoRestNoMercy" => Some("Emotes/Achievements/Core/Full/ColorMasteryW"),
            "FDN_ReadyBrawl" => Some("Emotes/Achievements/Core/Full/BrawlPhrase"),
            "FDN_SeeLine" => Some("Emotes/Achievements/Core/Full/HistoricPhrase"),
            "FDN_SeeNextWeek" => Some("Emotes/Achievements/Core/Full/MWMPhrase"),
            _ => None,
        };
        if let Some(key) = fdn_key {
            if let Some(hit) = lookup(key) {
                return Some(hit);
            }
        }
        if let Some((set, leaf)) = rest.split_once('_') {
            for key in [
                format!("Emotes/{set}/Full/{leaf}"),
                format!("Emotes/{set}/Mini/{leaf}"),
                format!("Emotes/{set}/Full/Phrase_{rest}"),
                format!("Emotes/{set}/Mini/Phrase_{rest}"),
                format!("Emotes/{set}/Full/{item_id}"),
                format!("Emotes/{set}/Mini/{item_id}"),
            ] {
                if let Some(hit) = lookup(&key) {
                    return Some(hit);
                }
            }
        }
    }
    if let Some(rest) = item_id.strip_prefix("Sticker_") {
        for key in [
            format!("MainNav/EventRewards/Sticker_{rest}"),
            format!("MainNav/EventRewards/Emote_Sticker_{rest}"),
            format!("Emotes/{}/Full/{item_id}", rest.split('_').next().unwrap_or("")),
        ] {
            if let Some(hit) = lookup(&key) {
                return Some(hit);
            }
        }
        let parts: Vec<&str> = rest.split('_').collect();
        if parts.len() >= 2 {
            let set = parts[0];
            let leaf = parts[1..].join("_");
            for key in [
                format!("Stickers/{set}/Full/{item_id}"),
                format!("Stickers/{set}/Full/{leaf}"),
                format!("Emotes/{set}/Full/{item_id}"),
                format!("Emotes/{set}/Full/{leaf}"),
                format!("Emotes/{set}/Sticker/{leaf}"),
            ] {
                if let Some(hit) = lookup(&key) {
                    return Some(hit);
                }
            }
        }
    }
    if let Some(rest) = item_id.strip_prefix("Achievements_") {
        let leaf_raw = rest.strip_prefix("Sparky_").unwrap_or(rest);
        let leaf = match leaf_raw {
            "Celebrating" => "Party",
            "Topdecking" => "Topdeck",
            other => other,
        };
        let leaf_clean = leaf.replace('_', "");
        for key in [
            format!("Achievements/Core/Rewards/Sparky{leaf_clean}_Sticker"),
            format!("Achievements/Core/Rewards/Sparky{leaf_clean}"),
            format!("Sparky{leaf_clean}_Sticker"),
            format!("Sparky{leaf_clean}"),
        ] {
            if let Some(hit) = lookup(&key) {
                return Some(hit);
            }
        }
    }
    None
}

fn normalize_set_token(token: &str) -> String {
    token
        .trim_matches(|c: char| !c.is_ascii_alphanumeric())
        .to_ascii_uppercase()
}

fn find_release_date(
    item_id: &str,
    name: Option<&str>,
    set_dates: &HashMap<String, String>,
) -> Option<String> {
    if set_dates.is_empty() {
        return None;
    }
    let clean_id = item_id
        .strip_prefix("catalog:pet:")
        .or_else(|| item_id.strip_prefix("catalog:sleeve:"))
        .unwrap_or(item_id);
    let mut sources = vec![clean_id.to_string()];
    if let Some(n) = name {
        sources.push(n.to_string());
    }
    for source in sources {
        let upper = source.to_ascii_uppercase();
        // Direct set-code candidates split on punctuation.
        let tokens: Vec<String> = upper
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|t| !t.is_empty())
            .map(|t| t.to_string())
            .collect();
        for token in &tokens {
            let norm = normalize_set_token(token);
            if let Some(date) = set_dates.get(&norm) {
                return Some(date.clone());
            }
            // Handle EmbossedSetM20 / SetM20 style tokens.
            for prefix in ["EMBOSSEDSET", "SET"] {
                if let Some(rest) = norm.strip_prefix(prefix) {
                    if let Some(date) = set_dates.get(rest) {
                        return Some(date.clone());
                    }
                }
            }
        }
        // Handle tokens like CardArtJP_... / Basic_... where a set code is
        // embedded inside a larger token (scan known codes, longest first).
        let mut known: Vec<(&String, &String)> = set_dates.iter().collect();
        known.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
        for (code, date) in known {
            if code.len() < 3 {
                continue;
            }
            if tokens.iter().any(|t| t == code) {
                return Some(date.clone());
            }
        }
    }
    None
}

fn item_json(
    kind: &str,
    item_id: &str,
    display_name: &str,
    subtitle: &str,
    owned: bool,
    loc_key: Option<&str>,
) -> serde_json::Value {
    serde_json::json!({
        "kind": kind,
        "item_id": item_id,
        "art_id": null,
        "variant": null,
        "name": null,
        "category": null,
        "loc_key": loc_key,
        "explicit_grp_ids": [],
        "acquisition_flags": 0,
        "source": "catalog",
        "first_seen_at": "",
        "last_seen_at": "",
        "card_name": null,
        "display_name": display_name,
        "subtitle": subtitle,
        "owned": owned,
        "is_sticker": false,
        "released_at": null,
    })
}

fn is_sticker_item(item_id: &str, category: Option<&str>, subtitle: Option<&str>, display_name: &str) -> bool {
    let id = item_id.to_lowercase();
    let cat = category.unwrap_or("").to_lowercase();
    let sub = subtitle.unwrap_or("").to_lowercase();
    id.starts_with("sticker_")
        || id.starts_with("achievements_")
        || id.contains(":sticker:")
        || cat.contains("sticker")
        || sub.contains("sticker")
        || display_name.to_lowercase().ends_with("sticker")
}

/// Mutates the serialized `CosmeticInventoryResponse` JSON, adding
/// `display_name`, `subtitle`, `owned`, `is_sticker` and `released_at`
/// metadata, and catalog entries for unowned avatars, pets, sleeves, titles,
/// phrases and stickers.
///
/// `available_avatars` is an optional set of avatar file stems in the local
/// avatar cache. When supplied, catalog avatar entries without any cached art
/// are omitted so the gallery never shows blank tiles.
pub async fn enrich_cosmetics_json(
    value: &mut serde_json::Value,
    set_dates: &HashMap<String, String>,
    available_avatars: Option<&HashSet<String>>,
) {
    let catalog = build_catalog().await;
    let existing = value
        .get_mut("items")
        .and_then(|v| v.as_array_mut())
        .cloned()
        .unwrap_or_default();
    let mut enriched: Vec<serde_json::Value> = Vec::with_capacity(existing.len() + 2000);
    let mut owned_avatars: HashSet<String> = HashSet::new();
    let mut owned_pets: HashSet<String> = HashSet::new();
    let mut owned_pet_names: HashSet<String> = HashSet::new();
    let mut owned_sleeves: HashSet<String> = HashSet::new();
    let mut owned_sleeve_names: HashSet<String> = HashSet::new();
    let mut owned_titles: HashSet<String> = HashSet::new();
    let mut owned_title_names: HashSet<String> = HashSet::new();
    let mut owned_emotes: HashSet<String> = HashSet::new();
    let mut owned_emote_texts: HashSet<String> = HashSet::new();
    let mut owned_sticker_texts: HashSet<String> = HashSet::new();

    for mut item in existing {
        let kind = item.get("kind").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let item_id = item.get("item_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let variant = item.get("variant").and_then(|v| v.as_str()).map(|s| s.to_string());
        let name_field = item.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
        let loc_key = item.get("loc_key").and_then(|v| v.as_str()).map(|s| s.to_string());
        let category = item.get("category").and_then(|v| v.as_str()).map(|s| s.to_string());
        let art_id = item.get("art_id").and_then(|v| v.as_u64()).map(|n| n as u32);
        let mut extra_fields: Vec<(String, serde_json::Value)> = Vec::new();
        let mut sticker_flag = false;
        let mut release_date: Option<String> = None;

        let (display_name, subtitle, resolved_card) = match kind.as_str() {
            "avatar" => {
                owned_avatars.insert(item_id.clone());
                let found = catalog
                    .avatar_names
                    .get(&item_id)
                    .filter(|n| !n.starts_with('$'))
                    .cloned();
                let display = found.unwrap_or_else(|| fallback_name("avatar", &item_id, variant.as_deref()));
                (display, Some("Avatar".to_string()), None)
            }
            "style" => {
                let meta = art_id.and_then(|id| catalog.style_meta.get(&id));
                let card = item
                    .get("card_name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.starts_with('$'))
                    .map(|s| s.to_string())
                    .or_else(|| meta.map(|m| m.name.clone()))
                    .unwrap_or_else(|| fallback_name("style", &item_id, variant.as_deref()));
                if let Some(m) = meta {
                    if let Some(ref sc) = m.set_code {
                        extra_fields.push(("style_set_code".to_string(), serde_json::Value::String(sc.clone())));
                    }
                    if let Some(ref cn) = m.collector_number {
                        extra_fields.push(("style_collector_number".to_string(), serde_json::Value::String(cn.clone())));
                    }
                }
                let sub = variant
                    .as_deref()
                    .filter(|v| !v.is_empty())
                    .map(|v| format!("Card Style · {v}"))
                    .unwrap_or_else(|| "Card Style".to_string());
                (card.clone(), Some(sub), Some(card))
            }
            "pet" => {
                if let Some((key, display)) =
                    resolve_pet_entry(&catalog, &item_id, name_field.as_deref(), variant.as_deref())
                {
                    owned_pets.insert(key.clone());
                    owned_pet_names.insert(display.clone());
                    release_date = find_release_date(
                        &key,
                        Some(&display),
                        set_dates,
                    )
                    .or_else(|| find_release_date(&item_id, name_field.as_deref(), set_dates));
                    let sub = variant
                        .as_deref()
                        .filter(|v| !v.is_empty())
                        .map(|v| format!("Companion · {v}"))
                        .unwrap_or_else(|| "Companion Pet".to_string());
                    (display, Some(sub), None)
                } else {
                    let display = fallback_name("pet", &item_id, variant.as_deref());
                    owned_pet_names.insert(display.clone());
                    release_date = find_release_date(&item_id, name_field.as_deref(), set_dates);
                    let sub = variant
                        .as_deref()
                        .filter(|v| !v.is_empty())
                        .map(|v| format!("Companion · {v}"))
                        .unwrap_or_else(|| "Companion Pet".to_string());
                    (display, Some(sub), None)
                }
            }
            "sleeve" => {
                owned_sleeves.insert(item_id.clone());
                owned_sleeves.insert(item_id.to_lowercase());
                let display = catalog
                    .sleeve_names
                    .get(&item_id)
                    .or_else(|| catalog.sleeve_names.get(&item_id.to_lowercase()))
                    .cloned()
                    .unwrap_or_else(|| fallback_name("sleeve", &item_id, None));
                owned_sleeve_names.insert(display.clone());
                release_date = find_release_date(&item_id, Some(&display), set_dates);
                (display, Some("Card Sleeve".to_string()), None)
            }
            "title" => {
                if let Some(k) = loc_key.as_ref() {
                    owned_titles.insert(k.clone());
                }
                let display = loc_key
                    .as_deref()
                    .and_then(|k| catalog.title_names.get(k))
                    .cloned()
                    .or_else(|| name_field.as_deref().and_then(|n| catalog.title_names.get(n)).cloned())
                    .unwrap_or_else(|| fallback_name("title", &item_id, None));
                owned_title_names.insert(display.clone());
                let sub = loc_key
                    .as_deref()
                    .and_then(|k| k.split('/').nth(1))
                    .map(|set| format!("Title · {set}"))
                    .unwrap_or_else(|| "Player Title".to_string());
                (display, Some(sub), None)
            }
            "emote" => {
                let resolved = resolve_emote_entry(&catalog, &item_id);
                if let Some((key, _)) = resolved.as_ref() {
                    owned_emotes.insert(key.clone());
                }
                let display = resolved
                    .map(|(_, text)| text)
                    .unwrap_or_else(|| fallback_name("emote", &item_id, None));
                sticker_flag = is_sticker_item(&item_id, category.as_deref(), None, &display);
                if sticker_flag {
                    owned_sticker_texts.insert(display.clone());
                } else {
                    owned_emote_texts.insert(display.clone());
                }
                let sub = if sticker_flag { "Sticker Emote" } else { "Phrase Emote" };
                (display, Some(sub.to_string()), None)
            }
            _ => (
                fallback_name(&kind, &item_id, variant.as_deref()),
                Some(kind.clone()),
                None,
            ),
        };

        if let Some(obj) = item.as_object_mut() {
            obj.insert("display_name".to_string(), serde_json::Value::String(display_name));
            if let Some(sub) = subtitle {
                obj.insert("subtitle".to_string(), serde_json::Value::String(sub));
            }
            if let Some(card) = resolved_card {
                obj.insert("card_name".to_string(), serde_json::Value::String(card));
            }
            for (k, v) in extra_fields {
                obj.insert(k, v);
            }
            obj.insert("owned".to_string(), serde_json::Value::Bool(true));
            obj.insert("is_sticker".to_string(), serde_json::Value::Bool(sticker_flag));
            if let Some(date) = release_date {
                obj.insert("released_at".to_string(), serde_json::Value::String(date));
            }
        }
        enriched.push(item);
    }

    // Catalog (unowned) entries.
    let basic_ids: HashSet<String> = catalog
        .avatar_catalog
        .iter()
        .filter(|(id, _)| id.starts_with("Avatar_Basic_"))
        .map(|(id, _)| id.clone())
        .collect();
    for (id, name) in &catalog.avatar_catalog {
        if owned_avatars.contains(id) {
            continue;
        }
        // Older non-Basic keys often alias the exact same avatar as an
        // Avatar_Basic_* entry; keep only the canonical entry.
        if !id.starts_with("Avatar_Basic_") && basic_ids.contains(&format!("Avatar_Basic_{id}")) {
            continue;
        }
        if let Some(available) = available_avatars {
            if !available.contains(id) {
                continue;
            }
        }
        enriched.push(item_json("avatar", id, name, "Avatar", false, None));
    }
    let mut seen_pet_names: HashSet<String> = owned_pet_names.clone();
    for (key, name) in &catalog.pet_catalog {
        let item_id = format!("catalog:pet:{key}");
        if owned_pets.contains(key) || !seen_pet_names.insert(name.clone()) {
            continue;
        }
        let mut item = item_json("pet", &item_id, name, "Companion Pet", false, None);
        if let Some(date) = find_release_date(&item_id, Some(name), set_dates) {
            item["released_at"] = serde_json::Value::String(date);
        }
        enriched.push(item);
    }
    let mut seen_sleeve_names: HashSet<String> = owned_sleeve_names.clone();
    for (id, name) in &catalog.sleeve_catalog {
        if owned_sleeves.contains(id) || owned_sleeves.contains(&id.to_lowercase()) {
            continue;
        }
        if !seen_sleeve_names.insert(name.clone()) {
            continue;
        }
        let mut item = item_json("sleeve", id, name, "Card Sleeve", false, None);
        if let Some(date) = find_release_date(id, Some(name), set_dates) {
            item["released_at"] = serde_json::Value::String(date);
        }
        enriched.push(item);
    }
    let mut seen_title_names: HashSet<String> = owned_title_names.clone();
    for (key, name) in &catalog.title_catalog {
        if owned_titles.contains(key) || !seen_title_names.insert(name.clone()) {
            continue;
        }
        enriched.push(item_json(
            "title",
            &format!("catalog:title:{key}"),
            name,
            "Player Title",
            false,
            Some(key),
        ));
    }
    let mut seen_emote_texts: HashSet<String> = owned_emote_texts.clone();
    for (key, text) in &catalog.emote_catalog {
        if owned_emotes.contains(key) || !seen_emote_texts.insert(text.clone()) {
            continue;
        }
        enriched.push(item_json(
            "emote",
            &format!("catalog:emote:{key}"),
            text,
            "Phrase Emote",
            false,
            Some(key),
        ));
    }
    let mut seen_sticker_texts: HashSet<String> = owned_sticker_texts.clone();
    for (key, text) in &catalog.sticker_catalog {
        if owned_emotes.contains(key) || !seen_sticker_texts.insert(text.clone()) {
            continue;
        }
        let mut item = item_json(
            "emote",
            &format!("catalog:sticker:{key}"),
            text,
            "Sticker Emote",
            false,
            Some(key),
        );
        item["is_sticker"] = serde_json::Value::Bool(true);
        enriched.push(item);
    }

    if let Some(obj) = value.as_object_mut() {
        obj.insert("items".to_string(), serde_json::Value::Array(enriched));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fallback_names_are_human_readable() {
        assert_eq!(fallback_name("avatar", "Avatar_Basic_Kilo_EOE", None), "Kilo");
        assert_eq!(fallback_name("sleeve", "Cardback_Winter2025", None), "Winter 2025");
        assert_eq!(fallback_name("emote", "Phrase_Basic_Hello", None), "Hello");
        assert_eq!(fallback_name("title", "Title_TRK_OfBorg", None), "TRK Of Borg");
    }

    #[test]
    fn emote_names_trim_suffixes() {
        assert_eq!(clean_emote_name("\"Giddyup!\" Phrase Emote"), "Giddyup!");
        assert_eq!(clean_emote_name("Teferi Sticker Emote"), "Teferi");
    }

    #[test]
    fn release_dates_resolve_from_set_tokens() {
        let mut dates = HashMap::new();
        dates.insert("BLB".to_string(), "2024-08-02".to_string());
        dates.insert("ELD".to_string(), "2019-10-04".to_string());
        assert_eq!(
            find_release_date("BLB_Mastery.Level1", Some("Whiskervale Duelist"), &dates),
            Some("2024-08-02".to_string())
        );
        assert_eq!(
            find_release_date("CardBack_Basic_AllAccess_ELD", Some("All Access Sleeve"), &dates),
            Some("2019-10-04".to_string())
        );
        assert_eq!(find_release_date("CardBack_Unknown_123", None, &dates), None);
    }

    #[tokio::test]
    async fn live_catalog_enriches_known_cosmetics_when_available() {
        if crate::client_loc::find_client_loc_db().is_none() {
            return;
        }
        let mut dates = HashMap::new();
        dates.insert("BLB".to_string(), "2024-08-02".to_string());
        let mut v = serde_json::json!({
            "items": [
                {"kind":"avatar","item_id":"Avatar_Basic_Kilo_EOE","art_id":null,"variant":null,"name":null,"category":null,"loc_key":null,"card_name":null},
                {"kind":"title","item_id":"Title_TRK_OfBorg","art_id":null,"variant":null,"name":null,"category":null,"loc_key":"Titles/TRK/OfBorg","card_name":null},
                {"kind":"pet","item_id":"BLB_Mastery.Level1","art_id":null,"variant":"Level1","name":"BLB_Mastery","category":null,"loc_key":null,"card_name":null},
                {"kind":"style","item_id":"102626.DA","art_id":102626,"variant":"DA","name":null,"category":null,"loc_key":null,"card_name":null},
                {"kind":"emote","item_id":"Phrase_Basic_GoodGame","art_id":null,"variant":null,"name":null,"category":"GoodGame","loc_key":null,"card_name":null},
                {"kind":"emote","item_id":"Sticker_HOB_Jimothy","art_id":null,"variant":null,"name":null,"category":"HOB_Stickers","loc_key":null,"card_name":null}
            ]
        });
        enrich_cosmetics_json(&mut v, &dates, None).await;
        let items = v["items"].as_array().unwrap();
        assert_eq!(items[0]["display_name"], "Kilo, Apogee Mind");
        assert_eq!(items[0]["owned"], true);
        assert_eq!(items[1]["display_name"], "Of Borg");
        assert_eq!(items[2]["display_name"], "Whiskervale Duelist");
        assert_eq!(items[2]["released_at"], "2024-08-02");
        assert_eq!(items[3]["display_name"], "Elfsworn Giant");
        assert_eq!(items[3]["style_set_code"], "FDN");
        assert_eq!(items[4]["display_name"], "Good Game.");
        assert_eq!(items[4]["is_sticker"], false);
        assert_eq!(items[5]["is_sticker"], true);
        assert_eq!(items[5]["display_name"], "Jimothy");
        // Owned aliases and unavailable art must not create duplicates.
        let catalog_avatars: Vec<_> = items
            .iter()
            .filter(|i| i["kind"] == "avatar" && i["owned"] == false)
            .collect();
        assert!(!catalog_avatars.is_empty());
        let ids: Vec<_> = catalog_avatars
            .iter()
            .filter_map(|i| i["item_id"].as_str())
            .collect();
        let unique: HashSet<_> = ids.iter().copied().collect();
        assert_eq!(ids.len(), unique.len());
        let all_ids: HashSet<&str> = items
            .iter()
            .filter_map(|i| i["item_id"].as_str())
            .collect();
        for id in &ids {
            if !id.starts_with("Avatar_Basic_") {
                assert!(!all_ids.contains(format!("Avatar_Basic_{id}").as_str()));
            }
        }
        assert!(items.iter().any(|i| i["owned"] == false && i["kind"] == "pet"));
    }
}
