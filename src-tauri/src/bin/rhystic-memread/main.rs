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
//!   `rhystic-memread status`   → access status
//!   `rhystic-memread snapshot` → validated profile sections (or per-section errors)

#[path = "../../memread/mod.rs"]
mod memread;

fn main() {
    let out = match std::env::args().nth(1).as_deref() {
        Some("status") => serde_json::to_string(&memread::read_status()),
        Some("snapshot") => serde_json::to_string(&memread::read_snapshot(false)),
        Some("snapshot-mastery") => serde_json::to_string(&memread::read_snapshot(true)),
        _ => {
            eprintln!("usage: rhystic-memread <status|snapshot|snapshot-mastery>");
            std::process::exit(2);
        }
    };
    match out {
        Ok(json) => println!("{json}"),
        Err(e) => {
            eprintln!("failed to serialize memory snapshot: {e}");
            std::process::exit(1);
        }
    }
}
