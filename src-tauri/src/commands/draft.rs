//! Tauri IPC commands for the Draft section and Test Environment–only
//! Draft Simulator.

use crate::db::DatabaseManager;
use crate::draft::deck_builder::{self, DraftDeckBuildView};
use crate::draft::history::{self, DraftReplayDetail, DraftSessionSummary};
use crate::draft::ratings::{
    self, CardInspectorDraftRating, DraftRatingsDatasetSummary, PackEvaluationView,
};
use crate::draft::simulator::{DraftRuntime, DraftSimStatus, SimScenario};
use crate::draft::{DraftStateView, MemoryTestMode};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

fn ensure_test_env() -> Result<(), String> {
    if DatabaseManager::resolve_env() == "production" {
        return Err("Draft Test Panel is strictly disabled in production".to_string());
    }
    Ok(())
}

async fn init_db() -> Result<Arc<DatabaseManager>, String> {
    DatabaseManager::init()
        .await
        .map(Arc::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_draft_state(
    draft_rt: State<'_, Arc<DraftRuntime>>,
) -> Result<DraftStateView, String> {
    let db = init_db().await?;
    Ok(draft_rt.get_state_view(&db).await)
}

#[tauri::command]
pub async fn get_draft_sim_status(
    draft_rt: State<'_, Arc<DraftRuntime>>,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    Ok(draft_rt.get_sim_status(&db).await)
}

#[tauri::command]
pub async fn draft_sim_start(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
    scenario: SimScenario,
    memory_mode: MemoryTestMode,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    let app_handle = app.clone();
    draft_rt
        .start_sim(scenario, memory_mode, db, move || {
            let _ = app_handle.emit("draft-state-updated", ());
        })
        .await
}

#[tauri::command]
pub async fn draft_sim_pick(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
    grp_ids: Vec<u32>,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    let status = draft_rt.submit_pick(grp_ids, &db).await?;
    let _ = app.emit("draft-state-updated", ());
    Ok(status)
}

#[tauri::command]
pub async fn draft_sim_set_auto(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
    enabled: bool,
    delay_ms: Option<u64>,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    let app_handle = app.clone();
    draft_rt
        .inner()
        .set_auto(enabled, delay_ms.unwrap_or(900), db, move || {
            let _ = app_handle.emit("draft-state-updated", ());
        })
        .await
}

#[tauri::command]
pub async fn draft_sim_set_memory_mode(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
    memory_mode: MemoryTestMode,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    draft_rt.set_memory_mode(memory_mode, &db).await;
    let _ = app.emit("draft-state-updated", ());
    Ok(draft_rt.get_sim_status(&db).await)
}

#[tauri::command]
pub async fn draft_sim_reset(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
) -> Result<DraftSimStatus, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    draft_rt.reset().await;
    let _ = app.emit("draft-state-updated", ());
    Ok(draft_rt.get_sim_status(&db).await)
}

#[tauri::command]
pub async fn get_draft_pack_evaluation(
    draft_rt: State<'_, Arc<DraftRuntime>>,
    color_filter: Option<String>,
) -> Result<PackEvaluationView, String> {
    let db = init_db().await?;
    let state = draft_rt.get_state_view(&db).await;
    let set_code = state.set_code.as_deref().unwrap_or("TRK");
    let cf = color_filter.as_deref().unwrap_or("ALL");
    Ok(ratings::evaluate_pack_from_db(
        &db,
        set_code,
        &state.format,
        cf,
        state.pack_number.max(1),
        &state.current_pack,
        &state.picked_pool,
    )
    .await)
}

#[tauri::command]
pub async fn get_draft_datasets_status() -> Result<Vec<DraftRatingsDatasetSummary>, String> {
    let db = init_db().await?;
    Ok(ratings::list_cached_datasets(&db).await)
}

#[tauri::command]
pub async fn save_draft_ratings_dataset(
    app: AppHandle,
    json_payload: String,
    source_sha256: Option<String>,
) -> Result<DraftRatingsDatasetSummary, String> {
    let db = init_db().await?;
    let summary =
        ratings::ingest_dataset_json(&db, &json_payload, source_sha256.as_deref(), false).await?;
    let _ = app.emit("draft-state-updated", ());
    Ok(summary)
}

#[tauri::command]
pub async fn get_card_draft_ratings(
    grp_id: Option<u32>,
    card_name: Option<String>,
) -> Result<Vec<CardInspectorDraftRating>, String> {
    let db = init_db().await?;
    Ok(ratings::get_card_draft_ratings(&db, grp_id, card_name.as_deref()).await)
}

/// Resolve the newest N released standard expansion set codes. Used by the
/// Card Inspector "Smart" default for Draft Analytics.
pub async fn latest_standard_expansions_for_pool(
    pool: &sqlx::Pool<sqlx::Sqlite>,
    limit: i64,
) -> Result<Vec<String>, String> {
    let safe_limit = limit.clamp(1, 20);
    sqlx::query_scalar::<_, String>(
        r#"
        SELECT UPPER(set_code)
        FROM sets_metadata
        WHERE LOWER(COALESCE(set_type, '')) = 'expansion'
          AND released_at IS NOT NULL
          AND TRIM(released_at) != ''
          AND date(released_at) <= date('now')
        ORDER BY date(released_at) DESC, UPPER(set_code) ASC
        LIMIT ?
        "#,
    )
    .bind(safe_limit)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_latest_standard_expansions(limit: Option<u32>) -> Result<Vec<String>, String> {
    let db = init_db().await?;
    latest_standard_expansions_for_pool(db.pool(), limit.unwrap_or(3) as i64).await
}

#[tauri::command]
pub async fn draft_seed_test_ratings(
    app: AppHandle,
    draft_rt: State<'_, Arc<DraftRuntime>>,
    expansion: Option<String>,
) -> Result<DraftRatingsDatasetSummary, String> {
    ensure_test_env()?;
    let db = init_db().await?;
    let exp = match expansion {
        Some(e) if !e.trim().is_empty() => e,
        _ => draft_rt
            .get_state_view(&db)
            .await
            .set_code
            .unwrap_or_else(|| "TRK".to_string()),
    };
    let summary = ratings::seed_test_sample_ratings(&db, &exp).await?;
    let _ = app.emit("draft-state-updated", ());
    Ok(summary)
}

#[tauri::command]
pub async fn open_draft_overlay_window(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(existing) = app.get_webview_window("live-draft-overlay") {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_focus();
        return Ok(());
    }

    let settings = crate::settings::load_settings();
    let (x, y, width, height) = crate::commands::hud::resolve_overlay_bounds(
        &app,
        settings.draft_overlay_position,
        settings.draft_overlay_size,
        440.0,
        660.0,
        320.0,
        380.0,
    );

    let window = tauri::WebviewWindowBuilder::new(
        &app,
        "live-draft-overlay",
        tauri::WebviewUrl::App("index.html#/overlay/draft".into()),
    )
    .title("Rhystic Tracker — Live Draft Overlay")
    .inner_size(width, height)
    .min_inner_size(320.0, 380.0)
    .resizable(true)
    .always_on_top(true)
    .decorations(false)
    .visible(false)
    .skip_taskbar(true)
    .devtools(true)
    .position(x, y)
    .build()
    .map_err(|e| e.to_string())?;

    crate::commands::hud::configure_linux_overlay_window(&window);
    window.show().map_err(|e| e.to_string())?;
    let _ = window.set_always_on_top(true);
    Ok(())
}

#[tauri::command]
pub async fn save_draft_overlay_bounds(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let mut settings = crate::settings::load_settings();
    settings.draft_overlay_position = Some((x, y));
    settings.draft_overlay_size = Some((width.max(1.0), height.max(1.0)));
    crate::settings::save_settings(&settings)
}

#[tauri::command]
pub async fn close_draft_overlay_window(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(existing) = app.get_webview_window("live-draft-overlay") {
        let _ = existing.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn focus_main_window_draft(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.show();
        let _ = main_win.unminimize();
        let _ = main_win.set_focus();
    }
    let _ = app.emit("navigate-to-draft", ());
    Ok(())
}

#[tauri::command]
pub async fn get_draft_history(limit: Option<i64>) -> Result<Vec<DraftSessionSummary>, String> {
    let db = init_db().await?;
    history::list_draft_history(&db, limit.unwrap_or(50)).await
}

#[tauri::command]
pub async fn get_draft_replay(draft_id: String) -> Result<DraftReplayDetail, String> {
    let db = init_db().await?;
    history::get_draft_replay(&db, &draft_id).await
}

#[tauri::command]
pub async fn delete_draft_session(app: AppHandle, draft_id: String) -> Result<(), String> {
    let db = init_db().await?;
    history::delete_draft_session(&db, &draft_id).await?;
    let _ = app.emit("draft-state-updated", ());
    Ok(())
}

#[tauri::command]
pub async fn build_draft_deck(
    draft_rt: State<'_, Arc<DraftRuntime>>,
    draft_id: Option<String>,
    color_pair: Option<String>,
    allow_splash: Option<bool>,
    total_lands: Option<u8>,
) -> Result<DraftDeckBuildView, String> {
    let db = init_db().await?;
    let (set_code, format, pool) = if let Some(did) = draft_id.filter(|s| !s.trim().is_empty()) {
        deck_builder::load_saved_pool_for_draft(&db, &did).await?
    } else {
        let state = draft_rt.get_state_view(&db).await;
        (
            state.set_code.unwrap_or_else(|| "TRK".to_string()),
            state.format,
            state.picked_pool,
        )
    };
    Ok(deck_builder::build_draft_deck_from_db(
        &db,
        &pool,
        &set_code,
        &format,
        color_pair.as_deref(),
        allow_splash.unwrap_or(false),
        total_lands,
    )
    .await)
}

#[tauri::command]
pub async fn save_built_draft_deck(
    draft_id: String,
    built_deck_json: String,
) -> Result<(), String> {
    let db = init_db().await?;
    deck_builder::save_built_deck_json(&db, &draft_id, &built_deck_json).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn latest_standard_expansions_filters_types_and_future_sets() {
        let db = DatabaseManager::init().await.expect("db init");
        for (code, name, offset_days, set_type) in [
            ("NEW1", "Newest Standard", "-1 day", "expansion"),
            ("NEW2", "Second Standard", "-2 days", "expansion"),
            ("NEW3", "Third Standard", "-3 days", "expansion"),
            ("OLD1", "Older Standard", "-9 days", "expansion"),
            ("CMD1", "Commander Set", "0 days", "commander"),
            ("SPG1", "Special Guest", "-0.5 days", "masterpiece"),
            ("FUT1", "Future Standard", "+10 days", "expansion"),
        ] {
            sqlx::query(
                "INSERT INTO sets_metadata (set_code, name, released_at, set_type, updated_at) \
                 VALUES (?, ?, datetime('now', ?), ?, datetime('now'))",
            )
            .bind(code)
            .bind(name)
            .bind(offset_days)
            .bind(set_type)
            .execute(db.pool())
            .await
            .unwrap();
        }
        let codes = latest_standard_expansions_for_pool(db.pool(), 3)
            .await
            .unwrap();
        assert_eq!(codes, vec!["NEW1", "NEW2", "NEW3"]);
    }
}
