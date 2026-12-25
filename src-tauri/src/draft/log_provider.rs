//! Arena `Player.log` draft event parser.
//!
//! Line format provenance (MIT-licensed open-source references:
//! `bstaple1/MTGA_Draft_17Lands` and `andreagrandi/draftomen`):
//! - `fixture-verified`:
//!   - `EventJoin` (`EventName`)
//!   - `BotDraftDraftStatus` / `BotDraftDraftPick` (`DraftId`, `EventName`,
//!     `DraftStatus`, 0-based `PackNumber`/`PickNumber`, `DraftPack`, `PickedCards`)
//!   - `BotDraft_DraftPick` (`CardId` / `CardIds`)
//!   - `Draft.Notify` (`draftId`, 1-based `SelfPack`/`SelfPick`, comma-separated `PackCards`)
//!   - `EventPlayerDraftMakePick` (`DraftId`, `Pack`, `Pick`, `GrpId` / `GrpIds`)
//! - `provisional` (flagged until confirmed in a live Arena capture):
//!   - `Draft.Notify` with `NumCardsToPick` / `PickTwoDraft` event naming
//!   - `Draft_CompleteDraft` / `EventPlayerDraftComplete` completion markers

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum FormatVerification {
    FixtureVerified,
    Provisional,
}

impl FormatVerification {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::FixtureVerified => "fixture-verified",
            Self::Provisional => "provisional",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum DraftFormat {
    PremierDraft,
    QuickDraft,
    TraditionalDraft,
    PickTwoDraft,
    Unknown,
}

impl DraftFormat {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PremierDraft => "Premier Draft",
            Self::QuickDraft => "Quick Draft",
            Self::TraditionalDraft => "Traditional Draft",
            Self::PickTwoDraft => "Pick Two Draft",
            Self::Unknown => "Unknown Draft",
        }
    }

    pub fn from_event_name(event_name: &str) -> Self {
        let lower = event_name.to_ascii_lowercase();
        if lower.contains("picktwo") || lower.contains("pick_two") || lower.contains("pick2") {
            Self::PickTwoDraft
        } else if lower.contains("quickdraft") || lower.contains("botdraft") {
            Self::QuickDraft
        } else if lower.contains("premierdraft") {
            Self::PremierDraft
        } else if lower.contains("traddraft") || lower.contains("traditionaldraft") {
            Self::TraditionalDraft
        } else {
            Self::Unknown
        }
    }
}

