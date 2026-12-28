//! Authoritative Mastery Pass track metadata.
//!
//! Arena's `GraphGetGraphState` payload only includes level nodes up to the
//! player's current progress, so the highest observed node is not the length of
//! the season track. This module is the source of truth for track lengths that
//! are known from the live client. Sets without bundled metadata are marked as
//! estimates so the UI can avoid presenting guessed values as fact.

use serde::{Deserialize, Serialize};

/// A single cached Mastery reward, shaped for the existing dashboard modal.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MasteryRewardItem {
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MasteryLevelRewards {
    pub level: u32,
    #[serde(default)]
    pub free: Vec<MasteryRewardItem>,
    #[serde(default)]
    pub premium: Vec<MasteryRewardItem>,
}

/// Curated track-length metadata for a single set's Mastery Pass.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MasterySetRule {
    pub set_code: &'static str,
    pub free_max_level: Option<u32>,
    pub premium_max_level: Option<u32>,
    /// Premium track continues with repeating bonus rewards after its max level.
    pub premium_bonus_levels: bool,
}

const SET_RULES: &[MasterySetRule] = &[
    MasterySetRule {
        set_code: "TRK",
        free_max_level: Some(72),
        premium_max_level: Some(80),
        premium_bonus_levels: true,
    },
    MasterySetRule {
        set_code: "FRA",
        free_max_level: Some(40),
        premium_max_level: None,
        premium_bonus_levels: false,
    },
];

const BUNDLED_SCHEDULES: &[(&str, &str)] = &[("TRK", include_str!("mastery_schedules/TRK.json"))];

/// Static reward schedule bundled for platforms/initial launches where the
/// live memory capture is unavailable. Captured memory data in SQLite takes
/// precedence once present.
pub fn bundled_mastery_rewards(set_code: &str) -> Option<Vec<MasteryLevelRewards>> {
    let code = set_code.trim().to_uppercase();
    let (_, json) = BUNDLED_SCHEDULES
        .iter()
        .find(|(set, _)| *set == code)?;
    serde_json::from_str(json).ok()
}

/// Validated progression update read from the persistent Mastery provider
/// (`PAPA.<MasteryPassProvider>._strategy._currentBpTrack`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MasteryProgressUpdate {
    pub set_code: String,
    pub pass_id: String,
    pub current_level: u32,
    pub current_xp: u32,
    pub xp_per_level: u32,
    pub claimed_levels: Vec<u32>,
    pub observed_max_level: u32,
    pub orbs: Option<u32>,
    pub expiration_time: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedMasteryTrack {
    pub free_max_level: u32,
    pub premium_max_level: u32,
    pub track_max_level: u32,
    pub track_metadata_verified: bool,
    pub premium_bonus_levels: bool,
}

fn estimate_track_max(current_level: u32, observed_max_level: u32) -> u32 {
    // Unknown sets get a conservative fallback that always extends past the
    // current level, without letting a truncated graph define the track.
    current_level
        .max(observed_max_level)
        .max(40)
        .max(current_level.saturating_add(10))
}

/// Resolve the display track for the selected pass tier.
///
/// `observed_max_level` is retained only as diagnostic input for unknown-set
/// fallback. Curated metadata always wins for known sets.
pub fn resolve_mastery_track(
    set_code: &str,
    is_premium: bool,
    current_level: u32,
    observed_max_level: u32,
) -> ResolvedMasteryTrack {
    let normalized = set_code.trim().to_uppercase();
    let rule = SET_RULES
        .iter()
        .find(|rule| rule.set_code.eq_ignore_ascii_case(&normalized));

    let estimated = estimate_track_max(current_level, observed_max_level);
    let free_known = rule.and_then(|r| r.free_max_level);
    let premium_known = rule.and_then(|r| r.premium_max_level);

    let free_max_level = free_known.unwrap_or(estimated);
    let premium_max_level = premium_known.unwrap_or_else(|| estimated.max(free_max_level));

    let selected_known = if is_premium { premium_known } else { free_known };
    let selected_max = if is_premium { premium_max_level } else { free_max_level };

    ResolvedMasteryTrack {
        free_max_level,
        premium_max_level,
        // Keep the current level visible even if the player is in bonus levels
        // beyond the curated track length.
        track_max_level: selected_max.max(current_level),
        track_metadata_verified: selected_known.is_some(),
        premium_bonus_levels: rule.map(|r| r.premium_bonus_levels).unwrap_or(false),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trk_uses_full_track_instead_of_observed_52() {
        let free = resolve_mastery_track("TRK", false, 52, 52);
        assert_eq!(free.free_max_level, 72);
        assert_eq!(free.premium_max_level, 80);
        assert_eq!(free.track_max_level, 72);
        assert!(free.track_metadata_verified);
        assert!(free.premium_bonus_levels);

        let premium = resolve_mastery_track("trk", true, 52, 52);
        assert_eq!(premium.free_max_level, 72);
        assert_eq!(premium.premium_max_level, 80);
        assert_eq!(premium.track_max_level, 80);
        assert!(premium.track_metadata_verified);
    }

    #[test]
    fn trk_premium_bonus_level_stays_visible_beyond_80() {
        let resolved = resolve_mastery_track("TRK", true, 83, 52);
        assert_eq!(resolved.premium_max_level, 80);
        assert_eq!(resolved.track_max_level, 83);
        assert!(resolved.premium_bonus_levels);
    }

    #[test]
    fn fra_corrects_old_44_floor_without_claiming_unknown_premium_length() {
        let free = resolve_mastery_track("FRA", false, 3, 3);
        assert_eq!(free.free_max_level, 40);
        assert_eq!(free.track_max_level, 40);
        assert!(free.track_metadata_verified);

        let premium = resolve_mastery_track("FRA", true, 3, 3);
        assert_eq!(premium.free_max_level, 40);
        assert_eq!(premium.premium_max_level, 40);
        assert!(!premium.track_metadata_verified);
    }

    #[test]
    fn bundled_trk_schedule_is_complete_for_offline_fallback() {
        let schedule = bundled_mastery_rewards("trk").expect("bundled TRK schedule");
        assert_eq!(schedule.len(), 80);
        assert_eq!(schedule[0].free[0].label, "TRK Booster Pack");
        assert_eq!(schedule[0].premium[0].label, "Malfunctioning Holodeck Card Style");
        assert_eq!(schedule[52].free[0].label, "TRK Booster Pack");
        assert!(schedule[72].premium[0].label.contains("SOS Booster Pack"));
        assert_eq!(schedule[79].premium[0].kind, "uncommon");
        assert!(bundled_mastery_rewards("NOPE").is_none());
    }

    #[test]
    fn unknown_set_gets_estimated_track_with_buffer() {
        let resolved = resolve_mastery_track("XYZ", true, 52, 52);
        assert_eq!(resolved.free_max_level, 62);
        assert_eq!(resolved.premium_max_level, 62);
        assert_eq!(resolved.track_max_level, 62);
        assert!(!resolved.track_metadata_verified);
    }
}
