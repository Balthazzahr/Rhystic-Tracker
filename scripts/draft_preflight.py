#!/usr/bin/env python3
"""
Preflight check before spending gold on a live draft capture.

Confirms:
  1. Player.log exists and Detailed Logs (Plugin Support) are ON.
  2. MTG Arena is running and detected (mtga_pid != null).
  3. Read-only memory attach works without an admin password prompt (attach == "ok").

Exit code 0 = ready to draft & record; non-zero = fix the reported FAIL item first.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

DETAILED_LOG_MARKERS = (
    "[UnityCrossThreadLogger]",
    "<== ",
    "==> ",
    "Client.SceneChange",
    "InventoryInfo",
    "EventGetCourses",
    "PlayerInventory",
)


def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def resolve_log_path(explicit: str | None) -> Path | None:
    if explicit:
        return Path(explicit).expanduser()
    env_path = os.environ.get("RHYSTIC_MTGA_LOG")
    if env_path:
        return Path(env_path).expanduser()
    settings_path = Path.home() / ".config" / "rhystic-tracker" / "settings.json"
    if settings_path.is_file():
        try:
            data = json.loads(settings_path.read_text(encoding="utf-8"))
            if data.get("mtga_log_path"):
                return Path(data["mtga_log_path"]).expanduser()
        except Exception:
            pass
    return None


def check_detailed_logs(log_path: Path) -> tuple[bool, str]:
    if not log_path.is_file():
        return False, f"Player.log not found at {log_path}"
    stat = log_path.stat()
    size = stat.st_size
    if size == 0:
        return False, f"Player.log is empty ({log_path})"

    # Read up to first 256 KB + last 512 KB so we catch both startup and live events.
    with log_path.open("rb") as f:
        head = f.read(256 * 1024).decode("utf-8", errors="replace")
        if size > 256 * 1024:
            f.seek(max(0, size - 512 * 1024))
            tail = f.read(512 * 1024).decode("utf-8", errors="replace")
        else:
            tail = ""
    sample = head + "\n" + tail

    matched = [m for m in DETAILED_LOG_MARKERS if m in sample]
    age_s = max(0, int(time.time() - stat.st_mtime))

    if "[UnityCrossThreadLogger]" in matched and len(matched) >= 2:
        return (
            True,
            f"Detailed Logs ON ({len(matched)} markers matched, size={size:,} B, updated {age_s}s ago)",
        )
    return (
        False,
        "Detailed Logs appear OFF (no [UnityCrossThreadLogger] / JSON protocol lines found). "
        "Enable in Arena: Options -> Account -> Detailed Logs (Plugin Support), then restart Arena.",
    )


def run_memread_status(memread_bin: Path) -> tuple[dict | None, str | None]:
    if not memread_bin.is_file():
        return None, f"rhystic-memread binary not found at {memread_bin}"
    try:
        proc = subprocess.run(
            [str(memread_bin), "status"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except Exception as exc:
        return None, f"failed to run {memread_bin}: {exc}"
    if proc.returncode != 0:
        return None, f"{memread_bin} status exited {proc.returncode}: {proc.stderr.strip()}"
    try:
        return json.loads(proc.stdout.strip()), None
    except Exception as exc:
        return None, f"invalid JSON from {memread_bin} status: {exc}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Preflight check before a live draft capture.")
    parser.add_argument("--log", help="Explicit path to MTGA Player.log")
    parser.add_argument(
        "--memread",
        default=str(repo_root() / "src-tauri" / "target" / "release" / "rhystic-memread"),
        help="Path to rhystic-memread binary",
    )
    args = parser.parse_args()

    all_ok = True
    print("=== Rhystic Tracker Draft Capture Preflight ===")

    # 1. Player.log + Detailed Logs
    log_path = resolve_log_path(args.log)
    if log_path is None:
        print("[FAIL] Detailed Logs: could not resolve Player.log path (pass --log or set RHYSTIC_MTGA_LOG)")
        all_ok = False
    else:
        ok, msg = check_detailed_logs(log_path)
        print(f"[{'PASS' if ok else 'FAIL'}] Detailed Logs: {msg}")
        print(f"       Log path: {log_path}")
        if not ok:
            all_ok = False

    # 2 & 3. Arena process + memory attach
    memread_bin = Path(args.memread).expanduser()
    status, err = run_memread_status(memread_bin)
    if err or status is None:
        print(f"[FAIL] Arena & Memory Attach: {err}")
        return 1

    pid = status.get("mtga_pid")
    attach = status.get("attach")
    scope = status.get("ptrace_scope")
    cap = status.get("cap_sys_ptrace")

    if pid is not None:
        print(f"[PASS] Arena Process: found MTGA.exe (pid={pid})")
    else:
        print("[FAIL] Arena Process: MTG Arena is not running (launch Arena and log into the home screen first)")
        all_ok = False

    if attach == "ok":
        print(
            f"[PASS] Memory Attach: direct read works without admin prompt "
            f"(ptrace_scope={scope}, cap_sys_ptrace={cap})"
        )
    elif attach == "denied":
        print(
            f"[FAIL] Memory Attach: denied (ptrace_scope={scope}, cap_sys_ptrace={cap}). "
            "Live polling without an admin prompt requires setting cap_sys_ptrace+ep once:"
        )
        print(f'       sudo setcap cap_sys_ptrace+ep "{memread_bin}"')
        all_ok = False
    elif attach == "impossible":
        print("[FAIL] Memory Attach: kernel ptrace_scope=3 blocks all process memory reads until reboot.")
        all_ok = False
    else:
        print(f"[FAIL] Memory Attach: unsupported ({status})")
        all_ok = False

    print("===============================================")
    if all_ok:
        print("READY: Safe to start --record and enter your Quick Draft.")
        return 0
    print("NOT READY: Fix the FAIL item(s) above before spending gold.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
