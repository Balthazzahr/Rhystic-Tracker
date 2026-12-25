//! Tauri IPC commands for the Draft section and Test Environment–only
//! Draft Simulator.

use crate::db::DatabaseManager;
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
