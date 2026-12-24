#!/usr/bin/env python3
"""
Scrub account details from captured MTGA Player.log files and matching
rhystic-memread --record .jsonl files using shared deterministic placeholder IDs.

Usage:
  python3 scripts/scrub_draft_capture.py \
      --log testing/draft_captures/20261225_quick_draft.log \
      --mem testing/draft_captures/20261225_quick_draft_mem.jsonl \
      --out-dir src-tauri/tests/fixtures/draft \
      --name quick_draft_trk

  python3 scripts/scrub_draft_capture.py --self-test
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

# Keep only draft-relevant lines and scene changes from Player.log so
# unrelated account/inventory/match payloads are dropped completely.
DRAFT_LOG_KEYWORDS = (
    "BotDraft",
    "Draft.Notify",
    "EventPlayerDraft",
    "Draft_CompleteDraft",
    "Draft_MakeHumanDraftPick",
    "HumanDraft",
    "EventJoin",
    "EventGetCourses",
    "Client.SceneChange",
    "QuickDraft",
    "PremierDraft",
    "TradDraft",
    "PickTwo",
)

UUID_RE = re.compile(
    r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"
)
PLAYER_TAG_RE = re.compile(r"\b[A-Za-z0-9_.\-]{2,32}#\d{4,6}\b")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
UNIX_HOME_RE = re.compile(r"/home/[^/\s\"']+")
WIN_USER_RE = re.compile(r"[A-Za-z]:\\Users\\[^\\\s\"']+", re.IGNORECASE)
BEARER_RE = re.compile(r"(?i)(Bearer\s+[A-Za-z0-9\-._~+/]+=*)")
JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b")

SENSITIVE_JSON_STRING_KEYS = (
    "screenName",
    "playerName",
    "displayName",
    "personaId",
    "playerId",
    "accountId",
    "userId",
    "userName",
    "email",
    "token",
    "accessToken",
    "sessionId",
    "clientSessionId",
    "ticket",
)
SENSITIVE_KV_RE = re.compile(
    r'("(?:' + "|".join(SENSITIVE_JSON_STRING_KEYS) + r')"\s*:\s*")([^"]*)(")',
    re.IGNORECASE,
)


class ScrubContext:
    """Shared deterministic placeholder table across log + JSONL files."""

    def __init__(self) -> None:
        self.uuid_map: dict[str, str] = {}
        self.player_map: dict[str, str] = {}
        self.secret_map: dict[str, str] = {}
        self.originals_seen: set[str] = set()

    def map_uuid(self, raw: str) -> str:
        key = raw.lower()
        if key not in self.uuid_map:
            idx = len(self.uuid_map) + 1
            self.uuid_map[key] = f"00000000-0000-0000-0000-{idx:012d}"
            if not key.startswith("00000000-0000-0000-0000-"):
                self.originals_seen.add(key)
        return self.uuid_map[key]

    def map_player(self, raw: str) -> str:
        if raw not in self.player_map:
            idx = len(self.player_map) + 1
            self.player_map[raw] = f"Player{idx}#00000"
            if not raw.endswith("#00000"):
                self.originals_seen.add(raw)
        return self.player_map[raw]

    def map_secret(self, field: str, raw: str) -> str:
        if not raw:
            return raw
        if UUID_RE.fullmatch(raw):
            return self.map_uuid(raw)
        if PLAYER_TAG_RE.fullmatch(raw):
            return self.map_player(raw)
        key = f"{field.lower()}::{raw}"
        if key not in self.secret_map:
            idx = len(self.secret_map) + 1
            self.secret_map[key] = f"REDACTED_{field.upper()}_{idx}"
            if len(raw) >= 4:
                self.originals_seen.add(raw)
        return self.secret_map[key]

    def scrub_text(self, text: str) -> str:
        text = SENSITIVE_KV_RE.sub(
            lambda m: f'{m.group(1)}{self.map_secret(m.group(1).strip(": \""), m.group(2))}{m.group(3)}',
            text,
        )
        text = UUID_RE.sub(lambda m: self.map_uuid(m.group(0)), text)
        text = PLAYER_TAG_RE.sub(lambda m: self.map_player(m.group(0)), text)
        text = EMAIL_RE.sub("redacted@example.invalid", text)
        text = BEARER_RE.sub("Bearer REDACTED_TOKEN", text)
        text = JWT_RE.sub("REDACTED_JWT", text)
        text = UNIX_HOME_RE.sub("/home/REDACTED", text)
        text = WIN_USER_RE.sub(r"C:\\Users\\REDACTED", text)
        return text


def scrub_player_log(src: Path, dst: Path, ctx: ScrubContext) -> int:
    kept_lines: list[str] = []
    with src.open("r", encoding="utf-8", errors="replace") as f:
        for line in f:
            if any(k in line for k in DRAFT_LOG_KEYWORDS):
                kept_lines.append(ctx.scrub_text(line.rstrip("\r\n")))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(kept_lines) + ("\n" if kept_lines else ""), encoding="utf-8")
    return len(kept_lines)


def scrub_jsonl_value(obj, ctx: ScrubContext):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "mtga_pid" and isinstance(v, int):
                out[k] = 12345
            elif k == "draft_id" and isinstance(v, str) and v:
                out[k] = ctx.map_uuid(v) if UUID_RE.fullmatch(v) else ctx.map_secret("draft_id", v)
            else:
                out[k] = scrub_jsonl_value(v, ctx)
        return out
    if isinstance(obj, list):
        return [scrub_jsonl_value(item, ctx) for item in obj]
    if isinstance(obj, str):
        return ctx.scrub_text(obj)
    return obj


def scrub_mem_jsonl(src: Path, dst: Path, ctx: ScrubContext) -> int:
    out_lines: list[str] = []
    with src.open("r", encoding="utf-8", errors="replace") as f:
        for lineno, raw in enumerate(f, start=1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                parsed = json.loads(stripped)
            except json.JSONDecodeError as exc:
                raise ValueError(f"{src}:{lineno}: invalid JSON: {exc}") from exc
            cleaned = scrub_jsonl_value(parsed, ctx)
            out_lines.append(json.dumps(cleaned, separators=(",", ":")))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(out_lines) + ("\n" if out_lines else ""), encoding="utf-8")
    return len(out_lines)


def verify_no_leaks(path: Path, ctx: ScrubContext) -> list[str]:
    text = path.read_text(encoding="utf-8")
    issues: list[str] = []
    for m in PLAYER_TAG_RE.findall(text):
        if not m.endswith("#00000"):
            issues.append(f"unscrubbed player tag: {m}")
    for m in EMAIL_RE.findall(text):
        if m != "redacted@example.invalid":
            issues.append(f"unscrubbed email: {m}")
    if JWT_RE.search(text):
        issues.append("unscrubbed JWT token")
    for m in UNIX_HOME_RE.findall(text):
        if m != "/home/REDACTED":
            issues.append(f"unscrubbed home path: {m}")
    for m in WIN_USER_RE.findall(text):
        if m.lower() != r"c:\users\redacted":
            issues.append(f"unscrubbed Windows user path: {m}")
    lowered = text.lower()
    for orig in ctx.originals_seen:
        if orig.lower() in lowered:
            issues.append(f"original secret/id still present: {orig[:12]}...")
    return issues


def run_self_test() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        td = Path(tmp)
        raw_log = td / "raw.log"
        raw_mem = td / "raw_mem.jsonl"
        out_dir = td / "out"

        sample_uuid = "a1b2c3d4-e5f6-4789-abcd-1234567890ef"
        raw_log.write_text(
            "\n".join(
                [
                    "Unrelated startup line with secret /home/davepople/file",
                    f'[UnityCrossThreadLogger]<== BotDraftDraftPick {{"DraftId":"{sample_uuid}","EventName":"QuickDraft_TRK","screenName":"RealPlayer#98765","DraftPack":[91001,91002]}}',
                    f'[UnityCrossThreadLogger]Client.SceneChange {{"fromSceneName":"Home","toSceneName":"DraftScene","accountId":"acct-secret-99"}}',
                ]
            )
            + "\n",
            encoding="utf-8",
        )
        raw_mem.write_text(
            "\n".join(
                [
                    json.dumps(
                        {
                            "record_type": "startup",
                            "ts_ms": 0,
                            "access": {"mtga_pid": 54321, "attach": "ok"},
                            "access_note": "ok for /home/davepople/bin/rhystic-memread",
                        }
                    ),
                    json.dumps(
                        {
                            "record_type": "state_change",
                            "seq": 1,
                            "ts_ms": 500,
                            "report": {
                                "status": "ok",
                                "active_draft": {
                                    "pod_kind": "bot",
                                    "event_name": "QuickDraft_TRK",
                                    "draft_id": sample_uuid,
                                    "current_pack_grp_ids": [91001, 91002],
                                },
                            },
                        }
                    ),
                ]
            )
            + "\n",
            encoding="utf-8",
        )

        ctx = ScrubContext()
        log_out = out_dir / "sample.fixture"
        mem_out = out_dir / "sample_mem.jsonl"
        n_log = scrub_player_log(raw_log, log_out, ctx)
        n_mem = scrub_mem_jsonl(raw_mem, mem_out, ctx)

        assert n_log == 2, f"expected 2 draft lines, got {n_log}"
        assert n_mem == 2, f"expected 2 jsonl lines, got {n_mem}"
        assert verify_no_leaks(log_out, ctx) == []
        assert verify_no_leaks(mem_out, ctx) == []

        expected_placeholder = "00000000-0000-0000-0000-000000000001"
        log_text = log_out.read_text(encoding="utf-8")
        mem_text = mem_out.read_text(encoding="utf-8")
        assert expected_placeholder in log_text, "placeholder missing from log"
        assert expected_placeholder in mem_text, "shared placeholder missing from jsonl"
        assert "davepople" not in log_text and "davepople" not in mem_text
        assert "RealPlayer#98765" not in log_text
        assert "54321" not in mem_text

        # Confirm leak detector catches an unredacted tag if someone tampers.
        leaky = td / "leaky.fixture"
        leaky.write_text("oops RealPlayer#98765\n", encoding="utf-8")
        assert verify_no_leaks(leaky, ctx), "leak detector failed to flag RealPlayer#98765"

    print("scrub_draft_capture.py self-test: PASS")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scrub MTGA Player.log and matching memory .jsonl with shared placeholder IDs."
    )
    parser.add_argument("--log", help="Path to raw Player.log capture")
    parser.add_argument("--mem", help="Path to raw rhystic-memread --record .jsonl capture")
    parser.add_argument("--out-dir", help="Output directory for scrubbed fixtures")
    parser.add_argument("--name", help="Base filename (creates <name>.fixture and/or <name>_mem.jsonl)")
    parser.add_argument("--self-test", action="store_true", help="Run built-in verification test")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    if not (args.log or args.mem):
        parser.error("provide at least one of --log or --mem (or --self-test)")
    if not args.out_dir or not args.name:
        parser.error("--out-dir and --name are required")

    ctx = ScrubContext()
    out_dir = Path(args.out_dir).expanduser()
    outputs: list[Path] = []

    if args.log:
        dst = out_dir / f"{args.name}.fixture"
        count = scrub_player_log(Path(args.log).expanduser(), dst, ctx)
        print(f"Wrote {count} scrubbed draft log lines -> {dst}")
        outputs.append(dst)

    if args.mem:
        dst = out_dir / f"{args.name}_mem.jsonl"
        count = scrub_mem_jsonl(Path(args.mem).expanduser(), dst, ctx)
        print(f"Wrote {count} scrubbed memory records -> {dst}")
        outputs.append(dst)

    all_issues: list[str] = []
    for p in outputs:
        issues = verify_no_leaks(p, ctx)
        for issue in issues:
            all_issues.append(f"{p}: {issue}")

    if all_issues:
        print("ERROR: Scrub verification FAILED — potential PII/secret leak detected:", file=sys.stderr)
        for issue in all_issues:
            print(f"  - {issue}", file=sys.stderr)
        for p in outputs:
            p.unlink(missing_ok=True)
        return 1

    print(
        f"Verified clean ({len(ctx.uuid_map)} shared UUID placeholders, "
        f"{len(ctx.player_map)} player placeholders)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