/// Extract a 2..=6 char uppercase set code from Arena event names like
/// `QuickDraft_TRK_20261201`, `PremierDraft_DSK_20240924`, `PickTwoDraft_TRK`.
pub fn extract_set_code_from_event(event_name: &str) -> Option<String> {
    let parts: Vec<&str> = event_name.split('_').collect();
    for part in parts.iter().skip(1) {
        let up = part.trim().to_ascii_uppercase();
        if (2..=5).contains(&up.len())
            && up.chars().all(|c| c.is_ascii_alphanumeric())
            && up.chars().any(|c| c.is_ascii_alphabetic())
            && !matches!(up.as_str(), "BO1" | "BO3" | "DRAFT" | "EVENT" | "HUMAN" | "BOT")
        {
            return Some(up);
        }
    }
    None
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DraftLogEvent {
    EventJoined {
        event_name: String,
        set_code: Option<String>,
        format: DraftFormat,
        verification: FormatVerification,
    },
    PackPresented {
        draft_id: Option<String>,
        event_name: Option<String>,
        set_code: Option<String>,
        format: DraftFormat,
        /// 1-based pack number (normalized from 0-based BotDraft or 1-based HumanDraft).
        pack_number: u8,
        /// 1-based pick number.
        pick_number: u8,
        /// Expected cards to pick from this pack (1 normally, 2 for Pick Two).
        picks_per_step: u8,
        pack_grp_ids: Vec<u32>,
        /// Optional authoritative picked pool (BotDraft responses include `PickedCards`).
        picked_pool: Option<Vec<u32>>,
        verification: FormatVerification,
    },
    PickSubmitted {
        draft_id: Option<String>,
        pack_number: Option<u8>,
        pick_number: Option<u8>,
        picked_grp_ids: Vec<u32>,
        verification: FormatVerification,
    },
    DraftCompleted {
        draft_id: Option<String>,
        event_name: Option<String>,
        picked_pool: Option<Vec<u32>>,
        verification: FormatVerification,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DraftLogParseOutcome {
    Parsed(DraftLogEvent),
    Ignored {
        reason: String,
        verification: Option<FormatVerification>,
    },
    Error {
        reason: String,
        verification: Option<FormatVerification>,
    },
}

fn extract_json_slice(line: &str) -> Option<&str> {
    let start = line.find('{')?;
    let end = line.rfind('}')?;
    if end >= start {
        Some(&line[start..=end])
    } else {
        None
    }
}

fn parse_u32_value(v: &Value) -> Option<u32> {
    if let Some(n) = v.as_u64() {
        u32::try_from(n).ok().filter(|&x| x > 0)
    } else if let Some(s) = v.as_str() {
        s.trim().parse::<u32>().ok().filter(|&x| x > 0)
    } else {
        None
    }
}

fn parse_u32_array(v: &Value) -> Vec<u32> {
    match v {
        Value::Array(arr) => arr.iter().filter_map(parse_u32_value).collect(),
        Value::String(s) => s
            .split(',')
            .filter_map(|tok| tok.trim().parse::<u32>().ok().filter(|&x| x > 0))
            .collect(),
        _ => Vec::new(),
    }
}

fn unwrap_payload<'a>(root: &'a Value) -> &'a Value {
    // Some Arena logs wrap JSON inside a `Payload` object or JSON-encoded string.
    if let Some(p) = root.get("Payload") {
        if p.is_object() {
            return p;
        }
    }
    if let Some(p) = root.get("payload") {
        if p.is_object() {
            return p;
        }
    }
    root
}

fn get_str<'a>(obj: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for k in keys {
        if let Some(s) = obj.get(*k).and_then(|v| v.as_str()) {
            let t = s.trim();
            if !t.is_empty() {
                return Some(t);
            }
        }
    }
    None
}

fn get_u8(obj: &Value, keys: &[&str]) -> Option<u8> {
    for k in keys {
        if let Some(n) = obj.get(*k).and_then(|v| v.as_u64()) {
            if let Ok(b) = u8::try_from(n) {
                return Some(b);
            }
        }
    }
    None
}

/// Quickly checks if a `Player.log` line is relevant to drafting so non-draft
/// lines incur near-zero overhead.
pub fn is_draft_related_line(line: &str) -> bool {
    line.contains("Draft.Notify")
        || line.contains("BotDraft")
        || line.contains("EventPlayerDraftMakePick")
        || line.contains("Draft_CompleteDraft")
        || line.contains("EventPlayerDraftComplete")
        || (line.contains("EventJoin") && line.to_ascii_lowercase().contains("draft"))
}

