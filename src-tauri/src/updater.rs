//! In-app updater commands (Tauri v2 updater).
//!
//! All update operations intentionally go through these Rust commands instead
//! of exposing the updater plugin commands directly to the webview. That lets
//! us enforce a hard environment guard: Test Environment builds, debug builds,
//! and any non-production `RHYSTIC_ENV` can never download or install an update
//! over the production installation.

use crate::db::DatabaseManager;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const RELEASES_URL: &str = "https://github.com/Balthazzahr/Rhystic-Tracker/releases";
const DEFAULT_ENDPOINT: &str =
    "https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest/download/latest.json";
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);

static DOWNLOAD_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

/// Pure guard used by both the runtime check and unit tests.
pub fn updates_enabled_for(env: &str, debug_build: bool) -> bool {
    !debug_build && env.eq_ignore_ascii_case("production")
}

/// Updates are only allowed in a non-debug production build.
pub fn updates_enabled() -> bool {
    updates_enabled_for(&DatabaseManager::resolve_env(), cfg!(debug_assertions))
}

fn disabled_reason() -> Option<String> {
    if !DatabaseManager::resolve_env().eq_ignore_ascii_case("production") {
        return Some("Updates are disabled in Test Environment".to_string());
    }
    if cfg!(debug_assertions) {
        return Some("Updates are disabled in development builds".to_string());
    }
    None
}

fn updater_endpoint() -> String {
    // Production builds (compiled with `production-env`) always use the
    // compiled-in GitHub Releases endpoint. Non-production-feature release
    // builds may override it for local end-to-end update testing.
    #[cfg(not(feature = "production-env"))]
    if let Ok(custom) = std::env::var("RHYSTIC_UPDATE_ENDPOINT") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    DEFAULT_ENDPOINT.to_string()
}

fn friendly_error(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("signature")
        || lower.contains("verify")
        || lower.contains("public key")
        || lower.contains("minisign")
        || lower.contains("untrusted")
    {
        return "Update signature verification failed. The download may be corrupted or tampered with."
            .to_string();
    }
    if lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("dns")
        || lower.contains("connect")
        || lower.contains("error sending request")
        || lower.contains("network")
    {
        return "Could not reach the update server. Check your internet connection and try again."
            .to_string();
    }
    if lower.contains("404") || lower.contains("not found") {
        return "No published update manifest was found yet. Please try again later.".to_string();
    }
    if lower.contains("permission")
        || lower.contains("denied")
        || lower.contains("read-only")
        || lower.contains("readonly")
    {
        return "Permission denied while installing the update. Check that the application location is writable."
            .to_string();
    }
    if lower.contains("appimage") {
        return "Automatic updates require the Linux AppImage package. Reinstall Rhystic Tracker using the AppImage installer."
            .to_string();
    }
    format!("Update failed: {raw}")
}

fn build_updater(
    app: &AppHandle,
    timeout: Duration,
) -> Result<tauri_plugin_updater::Updater, String> {
    let endpoint = updater_endpoint();
    let url = tauri::Url::parse(&endpoint).map_err(|e| format!("Invalid update endpoint: {e}"))?;
    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| friendly_error(&e.to_string()))?
        .timeout(timeout)
        .build()
        .map_err(|e| friendly_error(&e.to_string()))
}

#[derive(Serialize)]
pub struct UpdaterInfo {
    pub enabled: bool,
    pub current_version: String,
    pub disabled_reason: Option<String>,
    pub releases_url: String,
}

#[tauri::command]
pub fn get_updater_info(app: AppHandle) -> UpdaterInfo {
    let enabled = updates_enabled();
    UpdaterInfo {
        enabled,
        current_version: app.package_info().version.to_string(),
        disabled_reason: disabled_reason(),
        releases_url: RELEASES_URL.to_string(),
    }
}

#[derive(Serialize)]
pub struct UpdateCheckResult {
    pub enabled: bool,
    pub current_version: String,
    pub available: bool,
    pub version: Option<String>,
    pub date: Option<String>,
    pub notes: Option<String>,
    pub disabled_reason: Option<String>,
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    if !updates_enabled() {
        return Ok(UpdateCheckResult {
            enabled: false,
            current_version,
            available: false,
            version: None,
            date: None,
            notes: None,
            disabled_reason: disabled_reason(),
        });
    }

    let updater = build_updater(&app, CHECK_TIMEOUT)?;
    let update = updater
        .check()
        .await
        .map_err(|e| friendly_error(&e.to_string()))?;

    match update {
        Some(update) => Ok(UpdateCheckResult {
            enabled: true,
            current_version,
            available: true,
            version: Some(update.version.clone()),
            date: update.date.map(|d| d.to_string()),
            notes: update.body.clone(),
            disabled_reason: None,
        }),
        None => Ok(UpdateCheckResult {
            enabled: true,
            current_version,
            available: false,
            version: None,
            date: None,
            notes: None,
            disabled_reason: None,
        }),
    }
}

