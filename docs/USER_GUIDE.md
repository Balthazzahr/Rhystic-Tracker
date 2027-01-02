# Rhystic Tracker — Official User Manual & Setup Guide

Welcome to the official manual for **Rhystic Tracker v2.5.0**. This guide covers how Rhystic Tracker works under the hood, how to install/update it on Linux, macOS, or Windows, and how to use every workspace and feature — including **single-click signed in-app updates**, the auto-updating Linux **AppImage**, the rebuilt **Card Inspector** with Draft Analytics and Combat & Play Stats, **Smart fold defaults**, the **17Lands Dataset Browser**, the **Ranked Ladder season time axis**, and Live Library Sync.

> **Screenshot note:** Every screenshot in this manual is an exact **1920×1080** capture from the production app. The **Card Inspector — Full View** screenshot is from **v2.4.0**; the remaining workspace showcase retains the approved **v2.3.0** capture baseline. Opponent names are blurred for privacy. Draft and Live Match HUD show their current empty/idle states with clarity watermarks.

---

## Table of Contents

1. [How Rhystic Tracker Works](#1-how-rhystic-tracker-works)
2. [MTG Arena Game Configuration](#2-mtg-arena-game-configuration)
3. [Platform Setup & Dynamic Log Discovery](#3-platform-setup--dynamic-log-discovery)
4. [First-Time Setup Wizard & Card Database Sync](#4-first-time-setup-wizard--card-database-sync)
5. [Installation, Updates & Launchers](#5-installation-updates--launchers)
6. [Interface Overview & Visual Customization](#6-interface-overview--visual-customization)
7. [Feature Guide — Every Workspace](#7-feature-guide--every-workspace)
   - [7.1 Dashboard](#71-dashboard)
   - [7.2 Match History & Full Match Inspector](#72-match-history--full-match-inspector)
   - [7.3 Ranked Ladder](#73-ranked-ladder)
   - [7.4 Card Library & Card Inspector](#74-card-library--card-inspector)
   - [7.5 Deck Library & Deck Inspector](#75-deck-library--deck-inspector)
   - [7.6 Packs & Rewards](#76-packs--rewards)
   - [7.7 Cosmetics](#77-cosmetics)
   - [7.8 Achievements (Rhystic & Arena)](#78-achievements-rhystic--arena)
   - [7.9 Leaderboards](#79-leaderboards)
   - [7.10 Draft — Live Draft Helper (Public Beta)](#710-draft--live-draft-helper-public-beta)
   - [7.11 Live Match HUD & Deck Tracker Overlay](#711-live-match-hud--deck-tracker-overlay)
   - [7.12 Settings & Control Panel](#712-settings--control-panel)
   - [7.13 Live Library Sync & Snapshot Rollback](#713-live-library-sync--snapshot-rollback)
   - [7.14 Theming Engine](#714-theming-engine)
8. [Data Storage & Privacy](#8-data-storage--privacy)
9. [Frequently Asked Questions (FAQ)](#9-frequently-asked-questions-faq)
10. [Credits & Fan Content Policy](#10-credits--fan-content-policy)

---

## 1. How Rhystic Tracker Works

Rhystic Tracker is an **out-of-process, non-intrusive, local-first** analytics companion for Magic: The Gathering Arena. It never injects into or writes to MTG Arena, never alters game binaries, and never sends your match history anywhere. An optional opt-in **Live Library Sync** on Linux can read your own visible profile data (collection, inventory, rank, quests, win progress) from the running client's memory, strictly **read-only**; it is off by default.

```
┌─────────────────┐
│ MTGA Player.log │
└────────┬────────┘
         │ (1) Asynchronous append monitoring
         ▼
┌─────────────────┐
│   FileTailer    │ Tracks new bytes, buffers lines, handles log rotation
└────────┬────────┘
         │ (2) Parsed event stream
         ▼
┌─────────────────┐
│ Parser &        │ Extracts GRE game messages, life totals, zone transfers,
│ MatchAssembler  │ damage events, deck submissions and draft/draft picks
└────────┬────────┘
         │ (3) Match records, turn events, decklists & impactful cards
         ▼
┌─────────────────┐
│ SQLite Database │ Local data in `~/.config/rhystic-tracker/rhystic.db`
└────────┬────────┘
         │ (4) Tauri v2 IPC commands, snapshots & live state
         ▼
┌─────────────────┐
│ React Frontend  │ Dashboard, HUD, charts, card grids, leaderboards & modals
└─────────────────┘
```

- **Player.log tailing** happens continuously in the background while the app is open; matches are assembled incrementally and stored locally in SQLite.
- **Live Library Sync (Linux, opt-in)** supplements log-derived data with exact client values for your own profile.
- **Leaderboard snapshots** are cached in SQLite. Reopening Leaderboards paints the cached snapshot instantly and only recalculates when match/card data has changed — see [7.9 Leaderboards](#79-leaderboards).
- **No accounts, no cloud, no telemetry.** Card artwork and set emblems are fetched from public Scryfall endpoints and cached locally; Draft ratings come from preprocessed 17Lands CC BY 4.0 datasets stored on the repository's `datasets` branch.

---

## 2. MTG Arena Game Configuration

For MTG Arena to output complete match records, combat details, cards played and draft picks, enable **Detailed Logs**:

1. Launch **Magic: The Gathering Arena**.
2. Click the **Gear Icon** in the top-right corner to open **Options**.
3. Under the **Account** tab, locate **"Detailed Logs (Plugin Support)"**.
4. Check the box to enable it.
5. **Restart MTG Arena**.

> 💡 If detailed logging is disabled, `Player.log` only outputs basic startup info and omits combat actions, card plays, and turn transitions.

---

## 3. Platform Setup & Dynamic Log Discovery

Rhystic Tracker auto-discovers both `Player.log` and MTGA's Raw Card Database — no hardcoded paths are required.

### Linux: Steam Proton, Lutris, Bottles & Heroic
- Automatically scans `~/.local/share/Steam/steamapps/compatdata/2141910/pfx/…/AppData/LocalLow/Wizards Of The Coast/MTGA/Player.log`, `~/.steam/steam/...`, mounted Steam libraries (`/mnt/*/SteamLibrary/...`, `/media/...`, `/run/media/...`), plus common Lutris/Bottles/Heroic prefixes.
- Locates the game's Raw Card Database by walking up from the discovered `Player.log` directory to `Program Files/Wizards of the Coast/MTGA/MTGA_Data/Downloads/Raw/`.

### macOS
- Detects `~/Library/Logs/Wizards Of The Coast/MTGA/Player.log` and the application support Raw database cache.

### Windows
- Detects `%USERPROFILE%\AppData\LocalLow\Wizards Of The Coast\MTGA\Player.log` and standard install locations, including Steam libraries.

### Manual Overrides
If your setup uses a non-standard path, override discovery with environment variables:

```bash
RHYSTIC_MTGA_LOG="/path/to/Player.log" rhystic-tracker
RHYSTIC_MTGA_RAW_DIR="/path/to/Raw/Card/Database" rhystic-tracker
```

### Environment Mode (`RHYSTIC_ENV`)
An unset `RHYSTIC_ENV` defaults to **production** (`rhystic.db`). Release builds from GitHub Actions are compiled with production defaults. Development/test builds can use the isolated test database:

```bash
RHYSTIC_ENV=development rhystic-tracker   # uses rhystic_dev.db
```

---

## 4. First-Time Setup Wizard & Card Database Sync

### The 3-Step Onboarding Wizard
On fresh installations (or when the card database is empty), a 3-step setup guide appears:

1. **Log File Discovery** — scans Proton, Wine, Lutris and Bottles prefixes, validates the detected `Player.log`, and reminds you to enable MTGA Detailed Logging.
2. **Card Database Sync** — indexes MTGA's Raw Card Database into the local SQLite cache (~26,000+ cards in roughly ~150ms) with a progress indicator.
3. **Ready for Combat** — confirms readiness and opens the Dashboard.

### Startup Sync & Manual Re-Sync
- On startup the app checks `cards_cache` in the background; new sets are indexed automatically without blocking the UI.
- In **Settings → Storage & Database**, **Card Database Status** shows the indexed card count and offers **Re-sync Cards** plus a Scryfall set metadata/catalog updater.
- **Re-run Setup Wizard…** is available in Settings and asks for confirmation; match history and collection are untouched.

---

## 5. Installation, Updates & Launchers

The official homepage is **[balthazzahr.github.io/Rhystic-Tracker](https://balthazzahr.github.io/Rhystic-Tracker/)** with OS-specific downloads, screenshots, FAQ, legal notices, and a **Community Q&A** page powered by GitHub Discussions (ask questions, share ideas, mark accepted answers).

### One-Line Installer (Recommended — Linux AppImage, Auto-Updating)
```bash
curl -fsSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash
```
(or `wget -qO- https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash`)

On Linux the installer downloads the latest release **AppImage** (`rhystic-tracker-linux-x86_64.AppImage`) to `~/.local/bin/rhystic-tracker.AppImage`, creates a `rhystic-tracker` launcher wrapper in `~/.local/bin/` (sets `GDK_BACKEND=x11`, `WEBKIT_DISABLE_COMPOSITING_MODE=1`, `WEBKIT_DISABLE_DMABUF_RENDERER=1`, `RHYSTIC_ENV=production`), installs icons into `~/.local/share/icons/hicolor/512x512/apps/`, creates an XDG desktop entry, and refreshes desktop/icon caches. The `rhystic-memread` helper is bundled inside the AppImage. If the latest release has no AppImage yet, the installer falls back to the legacy tarball.

### In-App Updates (Linux AppImage · macOS · Windows NSIS)
- **Automatic check:** production installs check signed GitHub Releases shortly after launch (when **Automatically check for updates on launch** is enabled, default ON) and show a dismissible banner when a newer version exists. Offline checks fail silently.
- **One-click update:** click **Update Now** in the banner (or **Settings → About & Updates → Check for Updates**). The app downloads with live progress, verifies the Tauri Minisign signature, installs, and restarts into the new version. Your database and settings are preserved.
- **Live match safety:** if a live match is active, the update downloads but **Install & Restart** stays locked until the match ends. Rhystic Tracker never force-restarts mid-match.
- **Settings → About & Updates:** shows current version, update status (checking / up to date / available / downloading / ready / installing / restarting), actionable errors (offline, timeout, missing manifest, invalid signature, permission denied), the auto-check toggle, release notes and website links.
- **Test Environment isolation:** update download/install is hard-disabled in Test Environment (`./launch-test.sh`) and debug builds; Settings → About shows “Updates are disabled in Test Environment”. Test builds can never replace your production installation.
- **Manual updates:** the legacy Linux tarball and portable Windows ZIP do not auto-update; download a newer release manually or switch to the AppImage/NSIS installer.

### Linux Package Channels
Rhystic Tracker is not published in any OS package repository yet. Use the one-line installer/AppImage, GitHub Releases downloads, or build from source.

### Manual GitHub Release Downloads
- **Linux (`x86_64`) — AppImage (recommended, auto-updating):** download `rhystic-tracker-linux-x86_64.AppImage`, run `chmod +x` and launch it, or use the one-line installer for full desktop integration.
- **Linux (`x86_64`) — legacy tarball (manual updates only):** download `rhystic-tracker-linux-x86_64.tar.gz`, extract, and run `./install.sh`. Installs `~/.local/bin/rhystic-tracker` and `rhystic-memread` without auto-updates.
- **macOS (Universal — Apple Silicon & Intel):** open `rhystic-tracker-macos-universal.dmg`, drag **Rhystic Tracker** into **Applications**. On first launch, right-click (Control-click) the app → **Open** → confirm **Open** (or use **System Settings → Privacy & Security → Open Anyway**, or `xattr -d com.apple.quarantine "/Applications/Rhystic Tracker.app"`). The bundle is ad-hoc signed for in-app updates but not notarized yet.
- **Windows (`x86_64`):** run `rhystic-tracker-windows-setup.exe` (supports signed in-app updates) or extract the portable `rhystic-tracker-windows-x86_64.zip`, then launch `rhystic-tracker.exe`. Unsigned installers may show SmartScreen “Unknown publisher” → **More info → Run anyway**. Windows builds are compiled automatically via GitHub Actions CI; report any issues on GitHub Issues.

### Build from Source
Install Node.js 18+, Rust, and the Tauri v2 platform dependencies (Linux: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `build-essential`, `libssl-dev`, `libxdo-dev`), then:

```bash
git clone https://github.com/Balthazzahr/Rhystic-Tracker.git
cd Rhystic-Tracker
npm install
npm run build:app
```

### Wayland / Steam Deck
Rhystic Tracker uses X11 via XWayland. The desktop launcher installs `GDK_BACKEND=x11`; when launching directly:
```bash
GDK_BACKEND=x11 rhystic-tracker
```

### Uninstall
```bash
rm -f ~/.local/bin/rhystic-tracker ~/.local/bin/rhystic-tracker.AppImage \
      ~/.local/bin/rhystic-memread \
      ~/.local/share/applications/rhystic-tracker.desktop \
      ~/.local/share/icons/hicolor/512x512/apps/rhystic-tracker.png
```
Your data in `~/.config/rhystic-tracker/rhystic.db` is preserved; delete it separately if desired.

### Test vs. Production Environments
For contributors and local development, the repository supports two isolated environments:

| Environment | Launcher | Database | Purpose |
| :--- | :--- | :--- | :--- |
| **Production** | `./launch.sh` / desktop app | `~/.config/rhystic-tracker/rhystic.db` | Daily driver |
| **Test / Development** | `./launch-test.sh` | `~/.config/rhystic-tracker/rhystic_dev.db` | Feature testing with a fresh snapshot of production data |

`./launch-test.sh` copies the latest production database into `rhystic_dev.db` (preserving test-only pack openings and Arena achievements) so experiments never risk your production data.

---

## 6. Interface Overview & Visual Customization

Rhystic Tracker 2.3 introduces a single, consistent visual language across every page.

### Sidebar Navigation
The collapsible left sidebar contains every workspace in order: **Dashboard**, **Match History**, **Ranked Ladder**, **Card Library**, **Deck Library**, **Packs & Rewards**, **Cosmetics**, **Achievements**, **Leaderboards**, **Draft**, **Live Match HUD**, and **Settings**. At the bottom are the **Live Sync status** box (production/Linux) and the five **mana theme pips**.

### Unified Translucent Surfaces
- Every page panel, modal, dropdown, tooltip, table frame, and tab uses the same theme-tinted translucent baseline (`--rt-panel`), mathematically matching the sidebar (**mantle color at 92% opacity**).
- Nested layers use subtle **inset** (darker, more transparent) or **elevated** (faint light wash) tiers so hierarchy stays clear without turning opaque black.
- Modals, dropdowns and tooltips use a **near-opaque solid** variant so text stays legible over content. Existing modal backdrop darkening is preserved.
- **Tabs:** selected tabs use a brighter wash, border and bold white text; unselected tabs are darker and more transparent than the page baseline. This applies to Settings, Card/Deck view toggles, Achievements Rhystic/Arena & card/table views, Packs & Rewards tabs (retaining their gold accent), Cosmetics categories, Draft tabs and more.

### Background Modes & Frame Darkness (Settings → Appearance & Themes)
- **Random** — random card artwork from your tracked decks.
- **Preset** — choose a card or custom image per page.
- **Classic Frame** — seamless 1993 Alpha/Beta-inspired frame textures for White, Blue, Black, Red and Green.
- **Modern Frame** — seamless M15/2015-inspired frame textures for W/U/B/R/G with distinct per-color texture character (parchment, watercolor, wet pebble, brick crackle, forest leaf-vein).
- **No Image** — plain dark background.
- **Frame Darkness** — a dedicated overlay independent of Glass Opacity, with `Full Bright (0%)`, `25%`, `50%` (default) and `75%` steps. Textures are brightness-normalized per color, with a safe fallback texture for non-WUBRG themes.

### Readability Enhancements
- **Settings** now centers its content column inside the panel and uses larger typography (+2px minimum) across all tabs, dropdowns, descriptions and dialogs. Pages scroll normally.
- **Live Match HUD** displays a more visible watermark on the idle screen.
- **Cosmetics overview** no longer changes background on hover; the equipped avatar name floats above the avatar artwork, and the Titles plaque sits lower in its panel.

---

## 7. Feature Guide — Every Workspace

### 7.1 Dashboard

The **Dashboard** is your mission-control Bento grid: daily and all-time performance, streaks, win-rate trends, recent matches, format distribution and fun facts. Use **Customize** to add, remove, resize and rearrange widgets across multiple dashboard pages.

<p align="center">
  <img src="screenshots/annotated/dashboard_annotated.png" alt="Dashboard annotated overview" width="100%" />
</p>

**Overlay callouts:**
1. **Pages (1 / 2 / 3)** — switch between dashboard pages; widgets are assigned per page and the active page persists.
2. **Customize** — enter edit mode to move/resize widgets, add new widgets from the catalog, add pages, and change per-widget colors.
3. **Trending Win Rate** — combine win/loss volume bars with a rolling win-rate line; switch format and time windows (`Today`, `7D`, `14D`, `30D`, `Year`, `All`, `20G`, `50G`, `100G`).
4. **Recent Matches** — latest games with result, deck, opponent, format and relative time; click a match to open the Full Match Inspector.
5. **Format Distribution** — doughnut + win/loss breakdown across every recorded MTGA format.
6. **Fun Facts / additional widgets** — Fun Facts rotates community stats (top deck color, opponent concedes, average game length, etc.); the widget catalog also includes Active Quests, Currencies & Vault, Wildcards & Golden Packs, Mastery Pass, Deck Spotlight, Featured Leaderboards, Recent Achievements and more.
7. **Sidebar** — switch workspaces, toggle **Live Sync** status and change mana theme.

Other dashboard features:
- **All-Time Win Rate, Current Streak & Today Win Rate** cards with table/stat highlights.
- **Multi-page layout** with draggable/resizable widgets (`1c–12c` width, `1r–8r` height) and per-widget win/loss color customizers.
- **Economy widgets** show Gold, Gems, wildcards, vault %, Golden Pack progress, unopened boosters and Mastery Pass progress; all values refresh automatically when Live Library Sync updates.
- **Mastery Pass widget** uses a horizontally virtualized reward rail with real captured reward schedules (or bundled fallback) and includes the **XP Calc** calculator.

<p align="center">
  <img src="screenshots/dashboard.png" alt="Dashboard" width="100%" />
</p>

---

### 7.2 Match History & Full Match Inspector

**Match History** lists every recorded match with result, matchup, date/time, format, commanders, play/draw, colors, game stats and delete action. Sortable columns and advanced filters let you drill into your match archive quickly.

<p align="center">
  <img src="screenshots/annotated/match_history_annotated.png" alt="Match History annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Search & quick filters** — search decks/opponents, filter by mana color, and open advanced filters.
2. **Columns / advanced filters** — choose visible table columns and open the advanced filter modal.
3. **Matchups table** — each row shows result, deck vs opponent, commander art crops, format, play/draw, color identity and duration; click any row for the Full Match Inspector.
4. **Pagination** — page through the full match archive.

<p align="center">
  <img src="screenshots/match_history.png" alt="Match History" width="100%" />
</p>

#### Advanced Filtering
- **Commander mode** (OR logic across multiple selected commanders) and **Card in deck mode** (AND logic: decks containing all chosen cards) with debounced card autocomplete and square art crops.
- Additional filters for format, result, play/draw, date/time range, match count, and more.
- Active filters render as removable chips.
- **Commander columns:** My Commander and Opponent Commander columns show square art crops; clicking a commander opens the Card Inspector.
- **Delete matches:** when enabled in Settings → General & Behavior, matches can be removed with the trash icon (confirmation respected).

#### Full Match Inspector
Clicking any match opens the full-width inspector with two views:
- **Cards Played:** every card seen/played in the match split between hero and opponent, with damage contributions and related stats.
- **Timeline:** turn-by-turn replay including draws, plays, attacks, blocks, damage events, removal, exile and life changes, plus the Opening Phase (London mulligans and bottomed cards).

---

### 7.3 Ranked Ladder

The **Ranked Ladder** workspace tracks your Constructed and Limited climb across seasons with a dedicated season selector, tier/step visualization, progression graph and ranked match history.

<p align="center">
  <img src="screenshots/ranked_ladder.png" alt="Ranked Ladder" width="100%" />
</p>

- **Current Rank panel:** shows your active tier (e.g. Constructed Gold IV), filled tier-progress pips, step points earned, distance to the next division/major rank, current season W-L record and win rate, today's progress, and projected season rewards.
- **Season Progression graph (v2.4.0 time-axis redesign):** plots tier/division bands on a continuous time axis built from official season start/end metadata, so each season spans its true duration and x-axis ticks are evenly spaced. Filter by `1D`, `7D`, `30D`, `60D`, `Full Season`, `Previous Season` and `All Time`; per-season series extend to official boundaries with break gaps at season transitions and the new-season dot anchored against the gap. Rolling windows include all intersecting seasons (fixes stale 30D/empty 60D views), the Current Season/Full Season label updates dynamically, and selecting a historical season enters full-span mode.
- **Ranked Match History:** lists ranked matchups (deck vs opponent), result, tier-point impact, format and date.
- **Ranked Deck Performance & Format Stats:** see which decks and formats earned your points, with points, W-L records and win rates.
- **Constructed / Limited toggle** switches the active ladder view; season selector supports historical seasons.

---

### 7.4 Card Library & Card Inspector

The **Card Library** is your collection explorer, with **Cards** and **Completion** tabs, a focused full-card grid, a dense table view, and a 3-panel **Card Inspector**.

<p align="center">
  <img src="screenshots/annotated/card_library_cards_annotated.png" alt="Card Library card view annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Cards / Completion tabs** — switch between the card collection and Collection Completion.
2. **Search & filters** — search by card name and filter by mana colors, type, sets and ownership.
3. **View / size / sort controls** — sort (e.g. release date), toggle Card View / Table View, switch card size, and adjust collection filters.
4. **Pagination** — card count and pagination at the bottom of the collection.

<p align="center">
  <img src="screenshots/card_library_cards.png" alt="Card Library — Card View" width="100%" />
</p>

<p align="center">
  <img src="screenshots/card_library_table.png" alt="Card Library — Table View" width="100%" />
</p>

#### Collection Ownership
Because MTGA no longer writes complete collections into `Player.log`, ownership is maintained through:
1. **Automatic deck capture / True Decklists** — cards in recorded or imported decklists register verified owned counts (capped at 4 copies).
2. **Theft / copy protection** — tokens, copies, clones, conjure and theft effects never inflate your collection.
3. **Manual 4-diamond selector** — in log-derived mode click the diamonds to set owned copies (0–4).
4. **Live Library Sync** — when enabled on Linux, exact owned counts come from the client; diamonds become display-only with a “Synchronized from live client” tooltip.

#### Card Inspector & Printings

<p align="center">
  <img src="screenshots/card_inspector.png" alt="Card Inspector — Full View (v2.4.0 production capture)" width="100%" />
</p>

Click any card anywhere in Rhystic Tracker to open the rebuilt **Card Inspector**. It loads immediately with lightweight card data, then enriches ownership, printings and statistics in tiers.

- **Layouts & title bar:** switch between **Single column (Card only)**, **Double column (Card + details)** and **Triple column (Full)** using the title-bar selector. Below 1448px the triple layout transforms into focused **Card / Draft / Your record** tabs. The title bar contains mana minipips, card title, previous/next navigation arrows and a 5px color-identity strip.
- **Previous / next navigation:** when opened from a list, use the title-bar arrows or the **← / →** keys to step through Collection cards/table, Deck lists, Pack Top Pulls, Draft packs/builds/replays, Match History key cards, Match Inspector cards, Live HUD cards, Leaderboards and Collection Completion without closing the inspector.
- **Card column:** artwork, **Card Style / Set** printing selector with **Set as Default** and **Reset Art**, owned-copy diamonds with wildcard guidance tooltip, and up to four **Card Achievements** with **View All →** to open the Trophy Case.
- **Details column:** type/rarity/set metadata chips; clickable **mechanic chips** with bundled offline rules reminders; fixed-height **Oracle box** with **Show more / Show less** and theme-tinted italic keyword highlighting; floating P/T, loyalty or defense badge; **Legal In** format chips (seven visible, **Show All** for more); and **Decks** rows with color-identity pips plus `Games Played · Cast xN`, sorted by most games played then most casts. Click a deck row to open the Deck Inspector; closing that deck returns you to the Card Inspector (a second Escape closes it).
- **Draft Analytics:** 17Lands format buttons in the header are deduplicated, ordered newest dataset then format popularity (Premier → Pick Two → Traditional → Quick → other), and capped at two buttons plus a scrollable **More** menu. Shows an enlarged Draft Grade badge with color-coded F-to-A scale and marker, pick advice (**A → MAX PRIORITY**, **B → PICK EARLY**, **C → MID-PACK**, **D → LATE PICK**, **F → DON'T TOUCH**, otherwise **NO GRADE**), GIH WR, OH WR, IWD “Better When Drawn”, Set Average GIH WR comparison, same-color/same-rarity rank, up to four **Best Color Pairs**, and a **Last Seen vs Taken** track (using the 1–7 Pick Two scale when applicable). When folded, it shows a 4-tile mini-card: Draft Grade, Pick Advice, Rank and Game-in-Hand WR. 17Lands Public Data attribution (CC BY 4.0) is available in the `(17Lands)` tooltip.
- **Combat & Play Stats:** compact header with Games Cast, Win Rate and Damage Dealt; when folded, a 3-tile mini-card shows Games Cast, Win Rate and Damage Dealt. Expanded sections include the KPI row (Games Cast, WR When Cast, WR Not Cast, Damage), weighted **Deck Win Rate of Decks This Card Appears In**, **Card Impact** (cast WR minus weighted deck WR, with hover explanation), **Deck WR When Cast**, **Last 10 Played** equal-height slots, **Mulligan Profile**, **Turn Played On** heat gradient, **Damage Target Split** (players/permanents/combat/spell), and **On the Play / On the Draw / Opponent Win Rate** (inverted from your faced-against record). A yellow dot marks samples under five games.
- **Telemetry accuracy:** cast stats, damage and win rates deduplicate repeated cast events by distinct finished match. **WR Not Cast** only counts matches with hero turn-event coverage and is labeled *Tracked matches only* — legacy matches without play-by-play are excluded instead of being misclassified as non-cast.
- **Accordion defaults (Settings → General → Card Inspector):** choose **Expanded / Collapsed / Smart** independently for Draft Analytics and Combat & Play Stats. Fresh installs default both to **Smart**: Draft Analytics opens only when the card has 17Lands ratings from one of the three newest released standard expansion sets (currently TRK, FRA, HOB; excludes commander, Special Guest/masterpiece, tokens, promos and future sets), and Combat & Play Stats opens only when **Games Cast ≥ 1**. Manual toggles apply per card and never overwrite saved defaults.
- **Alternate set printings & Universes Beyond titles:** selecting a printing updates artwork and title (e.g. *Phyrexian Tower* ↔ *Starfleet HQ, Under Assault*). Save a preferred art with **Set as Default**; decks using a renamed printing display that title.
- **Collection Completion (Completion tab):** set gallery with large set-symbol progress rings, **1+ Copy** vs **Full Playset (4×)** modes, gold/emerald/sky completion states, wildcard crafting costs, set-type/status filters and sorts. Click a set for the detail modal with missing-only toggle, rarity/color/type filters, collector numbers and click-through to the Card Inspector.

---

### 7.5 Deck Library & Deck Inspector

The **Deck Library** tracks win rates and performance for every deck, with a deck-box **Card View** and a sortable **Table View**.

<p align="center">
  <img src="screenshots/deck_library_cards.png" alt="Deck Library — Card View" width="100%" />
</p>

<p align="center">
  <img src="screenshots/deck_library_table.png" alt="Deck Library — Table View" width="100%" />
</p>

- **Card View:** visual deck boxes with cover art/title cards; click a deck to open its Deck Inspector. Use the card-size control to switch between large and small boxes.
- **Table View:** deck name, key cards, color identity, format, games, W-L record, win rate, last played and mana curve sparkline.
- **True Decklist Capture:** decklists are captured automatically from MTGA when a match starts or a deck is viewed; manual import/export is also available. Brawl/Commander decks include a dedicated Commander section.
- **MTGA UUID sync & auto-rename:** editing or renaming a deck in MTGA updates the stored decklist and migrates historical matches to the new name without duplicate deck entries.
- **Starter/preset filtering:** preset and starter decks are filtered out of analytics to keep win rates meaningful.
- **Deck Inspector:** 3-column decklist expansion on wide screens, mana distribution pie chart, mana-value histogram, card-type bars, live match history for the deck, card search, list-mode switcher (True Decklist vs All Logged Cards), and import/export.
- **Deck flair & cover art:** customize cover art/backgrounds and deck box flair in settings and deck views.

---

### 7.6 Packs & Rewards

**Packs & Rewards** tracks booster openings and in-game rewards (cards, wildcards and cosmetics) from MTGA logs and, on Linux, live inventory updates from Live Library Sync.

<p align="center">
  <img src="screenshots/annotated/packs_openings_annotated.png" alt="Packs & Rewards annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Unopened Packs** — current unopened booster inventory by set (available in the MTGA client), or a note when none are unopened.
2. **Wildcard Wheels / Vault / Golden Pack** — progress pips for Uncommon and Rare/Mythic wildcard wheels, Vault progress toward the next vault, and Golden Pack progress.
3. **Tabs & range filter** — switch between **Pack Openings** and **Pack & Card Reward History**, and choose `7D`, `30D`, `90D`, `1Y` or `All`.
4. **Telemetry cards** — Packs & Cards (new/duplicate/wildcard ratios), Rare & Mythic luck rates, wildcards earned by rarity, and Vault/Gems/coverage.
5. **Packs & Rewards Over Time** — stacked bars by set; in-game reward items fill **1/8 pack each** in reserved purple, with set colors matched to the Mastery Pass theme engine. Toggle Day/Week/Month/Year grouping.
6. **By Set Breakdown & Top Pulls** — per-set pack counts and 17Lands GIH WR-weighted highlights; click any Top Pull to inspect the card.
7. **Card Rarity Breakdown** — commons/uncommons/rares/mythics/wildcards chart; toggle By Rarity / Over Time and click the purple Wildcards segment to drill down. Below it sits **Pulls by Color Identity** with a clickable gold-foil Multicolor drill-down and Card Type toggle.

#### Pack & Card Reward History
<p align="center">
  <img src="screenshots/packs_reward_history.png" alt="Pack & Card Reward History" width="100%" />
</p>

- Combined **Daily Wins and In-Game Rewards** per local calendar day under full-date separators with dotted rules.
- **Horizontal reward tiles** with inline source labels (`Daily Win` / `In-Game Reward`), rarities, gems/gold/vault deltas and **cosmetic rewards** (card styles, pets, sleeves, avatars, stickers/emotes, titles).
- Filters: **All**, **Packs Only**, **Rewards**, **Rares / Mythics**, **Wildcards**, **Duplicates**, plus set filters.
- **Card strip ordering (v2.4.0):** cards sort left-to-right **Mythic → Rare → Uncommon → Common/Land**, with subtle orange/gold/sky-blue rarity borders on rare-and-above tiles.
- **5 entries per page** with a pinned centered pagination footer.
- Click a pack opening for the detail modal; click a reward card to open Card Inspector; click a cosmetic reward to jump straight into the focused Cosmetics tab/previewer. Card tiles show modern-frame placeholders while art loads.
- Reward capture uses collision-proof keys and fresh-inventory filtering so repeated inventory updates do not drop card, wildcard or cosmetic rewards.
- **Memory booster capture fix (v2.4.0):** only fresh `inventory_updates` rows contribute to a new pack opening, so the retained update feed no longer causes identical second openings to count +2 packs / 16 cards or grant phantom wheel rewards. An idempotent startup repair fixes previously over-counted memory openings.

---

### 7.7 Cosmetics

The **Cosmetics** workspace mirrors the MTGA client with an equipped **Overview** and separate category tabs.

<p align="center">
  <img src="screenshots/annotated/cosmetics_overview_annotated.png" alt="Cosmetics overview annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Categories** — switch between Overview, Sleeves, Avatars, Pets, Titles, Stickers, Emotes and Card Styles.
2. **Companions & Card Sleeves** — equipped pet and 5:7 card sleeve; click either section to open that tab.
3. **Avatar & Title** — equipped avatar name floats above the hero artwork; the ornate title plaque and its label sit below, slightly lowered for balance.
4. **Stickers & Emotes** — up to 15 equipped stickers and 15 speech-bubble emote phrases.

<p align="center">
  <img src="screenshots/cosmetics_overview.png" alt="Cosmetics — Overview" width="100%" />
</p>

<p align="center">
  <img src="screenshots/cosmetics_avatars.png" alt="Cosmetics — Avatars" width="100%" />
</p>

<p align="center">
  <img src="screenshots/cosmetics_titles.png" alt="Cosmetics — Titles" width="100%" />
</p>

- **Avatars / Titles / Sleeves / Pets / Stickers / Emotes / Card Styles tabs:** filter by ownership (`Owned`, `Not Owned`, `All`), style type (`Parallax`, `Alternate Art` for styles), search the catalog, and view owned counts, release dates, equipped badges and recent unlocks.
- **Synchronize Cosmetics:** in **Settings → Storage & Database → Arena Cosmetics Asset Cache** (or the setup wizard), extract local Avatars, Card Sleeves, Companions, Stickers/Emotes and card-style art from your MTGA client asset bundles.
- **Cosmetics Previewer:** click any sleeve, avatar, pet, sticker or card style to open a blurred-backdrop large previewer (`Esc` or click outside to close). Unowned items are dimmed so owned items stand out.
- **Card Styles:** Parallax styles animate subtly on hover; alternate-art styles show distinct artwork with Scryfall fallback.
- Hovering the Overview sections does **not** change their background, keeping the showcase calm and consistent.

---

### 7.8 Achievements (Rhystic & Arena)

The **Achievements** workspace contains your **Rhystic** card-feat trophy case and native **Arena** achievement tracker.

<p align="center">
  <img src="screenshots/annotated/achievements_cards_annotated.png" alt="Achievements card view annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Rhystic / Arena source tabs** — switch between Rhystic card achievements and the Arena achievement tracker.
2. **Search** — search achievement titles or decorated card names.
3. **View toggle** — switch between **Card View** and **Table View**.
4. **Show unearned** — eye toggle to show or hide unearned achievements.
5. **Achievement card sectors** — each trophy card shows its title, highest tier badge, custom emblem, award counts and MVP card preview. Click a card for its detail modal (every earning card, criteria, lore quote, and jump to the match).
6. **Pagination** — page through your trophy case; window resizing dynamically recalculates the grid without errors.

<p align="center">
  <img src="screenshots/achievements_cards.png" alt="Achievements — Card View" width="100%" />
</p>

<p align="center">
  <img src="screenshots/achievements_table.png" alt="Achievements — Table View" width="100%" />
</p>

- **26 custom achievement badges** across combat, defense, spells, counters, ramp, tokens, card advantage and tempo/disruption disciplines.
- **6-tier progression:** Iron → Bronze → Silver → Gold → Platinum → Legendary. Every card earns tiers progressively and records the match/timestamp; trophies show highest tier, total lifetime awards and all-time MVP card.
- **Table View:** sortable columns for Highest Tier, per-tier counts, First Earned and decorated card count, plus a configurable column chooser.
- **Card View vs Table View** share the same outer surface baseline; in Card View each individual achievement sector carries its own panel background (no redundant outer wrapper).

#### Arena Achievements Tab
<p align="center">
  <img src="screenshots/achievements_arena.png" alt="Achievements — Arena Tab" width="100%" />
</p>

- Reads localized Arena achievement graphs (Core Achievements — Welcome/Milestones/Formats/Advanced, Color Masteries, Wizards Play Network, Star Trek and Reality Fracture achievements).
- Summary strip (Tracked, Completed, In Progress, Close To Complete, Recently Progressed, Claimable), status filters, category chips and collapsible category/subgroup accordions (collapsed state persists across restarts).
- Completion progress fills category and subgroup headers left-to-right with category/mana/set colors, and completed achievement cards are highlighted in emerald.

---

### 7.9 Leaderboards

**Leaderboards** celebrates your all-time greatest cards across 9 categories in three domains, with instant snapshot loading and live change animations.

<p align="center">
  <img src="screenshots/annotated/leaderboards_annotated.png" alt="Leaderboards annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Search** — search for any card; matches outside the top 3 appear in a benchmark section with their global rank and distance to #3.
2. **Snapshot status & Refresh** — shows the cached snapshot time (or `Checking for changes…` / `Updated ▲N ▼M`), and lets you force a fresh recalculation.
3. **Category podium cards** — each category displays its top cards with ranks, art crops, values and units; click any card to open Card Inspector.
4. **Expand to Top 25** — maximizes a category into a full pop-out modal with search across every ranked card.

<p align="center">
  <img src="screenshots/leaderboards.png" alt="Leaderboards" width="100%" />
</p>

#### Leaderboard Categories
- **Combat Damage:** Highest Single-Hit Strike, Match Combat Record, Lifetime Combat Dominance.
- **Non-Combat (Spells & Abilities) Damage:** Highest Single Cast / Hit, Match Spell Record, Lifetime Spell Dominance.
- **Honors, Engine & Utility Dominance:** Most Decorated Cards, Card Draw Engines, Battlefield Stalwarts.

#### Snapshot Cache & Live Change Animations (v2.3.0)
Leaderboards no longer recalculate from scratch every time you open the page:
1. **Instant snapshot:** the last Leaderboards snapshot stored in SQLite is painted immediately.
2. **Background review:** a lightweight data-revision check (maintained by triggers on matches, impactful cards, turn events and card metadata) detects whether anything changed. If nothing changed, the heavy leaderboard query is skipped entirely.
3. **If records changed:** the new results are computed in the background and compared against the last snapshot. Cards that moved **up** show green **▲ N** badges; cards that moved **down** show red **▼ N**; new entrants show green **▲ NEW**; value changes show green/red +/- pills. Rows slide into their new positions, and the green/red **row highlight stays until you leave the Leaderboards page and return**.
4. **Next visit:** the updated snapshot is already saved, so the page loads instantly with no arrows or highlights. Clicking **Refresh** forces a recalculation; if records changed it animates the same way.
5. **Expanded Top 25 modal** updates and animates live too. Dashboard Featured Leaderboard widgets use a shared `live` cache slot without consuming the Leaderboards page's pending change animation.

<p align="center">
  <img src="screenshots/leaderboards_single_hit_modal.png" alt="Leaderboards — Highest Single-Hit Strike Top 25 modal" width="100%" />
</p>

#### Ranking Details
- Top 3 podium styling uses gold/silver/bronze accents; values are formatted in monospace tabular numerals.
- Search benchmarks the Top 3 and shows matching cards beyond the podium with their gap to #3.
- Expanded modal displays up to 25 ranked cards with in-category search; click a card to inspect it.

---

### 7.10 Draft — Live Draft Helper (Public Beta)

The **Draft** workspace is a local-first Limited companion for **Quick Draft**, **Premier Draft**, **Traditional Draft** and **Pick Two**, powered by 17Lands CC BY 4.0 public data.

> **Note:** The screenshot below shows the production Draft workspace in its current **no-drafts-recorded** state, with an **IN TESTING** clarity watermark. Once you complete drafts in MTGA, this page fills with live pack picks, picked pool, mana curve, past drafts and replay tools.

<p align="center">
  <img src="screenshots/draft.png" alt="Draft workspace (no drafts yet; IN TESTING watermark)" width="100%" />
</p>

- **Automatic 17Lands Ratings (CC BY 4.0):** opening Draft or starting an Arena draft automatically syncs compact preprocessed datasets (24h TTL) from the repository `datasets` branch; recent sets are pre-synced and a weekly GitHub Action adds new sets. Once cached, ratings work fully offline.
- **17Lands Dataset Browser (v2.4.0):** click **Browse Datasets** to view every published set/format with dataset date, games, card count, and cached/update/missing status. Download one dataset, update outdated ones, or click **Download Missing** to fetch all missing/outdated sets at once. If your active draft set has no published dataset yet, the App shows guidance and still lets you download other sets for historical review and Card Inspector ratings.
- **Metric columns & spotlights:** each pack card shows type/set-rarity icons, circular Beleren letter grade, GIH WR, ALSA, IWD and owned diamonds. Art-crop spotlights highlight **Best Overall** (yellow), **Best For Your Deck** (blue), **Worth Switching For** (orange, early packs) and **Rare-Draft Greed** (purple); overlapping calls show striped borders.
- **Curve, colour pairs & archetypes:** Rate Pack For defaults to All Decks and surfaces emerging colour-pair chips once your pool takes shape; choose/pin a pair manually when pivoting. Embossed mana curve bars show winning-deck target lines; 16+ archetypes (Aggro, Midrange, Control, Tempo, Ramp, Combo, Tribal, Landfall, Artifacts, Enchantments, Auras, Equipment, Aristocrats, Reanimator, Spellslinger, Blink, Tokens, Lifegain) are recognized.
- **Graceful fallbacks:** missing Quick Draft datasets fall back to Premier ratings; cards under 500 GIH games use All Decks GIH WR then ATA with a Low Sample indicator.
- **Live Draft Overlay:** click **Open Live Overlay** or leave **Auto-Open Live Draft Overlay** enabled in Settings to open an always-on-top, movable compact overlay for the current pack.
- **40-Card Deck Builder:** on completion, generates up to 3 ranked 2-colour/splash builds with Guild/Shard/Wedge names, estimated win rates, pip-balanced lands, Maindeck/Sideboard editing, Mana Value/Card Type/Colour/Rating groupings and **Copy for MTGA**.
- **Pick-by-Pick Replay:** every pack is archived from P1P1 to P3P15; replay past drafts against the 17Lands #1 pick, linked automatically to Draft match W-L records and gold trophy (`★`) badges.
- **Platform notes:** works on Linux, macOS and Windows via `Player.log`. In Premier Draft, Arena occasionally omits the `Draft.Notify` line for P1P1; P1P2 onward tracks live normally. Use **Beta Feedback** in the header to report issues or share feedback.

---

### 7.11 Live Match HUD & Deck Tracker Overlay

The **Live Match HUD** shows real-time combat state while an Arena match is running. The screenshot below shows its **idle screen** (no active match), marked with an **IDLE SCREEN — NO ACTIVE MATCH** watermark.

<p align="center">
  <img src="screenshots/live_hud_idle.png" alt="Live Match HUD — Idle screen" width="100%" />
</p>

During an active match you get:
- **Player & Opponent stations:** life totals, commander/color identity, card art and live health/poison/etc. indicators.
- **Live action feed & timeline:** chronological draws, plays, tokens, deaths, exiles, combat/spell damage attributions, life changes and round groups; a matching search filters the timeline.
- **End-of-match result banner** with victory/defeat styling, quick stats, earned achievements and result actions.
- **Docked Live Deck Tracker rail** with a pop-out button for the always-on-top deck tracker window.

#### Live Deck Tracker Overlay
- Open manually from the Live Match HUD pop-out icon, or enable **Auto-Open Live Deck Tracker Overlay** in Settings → General & Behavior.
- **Draw odds banner:** live hypergeometric odds for Lands, Creatures and Spells, with remaining/initial counts.
- **Command Zone (Brawl):** your Commander is pinned to the top in Brawl/Commander formats.
- **Foldable zones:** Hand, Battlefield, Deck (per-card remaining/initial counts, next-draw probabilities, mana costs, rarity), Graveyard/Exile; fold states persist.
- **Sorting/search/previews:** sort by Draw Probability, Mana Value or Name; search the remaining library; click any card for a Scryfall preview and 1/2/3-turn draw odds.
- **Position memory:** remembers window position/size; transitions to a victory/defeat recap then a standby screen with a close button.

---

### 7.12 Settings & Control Panel

**Settings** is organized into five category tabs with search, centered content and larger readable typography. The **General & Behavior** tab is shown below.

<p align="center">
  <img src="screenshots/annotated/settings_general_annotated.png" alt="Settings General & Behavior annotated" width="100%" />
</p>

**Overlay callouts:**
1. **Search settings** — filter every setting live across all tabs by keyword.
2. **Category tabs** — jump between General & Behavior, Appearance & Themes, MTGA Connection, Storage & Database, and About & Updates.
3. **Sections & rows** — grouped settings with clear descriptions and section labels (e.g. Application Behavior, Automated Data Export, Startup & Navigation).
4. **Switch controls** — square on/off toggles for each behavior.

<p align="center">
  <img src="screenshots/settings_general.png" alt="Settings — General & Behavior" width="100%" />
</p>

#### General & Behavior
- Minimize to System Tray on Close, Auto-Switch to Live Match HUD on Game Start, Pin Window Always on Top (in-game overlay), Auto-Open Live Deck Tracker Overlay, Remember Deck Tracker Position & Size, Auto-Open Live Draft Overlay.
- Exclude Sparky & Tutorial Matches, Sound Effects & Audio Cues, Confirm Before Deleting Decks, Enable Match Deletion in History.
- Automated Data Export of completed matches (JSON archive format).
- Default Startup Tab, Remember Dashboard Page, and **Re-run Setup Wizard…**.
- **Card Inspector defaults (v2.4.0):** Card inspector default view (Single / Double / Triple column), Draft Analytics default (Expanded / Collapsed / Smart), and Combat & Play Stats default (Expanded / Collapsed / Smart). Fresh installs default both accordions to Smart; existing Expanded/Collapsed preferences carry over.

#### Appearance & Themes
- **5-Color Mana Theme Presets** (White, Blue, Black, Red, Green).
- **Background mode selector:** Random, Preset, **Classic Frame**, **Modern Frame**, and No Image; Preset page assignments; **Frame Darkness** selector (`Full Bright`, `25%`, `50%`, `75%`) for frame modes.
- Glass Opacity, mana pip style, default collection sort order, compact card previews, and deck box flair.

#### MTGA Connection
- **MTGA Log Path** discovery, manual path entry, file browser and validation, plus engine/tailer status.
- **Live Library Sync (Read-Only Memory Reader)** controls — enable/disable, Sync Now, Sync as Admin fallback, helper setup instructions, status/last sync diagnostics, and Collection Snapshot History & Rollback. See [7.13](#713-live-library-sync--snapshot-rollback).

#### Storage & Database
- Local card image cache stats, **Clear Image Cache**, **Pre-download Collection Art**, cache quota.
- SQLite database stats (matches, file size, disk path) and **Backup Database to File…**.
- MTGA card universe sync, Scryfall set metadata updater, **Synchronize Cosmetics** asset cache controls (Avatars, card sleeves, companions, stickers/emotes, card style art).
- Automated weekly database backups toggle.

#### About & Updates
- Software Updates center: current version, Check for Updates, automatic launch-check toggle, download/install status, release notes and website links. Updates are disabled in Test Environment.
- Version/engine details, Wizards of the Coast Fan Content Policy disclaimer, Scryfall attribution and 17Lands CC BY 4.0 data attribution.

---

### 7.13 Live Library Sync & Snapshot Rollback

**Live Library Sync** is an opt-in, read-only Linux feature that reads your own visible MTGA profile data from the running client, replacing log-derived estimates with exact values.

- **What it reads:** exact collection ownership, Gold/Gems/Wildcards, wildcard track, Vault %, Draft/Jump-In tokens, Golden Pack progress, Mastery Orbs, unopened boosters, ranked ladder (Constructed/Limited season, tier, level, step, W/L, leaderboard place), active daily quests, and daily/weekly win progress.
- **How to enable:** use the first-run welcome wizard, or **Settings → MTGA Connection → Live Library Sync**; or click the sidebar Live Sync status box above the theme pips. While enabled, it syncs automatically about every 30 seconds when Arena is running and logged in; use **Sync Now** for an immediate sync.
- **Transport:** direct `/proc/<pid>/mem` reads work on Steam/Proton, umu and Lutris pressure-vessel setups. If your kernel denies access, a small bundled `rhystic-memread` helper (or one-time **Sync as Admin** polkit prompt) can be used.
- **Safety:** off by default; read-only; own visible profile only; no injection, hooks, memory writes, game-file edits or network calls; empty/partial/malformed reads are rejected; card IDs are validated before applying.
- **Snapshots & rollback:** every sync stores the pre-sync state, the applied snapshot, and checksums; **Collection Snapshot History & Rollback** lets you restore a prior snapshot with one click (a pre-restore snapshot is saved so the restore can be undone). Matches, decks and draw history are never modified.
- **Platform support:** Linux only today; Windows and macOS continue using log-derived data (support is on the roadmap).

---

### 7.14 Theming Engine

Five curated Magic color-identity themes tint the entire interface:
- ⚪ **White (Plains):** solar gold and marble accents.
- 🔵 **Blue (Island):** cerulean and deep indigo tones.
- ⚫ **Black (Swamp):** onyx and obsidian styling.
- 🔴 **Red (Mountain):** ember and crimson styling.
- 🟢 **Green (Forest):** emerald and forest leaf styling.

Switch themes using the mana pips at the bottom of the sidebar or in Settings → Appearance & Themes. The sidebar, panels, modals, tabs, tooltips and frame fallback/toning all follow the active theme automatically.

---

## 8. Data Storage & Privacy

Everything Rhystic Tracker records stays **local**:
- **SQLite database:** `~/.config/rhystic-tracker/rhystic.db` — matches, turn events, decks, achievements, packs/rewards, collection, economy, rank, quests, settings snapshots, and **leaderboard snapshot cache**.
- **Dev/test database:** `~/.config/rhystic-tracker/rhystic_dev.db` (used only by test builds/`launch-test.sh`).
- **Settings & UI preferences:** stored locally in WebKit `localStorage` inside the app.
- **Image cache:** cached offline under `~/.config/rhystic-tracker/cardimg/` and avatar/style caches under the config directory.
- **Zero telemetry:** no match data, decks, logs or profile data are uploaded to any server.
- **Live Library Sync:** local-only, read-only, opt-in on Linux; snapshot history stays in your local database.
- **Leaderboard snapshot cache:** stores computed payloads and a data revision in the local SQLite database; cache corruption/schema changes are ignored and transparently rebuilt. No external requests are involved.

---

## 9. Frequently Asked Questions (FAQ)

**Q: The Live Match HUD is not showing anything during my game.**
1. Enable **Detailed Logs (Plugin Support)** in MTGA options and restart Arena.
2. In Settings → MTGA Connection confirm the log path shows a green checkmark and tailer status is active.
3. For unusual Wine prefixes/flatpaks launch with `RHYSTIC_MTGA_LOG=/path/to/Player.log rhystic-tracker`.

**Q: How do I back up or move my match history to another machine?**
Use **Settings → Storage & Database → Backup Database to File…**, then place the backup at `~/.config/rhystic-tracker/rhystic.db` on the target machine (quit the app first).

**Q: Can I run Rhystic Tracker on Steam Deck?**
Yes. Run it in Desktop Mode or add it as a non-Steam game; the launcher sets `GDK_BACKEND=x11`, which works through XWayland.

**Q: Why did Leaderboards not animate when I opened it?**
Animations only appear when the background review finds a difference from the snapshot you last saw on the Leaderboards page. If nothing changed, the cached snapshot simply loads with no movement. Once you have seen an update (or left the page), returning shows the clean updated snapshot with no arrows/highlights. Use the toolbar **Refresh** button to force a recalculation; if records changed it will animate.

**Q: Why do Leaderboards open quickly now instead of “Calculating Hall of Fame records…”?**
Leaderboards paint the last saved snapshot instantly and review a cheap data-revision counter in the background; the heavy 8-query recalculation only runs when match/card data has actually changed since the cached snapshot. The calculating message only appears on the very first visit before any snapshot exists.

**Q: Why are some cards showing “Unknown Card” or missing images?**
Open **Settings → Storage & Database** and click **Re-sync Cards** to index the MTGA raw card database. Card art requires an internet connection for Scryfall caching (or enable **Pre-download Collection Art**).

**Q: How does Live Library Sync work, and is it safe?**
It is opt-in, read-only, Linux-only, and reads only your own visible Arena profile fields from `/proc/<pid>/mem`. Nothing is injected, hooked, written, or sent over the network; hidden/opponent state is never read. Every read is validated before applying; collection rollback snapshots let you undo. See [7.13](#713-live-library-sync--snapshot-rollback).

**Q: Where do I restore my collection if a sync looks wrong?**
**Settings → MTGA Connection → Collection Snapshot History & Rollback** → restore the **Before memory sync** snapshot. A pre-restore snapshot is saved automatically; matches, decks and draw history are untouched.

**Q: How do Draft ratings stay up to date and work offline?**
17Lands CC BY 4.0 datasets are preprocessed and hosted on the repository's `datasets` branch; Draft syncs them automatically (weekly automation adds new sets), caches them in your local SQLite DB, and works offline once cached. Use **Browse Datasets** in Draft to download missing or historical sets on demand. A new set works for pack/pool/owned tracking immediately even before 17Lands publishes data.

**Q: Why are Draft Analytics or Combat & Play Stats folded when I open a card?**
With the default **Smart** setting, Draft Analytics opens only for cards with 17Lands ratings from one of the three newest released standard expansion sets, and Combat & Play Stats opens only when the card has at least one recorded Game Cast. Change either to Expanded or Collapsed under **Settings → General → Card Inspector**. Manual expands/collapses only affect the card you're viewing.

**Q: Why didn’t Premier Draft Pack 1 Pick 1 appear live?**
MTG Arena occasionally omits `Draft.Notify` for P1P1 in human Premier Drafts. P1P2 through the rest of the draft track normally on Linux, macOS and Windows. Use **Beta Feedback** or GitHub Issues to report other quirks.

**Q: Settings text was small before — what changed?**
v2.3.0 centered the Settings content column and increased typography by at least 2px across every tab, dropdown, description and dialog; v2.4.0 adds the Card Inspector default controls in the General & Behavior tab. Pages scroll normally.

**Q: The app shows a blank/black window on Wayland.**
Rhystic Tracker requires X11/XWayland. If launching the binary directly, set `GDK_BACKEND=x11`:
```bash
GDK_BACKEND=x11 rhystic-tracker
```

---

## 10. Credits & Fan Content Policy

- **Fan Content Disclaimer:** Rhystic Tracker is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Portions of the materials used are property of Wizards of the Coast. © Wizards of the Coast LLC. Card artwork and symbols are fetched via Scryfall's API.
- **17Lands:** Draft card ratings and winning-deck targets are aggregated from [17Lands Public Data Sets](https://www.17lands.com/public_datasets) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (not affiliated with or endorsed by 17Lands).
- **Contributors:** Alexandra Østermark ([@cramt](https://github.com/cramt)) originated the Linux memory-reader approach and contributed the first `rhystic-memread` prototype, Mono runtime traversal and collection-sync foundations in PR #22 — the foundation of Live Library Sync. Thank you also to everyone who reports bugs, tests builds, opens PRs and shares feedback.
- **License:** MIT — see the repository `LICENSE` file.