pub fn parse_draft_log_line(line: &str) -> DraftLogParseOutcome {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return DraftLogParseOutcome::Ignored {
            reason: "empty line".to_string(),
            verification: None,
        };
    }

    if !is_draft_related_line(trimmed) {
        return DraftLogParseOutcome::Ignored {
            reason: "non-draft log line".to_string(),
            verification: None,
        };
    }

    let Some(json_str) = extract_json_slice(trimmed) else {
        return DraftLogParseOutcome::Error {
            reason: "draft line missing JSON payload".to_string(),
            verification: None,
        };
    };

    let root: Value = match serde_json::from_str(json_str) {
        Ok(v) => v,
        Err(e) => {
            return DraftLogParseOutcome::Error {
                reason: format!("invalid draft JSON: {e}"),
                verification: None,
            };
        }
    };

    // Unwrap stringified `Payload` if present (Arena occasionally double-encodes BotDraft payloads).
    let owned_payload: Option<Value> = root
        .get("Payload")
        .or_else(|| root.get("payload"))
        .and_then(|v| v.as_str())
        .and_then(|s| serde_json::from_str::<Value>(s).ok());
    let obj = owned_payload.as_ref().unwrap_or_else(|| unwrap_payload(&root));

    // 1. Human draft pack notification: Draft.Notify
    if trimmed.contains("Draft.Notify") {
        let draft_id = get_str(obj, &["draftId", "DraftId"]).map(str::to_string);
        let self_pack = get_u8(obj, &["SelfPack", "selfPack"]);
        let self_pick = get_u8(obj, &["SelfPick", "selfPick"]);
        let num_to_pick = get_u8(obj, &["NumCardsToPick", "numCardsToPick"]);
        let pack_grp_ids = obj
            .get("PackCards")
            .or_else(|| obj.get("packCards"))
            .map(parse_u32_array)
            .unwrap_or_default();

        let (Some(pack_number), Some(pick_number)) = (self_pack, self_pick) else {
            return DraftLogParseOutcome::Error {
                reason: "Draft.Notify missing SelfPack or SelfPick".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        };
        if pack_grp_ids.is_empty() {
            return DraftLogParseOutcome::Ignored {
                reason: "Draft.Notify had empty PackCards".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        }
        let picks_per_step = num_to_pick.unwrap_or(1).max(1);
        let verification = if num_to_pick.is_some() {
            FormatVerification::Provisional
        } else {
            FormatVerification::FixtureVerified
        };
        let format = if picks_per_step == 2 {
            DraftFormat::PickTwoDraft
        } else {
            DraftFormat::Unknown
        };
        return DraftLogParseOutcome::Parsed(DraftLogEvent::PackPresented {
            draft_id,
            event_name: None,
            set_code: None,
            format,
            pack_number,
            pick_number,
            picks_per_step,
            pack_grp_ids,
            picked_pool: None,
            verification,
        });
    }

    // 2. Human draft pick submission: EventPlayerDraftMakePick
    if trimmed.contains("EventPlayerDraftMakePick") {
        let draft_id = get_str(obj, &["DraftId", "draftId"]).map(str::to_string);
        let pack_number = get_u8(obj, &["Pack", "pack"]);
        let pick_number = get_u8(obj, &["Pick", "pick"]);
        let mut picked = obj
            .get("GrpIds")
            .or_else(|| obj.get("grpIds"))
            .map(parse_u32_array)
            .unwrap_or_default();
        if picked.is_empty() {
            if let Some(single) = obj
                .get("GrpId")
                .or_else(|| obj.get("grpId"))
                .and_then(parse_u32_value)
            {
                picked.push(single);
            }
        }
        if picked.is_empty() {
            return DraftLogParseOutcome::Error {
                reason: "EventPlayerDraftMakePick missing GrpIds/GrpId".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        }
        let verification = if picked.len() > 1 {
            FormatVerification::Provisional
        } else {
            FormatVerification::FixtureVerified
        };
        return DraftLogParseOutcome::Parsed(DraftLogEvent::PickSubmitted {
            draft_id,
            pack_number,
            pick_number,
            picked_grp_ids: picked,
            verification,
        });
    }

    // 3. Human draft completion: Draft_CompleteDraft / EventPlayerDraftComplete
    if trimmed.contains("Draft_CompleteDraft") || trimmed.contains("EventPlayerDraftComplete") {
        let draft_id = get_str(obj, &["DraftId", "draftId"]).map(str::to_string);
        let event_name = get_str(obj, &["EventName", "eventName", "InternalEventName"]).map(str::to_string);
        return DraftLogParseOutcome::Parsed(DraftLogEvent::DraftCompleted {
            draft_id,
            event_name,
            picked_pool: None,
            verification: FormatVerification::Provisional,
        });
    }

    // 4. BotDraft pick request (outgoing): ==> BotDraft_DraftPick / BotDraftDraftPick with CardId/CardIds
    if (trimmed.contains("BotDraft_DraftPick") || trimmed.contains("==> BotDraft"))
        && obj.get("DraftPack").is_none()
        && obj.get("DraftStatus").is_none()
    {
        let draft_id = get_str(obj, &["DraftId", "draftId"]).map(str::to_string);
        let mut picked = obj
            .get("CardIds")
            .or_else(|| obj.get("GrpIds"))
            .map(parse_u32_array)
            .unwrap_or_default();
        if picked.is_empty() {
            if let Some(single) = obj
                .get("CardId")
                .or_else(|| obj.get("GrpId"))
                .and_then(parse_u32_value)
            {
                picked.push(single);
            }
        }
        if picked.is_empty() {
            return DraftLogParseOutcome::Ignored {
                reason: "BotDraft request had no CardId/CardIds".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        }
        // BotDraft request PackNumber/PickNumber are 0-based when present.
        let pack_number = get_u8(obj, &["PackNumber"]).map(|v| v.saturating_add(1));
        let pick_number = get_u8(obj, &["PickNumber"]).map(|v| v.saturating_add(1));
        return DraftLogParseOutcome::Parsed(DraftLogEvent::PickSubmitted {
            draft_id,
            pack_number,
            pick_number,
            picked_grp_ids: picked,
            verification: FormatVerification::FixtureVerified,
        });
    }

    // 5. BotDraft status/pack response (incoming): BotDraftDraftStatus / <== BotDraftDraftPick
    if trimmed.contains("BotDraft") {
        let draft_id = get_str(obj, &["DraftId", "draftId"]).map(str::to_string);
        let event_name = get_str(obj, &["EventName", "InternalEventName"]).map(str::to_string);
        let set_code = event_name.as_deref().and_then(extract_set_code_from_event);
        let status = get_str(obj, &["DraftStatus"]).unwrap_or("");
        let picked_pool = obj.get("PickedCards").map(parse_u32_array);

        if status.eq_ignore_ascii_case("DraftComplete") || status.eq_ignore_ascii_case("Completed") {
            return DraftLogParseOutcome::Parsed(DraftLogEvent::DraftCompleted {
                draft_id,
                event_name,
                picked_pool,
                verification: FormatVerification::FixtureVerified,
            });
        }

        let pack_grp_ids = obj.get("DraftPack").map(parse_u32_array).unwrap_or_default();
        let pack_raw = get_u8(obj, &["PackNumber"]);
        let pick_raw = get_u8(obj, &["PickNumber"]);
        if pack_grp_ids.is_empty() {
            return DraftLogParseOutcome::Ignored {
                reason: format!("BotDraft status '{status}' had empty DraftPack"),
                verification: Some(FormatVerification::FixtureVerified),
            };
        }
        let (Some(pack0), Some(pick0)) = (pack_raw, pick_raw) else {
            return DraftLogParseOutcome::Error {
                reason: "BotDraft response missing PackNumber or PickNumber".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        };
        let picks_per_step = get_u8(obj, &["NumCardsToPick"]).unwrap_or(1).max(1);
        return DraftLogParseOutcome::Parsed(DraftLogEvent::PackPresented {
            draft_id,
            event_name,
            set_code,
            format: DraftFormat::QuickDraft,
            // Normalize 0-based BotDraft indices to 1-based.
            pack_number: pack0.saturating_add(1),
            pick_number: pick0.saturating_add(1),
            picks_per_step,
            pack_grp_ids,
            picked_pool,
            verification: FormatVerification::FixtureVerified,
        });
    }

    // 6. EventJoin
    if trimmed.contains("EventJoin") {
        let Some(event_name) = get_str(obj, &["EventName", "InternalEventName", "eventName"]) else {
            return DraftLogParseOutcome::Ignored {
                reason: "EventJoin missing EventName".to_string(),
                verification: Some(FormatVerification::FixtureVerified),
            };
        };
        let format = DraftFormat::from_event_name(event_name);
        let set_code = extract_set_code_from_event(event_name);
        let verification = if format == DraftFormat::PickTwoDraft {
            FormatVerification::Provisional
        } else {
            FormatVerification::FixtureVerified
        };
        return DraftLogParseOutcome::Parsed(DraftLogEvent::EventJoined {
            event_name: event_name.to_string(),
            set_code,
            format,
            verification,
        });
    }

    DraftLogParseOutcome::Ignored {
        reason: "unrecognized draft log line".to_string(),
        verification: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bot_draft_pack_and_normalizes_indices() {
        let line = r#"[UnityCrossThreadLogger]<== BotDraftDraftPick {"DraftId":"00000000-0000-0000-0000-000000000001","EventName":"QuickDraft_TRK_20261201","DraftStatus":"PickNext","PackNumber":0,"PickNumber":0,"DraftPack":["91001","91002","91003"],"PickedCards":[]}"#;
        let out = parse_draft_log_line(line);
        match out {
            DraftLogParseOutcome::Parsed(DraftLogEvent::PackPresented {
                pack_number,
                pick_number,
                pack_grp_ids,
                format,
                set_code,
                verification,
                ..
            }) => {
                assert_eq!(pack_number, 1);
                assert_eq!(pick_number, 1);
                assert_eq!(pack_grp_ids, vec![91001, 91002, 91003]);
                assert_eq!(format, DraftFormat::QuickDraft);
                assert_eq!(set_code.as_deref(), Some("TRK"));
                assert_eq!(verification, FormatVerification::FixtureVerified);
            }
            other => panic!("unexpected parse result: {other:?}"),
        }
    }

    #[test]
    fn parses_human_draft_notify_and_pick_two_submission() {
        let notify = r#"[UnityCrossThreadLogger]Draft.Notify {"draftId":"d-1","SelfPack":1,"SelfPick":2,"NumCardsToPick":2,"PackCards":"91010,91011,91012,91013"}"#;
        match parse_draft_log_line(notify) {
            DraftLogParseOutcome::Parsed(DraftLogEvent::PackPresented {
                pack_number,
                pick_number,
                picks_per_step,
                pack_grp_ids,
                format,
                verification,
                ..
            }) => {
                assert_eq!(pack_number, 1);
                assert_eq!(pick_number, 2);
                assert_eq!(picks_per_step, 2);
                assert_eq!(pack_grp_ids, vec![91010, 91011, 91012, 91013]);
                assert_eq!(format, DraftFormat::PickTwoDraft);
                assert_eq!(verification, FormatVerification::Provisional);
            }
            other => panic!("unexpected: {other:?}"),
        }

        let pick = r#"[UnityCrossThreadLogger]==> EventPlayerDraftMakePick {"DraftId":"d-1","Pack":1,"Pick":2,"GrpIds":[91010,91011]}"#;
        match parse_draft_log_line(pick) {
            DraftLogParseOutcome::Parsed(DraftLogEvent::PickSubmitted {
                picked_grp_ids,
                verification,
                ..
            }) => {
                assert_eq!(picked_grp_ids, vec![91010, 91011]);
                assert_eq!(verification, FormatVerification::Provisional);
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn reports_error_on_malformed_draft_json_and_ignores_non_draft() {
        let bad = r#"[UnityCrossThreadLogger]Draft.Notify {not valid json"#;
        assert!(matches!(parse_draft_log_line(bad), DraftLogParseOutcome::Error { .. }));

        let unrelated = r#"[UnityCrossThreadLogger]Client.SceneChange {"toSceneName":"Home"}"#;
        assert!(matches!(parse_draft_log_line(unrelated), DraftLogParseOutcome::Ignored { .. }));
    }
}
