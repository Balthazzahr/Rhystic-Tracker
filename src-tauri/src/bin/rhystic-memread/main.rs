//! `rhystic-memread` — tiny read-only fallback helper for reading the player's
//! own profile data out of a running MTG Arena client when the Tauri app itself
//! is not permitted to open `/proc/<pid>/mem` (for example on unsandboxed Wine
//! hosts with Yama `ptrace_scope=1`).
//!
//! The same reader is compiled into the app for the common case where direct
//! read works (Steam/Proton, umu, Lutris user namespaces). This helper exists so
//! that only this small binary needs `CAP_SYS_PTRACE` when a fallback is needed.
//!
//! Nothing is injected, hooked or written. Output is a single JSON object:
//!   `rhystic-memread status`           → access status
//!   `rhystic-memread snapshot`         → validated profile sections (or per-section errors)
//!   `rhystic-memread snapshot-mastery` → profile sections + visible Mastery Pass schedule
//!   `rhystic-memread probe-draft`      → read-only discovery probe for own visible draft state
//!   `rhystic-memread probe-draft --record <file.jsonl> [--interval-ms 500] [--max-samples N]`
//!                                      → continuously record startup attach + every state change,
//!                                        partial read, and failure reason to JSONL (Ctrl+C to stop)

#[path = "../../memread/mod.rs"]
mod memread;

use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[derive(Serialize)]
struct StartupRecord {
    record_type: &'static str,
    ts_ms: u64,
    utc: String,
    interval_ms: u64,
    access: memread::MemStatus,
    live_polling_without_admin_prompt: bool,
    access_note: String,
}

#[derive(Serialize)]
struct SampleRecord {
    record_type: &'static str,
    seq: u64,
    ts_ms: u64,
    utc: String,
    report: memread::DraftProbeReport,
}