#[derive(Clone, Serialize)]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

#[derive(Serialize)]
pub struct DownloadResult {
    pub version: String,
    pub size_bytes: usize,
}

struct PreparedUpdate {
    update: Update,
    bytes: Vec<u8>,
    version: String,
}

#[derive(Default)]
pub struct UpdaterState {
    prepared: Mutex<Option<PreparedUpdate>>,
}

struct DownloadFlagGuard;
impl Drop for DownloadFlagGuard {
    fn drop(&mut self) {
        DOWNLOAD_IN_PROGRESS.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<DownloadResult, String> {
    if !updates_enabled() {
        return Err(disabled_reason().unwrap_or_else(|| "Updates are unavailable".to_string()));
    }
    if DOWNLOAD_IN_PROGRESS.swap(true, Ordering::SeqCst) {
        return Err("An update download is already in progress.".to_string());
    }
    let _flag_guard = DownloadFlagGuard;

    let updater = build_updater(&app, DOWNLOAD_TIMEOUT)?;
    let update = updater
        .check()
        .await
        .map_err(|e| friendly_error(&e.to_string()))?
        .ok_or_else(|| "You are already running the latest version.".to_string())?;

    let version = update.version.clone();
    let _ = app.emit(
        "updater://status",
        serde_json::json!({ "phase": "downloading", "version": version }),
    );

    let app_chunk = app.clone();
    let app_finish = app.clone();
    let mut downloaded: u64 = 0;
    let bytes = update
        .download(
            move |chunk_length, total| {
                downloaded += chunk_length as u64;
                let _ = app_chunk.emit(
                    "updater://download-progress",
                    UpdateProgress { downloaded, total },
                );
            },
            move || {
                let _ = app_finish.emit("updater://download-finished", ());
            },
        )
        .await
        .map_err(|e| friendly_error(&e.to_string()))?;

    let size_bytes = bytes.len();
    *state
        .prepared
        .lock()
        .map_err(|_| "Updater state is unavailable.".to_string())? = Some(PreparedUpdate {
        update,
        bytes,
        version: version.clone(),
    });

    Ok(DownloadResult {
        version,
        size_bytes,
    })
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
    match_state: State<'_, crate::SharedMatchState>,
) -> Result<(), String> {
    if !updates_enabled() {
        return Err(disabled_reason().unwrap_or_else(|| "Updates are unavailable".to_string()));
    }
    // Backend safety net: never exit/restart the app while a live match is in
    // progress, even if a frontend state update raced with the click.
    let live_match_active = {
        let assembler = match_state.0.lock().await;
        assembler.active_match.is_some()
    };
    if live_match_active {
        return Err(
            "A live match is in progress. The update will be ready to install after the match ends."
                .to_string(),
        );
    }
    let prepared = state
        .prepared
        .lock()
        .map_err(|_| "Updater state is unavailable.".to_string())?
        .take()
        .ok_or_else(|| "No downloaded update is ready to install.".to_string())?;

    let _ = app.emit(
        "updater://status",
        serde_json::json!({ "phase": "installing", "version": prepared.version }),
    );

    prepared
        .update
        .install(&prepared.bytes)
        .map_err(|e| friendly_error(&e.to_string()))?;

    let _ = app.emit(
        "updater://status",
        serde_json::json!({ "phase": "installed", "version": prepared.version }),
    );

    // On Windows the NSIS installer takes over and exits the app; it restarts
    // the app automatically. On Linux/macOS the bundle has been replaced in
    // place and we restart into the new version.
    #[cfg(not(target_os = "windows"))]
    {
        tokio::time::sleep(Duration::from_millis(500)).await;
        app.restart();
    }
    #[cfg(target_os = "windows")]
    {
        Ok(())
    }
}

#[tauri::command]
pub fn discard_downloaded_update(state: State<'_, UpdaterState>) {
    if let Ok(mut prepared) = state.prepared.lock() {
        *prepared = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_updates_enabled_guard_blocks_tests_and_debug_builds() {
        assert!(updates_enabled_for("production", false));
        assert!(!updates_enabled_for("development", false));
        assert!(!updates_enabled_for("dev", false));
        assert!(!updates_enabled_for("production", true));
        assert!(!updates_enabled_for("development", true));
    }

    #[test]
    fn test_friendly_update_errors_are_actionable() {
        assert!(friendly_error("signature verification failed").contains("signature"));
        assert!(friendly_error("Invalid encoding in minisign data").contains("signature"));
        assert!(friendly_error("error sending request for url").contains("internet connection"));
        assert!(friendly_error("request timed out").contains("internet connection"));
        assert!(friendly_error("HTTP 404 Not Found").contains("No published update manifest"));
        assert!(friendly_error("permission denied").contains("Permission denied"));
        assert!(friendly_error("not an AppImage").contains("AppImage"));
    }
}
