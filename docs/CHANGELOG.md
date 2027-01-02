# Changelog

All notable changes to Rhystic Tracker are documented here.

## [2.5.0] - 2027-01-02 — 🚀 One-Click In-App Updates & Official Homepage

### ⬆️ In-App Single-Click Updates
- Added Tauri v2 updater + process plugins with Rust-owned update commands (`get_updater_info`, `check_for_updates`, `download_update`, `install_update`, `discard_downloaded_update`) and a hard environment guard: updates are disabled in Test Environment and debug builds.
- Configured signed update endpoint `https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest/download/latest.json` with the project Minisign public key, `createUpdaterArtifacts: true`, and Windows NSIS `passive` install mode.
- Added a non-blocking startup check (auto-check toggle, default ON), a dismissible update banner with **Update Now** → download progress → install → relaunch, and safe live-match handling (downloads may proceed, but Install & Restart stays locked while a match is active).
- Rebuilt **Settings → About & Updates** with a Software Updates center: current version, manual **Check for Updates**, status and actionable error states (offline/timeout/missing manifest/signature/permission), auto-check toggle, release-notes link and official website link.
- Test Environment shows “Updates are disabled in Test Environment” and can never overwrite production binaries.

### 🐧 Linux AppImage & Packaging
- Added a signed Linux AppImage build (`rhystic-tracker-linux-x86_64.AppImage`) with the `rhystic-memread` helper bundled as an external sidecar and scripts included as Tauri resources.
- Updated `install.sh` to install the auto-updating AppImage to `~/.local/bin/rhystic-tracker.AppImage` with a `rhystic-tracker` wrapper, desktop entry and icon; older releases without an AppImage fall back to the legacy tarball. The raw tarball remains published as manual-update legacy.
- Helper lookup now prefers the binary bundled beside the app (AppImage sidecar / install directory) before other PATH locations.

### 🍎 macOS & 🪟 Windows Release Pipeline
- macOS universal app is ad-hoc signed in CI (`APPLE_SIGNING_IDENTITY="-"`), produces a signed updater `.app.tar.gz` + `.sig`, and still builds the DMG with `hdiutil`.
- Windows NSIS setup + `.sig` are published alongside the portable ZIP; updater uses the NSIS setup asset.
- Release workflow now generates `latest.json` from signed updater artifacts (linux-x86_64, windows-x86_64, darwin-aarch64, darwin-x86_64 using the universal macOS bundle) via `scripts/generate_latest_json.py`, adds AppImage + `.sig` files to the release and checksums.

### 🌐 Official Homepage & Community
- Added static site in `website/` with OS-specific download tabs, one-line Linux installer command with copy button, approved 1920×1080 screenshots gallery/lightbox, feature sections, FAQ, legal attributions, SEO/Open Graph metadata, sitemap and robots.
- Added **Community Q&A** page (`website/community.html`) powered by **GitHub Discussions**: enabled repo Discussions with Q&A/General/Ideas/Show and tell/Announcements/Polls categories; the page shows category cards (Ask a Question / new-post links) and latest discussions with answered badges, generated at build time by `scripts/generate_community.py` (GitHub Actions refreshes on discussion activity + daily schedule; graceful fallback without API access).
- Added `scripts/stage_website.sh` and `.github/workflows/pages.yml` to deploy the site to GitHub Pages at `https://balthazzahr.github.io/Rhystic-Tracker/` (no analytics).
- Updated the in-app external URL allowlist to permit the official site; added a Website link in About.
- Renamed the Settings tab **About & Legal → About & Updates** throughout the app and docs.

### 🛠️ Quality
- Version bumped to `2.5.0`; one-time What’s New modal updated for v2.5.0; Tauri npm packages aligned to 2.12 (`@tauri-apps/api` 2.12.5, `@tauri-apps/cli` 2.12.6).
- Replaced the legacy purple witch-hat Test Environment icon with the current Rhystic Tracker logo recolored purple with **TEST** in front (`icon_test.png` + `icon_test.svg`), used for the Test Environment launcher, window icon and system tray; production keeps the standard white brand icon. Test Environment is also labelled by launcher name, window title, tooltip/menu and TEST ENV badge.
- Added updater guard/error-mapping tests and website allowlist test. **466 tests passing** (`193` library + `8` helper + `265` app); `npm run build` passing; signed AppImage update verified end-to-end.

## [2.4.1] - 2027-01-01 — 🔧 Packs & Rewards Capture Hotfix

### 📦 Packs & Rewards
- **Fixed missed repeated pack openings:** memory booster capture now selects the newest Booster Open updates covering the observed pack-count drop and stores sync-scoped keys (`mem:<sync timestamp>:<update keys>`), so a new opening with the same content-hash as a historical opening (for example, another identical Star Trek pack) is recorded instead of skipped.
- **Stale feed safety preserved:** retained older updates in Arena's memory activity feed are still excluded from the current opening; the v2.4.0 double-count / phantom wheel fix remains intact.
- **Reconstructed a missed opening:** the unrecorded Star Trek pack opening from v2.4.0 was rebuilt from the pre/post collection and economy snapshots and restored to Pack & Card Reward History with 8 cards opened, the first-pull flag, uncommon wildcard wheel reward and vault progress delta.

### ⚙️ Live Library Sync Reliability
- **Fixed `completed_at` panic:** `record_quests_update` now selects `completed_at` and `duration_seconds` for existing quests, eliminating the `ColumnNotFound("completed_at")` panic when an already completed quest is received again; original completion timestamp and duration are preserved.
- **Supervised auto-sync loop:** each 30-second auto-sync now runs in a supervised task; a worker panic is logged without permanently terminating background Live Library Sync.

### 🛠️ Quality
- Added regression tests for repeated identical pack capture, fresh-update filtering, and completed-quest updates without panic.
- **464 tests passing** (`193` library + `8` helper + `263` app); version metadata updated to `2.4.1`.

## [2.4.0] - 2027-01-01 — 🃏 Card Inspector Overhaul & Community Feedback

