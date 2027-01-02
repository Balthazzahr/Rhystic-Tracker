#!/usr/bin/env bash
# Stage the static homepage into a deployable directory, pulling approved
# screenshots, frame textures, binary icons, and self-hosted fonts from the repo.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/_site}"

rm -rf "$OUT"
mkdir -p "$OUT/assets/fonts" "$OUT/assets/backgrounds" "$OUT/screenshots"

cp -R "$ROOT/website/." "$OUT/"

# Keep design documentation out of the deployed site artifact.
rm -f "$OUT/DESIGN.md"

# Move website-bundled self-hosted fonts (IBM Plex Sans, JetBrains Mono, mana)
# into assets/fonts so all fonts share a single path.
if [ -d "$OUT/fonts" ]; then
  mv "$OUT/fonts/"* "$OUT/assets/fonts/"
  rmdir "$OUT/fonts"
fi

# Brand marks & already-tracked fonts
cp "$ROOT/docs/assets/RhysticTrackerLogo.svg" "$OUT/assets/RhysticTrackerLogo.svg"
cp "$ROOT/docs/assets/RhysticTrackerICON.svg" "$OUT/assets/RhysticTrackerICON.svg"
cp "$ROOT/src-tauri/icons/128x128.png" "$OUT/assets/icon-128.png"
cp "$ROOT/src/assets/fonts/beleren-bold.woff" "$OUT/assets/fonts/beleren-bold.woff"
cp "$ROOT/src/assets/fonts/mplantin.woff" "$OUT/assets/fonts/mplantin.woff"
cp "$ROOT/src/assets/keyrune/keyrune.woff2" "$OUT/assets/fonts/keyrune.woff2"

# Tactile Classic 1993 Alpha/Beta & Modern M15 seamless card-frame textures
for style in classic modern; do
  for theme in white blue black red green; do
    cp "$ROOT/src/assets/backgrounds/${style}_frame_${theme}.webp" \
       "$OUT/assets/backgrounds/${style}_frame_${theme}.webp"
  done
done

# All 21 approved 1920x1080 production screenshots
SCREENSHOTS=(
  dashboard
  card_inspector
  draft
  packs_openings
  packs_reward_history
  card_library_cards
  card_library_table
  deck_library_cards
  deck_library_table
  ranked_ladder
  match_history
  leaderboards
  leaderboards_single_hit_modal
  live_hud_idle
  cosmetics_overview
  cosmetics_avatars
  cosmetics_titles
  achievements_cards
  achievements_table
  achievements_arena
  settings_general
)

for name in "${SCREENSHOTS[@]}"; do
  cp "$ROOT/docs/screenshots/$name.png" "$OUT/screenshots/$name.png"
done

# Inject the build-time version as the fallback for the runtime GitHub release
# version chip, and render the Community page from GitHub Discussions.
python3 - "$OUT" "$ROOT/package.json" <<'PY'
import json
import sys
from pathlib import Path

out = Path(sys.argv[1])
package_path = Path(sys.argv[2])
version = json.loads(package_path.read_text(encoding="utf-8"))["version"]
for html_file in out.glob("*.html"):
    text = html_file.read_text(encoding="utf-8")
    if "{{APP_VERSION}}" in text:
        html_file.write_text(text.replace("{{APP_VERSION}}", version), encoding="utf-8")
print(f"Staged website in {out} (v{version})")
PY

python3 "$ROOT/scripts/generate_community.py" \
  --repo "Balthazzahr/Rhystic-Tracker" \
  --file "$OUT/community.html"
