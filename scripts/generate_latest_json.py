#!/usr/bin/env python3
"""Generate the Tauri v2 updater manifest (latest.json) from signed release artifacts."""

import argparse
import json
import pathlib
import sys
from datetime import datetime, timezone

PLATFORM_FILES = {
    "linux-x86_64": "rhystic-tracker-linux-x86_64.AppImage.sig",
    "windows-x86_64": "rhystic-tracker-windows-setup.exe.sig",
    "darwin-aarch64": "rhystic-tracker-macos-universal-app.tar.gz.sig",
    "darwin-x86_64": "rhystic-tracker-macos-universal-app.tar.gz.sig",
}

PLATFORM_ASSETS = {
    "linux-x86_64": "rhystic-tracker-linux-x86_64.AppImage",
    "windows-x86_64": "rhystic-tracker-windows-setup.exe",
    "darwin-aarch64": "rhystic-tracker-macos-universal-app.tar.gz",
    "darwin-x86_64": "rhystic-tracker-macos-universal-app.tar.gz",
}


def read_signature(directory: pathlib.Path, filename: str) -> str:
    path = directory / filename
    if not path.is_file():
        raise SystemExit(f"Missing signature file: {path}")
    signature = path.read_text(encoding="utf-8").strip()
    if not signature:
        raise SystemExit(f"Signature file is empty: {path}")
    return signature


def build_manifest(
    version: str,
    tag: str,
    repo: str,
    directory: pathlib.Path,
    base_url: str | None = None,
) -> dict:
    base_url = (base_url or f"https://github.com/{repo}/releases/download/{tag}").rstrip("/")
    platforms = {}
    for platform, asset in PLATFORM_ASSETS.items():
        signature = read_signature(directory, PLATFORM_FILES[platform])
        platforms[platform] = {
            "signature": signature,
            "url": f"{base_url}/{asset}",
        }
    return {
        "version": version,
        "notes": (
            f"Rhystic Tracker v{version} — see the full release notes at "
            f"https://github.com/{repo}/releases/tag/{tag}"
        ),
        "pub_date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True, help="SemVer version without leading v")
    parser.add_argument("--tag", required=True, help="Release tag, e.g. v2.5.0")
    parser.add_argument("--repo", default="Balthazzahr/Rhystic-Tracker")
    parser.add_argument("--dir", default=".", help="Directory containing .sig files")
    parser.add_argument("--output", default="latest.json")
    parser.add_argument(
        "--base-url",
        default=None,
        help="Override the release asset base URL (for local end-to-end tests)",
    )
    args = parser.parse_args()

    version = args.version.lstrip("v")
    tag = args.tag if args.tag.startswith("v") else f"v{args.tag}"
    manifest = build_manifest(
        version, tag, args.repo, pathlib.Path(args.dir), args.base_url
    )
    out = pathlib.Path(args.output)
    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out} for {len(manifest['platforms'])} platforms (v{version})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