### 🃏 Card Inspector Rebuild
- Rebuilt Card Inspector into modular components with **Single / Double / Triple-column** layouts and narrow-screen **Card / Draft / Your record** tabs.
- **Card column:** artwork, print/style selector with Set as Default / Reset Art, owned-copy diamonds with wildcard tooltip, Card Achievements (max 4) and Trophy Case link.
- **Details column:** metadata chips, clickable mechanic chips with bundled offline rules reminders, fixed-height Oracle box with Show more/Show less and theme-tinted italic keyword highlighting, floating P/T/loyalty/defense badge, Legal In chips, and Decks rows with color pips, `Games Played · Cast xN`, sorted by games then casts.
- **Deck round-trip:** closing a deck opened from Card Inspector returns to the inspector; a second Escape closes it.
- **Previous/next navigation:** title-bar arrows and ←/→ keys with list-aware navigation from Collection, Decks, Packs, Draft, Match History, Match Inspector, Live HUD, Timeline, Leaderboards and Collection Completion.
- **Title bar scaled:** larger card name, mana minipips, nav arrows, layout switcher icons and close button, with a 5px color-identity strip.
- **Draft Analytics panel:** format selector moved to the header, deduped Premier formats, max two buttons + More dropdown, newest/popularity ordering; enlarged grade badge/scale; grade advice mapping (A MAX PRIORITY, B PICK EARLY, C MID-PACK, D LATE PICK, F DON'T TOUCH); GIH/OH/IWD, set average, color/rarity rank, up to four Best Color Pairs, Last Seen vs Taken track (1–7 for Pick Two), and 4-tile collapsed mini-card.
- **Combat & Play Stats panel:** compact header, 3-tile collapsed mini-card, Games Cast / WR When Cast / WR Not Cast / Damage KPI row, weighted Deck Win Rate / Card Impact / Deck WR When Cast row, Last 10 Played equal slots, Mulligan Profile, Turn Played On gradient, Damage Target Split and On the Play / On the Draw / inverted Opponent Win Rate.
- **Telemetry & performance fixes:** distinct-match dedup for cast stats/damage/win rates; WR Not Cast excludes legacy matches without hero turn-event coverage and is clearly labelled; covering indexes `match_turn_events(match_id, seat_id, event_type, grp_id)` and `match_cards(grp_id, is_opponent)` reduce not-cast lookups from ~16.5s to ~20ms.

### ⚙️ Card Inspector Defaults
- Added independent **Draft Analytics** and **Combat & Play Stats** defaults in Settings → General → Card Inspector with **Expanded / Collapsed / Smart** (fresh installs default Smart; legacy binaries migrate).
- Smart Draft opens only for cards with 17Lands ratings from one of the three newest released standard `expansion` sets (excluding commander, special guest/masterpiece, tokens, promos and future sets; currently TRK/FRA/HOB).
- Smart Combat & Play Stats opens only when Games Cast ≥ 1. Manual toggles are per-card and do not overwrite saved defaults.
- Added `get_latest_standard_expansions` command with tests.

### 🎲 Draft & 17Lands Datasets
- **17Lands Dataset Browser modal:** view set, format, updated date, games, card count, cache status and per-row Download / Update / Re-download actions; Download Missing for all missing/outdated datasets.
- Better missing-dataset guidance for the active draft set and manifest/error handling.
- Deterministic Card Inspector rating ordering and grp_id → card-name fallback with regression tests.
- Draft card clicks pass navigation lists from pack, picked pool, deck builder and replay.

### 📈 Ranked Ladder & Dashboard
- **Season Progression time-axis redesign:** uses official season start/end metadata so seasons and x-axis ticks are evenly time-spaced; per-season series extend to official boundaries with transition gaps and new-season dot anchoring.
- Fixed rolling 1D/7D/30D/60D windows (include all intersecting seasons), dynamic Current Season / Full Season filter, and historical season full-span mode.
- **Fun Facts — Toughest Matchups:** renamed to plural, uses art crops with commander name and auto-rotates the top three every 5s.

### 📦 Packs & Rewards Fixes
- Fixed memory booster capture double-counting stale `inventory_updates` rows in the feed and phantom wheel rewards; added idempotent startup migration to repair over-counted memory rows.
- Pack & Card Reward History cards now sort Mythic → Rare → Uncommon → Common/Land with subtle rarity borders.
- Added card placeholders to pack/history/reward tiles.

### 🎨 Visuals, Placeholders & Quality
- Added 8 bundled modern-frame card placeholders (White, Blue, Black, Red, Green, Gold, Land, Artifact) and a new lightweight CSS loading spinner, wired across card views, Live HUD, Match Inspector, Packs and Draft.
- Fixed Deck Library commander art thumbnail sizing via CardNameTooltip wrapper class.
- Allowed Scryfall links in the external URL allowlist.
- Updated test-environment tray icon to use the test icon variant.
- **461 tests passing** (192 lib + 8 helper + 261 app); new regression coverage for Card Inspector stats, DB indexes, pack repair, latest standard expansions and draft rating fallback.
- Added production 1920×1080 **Card Inspector** screenshot; updated README, User Manual, Changelog and one-time v2.4.0 What's New modal.

## [2.3.0] - 2026-12-31 — ✨ A New Look & Live Leaderboards

### 🖼️ Backgrounds & Unified Visual System
- **Classic & Modern Frame Backgrounds:** New wallpaper modes in **Settings → Appearance & Themes** — **Classic Frame** (1993 Alpha/Beta-inspired) and **Modern Frame** (M15/2015-inspired) — with 12 bundled seamless 2048×2048 WebP textures covering White, Blue, Black, Red, Green and a fallback theme, each derived from the real frame texture character and brightness-normalized per color.
- **Frame Darkness Selector:** Dedicated black overlay independent from Glass Opacity with `Full Bright` (0%), `25%`, `50%` (default) and `75%` steps, plus the existing Random, Preset and No Image background modes.
- **Unified Translucent Surface System:** Added shared theme-driven tokens (`--rt-panel` = sidebar mantle @ 92% alpha, `--rt-panel-inset`, `--rt-panel-elevated`, `--rt-panel-solid`) and applied them across every page panel, table shell, widget, modal, dropdown, tooltip, chart block and nested layer. The sidebar consumes the same token so pages match it mathematically; modal backdrop darkening/blur is preserved.
- **App-Wide Tab Hierarchy:** Selected tabs use a bright translucent wash, border and bold white text; unselected tabs are darker and more transparent than the page baseline. Normalized across Settings, Card/Deck view toggles, Packs & Rewards (keeping gold identity), Cosmetics, Achievements source/view tabs, Leaderboards filters, Draft tabs, and dashboard page buttons.
- **Live Match HUD:** Watermark opacity increased so the idle logo is clearly visible.
- **Settings Readability:** Content column centered (`max-w-5xl mx-auto`) and typography increased by at least 2px across the Settings view, all tabs, dropdowns and dialogs.
- **Focused Visual Polish:** Removed the redundant outer background layer behind Card Library, Deck Library and Rhystic Achievements card views while keeping table views and individual achievement card backgrounds; Cosmetics overview hover backgrounds removed, equipped avatar name floated above the avatar artwork, and the Titles plaque lowered with added padding.

### ⚡ Leaderboards Snapshot Cache & Live Change Animations
- **Persistent SQLite Snapshots:** New `leaderboard_snapshots` table with `live` (latest computed payload for dashboard widgets) and `page` (last presented Leaderboards snapshot) slots, schema versioning, and corrupt-cache recovery.
- **Revision-Aware Refresh:** SQLite triggers on `matches`, `match_impactful_cards`, `match_turn_events` and `cards_cache` (guarded against irrelevant/no-op updates) bump `app_meta.leaderboard_revision`, letting revisits skip the heavy 8-query leaderboard computation entirely when data is unchanged.
- **New Tauri Commands:** `get_leaderboard_live_snapshot`, `get_leaderboards_page_snapshot`, `refresh_leaderboard_live`, and `refresh_leaderboards_page` (with a refresh mutex). Dashboard Featured Leaderboard and legacy dashboard use the cached `live` slot without consuming the page's pending animation.
- **Diff & Racing-Style Animations:** Server-side structured diff reports per-category rank/value moves, new entrants and dropped cards. On the first visit after a change, rows slide into place; green `▲N` / red `▼N` badges appear in a dedicated slot to the left of card artwork; new entrants show `▲ NEW`; value changes show green/red `+/-` pills; a green/red row highlight encloses each changed row. Arrows and highlights persist until leaving and revisiting Leaderboards, when the updated snapshot takes over cleanly with no arrows.
- **Toolbar & Modal:** Added snapshot status chip (`Snapshot · time`, `Checking for changes…`, `Updated ▲N ▼M`, error state) and manual Refresh button; expanded Top 25 modal now tracks live category data and animates changes while open.
- **Regression Tests:** Added Rust tests for revision triggers, cache reuse, diff generation, live/page isolation, and corrupt-cache rebuild.

### 🎁 Reward Capture, History & Packs Polish
- **Cosmetic Reward Capture Fixes:** Parsed `CosmeticsUpdate.changes` (`CosmeticChangeRecord`, `seq_id`), recorded log-sourced cosmetic rewards before inventory sync with key + item dedupe, and persisted them in `player_booster_openings.cosmetic_rewards_json`.
- **Backfill Utilities:** Added idempotent dev-side backfill scripts for the missed Midweek Magic parallax style (`460004.DA`) and second-win Midweek Magic reward (`Possession Engine`).
- **Packs & Rewards Chart/History Polish:** Compact pack/constellation icon labels and legend in the reward-inclusive chart, click-through focus into Cosmetics previewer, and preserved clean history layout.

### 🛠️ Fixes & Quality
- **Achievements Resize Crash Fixed:** Replaced the inline callback ref in the Rhystic Achievements card view with a stable `useCallback` ref and removed the unnecessary wheel-effect dependency, fixing the React error #185 maximum-update-depth loop during window resize.
- Updated version to `2.3.0` across package/Cargo/Tauri manifests and refreshed the one-time **What's New** modal.
- Updated README, rewritten User Manual with 1920×1080 production screenshots and annotated callouts, refreshed Changelog and release notes.

## [2.2.1] - 2026-12-30 — 📦 Packs & Rewards Polish, Reward History & Cosmetic Rewards

### 📦 Packs & Rewards
- **Packs & Rewards Section:** Renamed **Packs** → **Packs & Rewards** in the sidebar, page title, and startup-tab settings, with a wider expanded sidebar (`240px`).
- **Rewards in Packs & Rewards Over Time:** In-game rewards (cards, wildcards, and cosmetics) now fill **1/8 pack per item** as a reserved purple segment with legend/tooltip breakdown; total pack-equivalent labels include rewards.
- **Mastery-Matched Set Colors:** Pack segment colors now use the same Scryfall-derived `setThemeEngine` palette as the Mastery Pass (e.g. Star Trek copper); any purple-range set accent is shifted out of the reserved purple band.
- **Tabbed Workspace & New History Icon:** Pack Openings and **Pack & Card Reward History** are now persistent tabs with a new custom `RewardHistoryGlyph` next to the existing pack glyph; the old History/Back buttons were removed.

### 🗂️ Pack & Card Reward History
- **Combined Daily Rewards:** Daily Wins and In-Game Rewards are rolled up per local calendar day into one **Daily Wins and In-Game Rewards** section with combined card/wildcard/cosmetic totals.
- **Horizontal Reward Tiles:** Rewards flow horizontally in a wrapping row with the source (`Daily Win` / `In-Game Reward`) shown inline next to rarity instead of purple source badges.
- **Full-Day Separators:** Every day gets a background-free heading (`Monday, 28th December 2026`) with a subtle dotted rule extending across the row; day headers repeat cleanly across pages.
- **5 Entries Per Page & Pinned Footer:** History is locked to **5 entries per page**; the footer bar stays pinned to the bottom of the history view regardless of content height, with centered Prev / Page / Next pagination and a `5 entries / page` hint.

### 🎁 Reward Capture & In-Game Cosmetics
- **Fixed Stale-Key Reward Drops:** In-game reward captures now use collision-proof keys (`sync_at` + delta + cosmetic fingerprint) and only attribute labels from genuinely fresh inventory updates, preventing event/daily-win card and wildcard rewards from being silently dropped when inventory updates repeat.
- **Cosmetic In-Game Rewards:** In-game rewards that are not cards (card styles, pets, sleeves, avatars, stickers/emotes, titles) are captured from cosmetics snapshot diffs / fresh reward updates, stored in the new `cosmetic_rewards_json` column, and rendered in Pack & Card Reward History with catalog-resolved names.
- **Focus Navigation to Cosmetics:** Clicking a cosmetic reward tile opens the Cosmetics section, selects the matching tab, and filters to only that reward; card styles extract their real Arena art and open in the large Cosmetics Previewer modal.

### 🔧 Internal Fixes
- Added regression tests for stale inventory update keys and cosmetic reward capture.
- Fixed the date-sensitive periodic reward reset test fixture so the full suite stays green.

## [2.2.0] - 2026-12-30 — ✨ Cosmetics Showcase, Synchronize Cosmetics & Packs Overhaul

### 🎨 Cosmetics Showcase, Local Asset Sync & Previewer
- **MTGA-Style Cosmetics Overview:** New default full-viewport landing view in **Cosmetics** mirroring the Arena client layout in a single unified container: larger frameless **Companions** and **Card Sleeves** (authentic 5:7 proportions) on the left, wide **Avatars** hero with the custom ornate **Titles** plaque tucked directly underneath in the center, and up to 15 **Stickers** + 15 white-outlined speech-bubble **Emotes** on the right.
- **Unified Synchronize Cosmetics:** Repurposed Settings → Storage → **Arena Cosmetics Asset Cache** (and the First-Time Setup Wizard) into a single **Synchronize Cosmetics** action extracting Avatars, Card Sleeves (including numeric card-art sleeves), Companions, and static Stickers/Emotes directly from local MTGA AssetBundles, with 5 live cache stats and real-time progress counts.
- **Separate Stickers & Emotes Tabs + Custom Title Plaque:** Split **Stickers** (clean frameless art + normal name below) and **Emotes** into separate tabs; upgraded **Titles** to a custom tightly-cropped ornate SVG plaque with a bottom-to-top dark-to-light gradient and creamy-white `#EAE5D8` outline.
- **Cosmetics Previewer Modal:** Clicking any Sleeve, Avatar, Companion, Sticker, or Card Style (art crop only) opens a blurred-backdrop detail previewer with smart sizing and `Esc` / click-outside close.

### 📦 Packs, In-Game Rewards & Interactive Analytics
- **In-Game Card Rewards (IGR) & Wildcards:** Mastery Track and event card rewards are captured via Linux memory sync (`pack_kind = 'reward'`, `pack_count = 0`) without padding to 8 cards, and wildcards from both packs and rewards are tracked with dedicated lotus icons and counts.
- **Pack & Card Reward History Sub-View:** Moved history into an on-demand sub-view opened from a prominent button next to the **Pack Openings** heading, adding **Packs Only**, **In-Game Rewards**, and **Wildcards** filters and dramatically lightening main-page rendering.
- **Visual Telemetry & Interactive Drill-Downs:** Replaced the 15-cell KPI strip with 4 visual telemetry cards, added a clickable purple **Wildcards** drill-down in **Card Rarity Breakdown**, built **Pulls by Color Identity** (with a vintage gold-foil clickable **Multicolor** left-to-right gradient pair drill-down) + **Card Type** toggle, fixed Week/Month/Year chart bucketing and labels (`28 Dec`, `28–3 Jan`), and weighted **Top Pulls** by cached 17Lands GIH WR.

### 🎯 Custom Sidebar & Section Icons
- Added custom monochrome SVG glyphs matching `mana-font` for **Packs** (crimped booster pack with center MTG spark) and **Draft** (fanned 3-card pack), and updated **Cosmetics** to `ms-ability-constellation`.

## [2.1.0] - 2026-12-28 — ✨ Packs, Cosmetics, Collection Completion & Arena Achievements

### 📦 Packs & Memory Capture
- **Packs Page & Live Booster Capture:** Dedicated **Packs** sidebar page (renamed from Pack Openings) with unopened pack shelf, wildcard wheel/vault/golden progress cards, and rebuilt analytics. Linux memory capture (`pack_capture.rs`) reconstructs booster openings from `inventory_updates` source 23 (`Booster Open`), collection/economy snapshot diffs, wheel crossings, vault and gem deltas, idempotently via `memory_update_key`.
- **8-Card Pack Accounting:** Every pack counts as 8 cards; unlogged duplicate slots reconciled via Vault progress and standard 8-card layout (including basic lands in common slots) so Commons/Uncommons/Rares/Mythics and Cards Opened always add up.
- **First Pulls & Clickable Highlights:** `is_first` tracking (`owned_before == 0`) adds **First** pull badges for any rarity across Top Pulls, history highlights and opening details; Top Pulls open Card Inspector. Stacked per-set chart + set legend, segmented rarity bar + legend, merged top KPI strip, right sidebar with By Set Breakdown + Top Pulls.
- **Pack Opening History:** Dedicated heading left of search, 10 openings per page with Prev/Next pagination, and filter-aware strips (All = all logged cards, Rares/Mythics = only rare/mythic, Duplicates = logged duplicates or unlogged note).

### 🎨 Cosmetics
- **Dedicated Sidebar Page:** Cosmetics moved out of Card Library beneath Packs; Card Library retains Cards + Completion tabs.
- **Card Styles, Avatars, Pets, Sleeves, Titles, Emotes & Stickers:** Real Arena CardArt style extraction with Parallax/Alternate filters and Scryfall fallback; updated avatar extractor for `ALT_Avatar.CosmeticData`/`CosmeticData_*` bundles with refreshed cache and dedupe; owned/unowned catalogs with 4-column dated pet/sleeve cards, flourished flat-bottom/curl-top title frames, localized emote phrases, die-cut sticker tiles, no CSS grayscale filters, and 40 cards/page pagination.

### 🏅 Collection Completion & 🏆 Arena Achievements
- **Collection Completion Redesign:** Set gallery with large progress rings, gold/emerald/sky completion colors, 1+ copy vs 4× playset metrics, dark `SharpSelect` dropdowns, and filterable set detail modal with layered Card Inspector.
- **Arena Achievements:** Localized/grouped Core, Color Masteries, WPN, Star Trek and Reality Fracture graphs; category/subgroup accordions with persisted state, larger icons/headers, completion fills by category/mana/set color and enhanced completed cards.

### 🧮 Profile, Mastery & Live Library Sync
- **Mastery XP Calculator & Progression:** `get_mastery_calculator`, periodic reward reset timestamps, Mastery progression memory reads, active-track “Up next” rewards, bundled TRK reward fallback, auto set theming/icons, virtualized rail.
- **Profile Robustness:** Richer rank snapshots (draws, percentile, Mythic leaderboard), per-section diagnostics, UTC season normalization, active quest count fix, **Arena Decks removed**, silent throttled refreshes prevent panel flashing.

## [2.0.0] - 2026-12-26 — 🃏 The Live Draft Helper (Public Beta)

> **Community Beta Note:** Live Arena draft recommendations have had limited real-table testing so far (the dev isn't much of a Limited grinder and has zero intention of spending gold drafting *Star Trek*). Feedback, bug reports, and Pull Requests on [GitHub Issues](https://github.com/Balthazzahr/Rhystic-Tracker/issues) are enthusiastically welcomed!

### 🃏 Live Draft Helper & 17Lands CC BY 4.0 Integration
- **Dedicated Draft Workspace (`Draft` Sidebar Section):** Full live drafting workspace tracking current set, format (Quick Draft, Premier Draft, Traditional Draft, Pick Two), pack/pick progression, live pack table, picked pool grouped by colour and sorted by mana value, and Past Drafts archive.
- **Zero-Click Multi-Set 17Lands Ratings:** Automatic stale-while-revalidate sync (24h TTL) from preprocessed **17Lands Public Data Sets (CC BY 4.0)** hosted on the repository's `datasets` branch, never hammering live 17Lands endpoints from user machines. Pre-populated with 8 recent MTGA sets (`TRK`, `FRA`, `HOB`, `MSH`, `SOS`, `TMT`, `ECL`, `TLA`) and maintained automatically by a weekly Monday GitHub Action (`build-draft-datasets.yml`).
- **Four Core Metrics & Full Visual Spectrum:** Displays authentic Card Type icons, Set Rarity emblems (Common black-with-white outline, Uncommon silver, Rare gold, Mythic orange-red), Mana Pips, circular Beleren **Letter Grades** (`A+` purple through blue, green, yellow, orange, to `F` red), **GIH WR**, color-scaled **ALSA**, **IWD**, and **4-Diamond Collection Ownership** pips.
- **Smart Pick Spotlights & Overlap Highlights:** Landscape `art_crop` spotlight cards for **Best Overall** (Yellow), **Best For Your Deck** (Blue — factoring colour commitment, live curve gaps, creature/spell ratios, and deck themes), early-draft **Worth Switching For** (Orange — P1 through early P2 pivot alerts with support context), and cheeky **Rare-Draft Greed** (Purple — unowned Rares/Mythics). Overlapping recommendations render bold diagonal multi-colour stripes and alternating dashed borders on pack rows.
- **Dynamic Deck Composition & 16+ Archetype Detection:** Embossed mana-symbol curve bars with winning-deck target lines per set and colour pair, emerging colour-pair filter chips with manual pinning, Quick-to-Premier dataset fallback, low-sample graceful fallback (<500 games → All Decks GIH WR → ATA), and synergy/bomb recognition across Aggro, Midrange, Control, Tempo, Ramp, Combo, **Tribal**, Landfall, Artifacts, Enchantments, Auras/Voltron, Equipment, Aristocrats, Reanimator/Graveyard, Spellslinger, Blink, Tokens, and Lifegain.

### 🪟 Always-On-Top Live Draft Overlay
- **Dedicated Floating Overlay (`#/overlay/draft`):** Compact, movable, always-on-top draft companion window matching Rhystic Tracker's sharp `0px` matte aesthetic with art-crop spotlights, sorted pack list, colour-pair chips, and curve strip.
- **Auto-Open Toggle:** Automatically launches once per real Arena draft (controlled in **Settings → General & Behavior → Auto-Open Live Draft Overlay**, enabled by default).
- **Completed Draft Preview:** Transitions in-place upon draft completion to display the **Top 2 Suggested 40-Card Builds**, estimated win rates, top 3 headline cards per build, and a one-click jump to the main Deck Builder.

### 🛠️ Multi-Build 40-Card Draft Deck Builder
- **Up to 3 Ranked Builds:** Evaluates the drafted pool into up to three ranked 40-card decks (2-colour and splash builds) with estimated win rates and official MTG **Guild / Shard / Wedge + Theme** names (e.g. *Gruul Tempo (Landfall)*).
- **Accurate Mana Base & Hybrid Pip Solver:** Allocates basic lands by exact coloured pip density, handles pure hybrid costs without spurious off-colour basics, and accounts for drafted nonbasic lands.
- **Flexible Grouping & MTGA Export:** Switch between **Mana Value** (with generic mana circle headers), **Card Type**, **Colour**, and **Rating** views; move cards between Maindeck and Sideboard; inspect full 17Lands stats in **Card Inspector**; and export with **Copy for MTGA**.

### 🎞️ Pick-by-Pick Replay & Match W-L / Trophy Linkage
- **Complete Draft Replay (`DraftReplayModal`):** Saves every pack snapshot (P1P1 through P3P15) in SQLite and lets you step through every pick comparing your choice against the 17Lands #1 pick and cumulative win-rate delta.
- **Automatic Arena Match Linkage:** Links real drafts to played Arena Draft matches, showing **W-L records** and gold **Trophy (`★`)** badges on 7-win (or 3-0 Traditional) runs in Past Drafts.

### ⚡ Rendering Performance, Feedback & Diagnostics
- **WebKitGTK Zero-Lag Pass:** Eliminated CSS `drop-shadow` filters on repeating rows in favor of native SVG/mask strokes, and replaced `onMouseMove` React state updates with zero-rerender DOM hover previews (30% larger card previews).
- **One-Time v2.0.0 Welcome Modal & Feedback Links:** Added cross-platform allowlisted `open_external_url` IPC, updated `WhatsNewModal` for v2.0.0 with direct GitHub Issues & PR links, added a **Beta Feedback** header button in Draft, and added 17Lands CC BY 4.0 attribution to **Settings → About**.
- **Built-in Draft Simulator (Test Environment Only):** Dev-only `Player.log` simulator with 6 test scenarios (Quick, Premier Missing P1P1, Pick Two, Mid-Draft Launch, Duplicate Lines, Unknown grpId), rotating packs, and full parser event trace for regression testing without spending Arena tokens.

## [1.10.1] - 2026-12-25 — ✨ Mastery Pass Rewards, Dynamic Set Theming & Ranked Season Fix

### 🏆 Mastery Pass & Automatic Set Theming
- **Full Track Lengths & Real Reward Schedules**: Replaced observed-node truncation with authoritative track metadata (`TRK` 72 free / 80 premium+, `FRA` 40 free) and automatic track-length derivation from captured memory schedules for future sets.
- **Live Memory Mastery Capture (Linux) + Bundled TRK Fallback**: Added read-only capture of the full visible `RewardTrack` reward schedule (with card-style name enrichment from `cards_cache`), plus a bundled `TRK.json` fallback for Windows, macOS, and fresh installs.
- **Automatic Scryfall Set Theme Engine**: Samples flagship Scryfall card art per set to derive a muted dark-UI accent palette, ambient backdrop art, and oversized set emblem watermark — cached locally for offline use across `TRK` and all future sets without app updates.
- **Virtualized Rail & Clear Progress Hierarchy**: Horizontally virtualized the 72–80-level rail with `@tanstack/react-virtual` and instant scrolling (fixing WebKitGTK software-renderer CPU spikes), with accent-washed achieved levels vs. desaturated upcoming levels.
- **Automatic Set Icons & Silent Scryfall Set Sync**: Added `SetSymbol` + local disk SVG cache (`$APPCONFIG/seticons/`) for sets not yet in Keyrune (including Star Trek `TRK`), placed the set emblem before the Mastery widget title, and made new Scryfall set metadata/icon/card-DB syncing fully automatic in the background.

### 📈 Ranked Ladder & Dashboard Fixes
- **Ranked Ladder Default Season**: Removed hardcoded season `95` fallback so the view follows the live season automatically as async data arrives while preserving explicit past-season or All Time selections.
- **Win Reward Tracks**: Muted the next unearned Daily/Weekly win tier so earned vs. unearned tiers are immediately distinct.

### 🔮 Direct Memory Reader Hardening
- **Null-Safe & Live-Object Checks**: Handled uninitialized Mastery controller vtables cleanly as `not_visible`, verified `m_CachedPtr != 0` to skip destroyed GC remnants, and skipped Mastery heap scans on manual sync when `RewardTrack` isn't open.
- **Bounds & Timeout Caps**: Added `max_entries` allocation caps to Mono dictionary reads, iteration limits to Mono pointer/hash/inheritance walks, timeouts on direct `spawn_blocking` reads, log auto-discovery fallback for scene priming, and future-set schedule validation.

## [1.10.0] - 2026-12-24 — 🔮 Live Library Sync: Exact Collection, Economy, Rank & Quests Straight From MTG Arena

### 🔮 Live Library Sync (Read-Only Memory Reader, Linux)
- **Exact Collection Ownership**: Reads the player's real `grpId → count` dictionary directly from the running Arena client, validated against `cards_cache` before applying (counts bounded 1–4, unknown IDs rejected, empty/partial reads refused).
- **Live Economy & Inventory**: Gold, Gems, Common/Uncommon/Rare/Mythic Wildcards, wildcard track position, Vault percentage, Draft/Jump-In tokens, Golden Pack progress, Mastery Orbs, and unopened Booster Packs.
- **Ranked Ladder**: Constructed and Limited season, tier, level, step, wins, losses, and draw metadata.
- **Daily Quests & Reward Track Wins**: Active daily quests with progress, goals, rewards, and swap state; daily/weekly win sequences without overwriting log-learned reset timestamps.
- **Snapshot History & Rollback**: Versioned `collection_snapshots` table records pre-sync, applied memory, pre-restore, and restore-point snapshots with SHA/FNV checksums and one-click rollback; matches, decklists, booster openings, and `draw_seen` are never touched.
- **Opt-In & Read-Only**: Off by default; own visible profile data only; no injection, hooks, memory writes, game-file edits, network calls, opponent data, or hidden match state.
- **Flexible Access**: Direct `/proc/<pid>/mem` read on Steam/Proton, umu, and Lutris pressure-vessel setups; tiny `rhystic-memread` helper + one-off polkit **Sync as Admin** fallback when the kernel denies direct access.
- **Log-Write Guard**: Once exact memory ownership is applied, draws, decklists, and booster log events can no longer overwrite inventory-managed ownership.
- **Settings Panel**: Full status/access display, per-section sync report, toggle, Sync Now, Sync as Admin, snapshot history & restore, and optional helper setup guide in **Settings → MTGA Connection**.
- **First-Run Welcome Wizard**: A guided 3-step welcome modal appears once on first launch of v1.10.0, explaining what Live Library Sync reads, its read-only/no-injection safety guarantees, and offering a simple one-click **Enable Live Library Sync** opt-in (or **Not now**). Brand-new users complete the normal Setup Wizard first, then see the Live Library Sync welcome.
- **Sidebar Live Sync Status**: Compact status box above the theme selector — green pulsing **Live Sync On**, gray **Live Sync Off**, or red error reason (e.g. **Arena Not Running**) — with a hover popover for details, last sync outcome, and a one-click **Turn On / Turn Off Live Sync** toggle.
- **Clear Failure Reasons & Platform-Accurate Status**: Failed sync reports now show why (e.g. **Failed — Arena not running** with *Reason: MTG Arena is not running — open the client to sync*), and the sidebar no longer mislabels Linux distros as unsupported.
- **Automatic Refresh Wiring**: Dashboard economy, rank, quests, reward tracks, and mastery widgets plus Card Library refresh immediately on sync/restore events.

### 🃏 Card Ownership UI & Universes Beyond Titles
- **Simplified Ownership Diamonds**: Exact-sync ownership displays as standard diamonds with a **“Synchronized from live client”** hover tooltip — no lock badges or explanatory clutter; backend still guards against accidental manual edits in memory mode.
- **Per-Printing Alternate Titles**: Printing metadata now returns `primary_name`, per-printing `name`, `alt_name`, and per-printing ownership. Card Inspector headers and labels dynamically follow the selected printing (e.g. *Phyrexian Tower* ↔ *Starfleet HQ, Under Assault*), while standard card lists keep the primary name and decks using Universes Beyond artwork show the renamed title.
- **Smart Default Printing**: Card Inspector prefers an explicitly saved default art, then the deck's actual printing, then an owned primary-name printing, instead of defaulting to the newest alternate-art printing.

### ⚔️ Data Accuracy & Linux Fixes
- **Brawl Opponent Commander Capture**: Parse bundled `ConnectResp` + opening `GameStateMessage` payloads together so opponent commanders appear reliably in Match History and Live HUD.
- **Live Deck Tracker Accuracy**: Authoritative zone snapshots, retired/deleted instance cleanup, opening-hand dedupe, token exclusion, and sideboard/non-physical zone filtering for accurate remaining counts.
- **Deck Tracker Overlay Usability (Linux)**: Dedicated overlay capability permissions, reliable drag handle, resize grips, clamped persisted position/size, always-on-top reassertion, and GTK `Utility` hint so Hyprland/tiling WMs float the overlay.

### 📦 Packaging & Documentation
- Linux release tarball and `install.sh` now include `rhystic-memread`.
- Updated **User Manual & Setup Guide** with Live Library Sync setup, safety, privacy, snapshot rollback, and alternate-printing behavior.
- Updated **README**, **Project Specification**, **Architecture**, and **Roadmap** for v1.10.0.

### 🙏 Contributors
- **Alexandra Østermark ([@cramt](https://github.com/cramt))**: originated the Linux memory-reader approach and contributed the first `rhystic-memread` prototype, Mono runtime traversal, and collection-sync foundations in PR #22 — the foundation for Live Library Sync.

### 🗺️ Coming Soon
- Windows & macOS memory-reading support for Live Library Sync (currently Linux-only).
- Historical pack-opening capture from the client.
- In-app deck building environment.
- Additional memory-backed data and roadmap enhancements.

## [1.9.3] - 2026-11-07 — 📈 Ranked Ladder Continuum, Dual-Distance Telemetry & Reward Visuals

### 📈 Ranked Ladder View Refinements & Intraday Granularity
- **Streamlined Top Navigation**: Cleaned top header to essentials—Season Selector on the far-left and Constructed/Limited mode toggle on the far-right, purging unneeded win/loss and play/draw filters.
- **Embedded Heading Filters**: Relocated time filters directly into the Season Progression graph heading with complete selection: `1D`, `7D`, `30D`, `60D`, `Full Season`, `Previous Season`, and `All Time`.
- **Intraday Granularity Preservation**: Upgraded continuous timeline generator (`buildContinuousTimeline`) to preserve all individual intraday match peaks and drops while keeping clean calendar-day legend formatting on the X-axis.
- **Equal 50-50 Analytical Split**: Rebalanced Ranked Match History and Deck/Format performance panels into an equal 50/50 horizontal split, expanding the Record column to prevent text overflow.

### 🎯 Dual-Distance Telemetry & Authentic Reward Visuals
- **Dual-Distance Target Tracking**: Current Rank box now displays both the distance to the immediate division (e.g. `6 Tier Points to Silver I`) and distance to the next major rank (e.g. `12 Tier Points to Gold IV`).
- **Dynamic Tier-Accurate Coloring**: Division and major rank distance targets are dynamically styled in their respective tier colors (silver for Silver, gold for Gold, teal for Platinum, cyan for Diamond).
- **Scaled Telemetry Typography**: Enlarged win-loss record and net progress font to prominent `text-xl` monospace tabular-nums with aligned percentage and metric labels.
- **Authentic MTGA Reward Visuals**: Replaced generic delivery package icon with `<Layers />` (card stack icon from the Wildcards widget) for Booster Packs, `<Coins />` for Gold, and `<Sparkles />` for Card Styles.

## [1.9.2] - 2026-11-06 — 🛠️ RankedLadderView Import Hotfix
- **Hook Import Restoration**: Added missing `useCallback` import in `RankedLadderView.tsx` resolving runtime reference errors.

## [1.9.1] - 2026-11-06 — 🎯 Dynamic Match-Time Tier Points Hotfix
- **Dynamic Match-Time Calculations**: Synchronized intra-match tier point attributions across timeline snapshots and climb delta computations.

## [1.9.0] - 2026-11-06 — 🏆 Dedicated Ascend / Ranked Ladder View
- **Dedicated Ranked Navigation**: Introduced full-page dedicated Ascend / Ranked Ladder view accessible via the primary navigation sidebar (`Swords` icon).
- **Multi-Season Climb Analytics**: Integrated deep season progression tracking, format breakdown charts, and ranked deck performance matrix.

## [1.8.3] - 2026-11-05 — 🏆 Ranked Ladder Overhaul & Victory/Defeat Breakdown Analytics

### 🏆 Ranked Ladder Widget Overhaul
- **Continuous Over-Time Climb Progression**: Replaced the static snapshot view with an interactive, continuous climb graph supporting `1D` (intra-day match climb), `7D`, `30D`, `This Season`, `Last Season`, and `All Time` filters.
- **Seamless Multi-Season Boundaries**: Reconstructed season transitions with an exact 50/50 day-gap distribution, a fixed 8px dark dividing gap, solid capping borders, and matching continuous gradient fills up to each season's border without dipping to zero or producing dark gaps.
- **Sub-Division Tier Points Tracking**: Integrated exact tier-point (pip) vertical attribution (6 units per division across all tiers from Bronze IV to Mythic) so intra-division wins and losses dynamically shift the climb curve.
- **Visual Tier Standard Compliance**: Tier indicator lines (`── SILVER ──`, etc.) now sit strictly above the line inside the higher tier space with automatic horizontal collision avoidance on season breaks.
- **Instant Filter Switching**: Disabled layout transition animations on the chart Area series for snappy 0ms switching across time horizons.
- **Terminology Alignment**: Standardized all UI references from legacy "steps/pips" to authentic "Tier Points" across the widget continuum rail, tooltips, and climb history modals.

### ⚔️ Victory & Defeat Breakdown Widget Overhaul
- **5-Category Result Analytics**: Upgraded match resolution tracking into 5 explicit categories: Complete Match Win, Opponent Conceded, Timeout/Game Rule, Standard Defeat (Zero Life / Deckout), and Player Conceded.
- **Color-Coded Segmented Breakdown Bar**: High-contrast visual ratio bar displaying exact percentages and counts for every win and loss modality.
- **Detailed Drill-Down Inspection Modal**: Interactive modal allowing one-click drill-downs into match lists, opponent commanders, turn durations, and final life totals for each resolution category.

## [1.8.2] - 2026-11-05 — 🎯 Match History Opponent Search Synchronization Hotfix

### 🎯 Match History Search & Filter Synchronization
- **Two-Way Search State Sync**: Added `onSearchChange` communication between `MatchHistoryView` and parent `App.tsx` state. Resolves issue where clearing an opponent name (e.g. from table clicks or the dashboard Frequent Opponents widget) would re-apply the filter when navigating away from Match History and back.
- **Table Opponent Click Handlers**: Updated opponent name clicks in both Matchup and Opponent columns to sync search terms directly through `handleSearchChange`.
- **Search Clear Handling**: Bound `onClear` and `onChange` on `GlassSearchInput` so clicking the clear button (`×`) or deleting query text immediately resets root application search filter state.

## [1.8.1] - 2026-11-05 — ⚡ Performance Overhaul, Modal Escape Stack & Engine Stability

### ⚡ WebKitGTK & Linux Rendering Performance Overhaul
- **Elimination of Backdrop Filters**: Replaced 31 performance-degrading instances of CSS `backdrop-blur-*` across modals, Bento-box widgets, toolbars, tables, and overlays with opaque, hardware-accelerated dark backgrounds (`bg-neutral-950/95` and `bg-neutral-900/90`). Eliminates severe frame drops and window stutter under WebKitGTK and composited Linux window managers.
- **Instant Card Inspector Opening**: Switched `CardInspectorModal` opening to zero-latency synchronous display (`hoverArtCardId || selectedMatchCardId || inspectionCardId`), eliminating modal open delays.
- **Deck Detail Instant Skeleton**: Added an immediate skeleton loading state and deferred async deck calculations via `requestAnimationFrame`, eliminating UI freezes when opening decks from the Deck Library.
- **60fps Pure-CSS Deck Box Animation**: Refactored the Deck Box Card lid animation from JavaScript-timed intervals to hardware-accelerated pure CSS (`transform: translateY(-8px) scale(1.02)`), delivering fluid hover transitions.

### ⌨️ Global Modal Escape-Key Stack & Horizontal Paging
- **Hierarchical Modal Escape Stack**: Built a centralized `useModalEscape` hook tracking active modal depths. Pressing `Escape` now cleanly dismisses the topmost modal without closing underlying modals or losing state.
- **Universal Escape Support**: Integrated escape handling across all 20+ modals (Card Inspector, Match Info, Deck Detail, Leaderboard modals, Quest Stats, Rank History, Wildcards, and column customizers).
- **Achievements View Mouse Wheel Paging**: Added horizontal mouse wheel and trackpad scroll handling (`wheelRef`) to the Achievements card view to match the Deck and Card libraries.

### 🛡️ Core Engine Stability & Backend Enhancements (PR #26)
- **Single-Flight Database Initialization**: Added `tokio::sync::OnceCell` to `DatabaseManager::get_pool()` to eliminate concurrent initialization races on startup.
- **String-Aware JSON Block Accumulation**: Upgraded log parsing accumulator with string state tracking, preventing GRE JSON parsing errors from escaped brackets within nested strings.
- **Bo3 Turn & Damage State Isolation**: Hardened match assembler to reset combat turn maps, hero damage tracking, and combat attribution cleanly between Best-of-3 games even when message IDs repeat.
- **Batched Card Metadata Lookups**: Optimized Match Timeline and details queries with batched card lookups (`WHERE grp_id IN (...)`), reducing database round-trips.
- **Timeline Row Memoization**: Wrapped `RoundTurnGroup` and `TurnActionRow` in `React.memo` to eliminate redundant re-renders during combat replay scrolling.

## [1.8.0] - 2026-10-28 — 🎴 Live Deck Tracker Pop-Up Window & Dynamic Odds Telemetry

### 🎴 Live Deck Tracker Pop-Up Window
- **Standalone Always-On-Top Pop-Out**: Introduced a dedicated floating overlay window for real-time deck tracking during MTGA matches (`/overlay/deck-tracker`), built for both multi-monitor setups and compact single-screen overlays.
- **Auto-Open on Match Start**: Added an automated launch toggle in **Settings → General & Behavior** (`autoOpenDeckTracker`) that summons the deck tracker window the moment an active match begins.
- **Smart Window Position Memory**: Window position is persistently remembered across game restarts, match completions, and system reboots both locally and in backend configuration (`save_deck_tracker_position`).
- **Post-Match Standby Screen**: Displays quick match victory/defeat animations before transitioning to a clean standby screen with centered Rhystic Tracker branding, a neat border frame, and a dedicated close button.

### 📊 Real-Time Draw Odds & Probability Telemetry
- **Dynamic 3-Way Probability Bar**: Live hypergeometric probability telemetry banner calculating odds for your immediate next draw:
  - **Lands** (`ms ms-land`, emerald green banner) with remaining pool count.
  - **Creatures** (`ms ms-creature`, amber banner) with remaining count.
  - **Spells** (`ms ms-instant`, non-creature spells banner covering instants, sorceries, artifacts, enchantments, planeswalkers, and battles).
- **Dedicated Brawl Commander Section**: Pinned Command Zone section at the top of the card roster for Brawl matches, displaying commander tax and command zone status. Automatically hides during non-Brawl formats.
- **Foldable Zones with Persistent State**: Collapsible accordion headers for **Cards in Hand**, **Cards on Battlefield**, and **Graveyard & Exile** cards. Collapsed/expanded states are saved permanently in local storage across games.
- **Flexible Sorting**: Added persistence for card sorting by Draw Chance (`%`), Mana Cost (`Mana`), or Name (`Name`).

### 🚀 What's New Splash Modal
- **One-Time Feature Announcement**: Added a streamlined v1.8.0 onboarding splash modal informing users about the new pop-up deck tracker with direct buttons to explore the overlay or configure its settings.

## [1.7.8] - 2026-10-08 — 📦 Graphical Booster Pack Fanning, Economy Widget Alignment & Dashboard Persistence

### 📦 Graphical Booster Packs & Inventory Alignment
- **Fanned Booster Pack Graphics**: Overhauled unopened booster pack presentation in `CurrenciesVaultWidget` from a plain vertical list into authentic physical foil booster packs. Packs fan dynamically from a shared bottom-center anchor:
  - 1 Pack: Single upright foil pack.
  - 2 Packs: Alternating diagonal fan (-14° front, +14° back).
  - 3 Packs: Centered upright pack with left (-20°) and right (+20°) cards fanning diagonally up and out.
  - >3 Packs: 3-pack fan visual representation with multiplier text (`X{count}`).
- **Keyrune Set Logo Sizing**: Set logos scale crisply to 38px with explicit font-size styling overriding global sheet inheritance.
- **Golden Pack Support**: Added backend detection for MTGA unopened Golden Packs (`CollationId: 900980`) omitting `SetCode` in inventory telemetry. Golden Packs render with radiant golden foil gradients, bright crimp seals, and the authentic Planeswalker emblem (`ms ms-planeswalker`).
- **Economy Widget Alignment**:
  - Moved **Golden Pack Progress** (10 segmented pips and pack distance tracker) into **Currencies & Inventory** (`CurrenciesVaultWidget.tsx`) beneath the booster packs.
  - Moved **Vault Progress** (rotary combination tumbler dial, lock/unlock indicators, tier achievement badge, and stepped safe bar) into **Wildcards & Vault** (`WildcardsGoldenPackWidget.tsx`).
  - Updated widget titles, subtitles, and added backwards-compatible aliases in `widgetRegistry.tsx`.

### 🧭 Dashboard Page Persistence Setting
- **Settings Toggle**: Added a **"Remember Dashboard Page"** toggle under **Settings → General & Behavior → Startup & Navigation** to choose between persisting the last viewed dashboard page across tab switches and app restarts, or always resetting to Dashboard Page 1.
- **Instant Search Integration**: Indexed with search terms like `"persist"`, `"remember dashboard"`, and `"page"`.

## [1.7.7] - 2026-10-07 — 🎯 Early Concession Telemetry & Active Quest Completion Synchronization

### 🎯 Pre-Game & Early Concession Telemetry
- **Pre-Mulligan Play vs Draw Resolution**: Resolved issue where conceding during the mulligan phase before turn 1 recorded matches as "Play" by default (#20). MTGA emits an initial `GameStateType_Diff` state payload containing `turnInfo.activePlayer` prior to the start of turn 1 and before mulligan requests are completed. The parser and game assembler now capture this early active seat immediately, ensuring correct Play / Draw classification regardless of when a concession takes place.
- **Brawl Opponent Colors on Early Concession**: Fixed empty opponent color pips in Match History when an opponent concedes before casting spells or playing lands (#18). When `match_cards` contains 0 observed cards for the opponent, Match History automatically queries the Scryfall color identity and colors of the opponent's identified Commander from `cards_cache`, displaying the correct commander color pips.

### 📜 Active Quests Synchronization & Completion Reliability
- **End-of-Match Quest Reconciliation**: Addressed persistent incomplete state on the Active Quests widget where quests completed in-game remained displayed as in progress. When MTGA synchronizes quest state with an empty active quest batch (`{"quests": []}`), the database manager now safely transitions all previously active quests to completed, recording accurate completion timestamps and reward tallies.

## [1.7.6] - 2026-10-04 — 📜 Daily Quest Rerolls, Upgrades & Expanded Modal Analytics

### 📜 Daily Quest Reroll & Upgrade Tracking
- **Automated Re-roll Detection**: When MTGA syncs daily quest updates (`record_quests_update`), any quest that was active and vanishes without being completed while replaced by a new quest is automatically identified, classified, and persisted as a daily re-roll event.
- **Dedicated Persistence**: Created `player_quest_rerolls` table tracking original and replacement quest IDs, titles, and gold rewards, net gold impact (`gold_diff`), and exact timestamps.
- **Historical Backfill Migration**: Added retroactive backfill in database initialization to reconstruct past re-roll events from historical active quest telemetry.
- **Aggregated IPC Telemetry**: Implemented `get_quest_reroll_stats` returning total re-rolls performed, 500g $\to$ 750g upgrade count, upgrade conversion rate (`%`), net bonus gold earned, and chronological swap history.

### 📊 Widened Quest Statistics Modal & Layout Refinements
- **Expanded Modal Frame**: Widened the `QuestStatisticsModal` container to `w-[94vw] max-w-7xl max-h-[90vh]` to accommodate multi-column analytics comfortably.
- **Repositioned Reroll Analytics**: Moved the **Daily Quest Rerolls & Upgrades** section directly above **Individual Quest Records & Velocity**.
- **Compact 4-Card Summary Grid**: Displays Total Rerolls, 500g $\to$ 750g Upgrades, Net Gold Gained, and Same-Tier Swaps alongside the detailed swap history table.
- **Single-Row Guild Pair Frequency**: Streamlined the **Guild Color Pair Frequency** container to `grid-cols-5 lg:grid-cols-10 gap-1.5` with compact padding, size 11 mana pips, and responsive typography so all 10 Ravnica guild pairings fit neatly across **one single row**.
- **Lean Active Quests Widget**: Kept the primary dashboard widget clean and focused on active quest slots while routing comprehensive re-roll and upgrade analytics into the statistics modal.

## [1.7.5] - 2026-10-03 — 📦 Booster Inventory Count Parsing Fix

### 🐛 Bug Fixes & Inventory Engine
- **Booster Pack Empty Count Fix**: Resolved critical issue where unopened booster packs in the Currencies & Inventory widget remained visible after being opened in MTGA. When all booster packs for a set are cracked, the MTGA client omits the `Count` key from inventory JSON payloads (logging `{"CollationId": ..., "SetCode": "..."}`). The parser previously defaulted missing counts to `1` via `unwrap_or(1)`, causing exhausted pack collations to persist indefinitely. Changed the default fallback to `0` and added regression tests.
- **Snapshot Hygiene**: Realigned latest player economy snapshots so zero-balance booster inventories immediately clear in the Currencies & Inventory shelf.

## [1.7.4] - 2026-10-03 — 🪷 Wildcard Spending History, Timeline Craft Markers & Inventory Polish

### 🪷 Wildcard Spending History Modal & Direct Exploration
- **Dedicated History Modal**: Added a comprehensive `WildcardHistoryModal` providing an audit trail of cards crafted and wildcards acquired from packs and vault progress.
- **Direct Card Trigger**: Clicking any of the 4 wildcard cards (Common, Uncommon, Rare, Mythic) in the Wildcards & Golden Pack widget instantly opens the modal pre-filtered to that specific rarity.
- **Rarity & Type Filters**: Filter transactions by transaction type (`All`, `Crafted Only`, `Added Only`) and rarity (`All`, `Mythic`, `Rare`, `Uncommon`, `Common`) with quick-glance total counts.
- **Summary Header**: Displays total cards crafted versus wildcards earned across all four tiers with authentic MTGA lotus iconography.

### 📈 Economy Trends Crafting Markers & Enriched Tooltips
- **Timeline Craft & Acquisition Markers**:
  - **Red "X"**: Custom SVG cross indicator rendered at points on the wildcard timeline where cards were crafted (balance decreased).
  - **Green Diamond**: Custom SVG diamond indicator rendered at points where wildcards were added/earned (balance increased).
- **Enriched Tooltip Badges**: Hovering over points displays clear contextual tags (`✕ Crafted Cards: -1M -1R` or `◆ Added Wildcards: +1R`) alongside minute-precise timestamps and balance levels.

### 📜 Active Quests State Synchronization & Snapshot Hygiene
- **Sync Fix**: Removed a stale database dump step in `launch-test.sh` that was restoring pre-swapped quest records from dev database dumps over the fresh live production snapshot.
- **Accurate Active Quests**: Resolved stale active quest counts so the widget strictly reflects MTGA's actual active quest inventory.

### 🎒 Currencies & Inventory Visual Polish
- **Quadrant Header**: Reorganized currencies into a balanced 2×2 grid (Gold, Gems, Draft Tokens, Jump In!).
- **Booster Pack Shelf**: Clean scrollable booster shelf with authentic set titles and Keyrune icons (`HOB`, `TLA`, `ZNR`, `THB`, `MSH`, `FRA`), preventing overflow on compact layouts.
- **Vault Progress Bar**: Enhanced combination-safe styling with rivets and ticks along the progress bar with high-contrast centered progress percentage.

## [1.7.3] - 2026-10-02 — 📜 3-Slot Quests Layout, Completed Stamps & Self-Healing State

### 📜 Active Quests 3-Slot Visual Layout & Snug Progress Bars
- **Authentic 3-Slot Format**: The Active Quests dashboard widget and the Quests & Rewards Overview widget now consistently render 3 slots reflecting MTGA's native layout.
- **Snug Progress Bar Placement**: Moved the quest progress bar directly beneath the quest title and reward indicators inside the card body, eliminating the visual gap where progress bars were stranded at the widget floor.
- **Completed Stamps & Dimmed State**: The most recently completed quests are displayed in remaining slots with dimmed opacity (`opacity-55`) and stamped with a bold MTGA-style angled green watermark badge (`✔ COMPLETED`).
- **Empty Slot Placeholders**: Render clean dashed empty placeholder cards when fewer than 3 total quests exist in history.

### 🛡️ Backend Self-Healing Quest State Machine
- **Strict Active Status Enforcement**: Fixed an issue where active quests with incomplete progress could erroneously remain marked as completed. In `record_quests_update`, if `ending_progress < goal`, status is unconditionally kept as `"active"` and `completed_at` is cleared to `NULL`.
- **Database Startup Auto-Repair**: Added self-healing migration in `DatabaseManager::init()` to automatically restore any historical quests where `status != 'active' AND current_progress < goal`.
- **Top 3 Quests Query**: Updated `get_active_quests()` to select active quests first, followed by the most recently completed quests up to a total of 3.


### 📑 Multi-Page Modular Dashboard & Sticky Navigation
- **Multi-Page Layout Support**: Added full support for organizing widgets across distinct dashboard pages (Page 1, 2, 3...).
- **Direct Header Page Selector**: Minimalist squared-circle page indicators (`1`, `2`, ...) docked directly after the `DASHBOARD` title for rapid one-click page switching.
- **Customize Mode & Page Management**: Entering Customize mode reveals an authentic amber `+ Add Page` button directly adjacent to the page indicators, plus per-widget page relocation selectors allowing widgets to be smoothly moved across pages.
- **Pinned Sticky Header Bar**: The entire dashboard top bar (title, page indicators, live color dots, customize button, and widget catalog triggers) remains firmly pinned to the top of the viewport while the modular widget grid scrolls independently.

### 🪙 Economy Trends Aggregation & Time Filtering
- **Granular Time Range Filtering**: Added quick toggle controls (`24H`, `7D`, `30D`, `ALL`) to the Economy Trends widget.
- **Intelligent Day Grouping**: Automatically collapses frequent automated snapshots into daily end-of-day balances across multi-day views while maintaining full transaction granularity in the 24H inspection mode.

### 📜 Authentic MTGA Quest Objectives & History Backfill
- **In-Game Objective Titles**: Standardized quest records, analytics velocity tables, and frequency modals to display authentic in-game MTGA objective text (e.g. *"Cast 20 white or blue spells."*, *"Play 25 lands."*) instead of internal developer identifiers.
- **Archived Telemetry Backfill**: Reconstructed and populated historical quest completion lifecycles from archived MTGA logs into SQLite.

## [1.6.3] - 2026-09-23 — 🏆 Progressive Card Achievements, Trophy Case & Live HUD Polish

### 🏆 Progressive Card Achievements & De-duplication
- **Progressive Distinction Logic**: Refactored card achievement calculations (`get_global_achievements` and `get_card_printings`) so each individual card can earn each achievement tier progressively once, eliminating redundant multi-tier duplicate awards (e.g. "Silver × 2").
- **Match History Timelines & Direct Navigation**: Achievement awards now record the precise timestamp and `match_id` of the match in which they were earned. Clicking any achievement date or distinction in the Trophy Cabinet or Achievement Detail modal directly opens the Full Match Inspector for that match.

### 🛡️ Achievement Detail & Trophy Cabinet Visual Overhaul
- **Hero Shield Positioning**: Redesigned the `AchievementDetailModal` header geometry, scaling the emblem to `size="hero"` with adjusted top/left offsets and container padding so the shield sits cleanly adjacent to titles without overlapping decorated cards.
- **Card Decorator Grid**: Reorganized decorated cards into a responsive 3-column grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`) with dedicated tier badges underneath card titles and direct match jump links.
- **Trophy Case Layout Refinement**: Centered and scaled badge emblems to `size="3xl"` (130px container) in `CardTrophyCaseModal`, eliminating vertical clipping and overlapping text.

### ⚔️ Live Match HUD Post-Match Polish
- **Clean Inline Badges**: Redesigned the post-match earned achievements row in `LiveHUDView` to display icon-only badges (`size="lg"`) horizontally to the right of the card name, matching card preview art dimensions with full hover tooltips.

## [1.6.2] - 2026-09-23 — 💎 Card Ownership Consolidation, Scryfall Set Reminder & Settings UI Polish

### 💎 Collection Card Ownership Integrity & UI Stability
- **Multi-Printing Ownership Consolidation**: Updated `DatabaseManager::set_collection_card_count` to consolidate card ownership by name in `collection_cards`. Setting a card to $N$ copies ($1 \le N \le 4$) clears orphan records from other printings of the same card name and assigns $N$ to the active printing, guaranteeing that sum totals never fluctuate or exceed the chosen diamond count.
- **Zero-Flicker Card Inspector**: Fixed the `useEffect` overlay dependency in `App.tsx` so diamond clicks update local state instantly without wiping modal stats, resetting printings, or re-requesting Scryfall flavor texts.
- **Cross-View Live Synchronization**: Included card `name` in `rhystic-collection-updated` events to ensure representative card tiles in the Card Library update immediately in memory alongside database persistence.

### 🔔 Dynamic Scryfall New Set Detection & 1-Click Sync Reminder
- **New Set Reminder Modal**: Added `NewSetReminderModal` adhering to the standard modal frame (`bg-neutral-950 border border-white/20 shadow-2xl rounded-none`) alerting users whenever new MTG set releases are detected on Scryfall.
- **Direct 1-Click Synchronization**: Users can update both Scryfall set metadata and the MTGA card database directly from the popup with live animated progress and confirmation feedback.
- **Smart Acknowledgment**: Includes a "Remind Me Later" dismissal that records acknowledged set codes in local storage to prevent intrusive repeat popups.

### ⚙️ Settings Storage & Database Button Consistency
- **Standardized Action Button Styling**: Aligned the "MTGA Card Universe" and "Scryfall Set Catalog" controls in the Storage & Database tab to use full action buttons matching "Pre-download Collection Art" and "Extract Avatars from MTGA Client".
- **Telemetry & Indexing Feedback**: Added inline status messaging displaying indexed card counts, indexing duration in milliseconds, and set update counts.

## [1.6.1] - 2026-09-18 — 🚀 Unicode Multi-Byte Redaction & High-Speed Polling Hotfix

### 🐛 Critical UTF-8 Character Boundary Crash Fix
- **Safe Unicode Redaction**: Fixed a critical panic in `redact_str` where non-ASCII opponent or player usernames containing multi-byte UTF-8 sequences (e.g. Japanese Kanji, Chinese characters, Cyrillic, accented glyphs, emoji) caused raw byte-slicing crashes in background processing threads. Slicing now operates strictly across Unicode character iterators.
- **Resilient Log Supervisor**: Eliminated recursive thread restart loops triggered by non-ASCII player log entries.

### ⚡ Engine Performance & Mutex Lock De-Contention
- **Singleton Database Pooling**: Cached SQLite connection pools and table migrations via a global async singleton, eliminating continuous SQLite pool initialization storms on 1.5-second live match polling.
- **In-Memory Card Cache & Batch Metadata**: Introduced an in-memory card cache and batch query resolver in `card_db`, eliminating sequential blocking SQL queries inside the live match HUD poller.
- **Non-Blocking HUD Polling**: Refactored `get_live_match_state` to snapshot live state and release the `MatchAssembler` mutex lock immediately, dropping application idle CPU usage to ~0% and preventing tailer channel buffer starvation.

## [1.6.0] - 2026-09-18 — 🪟 The Cross-Platform Windows & Advanced Combat Filtering Release

### 🪟 Official Windows Cross-Platform Release
- **Native Windows Discovery Engine**: Introduced automated discovery for Windows MTGA installations, resolving `%USERPROFILE%\AppData\LocalLow\Wizards Of The Coast\MTGA\Player.log` and the `Raw_CardDatabase_*.mtga` binary cache across native Windows, Epic Games Launcher, and custom Steam drives (`C:`, `D:`, `E:`, `F:`, `G:`).
- **Automated Windows Release Pipeline**: Added continuous automated CI compilation for Windows (`x86_64`) generating standalone `.zip` packages and setup installers alongside Linux and macOS universal bundles.
- **Cross-Platform Parity**: Full feature parity across Linux, macOS, and Windows with zero platform-specific restrictions or proprietary dependencies.

### 🔍 Advanced Match Filtering & Commander Search
- **Multi-Commander & Multi-Card Advanced Filter**: Added an interactive filter builder beneath the *Turn Position (Play / Draw)* section in Advanced Filters. Players can toggle between **Filter by Commander** (OR matching across commander slots) and **Filter by Card in deck** (AND matching across decklists and played cards).
- **Fuzzy Autocomplete with Authentic Mana Pips**: Integrated debounced type-ahead search across the MTGA card database with card types, authentic MTGA mana glyphs, and square art crop icons.
- **Filter Stacking & Removable Tags**: Search queries can be stacked into removable filter chips with square art crops, allowing instant multi-card and multi-commander criteria composition.

### 🃏 Dedicated Commander Columns in Match History
- **My Commander & Opp Commander Table Columns**: Added two customizable columns to the main Match History table (`hero_commander` and `opponent_commander`) displaying the commander name with a square art crop thumbnail.
- **Interactive Card Inspector Drill-Down**: Clicking any commander name in the Match History table opens the full 450px Card Inspector with complete combat metrics, casting timelines, and win rates.

### 📸 Visual Documentation & Assets Overhaul
- **Complete Application Screenshot Refresh**: Replaced all legacy documentation captures with fresh, high-resolution 1.6.0 application screenshots covering the Bento Dashboard, Advanced Filters, Deck Library, Card Library, Achievements, and Leaderboards.

## [1.5.5] - 2026-09-17

### 📊 Format Distribution Widget Enhancements & Layout Scaling
- **Fluid Proportional Grid Scaling**: Replaced static table width constraints with a fluid proportional flex layout (`max-w-[58%]`, `min-w-[160px]`). On wider screen resolutions and larger column spans, the donut chart and format list dynamically expand together without dead space.
- **Refined Chart Breakpoint**: Updated the widget compact threshold from 3 columns down to 2 (`width <= 2 || height <= 1`), keeping the interactive pie chart rendered and accessible on 3-column and 4-column widget configurations.
- **Format Usage Share Metric**: Replaced the previous win rate percentage text in the format breakdown table with the format's overall **usage percentage** (share of lifetime matches).
- **Muted Win-Loss Continuum Underlay**: Introduced a subtle, desaturated horizontal underlay bar behind each format entry visualizing win-loss split proportions using the dashboard's customizable win/loss color theme.

## [1.5.4] - 2026-09-17

### 🐛 Standard Brawl Format Recognition & Reclassification Hotfix
- **Accurate Standard Brawl Queue Resolution**: Resolved an issue where Standard Brawl games queued via MTGA's `Play_Brawl` / `Brawl_Play` identifier were incorrectly logged as generic 100-card `Brawl`. Updated parser format normalization to accurately distinguish Standard Brawl (60-card) queues from Historic Brawl (`Play_Brawl_Historic`).
- **Retroactive Database Reclassification**: Added automated startup database reconciliation that identifies matches recorded under `Brawl` using verified $\le 60$-card commander decks and migrates them to **`Standard Brawl`**.
- **Standardized UI Format Badges & Analytics**: Aligned format chip color hierarchies and dashboard distribution charts to consistently render Standard Brawl badges across Match History, Full Match Inspector, Deck Detail, and telemetry widgets.

## [1.5.3] - 2026-09-17

### 📊 Modular Dashboard Widgets & Telemetry Engine
- **Customizable Bento-Box Dashboard Grid**: Introduced a fully responsive, drag-and-drop customizable dashboard grid allowing players to arrange, resize, and configure their telemetry cards.
- **Interactive Format Distribution Widget**: Added an interactive donut chart with format game distribution, individual win rates, and direct format filtering.
- **Overhauled Fun Facts Engine**: Expanded to 16 dynamic gameplay stats including authentic MTGA watermark icons, Toughest Matchup commander previews, concession-free Fast Wins tracking, and Longest Game battle duration and spell count analytics.
- **New Analytical Telemetry Widgets**: Added Guild & Clan Mastery, Mulligan Resilience Meter, Lucky Charms & Cursed Spells card correlation engine, and Archetype Pace Matrix.
- **First-Launch Splash Screen**: Added a What's New modal introducing the new widgets on first boot with direct navigation to dashboard customization.
- **Streamlined Widget Library**: Retired legacy and duplicate widgets for a focused, high-performance telemetry dashboard.

## [1.5.2] - 2026-09-15

### 🏆 Combat Analytics, Zone Transfer & Achievement Fixes
- **Multi-Annotation Board Wipe Aggregation**: Fixed an issue where mass removal spells (e.g. *Farewell*, *Beyond the Quiet*, *Wrath of God*) that emit granular single-target `ZoneTransfer` annotations failed to trigger the **Sweeper** ($\ge 6$ opponent permanents) and **Cataclysm** ($\ge 10$ total permanents) achievements. Zone transfer wipe events sharing the same spell affector are now aggregated cumulatively.
- **Strict Board Wipe Creature Revocation**: Safeguarded the **Royal Assassin** achievement against board wipes. If a spell destroys or exiles more than 3 opponent creatures across its resolution, it is identified as a board wipe and barred from receiving targeted spot-removal credit.
- **Graveyard Reanimation Distinction**: Disambiguated graveyard-to-battlefield reanimation events from exile/flicker events. Reanimated creatures (such as via *Zombify* or *Reanimate*) no longer falsely trigger the **Blinkmaster** achievement, and now receive dedicated **`REANIMATE`** badges in the Live Match HUD and Match Action Timeline.

## [1.5.1] - 2026-09-13

### 🏆 Achievement Accuracy & Criteria Refinements
- **Royal Assassin Strict Creature Targeting**: Restricted the Royal Assassin achievement strictly to creature spells/abilities destroying or exiling opponent *creatures*. Removed non-creature permanent destruction (such as artifacts and enchantments) from counting towards creatures eliminated, and stripped invalid historical titles (e.g. *Loran of the Third Path* destroying *The Meathook Massacre* and *Golgari Signet*).
- **Rhystic Tracker Hero-Only Card Draw**: Fixed draw event attribution so that symmetrical draws (e.g. *Commit // Memory* causing both players to draw 7 cards) only credit cards drawn by the hero into their own hand, preventing inflated Rhystic Tracker achievement tiers.
- **Swarmer Tier Synchronization & Badge Fix**: Resolved an issue in the Card Inspector and Achievement Viewer where cards awarded Iron tier for Swarmer inadvertently displayed a Bronze badge due to tier initialization fallbacks. Corrected the full 6-tier parsing hierarchy (`Iron`, `Bronze`, `Silver`, `Gold`, `Platinum`, `Legendary`).
- **Standardized Achievement Criteria Descriptions**: Updated the Achievement Detail Modal to display the high-level description for the achievement (e.g., *"Awarded for dealing the killing blow to an opponent."*) under Achievement Criteria, while reserving specific numeric thresholds for the Tier Milestones breakdown.
- **Decorated Card Tier Breakdown Pills**: Replaced generic trigger count pills in the Achievement Detail Modal with color-coded tier count badges (`Legendary ×X`, `Platinum ×X`, `Gold ×X`, `Silver ×X`, `Bronze ×X`, `Iron ×X`).
- **Momir MWM Deck Name Disambiguation**: Resolved an issue where Midweek Magic Momir matches inherited stale Brawl deck names by detecting Momir event signatures and correctly labeling the deck *Midweek Magic (Momir)*.

## [1.5.0] - 2026-09-09

### 🚀 App Performance, Layout Optimization & Milestone Polish Pass
- **Comprehensive Database Query Optimization**: Added targeted composite B-tree indexes across all heavy analytical queries (`idx_matches_status_time`, `idx_turn_events_match_turn`, `idx_impactful_match_seat`, `idx_deck_ach_deck_earned`, `idx_deck_lists_name_updated`). Migrated automatically on boot.
- **Dashboard Widget Memoization & Callback Stabilization**: Wrapped all 10 Bento-box dashboard widgets in `React.memo` and stabilized widget config mutation callbacks in `Dashboard2View` (`handleUpdateWidgetSettings` with stable functional updates), eliminating cascading re-renders across the dashboard grid.
- **Memoized Podium Cards & Scryfall Image Optimization**: Optimized `LeaderboardPodiumCard` with search memoization. Downscaled `DeckBoxCard` hover peek thumbnails from `normal` to `small` (`version="small"`), slashing image memory and network payload by ~70% while improving rendering sharpness. Removed slide-in card animations for instant deck box loading.
- **Dashboard Modernization & Legacy View Purge**: Retired the legacy dashboard view toggle, leaving a clean, focused, customizable Bento-box grid interface.
- **Current Streak Widget Redesign**: Replaced the previous bulky header with centered, taller streak boxes capped at 10 matches, accompanied by an inline right-aligned streak counter and dynamic sRGB luminance contrast calculation ensuring crisp readability on any custom theme color.
- **Deck Library Achievements & Inspector Polish**: Aligned top card achievements in the Deck Library sidebar with proportional shield art badges and clickable rows linking directly to the deck Achievements modal.
- **Token Ingestion & Achievement Attribution Fix**: Prevented persistent token battlefield updates across turns from repeatedly incrementing `tokens_spawned`, eliminating false-positive Swarmer badges on cards like *Thousand Moons Smithy*.

## [1.4.5] - 2026-09-09

### ⚙️ Settings View Modular Deconstruction & Refactoring (Priority 6)
- **Modular Tab Components**: Decomposed monolithic `SettingsView.tsx` (-1,009 lines / -44.2% code reduction) into isolated, focused tab components in `src/components/settings/`:
  - `GeneralTab.tsx`: Application behavior, automated match archives, and navigation.
  - `AppearanceTab.tsx`: 5-color mana themes, glass opacity, mana pip styling, compact card previews, deck box visual flair, and dynamic ambient background artwork.
  - `ConnectionTab.tsx`: Active `Player.log` tailer path configuration, Best-of-Three sideboard segregation, and known platform install locations.
  - `StorageTab.tsx`: SQLite database management and backups, card image cache quota controls, avatar cache management, MTGA card universe sync, and Scryfall set metadata catalog.
  - `AboutTab.tsx`: App metadata, engine and framework specifications, WotC Fan Content policy disclosures, and Scryfall attribution.
- **Single Source of Truth Constants**: Consolidated shared mana palette definitions (`MTG_COLORS`), background windows registry (`BG_WINDOWS`), and utilities (`formatBytes`) into dedicated shared settings types.
- **Dead Import & Icon Purge**: Purged 28 unused Lucide icons and obsolete imports from the settings view.

## [1.4.4] - 2026-09-09

### 👤 Avatar Extraction Pipeline Resiliency & Portability (Issue #13)
- **Embedded Python Extraction Script**: Embedded `extract_mtga_avatars.py` directly into the Rust binary via `include_str!`. Standalone releases, AppImages, and installer scripts automatically materialize the script to `~/.config/rhystic-tracker/scripts/` on demand, eliminating "script could not be found" errors.
- **Removed Machine-Specific Hardcoded Paths**: Eliminated developer machine absolute paths in favor of portable filesystem discovery.
- **Custom Steam App IDs & Lutris Prefix Discovery**: Enhanced path discovery to scan arbitrary Steam compatdata App IDs (e.g., `2141910` and `2308410`), Lutris wine runners, and Bottles. Anchored extraction directly to active `Player.log` prefix trees.
- **Clear Python Dependency Diagnostics**: Added explicit error reporting when `UnityPy` or `Pillow` are missing from the user's Python environment with instructions on how to install them (`pip install UnityPy Pillow`).
- **Release Packaging Integration**: Included `scripts/extract_mtga_avatars.py` in release tarballs and updated `install.sh` to install helper scripts automatically.

## [1.4.3] - 2026-09-09

### 🏆 Achievements Architecture & 6-Tier Progression
- **6-Tier Achievement Hierarchy**: Expanded all 26 card achievements from 3 tiers to 6 distinct competitive tiers: `Iron`, `Bronze`, `Silver`, `Gold`, `Platinum`, and `Legendary`.
- **Regenerated Shield Badges & Master Assets**: Absorbed layered high-resolution heraldic shield source artwork into high-performance pre-composed WebP and PNG assets.
- **Dynamic Per-Letter Legendary Spectrum**: Rendered `"LEGENDARY TIER"` titles letter-by-letter with authentic spectral hues sampled directly from the Legendary badge rim (`#f7a865` through `#f271a7`).
- **Platinum Shield Palette Refresh**: Updated Platinum tier theme tokens, badge glows, and milestone tags to `#4fbbb4` (light blue-teal).
- **Hero Badge Enlargement & Card View Centering**: Enlarged hero badge footprints across card views and inspector modals with centered alignment.
- **Restored Table View Visual Consistency**: Aligned the Achievements Table View header and container to the unified design standard established in Match History, Card Library, and Deck Library (`h-[34px] px-4 text-xs font-sans font-bold text-white` floating header over frosted table body).
- **Expanded Table Columns & First Earned Fix**: Added `Platinum` and `Legend` milestone counter columns and fixed the timestamp binding so `First Earned` accurately displays match completion dates.
- **Card Inspector Deep-Linking**: Clicking an achievement badge within any card inspector cleanly navigates to the Achievements view and immediately opens that achievement's detail view.

## [1.4.2] - 2026-09-04

### 🖼️ Persistent Default Card Art & Custom Art Pipeline
- **App-Wide Custom Art Preferences**: Wired saved default print selections from the Card Inspector across the entire app, replacing static Scryfall lookups in the Featured Leaderboards, Recent Achievements, Recent Matches, Deck Spotlight, and Match History.
- **Card Inspector Art Selection Decoupled**: Previewing alternate printings in the Card Inspector no longer prematurely triggers "Reset Art"; users can browse printings freely and explicitly click "Set Default Art" to save their preferred print.
- **Dynamic Reactive Image Cache Sync**: Emitted `rhystic-card-style-changed` events upon saving or resetting print preferences, triggering instant zero-reload updates across all active `<CardImage>` components.

### 🍱 Precon & Starter Deck Normalization
- **Official Starter Deck Names**: Resolved raw internal slugs for Starter Deck precons into their official human-readable names via MTGA localization and precon catalogs.

### 🎴 Jump In! & Event Deck Isolation
- **Distinct Event Decks**: Fingerprinted preset/event decks with dynamic pools per match, preventing subsequent Jump In! runs from erroneously merging into a single monolithic decklist.

### 👤 Avatar Discovery & Sync Resiliency
- **Wine Prefix & Dynamic Asset Discovery**: Enhanced avatar discovery paths to support non-Steam/Lutris environments without assuming static Steam App ID folder hierarchies, adding explicit diagnostics on sync failure.

### ⚔️ Timeline & Mulligan Tracking Refinements
- **Mulligan Detection & Hand Ingestion**: Fixed mulligan cycle tracking across single and multiple mulligans.
- **Damage Badge & Arrow Directionality**: Added clear directional combat arrows and aligned damage badges for clean face and permanent combat resolution.

## [1.4.1] - 2026-09-03

### ⚔️ Match Timeline & Inspector Polish
- **Symmetrical Player & Opponent Layout**: Symmetrically mirrored action boxes between hero and opponent without redundant prefixes; removed card mana costs in favor of card type indicators.
- **Directional Combat Damage Arrows**: Added clear green arrows when player deals damage to opponent, red arrows when opponent deals damage to player, centered with aligned red damage badges.
- **Heart Life Total Indicators**: Replaced textual life changes with heart icon formatting (`[❤️ -X → Y]`).
- **Token Sacrifice & Inspector Upgrades**: Designated artifact tokens being sacrificed as amber `[USED]` rather than `DIES`. Fixed Token Inspector Scryfall set prefix resolution (`tm21`, `txln`) and face-name matching.
- **Zero-Latency Card Type Tooltips**: Replaced delayed hover tooltips on card type icons with instant CSS tooltips.
- **Play Timeline Default**: Opened the Match Inspector directly to the Play Timeline tab by default.

### 🍱 Dashboard 2.0 & Widget Enhancements
- **Interactive HSV & Hex Color Chooser**: Replaced fixed preset swatches with a full HSV color wheel / eyedropper picker, custom hex input with validation, and one-click copy-to-clipboard button.
- **Deck Spotlight Full Art Redesign**: Widget displays full card art crop matching the Deck Library deck box (custom art, commander, or top card) spanning behind a translucent header. Centered masking tape title with mana pips, stacked win rate, taller borderless curve histogram colored by positive win rate, and whole-widget clickability opening the Deck Inspector.
- **Current Streak Dot Density & Dynamic Stretching**: Scaled trail to 4 games per column (up to 16 games for 4 columns) with responsive rectangles dynamically stretching to 100% of widget width. Centered subtle `"W"` and `"L"` letters, active streak highlight ring, and contextual captions for winning/losing runs.
- **Recent Matches Streamlined Rows**: Simplified layout removing mini impactful cards in favor of equal-width themed `WIN` / `LOSS` badges, deck preview art thumbnails, matchup text, relative time elapsed, and Match History-aligned format badges.
- **Pure Color Fidelity**: Removed fillOpacity and border strokes on Trending Win Rate bars to ensure true selected hex colors render without tinting; matched All-Time and Today Win Rate subheading win/loss counts with positive/negative color slots.

## [1.4.0] - 2026-09-02

### ⚡ Urgent Hotfix (Post-Release)
- **Mana Dynamo Per-Instance Tracking**: Resolved bug where tapping multiple copies of basic lands (e.g. 5 Snow-Covered Forests) aggregated into the same card definition ID; now strictly tracks burst mana output per individual battlefield permanent instance.
- **Swarmer Token Attribution**: Removed unbounded backwards search across match history that erroneously credited tokens created in later turns to single-token spells (e.g. Ranger Class).
- **Card Name HTML Tag Sanitization**: Cleaned raw HTML markup (e.g. `<i>il</i>` in *Elas il-Kor, Sadistic Pilgrim*) across Card Inspector, Commander badges, Card Breakdown, and SQLite `cards_cache`.
- **Match Inspector Avatar Polish**: Lifted baseline standing avatar height and added custom upward focal offset/scaling for Smaug.

### 🍱 Dashboard 2.0: Modular Bento-Box Grid, Custom Theme Colors & Layout Architecture

- **Configurable Bento-Box Widget Grid Architecture**:
  - Rebuilt the core Dashboard around an extensible, persistent 12-column Bento-Box grid engine supporting multi-row dense packing and dynamic aspect ratios.
  - Interactive Customize mode enabling direct drag-and-drop reordering, column width steppers (1c–12c), row height steppers (1r–8r), interactive drag-border resizing, and smart auto-filling row reflow upon widget removal.
  - Complete widget catalog modal allowing arbitrary addition of dashboard modules: All-Time Win Rate, Today Win Rate, Current Streak, Trending Win Rate, Recent Matches, Deck Spotlight, Featured Leaderboard, Recent Achievements, Format Breakdown, and Fun Facts.
  - Persistent layout engine backed by SQLite (`dashboard_layouts` table) and frontend client caching.
- **Custom Module Color Customizer**:
  - Interactive "Change Colors" modal allowing custom two-color pairings per module:
    - All-Time Win Rate: Positive (≥50%) & Negative (<50%)
    - Today Win Rate: Positive (≥50%) & Negative (<50%)
    - Current Streak: Winning Streak & Losing Streak
    - Trending Win Rate: Histogram Wins Bar & Losses Bar
    - Recent Matches: Match Win & Match Loss
  - Integrated with MTG mana swatches, custom hex picker inputs, and persistent storage.
- **Responsive Dynamic Module Scaling**:
  - Deck Spotlight: Adaptive card scaling down to 2r × 4c with miniature single-row notable cards.
  - Recent Matches: Dynamic list displaying up to 50 matches when expanded, with compact mode hiding miniature cards on narrow widths.
  - Current Streak: Large display formatting with live duration calculation elapsed since last win/loss.
  - Recent Achievements: 2x enlarged heraldic shield badges with card artwork thumbnails.
- **Sidebar & Header Modernization**:
  - Unified `DASHBOARD` header with party ability icon across both new and legacy modes.
  - Integrated full Rhystic Tracker wordmark logo in the sidebar header with auto-collapse to compact quill icon.

### 🏆 Achievements Modal Suite, Leaderboard Benchmarking & Search Bar Standardization

- **Master Achievements Trophy Cabinet Modal (`AchievementDetailModal.tsx`)**:
  - Rebuilt the Achievement Drill-Down / Trophy Cabinet modal with a stamped heraldic shield badge, floating Beleren title, decorated cards gallery with mini art thumbnails, tier milestone progression indicators, and floating flavor quotes.
  - Linked Recent Achievements on the Dashboard to open the full Trophy Cabinet modal directly in-place without navigating away from the dashboard view.
  - Extracted as a reusable component shared across Dashboard, Achievements View, and Deck/Card trophy modals.
- **Deck & Card Achievements Modals Styling**:
  - Upgraded Deck Achievements and Card Trophy Case modals with floating headers, MTG wreath icons, and 75% larger trophy badges.
  - Fixed mini arts and column alignment in Achievements table view.
- **Leaderboards View & Modal Redesign (`LeaderboardsView.tsx`)**:
  - Rebuilt the full Leaderboard modal with floating header, frosted glass container, and standard search styling.
  - Pinned Top 3 Podium Benchmark (#1 Gold, #2 Silver, #3 Bronze) during search with comparison delta ("Gap to Podium") for cards outside the top 3.
  - Fixed modal height to maintain layout consistency across search queries.
  - Implemented strict token creature exclusions across all SQL queries and frontend filters.
- **App-Wide Search Bar Standardization**:
  - Standardized search bar dimensions, borderless frosted glass background (`bg-white/[0.04]`), typography, icons, and clear buttons across all views and modals.

---

## [1.3.11] - 2026-09-01

### 🔮 Deck Inspector Overhaul, Card Inspector Unboxing & Palette Synchronization

- **Deck Inspector Modal Overhaul (`DeckDetailView.tsx`)**:
  - Full-window ambient background card art dynamically loaded from the deck's cover/background card art.
  - Floating, unboxed header combining the deck identity, mana curve histogram, card type bars, and mana distribution pie chart.
  - Full cover art and background art selector modal with explicit click-to-select and active highlight lock-in.
  - Plain typography applied to Commander and recent matches opponent cards in place of stylized fonts.
  - Fixed decklist import IPC handler to invoke `save_deck_list` with arena export text.
- **Card Inspector Redesign & Unboxing (`CardInspectorModal.tsx`)**:
  - Eliminated nested boxes-within-boxes in favor of single-level, fully opaque dark panels (`bg-neutral-950`).
  - Increased font sizes across the board (+2 points) for superior readability across all display resolutions.
  - Increased backdrop darkness tint (`bg-black/75 backdrop-blur-md`) to ensure prominent modal pop-up focus while keeping the underlying window discernible.
- **Black Mana & Data Visualization Palette Synchronization**:
  - Unified the Black mana color (`B`) across pie charts, bar charts, and theme options to match the charcoal/dark slate fill of the Black Mana Pip (`#374151`), replacing legacy purple while preserving subtle window tints.
- **Match History Navigation Fix**:
  - Linked deck name clicks directly in the Match History table to open the Deck Inspector modal.
- **Achievement Ingestion Filtering**:
  - Restricted card achievements to player-owned cards only and filtered token cards from receiving card achievement titles.

---

## [1.3.10] - 2026-08-31

### 🥊 Match History Inspector Redesign, Street Fighter "VS" Header & Arena Avatar Ingestion

- **Floating Unboxed Inspector Header & Arcade "VS" Face-Off**:
  - Rebuilt the Match Inspector header into a floating unboxed stage with high-contrast text and centered arcade-style "VS" badge inspired by Street Fighter.
  - Layered Hero and Opponent character avatars behind the top border rim of the modal container with authentic 3D overlap.
- **Arena Avatar Ingestion & Full 406 MTGA Catalog**:
  - Extracted full 406-avatar catalog mapping directly from Arena localization databases (`Raw_ClientLocalization_*.mtga`).
  - Added schema migrations and log ingestion for `hero_avatar`, `opponent_avatar`, `hero_platform`, and `opponent_platform` telemetry.
  - Native offline transparent Adventurer (`_npe_Player.png`) bundled directly as universal fallback.
- **Platform Telemetry Badges**:
  - Integrated platform badges across Windows PC, Steam, macOS, iOS, iPad, Android Phone, and Android Tablet with dedicated iconography.
- **Flat Card Breakdown & Muted Mana Palette**:
  - Removed nested boxes from the side-by-side card breakdown in favor of clean two-column lists matching the Match History table.
  - Replaced all neon fluorescent badge accents with authentic muted MTG mana colors.

---

## [1.3.9] - 2026-08-31

### ⚔️ Live Match HUD & Match Timeline Overhaul, Mulligan Parity & Layout Refinements

- **Live Match HUD First-Player Dynamic Layout**:
  - Dynamically aligns the player who went first (Play) to the Left Column (Turn $2r - 1$) and the second player (Draw) to the Right Column (Turn $2r$).
  - Top player/opponent dashboard stations, turn headers, and life feeds dynamically reposition to match the first-player perspective.
- **Match Inspector Timeline Synchronization**:
  - Brought historical match play inspection in `MatchTimeline.tsx` into 1:1 visual parity with the Live Match HUD.
  - Standardized badges across `[PLAY]`, `[DRAW]`, `[KEPT]`, `[MULLIGAN]`, `[BOTTOM]`, `[DIES]`, `[EXILE]`, `[TOKEN]`, `[DMG]`, `[LIFE]`, `[OPP LIFE]`, and counters.
  - Removed match-level achievement title tags from repeating on every inline turn event row, keeping the play sequence uncluttered while preserving achievements in dedicated showcase cards.
- **Opening Hand & Mulligan Processing**:
  - Fixed duplicate mulligan consumption caused by GRE server prompt processing (`PromptReq` `promptId: 36`).
  - Added support for London mulligan card bottoming tracking and kept opening hand finalization on Turn 1 start.
- **Table Pagination Standardization**:
  - Standardized table views across Match History, Card Library, Deck Library, and Achievements to 30 entries per page.
- **Modal Stacking & Visual Glitch Fixes**:
  - Fixed header transparent backdrop glitches in Card Library during initial load.
  - Standardized modal stacking context layers (`z-[100]`) and tuned sidebar background alpha.

---

## [1.3.8] - 2026-08-30

### ⚙️ Settings Overhaul, Match Deletion & Universal Mana Pip Customization

- **Settings Visual Overhaul & Universal Search Filter**:
  - Aligned the Settings view to the application design standard with left-justified glass surfaces and floating segmented category tabs (`General`, `Appearance`, `Connection`, `Storage`, `About`).
  - Integrated universal real-time search engine with keyword matching across all settings.
- **Two-Step Permanent Match Deletion & Blacklisting**:
  - Added "Enable Match Deletion in History" toggle with a 2-step confirmation modal (match summary check followed by irreversible delete warning).
  - Cascading SQLite removal across matches, card audits, and turn timeline events, with automatic registration into `deleted_matches` blacklist preventing log tailer re-ingestion.
- **Universal Mana Pip Representation Styles**:
  - Added real-time switchable Mana Pip rendering across the entire application:
    - **Graphic Pips (Default)**: Authentic circular color-filled badges with embedded Magic iconography.
    - **High-Contrast Vector Glyphs**: Pure vector font icons rendered directly via Magic's vectorized glyph library (`ms-cost`).
    - **Text Mana Codes (`{W}{U}{B}{R}{G}`)**: Compact monospace notation badges formatted as raw MTG syntax, always colored to their respective Magic mana identity.
  - Applied reactively to Card Library table rows, Deck Library, Match History, Leaderboards, and Card Inspector overlays.
- **Expanded Application & Behaviour Settings**:
  - **Exclude Sparky & Tutorial Matches**: Automatic filtering of bot matches and color challenge tutorials from match records and win-rate statistics.
  - **Sound Effects & Audio Cues**: Optional subtle system audio cues on match start, win/loss, or achievement unlock.
  - **Live HUD Window Pinning**: Native `set_always_on_top` Tauri window pinning for borderless gameplay overlays.
  - **Auto-Export Matches**: Auto-exporting of completed match records to JSON archive or CSV spreadsheet.
  - **Automated Weekly Backups**: Startup automated timestamped SQLite database backups.
  - **Scryfall Image Cache Disk Quota**: Storage quota management (500 MB, 1.0 GB, 2.0 GB, Unlimited).
  - **Best-of-Three Sideboard Segregation**: Post-sideboard card isolation for Bo3 games 2 & 3.
- **Theme Palette & Glassmorphic Contrast Tuning**:
  - Corrected Black theme palette to traditional charcoal obsidian and dark slate (`#6B7280` / `#9CA3AF`).
  - Tuned Subtle Glass (30% tint) background opacity in `BlurredCardBackground` to preserve rich ambient artwork while guaranteeing high contrast and text readability.

---

## [1.3.7] - 2026-08-30

### ⚔️ Live Match HUD Visual Overhaul & Synchronized Combat Timeline

- **Synchronized Combat Board & Full-Width Round Separators**:
  - Replaced split timeline boxes with a single unified combat workspace container (`bg-neutral-950/50 backdrop-blur-md border border-white/10`).
  - Full-width `ROUND N` headers spanning 100% across the table ensure rounds are vertically aligned across both players.
  - 2-column turn layout (Left = Turn $2N - 1$, Right = Turn $2N$) separated by a subtle divider line (`border-r border-white/5`), with strictly chronological top-to-bottom action flow.
- **Dynamic Play / Draw Positioning**:
  - The player who went first (Play) is dynamically positioned in the left column; second player (Draw) in the right column.
  - Colors remain consistent across positions: Hero is always **MTG Green** (`#22C55E` / `#16A34A`), Opponent is always **MTG Red** (`#EF4444` / `#DC2626`).
- **Unboxed Command Station Metrics**:
  - Completely removed outer wrapper boxes and nested sub-panels ('box-in-a-box' anti-pattern).
  - Deck name, cards seen, health bars, mini commander art crop (`version="art_crop"`), and color identity mana pips (`size={22}`) float directly on the ambient background.
  - High-contrast typography ensures crisp legibility directly against ambient artwork.
- **Dynamic Health Bars & Life Change Indicators**:
  - Full-width gauge bars with smooth gradient fills and centered life totals.
  - Pulsing in-turn life change delta badges (e.g. `+2 HP` / `-4 HP`) positioned next to life values.
- **Top Toolbar & Search Filter**:
  - Left-aligned search input filtering cards, types, actions, and targets in real time.
  - Right-justified metrics cluster (`[Match in Progress] [Format Badge] [Elapsed Time] [Turn | Round]`).
- **App-Wide Transparency Standardization**:
  - Standardized all major table bodies and workspaces (**Match History**, **Card Library**, **Deck Library**, **Achievements**, **Live Match HUD**) to **`bg-neutral-950/50 backdrop-blur-md border border-white/10`** for a uniform glassmorphic aesthetic.

---

## [1.3.6] - 2026-08-29

### 🎨 App-Wide Ambient Card-Art Backgrounds, UI Glassmorphism & Leaderboard Polish

- **Ambient Card-Art Background Engine**:
  - Direct hardware-accelerated local asset rendering pipeline (`ensureLocalImage` via `convertFileSrc`), completely eliminating WebKitGTK off-screen canvas tainting and security errors.
  - Three background modes configured under **Settings > Appearance & Themes**:
    - **Random**: Automatically selects and pre-warms a random prominent commander or key card from your library on every tab navigation.
    - **Preset**: Customize individual card art per tab (`Dashboard`, `Matches`, `Decks`, `Collection`, `Achievements`, `Leaderboards`, `Live HUD`, `Settings`) with real-time card search.
    - **None**: Clean solid base background without card artwork.
  - Native visual treatment: `saturate(0.55)`, `brightness(0.5)`, top-focus vertical framing (`objectPosition: center 30%`), and dual-layer base/accent washes.
  - Zero-latency tab swapping via memory pre-decoding and deduplicated in-flight cache.
- **Glassmorphism & Subtle UI Transparency**:
  - Applied subtle transparency (`~90%` opacity) paired with `backdrop-blur-md` across the left sidebar, Settings tab content body, Deck Inspector, Match Inspector, Card Inspector, and all filter/column customizer dialogs.
- **Leaderboards Polish**:
  - Fixed rank numbering logic in the 9-leaderboard grid where entries beyond 3rd place displayed `#3` instead of `#4` through `#10`.
  - Replaced 1st place wreath icon with a crisp gold `#1`.
  - Transformed leaderboard entries into clean floating rows with color-coded podium numbers and values.

---

## [1.3.5] - 2026-08-29

### 🐛 Minor Bug Fixes, Filter Polish & Miscellaneous Issues Pass

- **Deck Library Advanced Filters Fix (Issue #8 / UI)**:
  - Fixed `filteredDecks` memoization bug where `selectedFormats`, `winRateFilter`, and `gamesFilter` were missing from the React `useMemo` dependency array, preventing filter selections in the Advanced Deck Filters modal from updating the deck list.
  - Added filter states to the pagination reset effect to automatically return to Page 1 when filtering.
  - Enhanced format matching so base formats (e.g. "Standard") seamlessly match extended format tags ("Standard Ranked", "Standard Play").
- **Card Library Exact Color Identity Filtering**:
  - Rewrote color filtering in `query_collection` to enforce exact color identity matching.
  - Selecting a single color (e.g. `R`) now strictly filters for mono-color cards (excluding multi-color / dual cards).
  - Selecting multiple colors (e.g. `R` + `B`) filters strictly for cards with that exact color identity (e.g. Rakdos).
  - Selecting Colorless (`C`) filters strictly for cards with no color identity.
- **Assigned-Deck Event Identification & Stale Deck Cache Prevention (Fixes #7 / Merged #11)**:
  - Added native detection for assigned-deck queues like **Welcome Deck Duels** and **Jump In**.
  - Prevents the match assembler from inheriting the previously cached deck name, cleanly labelling matches as `"Preset / Event Deck"`.
  - Marks `match_legitimate = false` to guarantee borrowed event cards never contaminate the user's permanent collection inventory.
- **Standalone Linux Release Packaging Fix (Fixes #10)**:
  - Updated the GitHub Actions Linux release build step to compile via `npx @tauri-apps/cli build --no-bundle --features production-env`.
  - Fixes the `Could not connect to localhost: Connection refused` error by ensuring the Vite frontend bundle is embedded directly into the binary.
  - Standardized environment variables (`GDK_BACKEND=x11 WEBKIT_DISABLE_COMPOSITING_MODE=1 RHYSTIC_ENV=production`) in the `.desktop` launcher created by `install.sh`.

---

## [1.3.4] - 2026-08-28

### 📦 3D Physical Deck Box Cards, Custom Cover Art Selector & Visual Flair Settings

- **3D Realistic Deck Box Cards (Deck Library)**:
  - **Authentic Physical MTG Deck Box Silhouette**: Rendered with a resting angled closed envelope-flap lid via SVG vector clip-paths (`#deckBoxLidClip`), continuous body/lid card artwork alignment, and subtle translucent upturned cardboard lip bevels.
  - **Interactive 3D Opening Lid**: Smooth 3D tilt animation on hover (`rotateX(-26deg) translateY(-3px)`) with a recessed dark interior chamber peeking 3 authentic MTG cards complete with full black borders, headers, and text boxes (`version="normal"`).
  - **Handwritten Masking Tape Label**: Organic hastily-applied rotated tape strip with rough-torn jagged edges across the lid flap, featuring authentic marker pen typography powered by Google Font `Permanent Marker`.
  - **Die-Cut Circular Mana Stickers**: Die-cut individual circular mana pip stickers with fine cream vinyl borders (`#FAF7EE`), subtle non-obscuring organic touch overlap, and natural vertical staggering.
  - **Hand-Drawn Grease Pencil Win Rate Loop**: Bold handwritten win rate percentage numbers layered strictly on top of an organic hand-sketched marker circle stroke (Green for $\ge 50\%$, Red for $< 50\%$, Slate for unplayed) with high-contrast multi-stage drop-shadows for 100% legibility across all artwork.
- **Custom Deck Box Cover Art Selector (Deck Inspector)**:
  - Added a dedicated **"Cover Art"** button next to the deck name in the Deck Inspector header.
  - Interactive selection modal featuring real-time card name search across all unique cards in the deck, live `art_crop` hover preview, one-click cover art selection, and a **"Reset to Default"** button.
  - Persists custom artwork overrides to SQLite via the new `deck_art_overrides` table, syncing instantly across the Deck Inspector and Deck Library.
- **Deck Box Visual Flair Toggle (Settings)**:
  - Added a dedicated switch under **Settings > Appearance & Themes > Card & Library Display**: *Deck Box Visual Flair*.
  - Toggling off removes the mana pip stickers and win rate marker circles, displaying a clean, minimal aesthetic with deck titles and continuous card artwork only.
- **WebKitGTK Performance & Compositing Optimizations**:
  - Isolated the Deck Library grid during modal transitions (`display: none` when Deck Inspector is open), eliminating WebKitGTK multi-layer SVG compositing stutter.
  - Deferred heavy analytics charts and card list IPC during modal mount for silky 60 FPS transitions.
  - Gated interior peek card image decodes to hover-only, eliminating ~75% of background image decodes across large libraries.
- **Achievements Table Hotfix**:
  - Corrected tier mapping in the Achievements table view to read backend `gold_count`, `silver_count`, and `bronze_count` fields.

---

## [1.3.3] - 2026-08-28

### 🏆 Achievements Page Overhaul & Cross-View Grid Refinements

- **Achievements Page Redesign**: The Achievements view now mirrors the design language of Match History, Card Library, and Deck Library — borderless floating toolbar, glass search, segmented toggles, flat trophy cards, and a unified pagination footer.
- **New Achievements Table View**: 8-column table (Achievement, Highest Tier, Gold/Silver/Bronze earned counts, First Earned, Cards, Cards Achieved) with a drag-and-drop column picker, top-earner art previews, and desaturated unearned badges.
- **Achievements Card View**: Shelf-style top-down/left-to-right grid, larger cards (325×370) with scaled-up emblems, and full pagination (wheel + footer).
- **Card Library**: Removed the art-crop (illustration-only) mode — the collection now always displays full card frames.
- **Deck Library**: Fixed card-grid column fit so it fills a full page at half-screen tiled widths.
- **Directional Sort Indicators**: Card & Deck Library sort menus now show up/down bar icons that flip with sort direction, with a compact `: Name` label.
- **Instant Grid Reflow**: Card grids no longer shuffle or resize when the window resizes or the card size toggles.
- **Perfectly Centered Pagination**: The Prev / Page / Next cluster is now centered on the table in Match History, Card Library, Deck Library, and Achievements, independent of the summary text.
- **Mount-Safe Grid Measurement**: Card grids are measured via callback refs, fixing a bug where a section opened in Card Mode could paginate at one item per page.
- **Backend**: `get_global_achievements` now returns per-tier earned counts, first-earned dates, and per-card tier breakdowns for the new table view.

---

## [1.3.2] - 2026-08-27

### 🎨 Minimalist Borderless Floating UI, Deck Advanced Filters, Dynamic Orbital Spinner & Table Alignment Polish

- **Borderless Floating Toolbars & Footers**:
  - Upgraded top filter bars and bottom pagination footers across Match History, Card Library, and Deck Library to borderless floating controls.
  - Eliminated hard bounding boxes and horizontal dividing lines (`border-t border-white/5` removed) in favor of translucent floating pills (`hover:bg-white/[0.08] text-neutral-300 hover:text-white active:scale-95`).
  - Styled search bars with subtle glass backgrounds (`bg-white/[0.04] hover:bg-white/[0.07] focus:bg-white/[0.09] border-0`).
  - Converted segmented view toggles (`[Cards] [Table]`, `[Crop] [Full]`) to borderless floating selectors (`bg-white/[0.03]`).
- **Advanced Deck Filters in Deck Library**:
  - Added dedicated Advanced Filters modal to the Deck Library toolbar matching Card Library and Match History positioning.
  - Filter decks by **Format** (Standard, Alchemy, Historic, Explorer, Timeless, Brawl, Commander, Limited, Casual, etc.), **Win Rate** (`≥ 50%`, `< 50%`), and **Games Played** (`0 Games`, `< 10`, `< 50`, `< 100`, `≥ 100`).
  - Added filter chip counters and active badge counts.
- **Universal Column Selector (`Columns3` & Minimalist Count)**:
  - Replaced slider icon with `Columns3` across toolbars and column customizer modal headers in Match History, Card Library, and Deck Library.
  - Omitted the word `"COLUMNS"` to display cleanly as `[Columns3] (X)`.
- **Advanced Card Filters Visual Polish**:
  - **Copies Owned**: Replaced plain text with custom diamond indicators (`◆ ◇ ◇ ◇`, `◆ ◆ ◇ ◇`, `◆ ◆ ◆ ◇`, `◆ ◆ ◆ ◆`).
  - **Rarity Tiers**: Colored typography and borders matching official MTG rarity tiers (Common `#94A3B8`, Uncommon `#38BDF8`, Rare `#FBBF24`, Mythic `#F97316`).
  - **Card Types**: Official vector font icons (`ms ms-creature`, `ms ms-instant`, etc.) alongside type names.
- **Dynamic Orbital Loader & Missing Art Placeholders**:
  - Replaced standard loaders with high-fidelity `OrbitSpinner` scaling responsively from `32px` table thumbnails to `84px` card frames in the Card Inspector.
  - Replaced generic broken image boxes with official `RhysticIcon` placeholders in muted neutral tones.
- **Table Column Centering & Alignment Consistency**:
  - Fixed horizontal disconnect between table headers and cell contents in Match History and Card Library.
  - Enforced strict alignment rule: Primary entity columns (`Name`, `Matchup`, `Deck`) remain left-aligned; all other data columns (`Cost`, `Type`, `Set`, `Rarity`, `Date`, `Result`, `Colors`, `Format`, `Play`, `Curve`, `Games`, etc.) are centered in both headers and row cells.
- **Design System Master Documentation**:
  - Updated `DESIGN_SYSTEM.md` with comprehensive UI specifications for borderless floating toolbars, table centering, icon conventions, and filter styling standards.

---

### 🐛 Fixes & Polish (Community PR + Dashboard + Deck & Card Library + Leaderboards + DB Concurrency)

- **Merged Community PR #9 — Dashboard Responsive Layout** (`jte0711`): Two-column dashboard now stacks to single-column below `1200px` (`flex-col min-[1200px]:flex-row`), divider switches horizontal/vertical, Recent Matches removes inner `overflow-y-auto` in favor of outer scroll — fixes height/width break when resizing (fixes #8).
- **Deck Inspector Win Rate by Position**: Fixed white `0.0%` above On the Play / On the Draw continuum bars — now computes `wins/(wins+losses)*100` instead of missing `detail.play.total` (reported post-1.3.0).
- **Deck Inspector → View All**: Now seeds Match History `initialSearch` with deck name and filters to that deck’s matches instead of showing unfiltered entire history (`App.tsx` `matchHistorySearch` + `MatchHistoryView` `initialSearch` prop).
- **Deck Library Sorting in Card View**: Moved `COLUMNS` button left of view toggle (`Search | Colors | flex-1 | SORT/COLUMNS | View Toggle | Card Size`). In card view it now shows a themed `SORT: …` dropdown (`deck_name` / `games` / `winrate` / `last_played`) reusing `handleSortColumn` with same `asc/desc` logic, `Escape`/backdrop close.
- **Card Library Sorting in Card View**: Mirrored pattern — `Search | Colors | Adv Filter | flex-1 | SORT/COLUMNS | View Toggle | Art Mode | Card Size`. Cards dropdown offers `Name` / `Mana Value` / `Rarity` / `Set` / `Release Date` / `Owned Count` (`sortByColumn` / `get_collection {sort,sort_dir}`).
- **Leaderboards — Domain Titles Removed & Entry Height**: Removed 3 domain headers (Combat Damage / Non-Combat Spells & Abilities / Honors & Mastery) and `space-y-4 → space-y-3` reclaiming ~85px. Leaderboard list `h-[318px] → h-[348px]` and rows `h-[58px] → h-[64px]` (`w-9 → w-10` art), keeps strictly 5 visible with no 6th peek, each entry taller.
- **Leaderboards — Card Title Size**: Individual leaderboard headers `text-xs → text-sm` (and icon `text-sm → text-base`) for two steps larger, per design system.
- **Card Draw Engines Attribution & Ability Parent Resolution**: Resolved MTGA `ZoneTransfer` draw triggers (e.g. *Feather of Flight*, *The Ten Rings*, *Thought Monitor*, *Aether Spellbomb*) where draw events reference ephemeral ability instances rather than source cards. `parser.rs` and `MatchAssembler` now track ability parentage via `parentId`, `AnnotationType_AbilityInstanceCreated`, and `AnnotationType_AbilityInstanceDeleted`.
- **Card Draw Engines Persistence & Startup Protection**: Fixed startup database cleanup query in `db.rs` to ensure cards with `cards_drawn > 0` and 0 damage are never pruned on restart, and enabled additive, idempotent historical log backfill.
- **SQLite Concurrency & Busy Timeout**: Added 10s pool acquire timeout, `PRAGMA busy_timeout = 5000;`, `PRAGMA journal_mode = WAL;`, and `PRAGMA synchronous = NORMAL;` to eliminate "database is locked (code 5)" errors during startup when the log tailer and UI query concurrently.
- **Tooling**: Added `.prettierrc` (`singleQuote:true, printWidth:120`) + `.prettierignore` per contributor suggestion on #9 to prevent future formatting churn.

---

## [1.3.0] - 2026-08-26

### 🎨 Complete Modern MTG Visual Overhaul, Tabbed Settings & Inspector Workspaces

This major feature release overhauls Rhystic Tracker's user interface with an authentic Magic: The Gathering aesthetic. The design replaces rounded borders with sharp geometry, authentic MTG typography, official Mana/Keyrune iconography, and a modernized categorized Settings system alongside expanded floating Inspector workspaces.

---

### 🌟 Added & Enhanced

- **Authentic MTG Visual Design System**:
  - Replaced generic rounded pill corners (`rounded-xl`, `rounded-full`) with sharp, high-contrast dark fantasy geometry (`rounded-none`).
  - Integrated authentic typography: **Beleren Bold** for headers/titles, **Plantin MTG** for flavor/body text, and monospace numerals for metrics.
  - Upgraded icons across the entire application to the authentic MTG Mana & Ability icon font set (`ms-ability-*`, `ms-mana-*`, `ms-battle`, `ms-library`).
  - Replaced high-fluorescence badges and bars with muted, refined color schemes.

- **Tabbed Settings Architecture**:
  - Rebuilt the settings screen into 5 organized top tabs:
    1. **General & Behavior**: Tray minimize behavior, Live Match HUD auto-switch, default startup view selector, setup wizard launcher, and new **Confirm Deck Delete** safety toggle.
    2. **Appearance & Themes**: 5-Color Mana Theme engine (White, Blue, Black, Red, Green) with active preview cards, collection default sort selector, and **Compact Card Preview** toggle.
    3. **MTGA Connection**: Active `Player.log` path picker, live engine status tailer badge, and multi-prefix auto-detection for Steam Proton, Lutris, Wine, and native installations.
    4. **Storage & Database**: Real-time SQLite storage metrics, one-click database backup export, local image cache metrics, pre-download collection art, and card universe synchronization.
    5. **About & Legal**: Version metadata, engine specs, Fan Content Policy disclosures, and Scryfall attributions.

- **Expanded Floating Inspector Workspaces**:
  - **Deck Inspector**: Enlarged workspace to `95vw × 97vh` (`max-w-[1520px] max-h-[1150px]`). Eliminated dark boxed enclosures for Mana Pie, Mana Value histogram, Card Types, and stats sidebar into floating cards. Aligned Mana Pie slice colors directly to MTG mana pips.
  - **Match Inspector**: Expanded dimensions to `95vw × 97vh`. Floating match specs sidebar and modernized sharp MVP honors shelf.
  - **Card Breakdown & Match Timeline**: Completely modernized with sharp event blocks, opening hand pre-game cards, and crisp action tags (`Play`, `Draw`, `Mulligan`, `Bottom`, `Dies`, `Exile`).

- **Card Library Calibrated 4×3 Grid**:
  - Calibrated large preview cards to `260px × 363px` strictly preserving the physical 63mm : 88mm MTG card aspect ratio.
  - Fits a clean **4 columns × 3 rows** (12 cards per page) without side padding dead-zones.

- **Dashboard & Leaderboards Refinements**:
  - Streamlined mini leaderboard headers to full-width titles while preserving descriptive lore in the expanded **Top 25** modal dialog.
  - Upgraded Dashboard Format Breakdown to a dedicated 3-column × 2-row grid with formatted `[Count] games - WR: [XX]%` summaries.
  - Expanded Recent Matches capacity to 10 matches with compact rows.

---

## [1.2.3] - 2026-08-25

### 🏆 Deck Format Badges, Non-Commander Fix, Executioner & Over-Killer Tombstone Redesign

This release addresses live playtesting enhancements across the Deck Viewer and Achievement engines:

---

### 🌟 Added & Enhanced

- **Deck Viewer Non-Commander Cleanup**:
  - Fixed an issue where non-Brawl/Standard 60-card decks would retain and display cached commander artwork and header widgets from previous Brawl matches.
  - Automatically nullified `hero_commander_id` for historical non-Brawl match records.

- **Verified Format Badges**:
  - Dynamically renders verified format badges (primary format highlighted in amber, secondary formats in subtle pills) directly underneath the deck title in the Deck Inspector based on actual match history.

- **Executioner Individual Strike Calculation**:
  - Fixed multi-attacker combat evaluation so that lethal hits are evaluated based on each creature's individual damage output ($M \ge 15 \to \text{Gold}$, $8 \le M < 15 \to \text{Silver}$, $1 \le M < 8 \to \text{Bronze}$) rather than opponent pre-combat health.

- **Redesigned Over-Killer SVG Badges (Tombstone Grave)**:
  - Redesigned the Over-Killer emblem across all shield tiers (Bronze, Silver, Gold) with an engraved `XXXX` stone headstone, earthen mound, and sprouting grass blades.

- **Over-Killer Excess Overkill Math**:
  - Updated Over-Killer achievement criteria to evaluate individual excess overkill thresholds ($M - L_{\text{before}} \ge 7 \to \text{Bronze}$, $\ge 10 \to \text{Silver}$, $\ge 15 \to \text{Gold}$), ensuring the winning creature single-handedly accounts for the excess negative life.

- **Card Art in Achievements Modal**:
  - Integrated local-cached art-crop thumbnails directly to the left of each card name in the Deck Card Achievements drill-down modal.

---

## [1.2.2] - 2026-08-24

### 🔄 Automatic True Decklist Capture, UUID Synchronization & Collection Sync

This release fundamentally modernizes Rhystic Tracker's deck and collection ingestion systems. True Decklists are now generated automatically in real time directly from the MTGA client stream without requiring manual clipboard imports. Persistent MTGA deck UUID tracking seamlessly handles in-game deck modifications and renames, instantly synchronizing deck records and migrating historical match statistics.

---

### 🌟 Added & Enhanced

- **Automatic True Decklist Capture**:
  - Automatically captures the 100% complete, genuine decklist when a match begins or when navigating decks in MTGA.
  - Automatically includes the **Commander** card in the canonical decklist (e.g. 99 maindeck cards + 1 Commander in Brawl = full 100-card decklist), rendering the dedicated top-left `COMMANDER (1)` header block in the Deck Inspector.
  - Automatically updates and verified-caps your **Collection Library** (up to playset cap 4) for every card contained in the submitted deck.

- **Persistent MTGA UUID Synchronization & Auto-Rename**:
  - Tracks MTGA's persistent `DeckId` UUID across deck submissions and catalog broadcasts.
  - Modifying cards in MTGA updates the existing True Decklist in place without losing match history.
  - Renaming a deck inside MTGA automatically renames the deck in your **Deck Library** and seamlessly migrates all past matches, win rates, and game stats to the new name without creating duplicate entries.
  - Startup migration automatically backfills UUIDs and consolidates any legacy renamed decks.

- **Real-Time Deck Library Invalidation**:
  - Live frontend reactivity triggers instant `loadDeckOverview()` queries upon match completion and whenever switching to the **Deck Library** tab, eliminating the need for app restarts.

- **Action Feed Mulligan & Bottom Badges**:
  - Added dedicated styling and badge chips in the Match Play Timeline for `mulligan` (amber badge) and `bottom` (orange badge) actions, ensuring opening hand mulligan actions are distinct from standard in-game card plays.

- **Card Draw Engine Leaderboard Fix**:
  - Resolved ability object resolution in the database to map source card GrpIds (`objectSourceGrpId`) rather than internal trigger ability IDs, ensuring all card draw engines and battlefield stalwarts accurately display their authentic card names on the leaderboard.

---

## [1.2.1] - 2026-08-24

### 🎯 Leaderboard Expansions & Hall of Fame Refinements

This release expands the Leaderboards view into a comprehensive 3×3 grid across Combat Damage, Non-Combat Damage, and Honors & Mastery with the addition of Card Draw Engines and Battlefield Stalwarts. It introduces a full-height centered pop-out modal displaying up to 25 cards with live search filtering, enlarged top-3 card typography with relocated mana costs and gold styling on rank 1, electric blue and yellow search highlights, and achievement earned dates across decorated card rosters.

## [1.2.0] - 2026-08-23

### 🏆 Major Milestone: Global Card Achievements, Trophy Case & Leaderboards Hall of Fame

This major milestone introduces the full **Global Achievements & Trophy Case** and **All-Time Leaderboards** suite, alongside native **macOS platform support**, **mulligan tracking with timeline playback**, and **multi-platform GitHub Actions release automation**.

---

### 🌟 Added

- **Card Achievements & Trophy Case (`Achievements` View)**:
  - **21 Custom Achievement Emblems**: Unique vector emblems across 7 distinct MTG categories (*Combat*, *Counters*, *Closer*, *Ramp*, *Tokens*, *Defense*, *Card Draw*).
  - **Dynamic Multi-Tier System**: Bronze, Silver, and Gold tiers with objective, value-based threshold descriptions (e.g. `12+`, `18+`, `25+`).
  - **Highest-Tier Trophy Priority**: Trophy cards display the highest unlocked tier (`Gold > Silver > Bronze`) with a total award multiplier badge.
  - **Center-Out Symmetrical Clustering**: Square cards (`330px × 330px`) that cluster symmetrically from the middle of the screen (1 card centered, 2 side-by-side, 3 in a 2+1 pyramid, 4 in a 2×2 box) and fill widescreen viewports without constraints.
  - **Card MVP Showcase**: Each trophy card showcases the all-time MVP card with its **Scryfall art crop thumbnail** and full untruncated card name.
  - **Interactive Drill-Down Modal**: Clicking any trophy opens an interactive roster showing all winning cards with individual multiplier counters and click-to-preview integration.
  - **Enlarged Lore Quotes & Award Criteria**: Modal displays the precise objective criteria and immersive italic MTG lore quotes without distracting dividers or dark background boxes.
  - **Universal Keyboard Dismissal**: Full <kbd>Escape</kbd> key listener to dismiss the modal instantly.
  - **Deck Achievements Tab (Roadmap Feature)**: Dedicated switcher tab with active roadmap status for upcoming deck milestones and win-streak awards.

- **All-Time Leaderboards & Hall of Fame (`Leaderboards` View)**:
  - **6 Hall of Fame Categories**:
    1. 🥊 **Highest Single-Hit Strike** (*Haymakers* — Most damage dealt in a single blow).
    2. 🚂 **Total Match Damage** (*Juggernauts* — Cumulative match combat and spell damage).
    3. 🌟 **Impactful Match MVPs** (*Key Game-Changers* — Most matches earning impactful status).
    4. 🛡️ **Combat Heavyweights** (*Pure Attack Power* — Total damage dealt in combat phases).
    5. 🔮 **Spell & Ability Nukes** (*Arcane Devastation* — Non-combat spell & trigger damage).
    6. 👑 **Most Decorated Champions** (*Honor Titans* — Most lifetime achievement titles won).
  - **Podium Styling & Crowns**: 🥇 Gold Crown (#1), 🥈 Silver Medal (#2), and 🥉 Bronze Medal (#3) podium styling.
  - **Full-Spectrum Global Search**: Search any card in your match history across all 6 categories to reveal its global rank (e.g. `#75`).
  - **Pinned Top 3 Benchmark**: Pinned Top 3 cards remain in view during search to provide an immediate podium reference.
  - **Diff-to-Podium Indicator**: Displays the exact point differential between any searched card and the #3 podium threshold (e.g. `-18 to #3`).
  - **Full-Height Vertical Scaling**: Dynamic vertical stretching across all 6 boxes so 10 cards fill the window without bottom gaps.

- **Dedicated Sidebar Navigation & Navigation Router**:
  - Dedicated **Achievements** (🏆 `Trophy`) and **Leaderboards** (🏛️ `Podium`) sidebar items with matching typography and hover styling.
  - Added startup tab configuration in Settings for direct launch into Achievements or Leaderboards.

- **macOS Platform Support & Universal Builds**:
  - Native macOS log discovery (`~/Library/Logs/Wizards Of The Coast/MTGA/Player.log`) and raw card database discovery.
  - Multi-platform GitHub Actions CI/CD release workflow compiling native Linux `x86_64` `.tar.gz` and macOS `.dmg` / `.app` bundles with automated SHA256 checksums.

- **Mulligan Tracking & Timeline Replay**:
  - Native GRE pre-game and prompt parsing (Prompt 36 for Mulligan, Prompt 37 for Kept hand).
  - Opening hand state machine buffering Turn 0 instances to eliminate false Turn 1 draw spikes.
  - Dedicated **"Opening Phase & Mulligans"** section in the Match Play Timeline displaying color-coded action badges (`MULLIGAN`, `BOTTOM`, `KEPT`), mana pips, and card type icons.

---

### ⚡ Fixed & Polished

- **Strict Test Environment Isolation**: Dual-environment development pipeline (`./launch-test.sh` / `rhystic_dev.db`) protecting production databases during testing and feature development.
- **Fight & Mutual Bite Damage Reclassification**: Corrected GRE damage routing so creature fight damage (`damage_type == 3`, e.g. Bushwhack, Tail Swipe, Kogla) is classified as creature attack power (`damage_combat`) rather than non-combat spell damage (`damage_spell`).
- **Dynamic Single-Match Achievement Tiering**: Engineered full backend game-state and magnitude tier calculations (`Gold`, `Silver`, `Bronze`) for *Scoop Inducer*, *Executioner*, *Over-Killer*, *Haymaker*, and *Juggernaut*.
- **Scoop Inducer Rules & Lore Tooltips**: Enforced strict $\text{CMC} \ge 5$ non-land requirement, dynamic round and opponent life thresholds (Gold: $\le$ Round 4 with $\ge 25$ life; Silver: $\le$ Round 5 with $\ge 25$ life; Bronze: $\le$ Round 6 with $\ge 20$ life), and resolved registry metadata lookup so custom flavor quotes and objectives render accurately in match tooltips.
- **Haymaker Strike Thresholds**: Tuned single-hit strike thresholds to 10+ Bronze, 20+ Silver, 30+ Gold for 1v1 formats.
- **Impactful Match MVPs Filter**: Enforced threshold requirement of $\ge 5$ damage or an earned achievement title to eliminate zero-damage non-titled entries from the Hall of Fame.
- **Deleted Matches Blacklist Table**: Added `deleted_matches` schema and `delete_match` IPC command preventing log re-scans from re-ingesting manually purged matches.
- **Top Bar Text Cleanup**: Removed redundant labels from Achievements and Leaderboards top bars, standardizing on clean search inputs and category switchers.
- **Settings View Overflow Fix**: Fixed vertical scrollbar constraints on compact resolutions.

### ⚡ Fixed

- **Live Match HUD Startup Historical Result Overlay**:
  - Emitted `TailerEvent::InitialCatchupComplete` when the log tailer finishes initial lookback catchup to distinguish historical startup processing from live gameplay.
  - Guarded `last_completed` timestamping behind an `is_live` state machine check, preventing previous matches from triggering the 13-second match result splash screen upon every app launch.

## [1.1.5] - 2026-08-22

### 🌟 Added

- **Mulligan Tracking & Opening Hand Lifecycle**:
  - Full GRE pre-game and prompt parsing (Prompt 36 for Mulligan taken, Prompt 37 for Kept hand, and `ClientMessageType_MulliganResp`).
  - Automated state machine buffering opening hand instances during Turn 0 to eliminate phantom 14+ Turn 1 card draw inflation.
  - Granular tracking for shuffled-back cards (`mulligan`), London mulligan bottomed cards (`bottom`), and kept opening hands (`draw`).
  - Persistent SQLite storage for `hero_mulligans` and `opponent_mulligans` with automated schema migrations.
  - Dedicated **"Opening Phase & Mulligans"** section in the Match Play Timeline displaying color-coded action badges (`MULLIGAN`, `BOTTOM`, `KEPT`), mana pips, and card type icons.
  - Match Specs sidebar summary displaying `Player vs Opponent` mulligan counts.
- **Automated Multi-Platform GitHub Actions CI/CD Pipeline**:
  - Configured `.github/workflows/release.yml` with dual matrix builds (`ubuntu-22.04` and `macos-latest`).
  - Automatically compiles and packages Linux `x86_64` `.tar.gz` and macOS universal release artifacts with automated SHA256 checksum generation on release tags.
- **macOS Platform Support (PR #3)**:
  - Native macOS log (`~/Library/Logs/Wizards Of The Coast/MTGA/Player.log`) and raw card database discovery.
  - Centralized `DatabaseManager::resolve_env()` and opt-in `production-env` cargo feature.

### ⚡ Fixed

- **Settings View Scrollbar Fix (PR #6)**:
  - Fixed vertical overflow and scrolling constraints on the Settings and Configuration view for compact screens.

## [1.1.4] - 2026-08-20

### ⚡ Fixed

- **On the Play vs. On the Draw (`going_first`) Tracking**:
  - Captured Turn 1 active seat (`turnInfo.activePlayer`) to dynamically and accurately resolve whether the player is on the play or on the draw.
  - Added fallback check against Turn 1 records in `match_turn_events`.
  - Added database migration reconciling historical matches with known Turn 1 event seats.
- **Match Duration Calculation**:
  - Implemented elapsed match duration calculation (`(match_end - match_start).num_seconds()`) upon match completion, resolving zero-minute match records in Match History and Dashboard.
- **Midweek Magic Format Prioritization**:
  - Prioritized rotating special event IDs (`mwm`, `midweek`) above underlying deck construction formats (e.g. Historic Pauper, Brawl) in format normalization.

## [1.1.3] - 2026-08-20

### 🌟 Added

- **Comprehensive MTGA Formats Support**:
  - Full GRE parser categorization and database normalization for all MTGA formats: Standard, Standard Brawl, Brawl, Alchemy, Historic, Timeless, Explorer, Draft, Sealed, Bot Match (Sparky/Practice), Direct Challenge, Midweek Magic, and Gladiator.
  - Dynamically populated format filter dropdowns across the Dashboard and Match History.
  - Extended mana-pip-themed badge palettes with distinct, recognizable colors for each format.
  - Extended commander detection in Match History, Full Match Inspector, and Live Match HUD to all Brawl format variants (Standard Brawl & Brawl).
- **Dashboard Trending Win Rate Graph Overhaul**:
  - **Dynamic Dropdown Selector**: Replaced horizontal format buttons with an accessible, dark-themed styled `<select>` dropdown menu.
  - **Redesigned Time Windows**:
    - `Today`: Hourly wins & losses bar graph.
    - `Past 7 Days`: Daily bar graph + daily rolling trend line.
    - `Past 30 Days`: Daily bar graph + daily rolling trend line.
    - `Past 12 Months`: Week-by-week aggregated bar graph + weekly rolling trend line.
    - `All Time`: Month-by-month aggregated bar graph + monthly rolling trend line.
  - **Dual-Colored Threshold Trend Line**: Vibrant green (`#22C55E`) above 50% and vibrant red (`#EF4444`) below 50% with an exact 50% threshold alignment and subtle transition blend.
  - **Background Area Wash**: Subtle horizontal time-series area shading under the trend line matching the win rate status (green above 50%, red below 50%).
  - **Edge-to-Edge Span**: Extended the trend line and background shading to span the absolute left and right boundaries of the graph.
  - **Histogram Outlines**: Added thin white borders to win and loss bars for clean visual separation.
  - **Snappy Graph Transitions**: Removed slow floaty animations (`isAnimationActive={false}`) for immediate zero-lag filter switching.
- **Unified Single-Source Versioning**:
  - Created `src/version.ts` exporting `APP_VERSION` from `package.json` to guarantee synchronous version displays across the Splash Screen and Settings view.

### ⚡ Fixed

- **Bot Matches & "Selected Deck" Fallback**:
  - Added multi-source deck catalog ingestion and match card fingerprint resolution in the SQLite database manager.
  - Automatically resolved previously misattributed bot matches to their true catalog names (e.g. `'MonoWhite - Auras (Standard)'`).

---

## [1.1.2] - 2026-08-20

### 🌟 Added

- **First-Time Setup Wizard**:
  - Guided 3-step onboarding modal triggered on fresh installations (or when `cards_cache` is empty).
  - Step 1: Automatic `Player.log` discovery across Steam Proton, Lutris, Bottles, Heroic, and Wine prefixes with live path status and MTGA Detailed Logging reminder.
  - Step 2: Live animated card database sync status with one-click re-indexing (~150ms).
  - Step 3: Combat analytics readiness confirmation and instant transition into the Dashboard.
- **Dynamic Log-Derived Path Discovery for Lutris & Custom Drives**:
  - Automatically derives the MTGA Raw Card Database directory from the active `Player.log` path (walking up from `drive_c/users/...` in Lutris to find `Program Files/Wizards of the Coast/MTGA/MTGA_Data/Downloads/Raw/` and from `steamapps/compatdata/...` to `steamapps/common/MTGA/...`).
  - Broadened discovery across all mounted disk roots (`/mnt/*`, `/media/*`, `/run/media/*/*`, `/teradrive`), Lutris folders (`~/Games/mtga`, `~/Games/magic-the-gathering-arena`), Bottles, and Heroic prefixes.
- **Automatic Startup Card DB Sync**:
  - Background startup task automatically checks if `cards_cache` is empty and indexes all 26,000+ cards into SQLite in ~150ms without blocking UI initialization.
- **Settings Card DB Diagnostics & Wizard Re-Run**:
  - Added live indexed card universe indicator (`26,572 cards ready`) in Settings under Database & Storage Management.
  - Added a 1-click **Re-sync Cards** button.
  - Added a **Re-run Setup Wizard…** action protected by a safety confirmation dialog to re-verify paths anytime without losing match history.
- **1-Line Web Installer**:
  - Automated `curl -sSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash` command that auto-downloads the latest release package, configures desktop launchers, and registers icons.

### ⚡ Fixed

- **Empty Card Cache & Unknown Cards on Fresh Installs**: Resolved issue where fresh installations had 0 rows in `cards_cache`, causing True Decklist imports to fail, Card Library to be blank, and match cards to appear as "Unknown Card".

---

## [1.1.1] - 2026-08-20

### 🌟 Added

- **Settings & Configuration Overhaul**:
  - **Dynamic 2-Column Responsive Layout**: Reorganized all configuration cards into an expansive, height-balanced 2-column grid (`SETTINGS AND CONFIGURATION`) with right-aligned version badge (`v1.1.1` + Test Environment tag).
  - **Local Card Image Cache Manager**: Real-time storage stats (`MB` used / file count) with **Clear Image Cache** and **Pre-download Collection Art** actions.
  - **Database & Storage Management**: Live database filename and storage metrics (`rhystic.db` / `rhystic_dev.db`, file size, total match count) with native 1-click **Backup / Export Database** file save dialog (`export_database_backup`).
  - **App & Collection Preferences**: Dropdown selectors for **Default Startup Tab** (Dashboard, Live Match HUD, Match History, Deck Library, Card Library) and **Default Collection Sort Order** (Release Date, Mana Value, Rarity, Alphabetical, Ownership Count).
  - **Live Match Auto-Switch**: Toggle to automatically navigate to the Live Match HUD tab whenever MTG Arena match start events are detected.
  - **Rebalanced Column Hierarchy**: Balanced Mana Theme Customization into the left column with smooth vertical scrolling support on smaller viewports.
- **Card Library Dual Art Modes & Viewport Optimization**:
  - **Segmented Toolbar Toggle**: Added toggle between **Illustration Only (`<Image />`)** and **Full Card with Rules Text (`<RectangleVertical />`)**.
  - **Landscape Art Crop Mode**: Switches card footprints to native illustration landscape aspect (~1.38:1), eliminating vertical/horizontal distortion.
  - **Top Name & Mana Bar**: Added a semi-transparent dark banner (`bg-black/75 backdrop-blur-xs`) pinned across the top of landscape cards displaying the card name and parsed `<ManaPip />` mana cost symbols.
  - **Recalibrated Card Footprints**: Optimized card dimensions across all 4 modes (Large Portrait `266×372`, Large Landscape `376×268`, Small Portrait `188×262`, Small Landscape `236×170`) to eliminate peripheral dead margins, enforce 4 rows minimum in small portrait mode, and maximize 6×6 card density in small landscape mode.
- **Full Match Inspector Polish**:
  - Dynamically scaled Commander artwork cards in the left column to expand and consume all available vertical space, pinning match spec details cleanly to the bottom.
- **Splash Screen Redesign**:
  - Removed sliding animation in favor of a clean centered presentation with instant dismissal after 2 seconds (or on click).
  - Enlarged symbol icon (`145px`) and logo (`110px`) by ~160% with glowing drop shadows and bold monospace version subtitle.

### ⚡ Fixed

- **Card Art Selection Persistence**: Removed generic fallback short-circuit in `has_card_image` (Rust IPC) that was returning default cached card files instead of downloading selected alternate set printings.
- **Cross-Component Style Synchronization**: Added event-driven style revision triggers (`rhystic-card-style-changed`) so changing set artwork in the inspector immediately updates the Card Library preview and persists across sessions.

---

### 🌟 Added

- **Modal Dismissal Protocols & Dynamic Scaling**:
  - **Global Escape Key Dismissal**: Pressing <kbd>Esc</kbd> now closes any active inspector modal (`FullMatchInfoModal`, `DeckDetailView`, `OpponentH2HModal`), closing nested dialogs (e.g. Export / Import) first.
  - **Backdrop Click Dismissal**: Clicking anywhere on the darkened background outside modal cards smoothly closes the inspector.
  - **Dynamic Viewport Dimensions**: Modals now scale dynamically to **80% window width** (10% margins) and **90% window height** (5% margins), maximizing screen real estate on wide monitors.
- **Responsive 3-Column Decklist Expansion**:
  - `TrueDeckListView` and `DeckCardList` dynamically adapt based on window width.
  - Squeezed or compact viewports display in 2 balanced columns; wide viewports automatically partition cards into **3 height-balanced columns** (`colA`, `colB`, `colC`), dramatically reducing vertical scrolling for 60-card standard and 100-card Commander/Brawl decks.
- **Enlarged Mana Distribution & Floating Histogram Pill Overlay**:
  - Expanded the Mana Distribution pie chart diameter (`outerRadius={76}`) and increased mana pip symbols inside slices up to 30px.
  - Spanned the Mana Value curve across the full height of the header card with a translucent, dark floating pill badge (`MANA VALUE`) centered inside the top of the histogram.
- **Log Tailer 512KB Startup Lookback**:
  - The tailer engine seeks backwards up to 512KB from the end of `Player.log` on startup to reliably ingest pre-match deck submissions (`EventSetDeckV3`) and auth data when launching Rhystic Tracker mid-queue or mid-match.
- **Single-Instance Restriction & Window Focus**:
  - Integrated `tauri-plugin-single-instance`. Launching a second instance immediately focuses the active running window and exits.
- **Dual-Environment Test Pipeline**:
  - Created isolated Test Environment (`launch-test.sh` / `rhystic-tracker-test`) running on `rhystic_dev.db` with custom witch's hat badges, ensuring daily match history and real collection data remain 100% pristine during active testing.

### ⚡ Fixed

- **History Navigation Rate Limiting Crash**: Resolved `SecurityError: history.pushState()` rate limit exception triggered during rapid window resizing with the Deck Inspector open.
- **Match Upsert Idempotence**: Added atomic child record cleanup prior to match inserts, eliminating duplicated turn events and opening hands.
- **WebKit Linux Rendering Safeguards**: Added `WEBKIT_DISABLE_DMABUF_RENDERER=1`, `WEBKIT_DISABLE_COMPOSITING_MODE=1`, and `GDK_BACKEND=x11` flags to ensure crisp rendering without black-screen compositing artifacts.

---

## [1.0.1] - 2026-08-18

### 🌟 Added

- **Diamond Ownership Indicator in Collection Grid**: Replaced card tile dots with glowing 4-diamond indicators representing owned copies (1–4).
- **Interactive 4-Diamond Selector in Card Preview**: Added an interactive 4-diamond ownership adjuster pinned to the bottom of the card details panel.
  - Clicking slot 4 sets 4 copies; clicking slot 1 while 1 is owned toggles to 0.
  - Changes instantly update the SQLite database and universe cache.
- **Event-Driven Collection Reactivity**: Updating ownership inside the card preview modal instantly synchronizes the collection grid and table view without requiring a view toggle or page reload.
- **Standardized App Build Pipeline (`npm run build:app`)**: Bundles frontend assets directly into the standalone Tauri binary using `npx @tauri-apps/cli build --no-bundle`, ensuring offline and self-contained operation without dependency on a local dev server.

### ⚡ Fixed

- **Card Library De-Duplication**:
  - Filtered out secondary Alchemy **Specialize** transform forms (e.g. _Ambergris_, _Alora_, _Skanos_, _Wyll_, etc.) so only the primary collectible card appears in the library.
  - Filtered out subordinate split-card halves (e.g. _Appeal_ and _Authority_ when _Appeal // Authority_ exists) and non-collectible tokens.
- **Card Preview Layout & Proportions**:
  - Removed container overhang and dark background boxes behind the card art.
  - Card art renders cleanly with its native Magic card aspect ratio.
  - Side metadata and analytics panels now align flush with the top of the card art and dynamically scale with content.
- **Compact Table View Ownership Column**: Formatted table view owned column to display compact static numerals (`1`–`4`) or a dash (`—`) when unowned.
- **Scryfall Image Cache & Memory Optimization**: Tuned in-memory image caching and background parallel asset downloads.

---

## [1.0.0] - 2026-08-12

### Initial Release

- Real-time `Player.log` monitoring and event parsing.
- Persistent SQLite match records, deck stats, and combat analytics.
- Live Match HUD, Full Match Inspector, and Turn Playback timeline.
- Five color-identity dynamic mana themes (W/U/B/R/G).
- True decklist import/export and preset deck legitimacy validation.