fn record_draft_loop(path: PathBuf, interval_ms: u64, max_samples: Option<u64>) -> i32 {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            if let Err(e) = fs::create_dir_all(parent) {
                eprintln!("failed to create directory {}: {e}", parent.display());
                return 1;
            }
        }
    }
    let file = match OpenOptions::new().create(true).append(true).open(&path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("failed to open {} for recording: {e}", path.display());
            return 1;
        }
    };
    let mut writer = BufWriter::new(file);
    let started = Instant::now();

    // Always write the startup attach check first so the file is never empty.
    let access = memread::read_status();
    let (live_ok, access_note) = memread::describe_live_polling_access(&access);
    let startup = StartupRecord {
        record_type: "startup",
        ts_ms: 0,
        utc: chrono::Utc::now().to_rfc3339(),
        interval_ms,
        access: access.clone(),
        live_polling_without_admin_prompt: live_ok,
        access_note: access_note.clone(),
    };
    match serde_json::to_string(&startup) {
        Ok(line) => {
            if let Err(e) = writeln!(writer, "{line}").and_then(|_| writer.flush()) {
                eprintln!("failed writing startup record: {e}");
                return 1;
            }
        }
        Err(e) => {
            eprintln!("failed serializing startup record: {e}");
            return 1;
        }
    }
    eprintln!(
        "[probe-draft --record] writing to {} (interval={}ms) | attach={} | live_without_prompt={}",
        path.display(),
        interval_ms,
        access.attach,
        live_ok
    );
    if !live_ok {
        eprintln!("[probe-draft --record] NOTE: {access_note}");
    }

    let mut last: Option<memread::DraftProbeReport> = None;
    let mut seq: u64 = 0;
    let mut polls: u64 = 0;

    loop {
        let report = memread::probe_draft();
        let changed = match &last {
            Some(prev) => !prev.same_observable_state(&report),
            None => true,
        };
        if changed {
            seq += 1;
            let ts_ms = started.elapsed().as_millis() as u64;
            let rec = SampleRecord {
                record_type: "state_change",
                seq,
                ts_ms,
                utc: chrono::Utc::now().to_rfc3339(),
                report: report.clone(),
            };
            match serde_json::to_string(&rec) {
                Ok(line) => {
                    if let Err(e) = writeln!(writer, "{line}").and_then(|_| writer.flush()) {
                        eprintln!("failed writing sample #{seq}: {e}");
                        return 1;
                    }
                }
                Err(e) => {
                    eprintln!("failed serializing sample #{seq}: {e}");
                    return 1;
                }
            }
            if let Some(d) = &report.active_draft {
                eprintln!(
                    "[+{ts_ms}ms #{seq}] status={} pod={} event={} state={} P{}P{} (pick {}) pack={} pool={} diag_keys={}",
                    report.status,
                    d.pod_kind,
                    d.event_name.as_deref().unwrap_or("-"),
                    d.draft_state_name.as_deref().unwrap_or("-"),
                    d.pack_number.map(|v| v.to_string()).unwrap_or_else(|| "?".into()),
                    d.pick_number.map(|v| v.to_string()).unwrap_or_else(|| "?".into()),
                    d.picks_per_step.map(|v| v.to_string()).unwrap_or_else(|| "?".into()),
                    d.current_pack_grp_ids.len(),
                    d.picked_pool_grp_ids.len(),
                    d.field_diagnostics.len(),
                );
            } else {
                eprintln!(
                    "[+{ts_ms}ms #{seq}] status={} controllers={} detail={}",
                    report.status,
                    report.controllers_found,
                    report.detail.as_deref().unwrap_or("-"),
                );
            }
            last = Some(report);
        }

        polls += 1;
        if let Some(limit) = max_samples {
            if polls >= limit {
                break;
            }
        }
        std::thread::sleep(Duration::from_millis(interval_ms));
    }

    0
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("status") => print_json(serde_json::to_string(&memread::read_status())),
        Some("snapshot") => print_json(serde_json::to_string(&memread::read_snapshot(false))),
        Some("snapshot-mastery") => print_json(serde_json::to_string(&memread::read_snapshot(true))),
        Some("probe-draft") => {
            if args.len() == 2 {
                print_json(serde_json::to_string_pretty(&memread::probe_draft()));
                return;
            }
            let mut record_path: Option<PathBuf> = None;
            let mut interval_ms: u64 = 500;
            let mut max_samples: Option<u64> = None;
            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--record" => {
                        let Some(p) = args.get(i + 1) else {
                            eprintln!("--record requires an output .jsonl path");
                            std::process::exit(2);
                        };
                        record_path = Some(PathBuf::from(p));
                        i += 2;
                    }
                    "--interval-ms" => {
                        let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) else {
                            eprintln!("--interval-ms requires a positive integer");
                            std::process::exit(2);
                        };
                        interval_ms = v.max(100);
                        i += 2;
                    }
                    "--max-samples" => {
                        let Some(v) = args.get(i + 1).and_then(|s| s.parse::<u64>().ok()) else {
                            eprintln!("--max-samples requires a positive integer");
                            std::process::exit(2);
                        };
                        max_samples = Some(v.max(1));
                        i += 2;
                    }
                    other => {
                        eprintln!("unknown probe-draft option: {other}");
                        std::process::exit(2);
                    }
                }
            }
            if let Some(path) = record_path {
                std::process::exit(record_draft_loop(path, interval_ms, max_samples));
            } else {
                eprintln!("usage: rhystic-memread probe-draft [--record <file.jsonl> [--interval-ms 500] [--max-samples N]]");
                std::process::exit(2);
            }
        }
        _ => {
            eprintln!("usage: rhystic-memread <status|snapshot|snapshot-mastery|probe-draft>");
            std::process::exit(2);
        }
    }
}

fn print_json(out: serde_json::Result<String>) {
    match out {
        Ok(json) => println!("{json}"),
        Err(e) => {
            eprintln!("failed to serialize memory snapshot: {e}");
            std::process::exit(1);
        }
    }
}
