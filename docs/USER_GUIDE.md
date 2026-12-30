# Rhystic Tracker — Official User Manual & Setup Guide

Welcome to the comprehensive user manual and setup guide for **Rhystic Tracker v2.2.1**. This document explains how Rhystic Tracker operates under the hood, how to configure your Linux, macOS, or Windows environment, how to use every feature and analytical tool (including the **v2.2.1 Packs & Rewards / Reward History polish**, **v2.2.0 Cosmetics Showcase & Packs Overhaul**, **v2.1.0 Collection Completion & Arena Achievements**, and **v2.0.0 Live Draft Helper**), and how to troubleshoot common questions.

---

## Table of Contents

1. [How Rhystic Tracker Works](#1-how-rhystic-tracker-works)
2. [MTG Arena Game Configuration](#2-mtg-arena-game-configuration)
3. [Platform Setup & Dynamic Log Discovery](#3-platform-setup--dynamic-log-discovery)
   - [Linux: Steam Proton (Native & Mounted Libraries)](#linux-steam-proton-native--mounted-libraries)
   - [Linux: Lutris, Bottles, and Heroic Games Launcher](#linux-lutris-bottles-and-heroic-games-launcher)
   - [macOS: Native Discovery & Wine Wrappers](#macos-native-discovery--wine-wrappers)
   - [Manual Path & Environment Overrides](#manual-path--environment-overrides)
4. [First-Time Setup Wizard & Card DB Sync](#4-first-time-setup-wizard--card-db-sync)
   - [The 3-Step Onboarding Wizard](#the-3-step-onboarding-wizard)
   - [High-Speed Startup Card Database Sync](#high-speed-startup-card-database-sync)
   - [Re-Running Setup Wizard & Manual Re-Syncing](#re-running-setup-wizard--manual-re-syncing)
5. [Desktop Integration & Dual Environments](#5-desktop-integration--dual-environments)
   - [Automated Web & Local Installer (`install.sh`)](#automated-web--local-installer-installsh)
   - [Wayland, XWayland, and Steam Deck Guidelines](#wayland-xwayland-and-steam-deck-guidelines)
   - [Dual-Environment Architecture (Test vs. Production)](#dual-environment-architecture-test-vs-production)
6. [Feature Guide](#6-feature-guide)
   - [Packs, Cosmetics, Collection Completion & Arena Achievements (v2.1.0)](#packs-cosmetics-collection-completion--arena-achievements-v210)
   - [Live Draft Helper, Overlay, 40-Card Deck Builder & Pick Replay (v2.0.0)](#live-draft-helper-overlay-40-card-deck-builder--pick-replay-v200)
   - [Global Card Achievements & Trophy Case](#global-card-achievements--trophy-case)
   - [All-Time Leaderboards & Hall of Fame](#all-time-leaderboards--hall-of-fame)
   - [Dashboard & Time-Series Win Rate Analytics](#dashboard--time-series-win-rate-analytics)
   - [Comprehensive MTGA Formats Coverage](#comprehensive-mtga-formats-coverage)
   - [Mulligan Tracking & Opening Phase Replay](#mulligan-tracking--opening-phase-replay)
   - [Live Match HUD & Real-Time Combat Feed](#live-match-hud--real-time-combat-feed)
   - [Live Deck Tracker Pop-Up Window & Odds Telemetry](#live-deck-tracker-pop-up-window--odds-telemetry)
   - [Match History & Full Match Inspector](#match-history--full-match-inspector)
   - [Deck Library, 3-Column Inspector & True Decklists](#deck-library-3-column-inspector--true-decklists)
   - [Card Library, Full-Card View & Real-Time Ownership Sync](#card-library-full-card-view--real-time-ownership-sync)
   - [Live Library Sync: Exact Client Data & Snapshot Rollback](#live-library-sync-exact-client-data--snapshot-rollback)
   - [Settings & Configuration Control Panel](#settings--configuration-control-panel)
   - [Theming Engine](#theming-engine)
7. [Data Storage & Privacy](#7-data-storage--privacy)
8. [Frequently Asked Questions (FAQ)](#8-frequently-asked-questions-faq)

---

## 1. How Rhystic Tracker Works

Rhystic Tracker is an **out-of-process, non-intrusive, read-only** analytics companion. It does not inject into, hook, or write to MTG Arena, alter game binaries, or intercept network packets. An optional opt-in **Live Library Sync** feature on Linux may read the player's own visible profile data (collection, inventory, rank, quests, daily/weekly win progress) from the running client's process memory read-only; it is off by default, never reads opponents or hidden game state, and falls back to log-derived data when disabled or denied.

```
┌─────────────────┐
│ MTGA Player.log │
└────────┬────────┘
         │ (1) Asynchronous append monitoring (inotify / polling)
         ▼
┌─────────────────┐
│   FileTailer    │ Reads new bytes, buffers lines, tracks file rotations
└────────┬────────┘
         │ (2) mpsc::channel<TailerEvent::Line>
         ▼
┌─────────────────┐
│     Parser      │ Extracts GRE engine messages, life totals, zone transfers,
│                 │ damage events, and deck submissions (EventSetDeckV3)
└────────┬────────┘
         │ (3) ParsedEvent stream
         ▼
┌─────────────────┐
│ MatchAssembler  │ State machine attributing combat damage, hero/opponent seats,
│                 │ turn progression, and deck legitimacy
└────────┬────────┘
         │ (4) Match records & turn events
         ▼
┌─────────────────┐
│ SQLite Database │ Fast local queries in `~/.config/rhystic-tracker/rhystic.db`
└────────┬────────┘
         │ (5) Tauri v2 IPC commands & live state subscriptions
         ▼
┌─────────────────┐
│ React Frontend  │ Real-time HUD, interactive charts, virtualized card grids
└─────────────────┘
```

When MTG Arena runs with detailed logging enabled, it writes game rule engine (GRE) messages (zone transfers, game state changes, life swings, damage annotations) into `Player.log`. Rhystic Tracker's asynchronous Rust backend monitors this file, parses the events, attributes damages and card ownership, and commits the records into a local SQLite database (`~/.config/rhystic-tracker/rhystic.db`).

---

## 2. MTG Arena Game Configuration

For MTG Arena to output complete match records and combat details, detailed logs must be enabled in the game client:

1. Launch **Magic: The Gathering Arena**.
2. Click the **Gear Icon** in the top-right corner to open **Options**.
3. Under the **Account** tab (bottom left of the settings screen), locate **"Detailed Logs (Plugin Support)"**.
4. Check the box to enable it.
5. **Restart MTG Arena**.

> 💡 **Note:** If detailed logging is disabled, `Player.log` will only output basic startup information and will omit combat actions, card plays, and turn state transitions.

---

## 3. Linux Setup & Dynamic Log Discovery

Rhystic Tracker features an intelligent auto-discovery engine that dynamically locates both `Player.log` and the MTGA Raw Card Database without requiring hardcoded paths.

### Steam Proton (Native & Mounted Libraries)
If you run MTGA via Steam on Linux or Steam Deck:
- Rhystic Tracker automatically inspects:
  - `~/.local/share/Steam/steamapps/compatdata/2141910/pfx/drive_c/users/.../AppData/LocalLow/Wizards Of The Coast/MTGA/Player.log`
  - `~/.steam/steam/steamapps/compatdata/2141910/...`
  - Any external mounted Steam library folders across all mount roots (e.g. `/mnt/*/SteamLibrary/steamapps/compatdata/...`, `/teradrive/...`, `/media/...`, `/run/media/*/*`).

### Lutris, Bottles, and Heroic Games Launcher
If you run MTGA through standalone Wine, Lutris, or Bottles:
- Common Lutris paths (`~/Games/mtga`, `~/Games/magic-the-gathering-arena`) and Bottles prefixes are scanned automatically.
- The raw card database path is dynamically inferred by walking up from the discovered `Player.log` directory to locate `Program Files/Wizards of the Coast/MTGA/MTGA_Data/Downloads/Raw/`.

### macOS Setup & Discovery
If you run MTGA on macOS (Epic Games Store or standalone):
- Rhystic Tracker automatically detects `~/Library/Logs/Wizards Of The Coast/MTGA/Player.log` and the application support Raw database cache.

### Windows Setup & Discovery
If you run MTGA on Windows (Standalone, Epic Games Store, Steam):
- Rhystic Tracker automatically detects `%USERPROFILE%\AppData\LocalLow\Wizards Of The Coast\MTGA\Player.log` and standard installation directories (`C:\Program Files\Wizards of the Coast\MTGA\MTGA_Data\Downloads\Raw\`, Steam libraries, etc.).
> **⚠️ Note on Windows Builds**: Windows binaries are compiled via automated GitHub Actions CI and are community-verified. If you encounter any bugs, please report them to our GitHub repository.

### Manual Path & Environment Overrides
If your setup uses an unconventional path, you can set the `RHYSTIC_MTGA_LOG` environment variable:

```bash
RHYSTIC_MTGA_LOG="/path/to/your/prefix/drive_c/users/youruser/AppData/LocalLow/Wizards Of The Coast/MTGA/Player.log" rhystic-tracker
```

You can also point Rhystic Tracker to a custom raw card database cache if needed:
```bash
RHYSTIC_MTGA_RAW_DIR="/path/to/Raw/Card/Database" rhystic-tracker
```

### Environment Mode (`RHYSTIC_ENV`)
Standard builds of Rhystic Tracker read the `RHYSTIC_ENV` environment variable, defaulting to `production` (using `rhystic.db`) when unset. To launch in the isolated test environment with `rhystic_dev.db`:
```bash
RHYSTIC_ENV=development rhystic-tracker
```
Or run the dedicated launcher `./launch-test.sh`.

---

## 4. First-Time Setup Wizard & Card DB Sync

### The 3-Step Onboarding Wizard
On fresh installations (or when the internal card database is unpopulated), Rhystic Tracker launches a 3-step setup wizard:

1. **Step 1 — Log File Discovery**: Automatically scans all Proton, Wine, Lutris, and Bottles prefixes, displaying the detected `Player.log` path with real-time validation and a reminder to enable MTGA Detailed Logging.
2. **Step 2 — Card Database Sync**: Scans MTGA's Raw Card Database and synchronizes all 26,000+ cards into the local SQLite cache (~150ms) with an animated progress indicator.
3. **Step 3 — Ready for Combat**: Confirms operational readiness and transitions seamlessly into the Dashboard.

### High-Speed Startup Card Database Sync
Whenever Rhystic Tracker starts, a background task automatically checks if `cards_cache` is populated. If empty or updated, all ~26,000+ cards are indexed in roughly ~150ms without blocking UI interaction or delaying app launch.

### Re-Running Setup Wizard & Manual Re-Syncing
You can re-verify your system configuration anytime from the **Settings** view:
- **Card Database Status**: Displays the exact indexed card count (e.g. `26,572 cards ready`).
- **Re-sync Cards Button**: 1-click manual re-indexing to ingest new MTGA card sets immediately after client updates.
- **Re-run Setup Wizard…**: Opens the onboarding wizard with an interactive safety confirmation modal (your match history and collection remain untouched).

---

## 5. Desktop Integration & Dual Environments

### Automated Web & Local Installer (`install.sh`)

#### Option A: One-Line Web Installer (Recommended)
```bash
curl -sSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash
```
*(Or with `wget`: `wget -qO- https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash`)*

#### Option B: Manual Release Archive
1. Download `rhystic-tracker-*.tar.gz` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
2. Extract the archive and execute `./install.sh`:
   ```bash
   tar -xzf rhystic-tracker-*.tar.gz
   cd rhystic-tracker-*/
   ./install.sh
   ```

#### Option C: Arch Linux (AUR)
If you run **Arch Linux**, **Omarchy**, **CachyOS**, **Manjaro**, or **EndeavourOS**, you can install directly from the AUR:
```bash
# Binary package (pre-compiled release)
yay -S rhystic-tracker-bin
# or build from source
yay -S rhystic-tracker-git
```

#### What `install.sh` Does:
1. Copies the release binary to `~/.local/bin/rhystic-tracker`.
2. Installs high-resolution app icons into `~/.local/share/icons/hicolor/512x512/apps/rhystic-tracker.png`.
3. Generates the XDG desktop entry in `~/.local/share/applications/rhystic-tracker.desktop` with `GDK_BACKEND=x11` and `WEBKIT_DISABLE_COMPOSITING_MODE=1` flags.
4. Refreshes system desktop and icon databases so Rhystic Tracker appears immediately in your application launcher (**GNOME**, **Pop Launcher**, **COSMIC**, **KDE Plasma**, **Rofi**, **Wofi**).

### macOS Installation & Gatekeeper Setup

#### Installing the DMG:
1. Download `rhystic-tracker-macos-universal.dmg` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
2. Open the `.dmg` file and drag **Rhystic Tracker** to your **Applications** folder.

#### Opening the App (Bypassing Gatekeeper):
Because Rhystic Tracker is an independent open-source project without a paid Apple Developer certificate, Apple Gatekeeper blocks opening on first launch with a *"cannot verify the developer / source"* notice.

To open on first launch:
- **Option 1 (Right-Click Open - Recommended)**: In Finder, open your **Applications** folder, **Right-click** (or hold <kbd>Control</kbd> and click) **Rhystic Tracker**, and select **Open**. Click **Open** in the confirmation dialog. macOS will remember this and allow standard launches going forward.
- **Option 2 (System Settings)**: Open **System Settings** → **Privacy & Security**, scroll down to the **Security** section, and click **"Open Anyway"** next to Rhystic Tracker.
- **Option 3 (Terminal)**:
  ```bash
  xattr -d com.apple.quarantine /Applications/Rhystic\ Tracker.app
  ```

### Wayland, XWayland, and Steam Deck Guidelines

Rhystic Tracker uses WebKitGTK with hardware-accelerated rendering. The launcher configured by `install.sh` automatically includes `GDK_BACKEND=x11`, which runs smoothly on both native X11 sessions and Wayland sessions (via XWayland).

If launching directly from a terminal in a pure Wayland environment (e.g. Steam Deck Desktop Mode or terminal testing), launch with:
```bash
GDK_BACKEND=x11 rhystic-tracker
```

### Dual-Environment Architecture (Test vs. Production)

To safeguard your daily match history and collection, Rhystic Tracker uses strict environment isolation:

| Environment | Launcher | Binary Path | Database | App Icon | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **🚀 Production** | `./launch.sh` / Desktop App | `~/.local/bin/rhystic-tracker` | `~/.config/rhystic-tracker/rhystic.db` | Standard Quill Logo | Daily driver companion for active MTGA gameplay |
| **🧪 Test / Dev** | `./launch-test.sh` | `./src-tauri/target/release/rhystic-tracker` | `~/.config/rhystic-tracker/rhystic_dev.db` | Witch's Hat Badge | Development, bug verification, and layout testing |

> 🛡️ **Auto-Snapshotting & Isolation**: Whenever `./launch-test.sh` runs, it automatically takes a fresh snapshot of `rhystic.db` $\rightarrow$ `rhystic_dev.db`. All new features, bug fixes, and development builds remain strictly confined to the test environment until milestone sign-off. The production launcher (`./launch.sh`) strictly runs `~/.local/bin/rhystic-tracker` and never touches workspace dev builds.

---

## 6. Feature Guide

### Global Card Achievements & Trophy Case

The **Achievements** view transforms your match history into an interactive trophy case, celebrating epic combat feats, lethal strikes, massive token swarms, and card draw milestones.

<p align="center">
  <img src="screenshots/Achievements.png" alt="Achievements Trophy Case" width="900" />
</p>

#### 26 Custom Badges Across 8 Categories
Every achievement represents a distinct gameplay feat across MTG disciplines:
- 🥊 **Combat**: *Haymaker* (single-hit blow), *Juggernaut* (total match damage), *Royal Assassin* (creature destruction in combat).
- 🛡️ **Defense**: *Ironclad* (blocking lethal attacks), *Stalwart* (damage absorbed across match).
- 🔮 **Arcane Devastation / Spells**: *Cataclysm* (board wipe devastation), *Executioner* (lethal spell strikes), *Sweeper* (multi-target removal), *Rider of the Storm* (storm copies).
- ⚔️ **Counters & P/T Growth**: *Hardened* (+1/+1 counter accumulation), *Ozolithic!* (massive single-turn counter surge).
- 🌾 **Ramp & Mana**: *Mana Dynamo* (huge mana generation turns), *Blinkmaster* (flicker & enter-the-battlefield triggers).
- 👥 **Tokens & Swarm**: *Swarmer* (creature tokens created), *Cat Burglar* (graveyard theft), *Reanimator* (graveyard resurrections).
- 📜 **Card Advantage & Finishers**: *Rhystic Tracker* (cards drawn in single turn), *Scoop Inducer* (causing opponent concession), *Over-Killer* (massive overkill lethal damage).
- 🧠 **Disruption & Tempo**: *Brain Freeze* (mill), *Bouncer* (tempo/bounce), *Thought Seizer* (targeted hand discard).

#### Progressive 6-Tier Progression Hierarchy
- Each achievement features a **6-tier progression system**: `Iron` $\to$ `Bronze` $\to$ `Silver` $\to$ `Gold` $\to$ `Platinum` $\to$ `Legendary` with objective, value-based $X+$ thresholds.
- Each individual card earns tiers progressively, recording the exact `match_id` and timestamp of the award.
- Trophy cards display the **highest tier achieved** (`Legendary > Platinum > Gold > Silver > Bronze > Iron`) along with the total lifetime awards won across all your matches.
- **Center-Out Symmetrical Clustering**: Square trophy cards cluster gracefully in the center of the screen, dynamically expanding to fill widescreen resolutions.
- **All-Time MVP Card**: Each trophy highlights the all-time MVP card that earned the badge most frequently, complete with its **Scryfall art crop thumbnail** and full untruncated name.
- **Drill-Down Inspection Modal**: Click any trophy to inspect every card that has earned it, view objective requirements, read flavor lore quotes, and click any achievement award to jump directly to the Full Match Inspector for that game. Press <kbd>Esc</kbd> or click the backdrop to close.

<p align="center">
  <img src="screenshots/Achievements_Details.png" alt="Achievements Drill-Down Modal" width="900" />
</p>

---

### All-Time Leaderboards & Hall of Fame

The **Leaderboards** view showcases your MTG career's all-time greatest cards across a 3×3 matrix of Hall of Fame categories:

<p align="center">
  <img src="screenshots/Leaderboards.png" alt="All-Time Leaderboards" width="900" />
</p>

1. 🥊 **Highest Single-Hit Strike** (*Haymakers* — Most damage dealt in a single blow).
2. 🚂 **Total Match Damage** (*Juggernauts* — Cumulative match combat and spell damage).
3. 🌟 **Impactful Match MVPs** (*Key Game-Changers* — Most matches earning impactful status).
4. 🛡️ **Combat Heavyweights** (*Pure Attack Power* — Total damage dealt in combat phases).
5. 🔮 **Spell & Ability Nukes** (*Arcane Devastation* — Non-combat spell & trigger damage).
6. 👑 **Most Decorated Champions** (*Honor Titans* — Most lifetime achievement titles won).
7. 📜 **Card Draw Engines** (*Rhystic Masterminds* — Most cards drawn in a single turn).
8. 🏰 **Battlefield Stalwarts** (*Damage Absorbed* — Highest single-match damage survived).
9. 🩸 **Executioner Strikes** (*Lethal Precision* — Highest single lethal spell/ability strikes).

#### Podium Benchmark & Full-Spectrum Search
- **Top 3 Podium Styling**: Distinct visual treatment for 🥇 Gold Crown (#1), 🥈 Silver Medal (#2), and 🥉 Bronze Medal (#3).
- **Full 10-Card Dynamic Vertical Scaling**: Category cards expand to fill vertical window height with zero bottom gaps.
- **Global Search & Diff to Podium**: Search any card in your collection (e.g. *Craterhoof Behemoth*). If ranked outside the top 3, the card is displayed below the pinned Top 3 benchmark along with its true global rank (e.g. `#75`) and a dynamic **diff pill** indicating how far off it is from the #3 podium spot (e.g. `-18 to #3`).
- **Expanded Top 25 Dialog**: Maximize any category into a full-height pop-out showing up to 25 ranked cards with live in-category search.

<p align="center">
  <img src="screenshots/Leaderboards_Details.png" alt="Leaderboard Top 25 Category Details" width="900" />
</p>

---

### Dashboard & Bento Grid Telemetry
The **Dashboard** serves as your mission control, synthesizing daily performance, active win streaks, multi-window win rate analytics, interactive format breakdowns, and fun gameplay facts into a customizable Bento-box grid.

<p align="center">
  <img src="screenshots/Dashboard.png" alt="Dashboard Bento Grid" width="900" />
</p>

#### Key Metrics & Streak Tracking
- **Record & Win Rate**: Real-time display of today's match record ($W - L$) and win percentage alongside your all-time career totals.
- **Dynamic Streak Counter**: Highlights active winning or losing streaks with contextual styling.

#### Time-Series Win Rate Graph
The overhauled trend graph combines volume histogram bars with rolling win rate momentum:
- **Time Window Selector**: Dark-themed styled dropdown supporting 5 distinct windows:
  - `Today`: Hourly win/loss distribution.
  - `Past 7 Days`: Daily win/loss volume with 7-day daily rolling win rate.
  - `Past 30 Days`: Daily win/loss volume with 30-day daily rolling win rate.
  - `Past 12 Months`: Week-by-week aggregated volume with 12-month weekly rolling trend.
  - `All Time`: Month-by-month aggregated volume with all-time monthly trend.
- **Dual-Colored 50% Threshold Trend Line**:
  - Displays vibrant green (`#22C55E`) when win rate is above $50\%$.
  - Displays vibrant red (`#EF4444`) when win rate is below $50\%$.
  - Transitions cleanly across the exact $50\%$ midline with a subtle blend.
- **Background Area Wash**: Subtle horizontal time-series shading beneath the curve matching the win status.
- **Outlined Histogram Bars**: Thin white borders around win and loss bars for clear visual separation.
#### Modular Bento Grid, Multi-Page Layout & Widget Customizer
- **Customizable Bento-Box Architecture**: Rearrange, resize (1c–12c width, 1r–8r height), and configure your telemetry widgets using the interactive **Customize** mode.
- **Multi-Page Organization**: Organize widgets across multiple distinct dashboard pages (`Page 1`, `Page 2`...) with sticky navigation, rapid page switching, and active page persistence.
- **Widget Catalog**: Add modules from a rich library: All-Time Win Rate, Today Win Rate, Current Streak, Trending Win Rate, Recent Matches, Deck Spotlight, Featured Leaderboards, Recent Achievements, Format Breakdown, Fun Facts, Active Quests, Currencies & Inventory, Wildcards & Vault, and Mastery Pass.
- **Per-Widget Color Customization**: Set custom positive/negative color pairings for win rates, streaks, and charts with HSV color wheel and hex input support.

#### Active Quests, Re-rolls & Economy Intelligence
- **3-Slot Active Quests Widget**: Real-time tracking of active daily/weekly quests matching MTGA's native layout, complete with progress bars, completed stamps, and gold reward counters.
- **Daily Quest Re-rolls & Upgrades**: Dedicated modal tracking all quest swaps, 500g $\to$ 750g upgrades, upgrade rates, net gold gained, and Ravnica guild pair frequencies.
- **Currencies, Vault & Fanned Booster Packs**: Visualizes Gold, Gems, Draft Tokens, Golden Pack progress, combination tumbler Vault progress, and authentic 3D fanned foil booster packs.
- **Wildcard Spending History & Timeline**: Direct exploration modal auditing crafted cards and wildcards earned from packs/vault, plus craft markers (red 'X' for crafts, green diamonds for acquisitions) on the Economy Trends chart.

---

### Comprehensive MTGA Formats Coverage

Rhystic Tracker provides native GRE parser categorization and database normalization across all **13 MTGA formats**:

| Format | Color Badge Accent | Commander Detection |
| :--- | :--- | :--- |
| **Standard** | Vibrant Amber | N/A |
| **Standard Brawl** | Cyan / Teal | Full Hero & Opponent Commander Resolution |
| **Brawl** | Cyan / Teal | Full Hero & Opponent Commander Resolution |
| **Alchemy** | Purple / Violet | N/A |
| **Historic** | Blue / Sapphire | N/A |
| **Timeless** | Emerald Green | N/A |
| **Explorer** | Orange / Copper | N/A |
| **Draft** | Gold / Bronze | N/A |
| **Sealed** | Indigo | N/A |
| **Bot Match (Sparky)** | Slate Grey | Automatic Selected Deck Fingerprint Resolution |
| **Direct Challenge** | Rose / Crimson | N/A |
| **Midweek Magic** | Yellow / Gold | N/A |
| **Gladiator** | Red / Ruby | N/A |

- **Dynamic Format Filter Dropdowns**: Available across the Dashboard and Match History, populating only formats present in your match database.
- **Bot Match Deck Resolution**: Automatically fingerprints Sparky and practice matches against internal deck catalogs to attribute your true deck name (e.g. `'MonoWhite - Auras (Standard)'`) instead of generic labels.

---

### Live Match HUD & Real-Time Combat Feed
While in an active match, click **Live Match HUD** in the left navigation sidebar (the sword icon pulses bright orange when a game is live).

<p align="center">
  <img src="screenshots/LiveMatchHud.png" alt="Live Match HUD" width="900" />
</p>

- **Commander & Color Identity**: Displays both players' commanders (for Brawl variants) and active color identities.
- **Live Action Feed**: Chronological stream of match events:
  - 📥 `[DRAW]`: Cards drawn into hand.
  - 🟢 `[PLAY]`: Spells cast and lands played.
  - 🪙 `[TOKEN]`: Tokens generated on the battlefield (e.g. *Treasure*, *1/1 Goblin*).
  - 💀 `[DIES]`: Permanents destroyed or placed in graveyard.
  - 🌀 `[EXILE]`: Permanents exiled from the battlefield.
  - 💥 `[X DMG]`: Granular combat and spell damage dealt with source and target attributions.
  - ❤️ `[LIFE +/-X]`: Dynamic life total changes.

---

### Live Deck Tracker Pop-Up Window & Odds Telemetry

Rhystic Tracker features an **independent, always-on-top, movable pop-out deck tracker window** designed specifically for seamless overlay gaming across single-monitor and multi-monitor setups.

#### How to Open & Activate
- **Manual Launch**: Click the <span className="font-bold text-white bg-white/10 px-1 py-0.5 border border-white/20">↗</span> pop-out icon at the top of the docked rail in the Live Match HUD at any time.
- **Automatic Match Start Opening**: Head to **Settings → General & Behavior** and enable **"Auto-Open Live Deck Tracker Pop-Up"**. Whenever a game start is detected, the pop-up window opens automatically without any manual intervention.
- **Smart Window Position Memory**: Drag or position the pop-out window anywhere on your screen. The application remembers the exact coordinates across match transitions, game restarts, and system reboots.

#### Core Deck Tracking Telemetry
1. **Dynamic Draw Odds Banner**:
   - **Lands**: Live hypergeometric odds of drawing a land on your immediate next draw (`ms ms-land`), along with remaining and initial counts.
   - **Creatures**: Live odds of drawing a creature (`ms ms-creature`) and remaining pool count.
   - **Spells**: Live odds of drawing non-creature spells (`ms ms-instant` — instants, sorceries, artifacts, enchantments, planeswalkers, and battles).
2. **Dedicated Brawl Commander Section**:
   - In Brawl or Commander matches, your Commander is pinned directly to the very top in a dedicated Command Zone section. In non-Brawl formats, this section remains gracefully hidden.
3. **Smart Foldable Zones**:
   - **Cards in Hand**: Shows cards currently held in your hand with quick zone counts. Click the chevron header to fold or collapse.
   - **Cards on Battlefield**: Shows all your active permanents currently on board. Click to fold/unfold.
   - **Cards Still in Deck**: Full remaining deck inventory with per-card next-draw probabilities (`%`), remaining counts (`remaining / initial`), mana costs, and rarity indicators.
   - **Cards in Graveyard & Exile**: Consolidated dead-zone tracker showing cards that have left the game.
   - *Fold states are automatically persisted across games and sessions.*
4. **Flexible Sorting & Instant Search**:
   - Sort cards by **Draw Probability (`%`)**, **Mana Value (`Mana`)**, or **Alphabetical (`Name`)**. Your sorting mode preference is remembered permanently.
   - Filter your remaining library on the fly using the built-in search bar.
5. **Interactive Card Previews & Safe Close**:
   - Click any card in the list to reveal an authentic Scryfall card preview tray with full rules text and multi-turn draw odds ($1$, $2$, and $3$ turns ahead).
   - When a match ends, the overlay transitions through a victory/defeat recap before settling into a standby screen displaying the Rhystic Tracker emblem and a dedicated close button.

---

### Match History & Full Match Inspector
Clicking any match in the Dashboard, Match History, Deck detail, or Head-to-Head modal opens the **Full Match Inspector**.

<p align="center">
  <img src="screenshots/MatchHistory.png" alt="Match History Table" width="900" />
</p>

#### Multi-Commander & Multi-Card Advanced Filtering
- **Mode Toggle Switch**: Switch between **Filter by Commander** (matches any selected commander with OR logic) and **Filter by Card in deck** (matches decks containing all chosen cards with AND logic).
- **Fuzzy Autocomplete**: Debounced type-ahead search across the MTGA card database with card types, mana glyphs, and square art crops.
- **Filter Tags**: Active search items stack into removable filter chips with square art crops.

#### Dedicated Commander Columns
- Customizable table columns for **My Commander** (`hero_commander`) and **Opp Commander** (`opponent_commander`) displaying square card art crops.
- Clicking any commander name directly opens the 3-Panel Card Inspector.

<p align="center">
  <img src="screenshots/MatchHistory_Details.png" alt="Full Match Inspector Workspace" width="900" />
</p>

#### Inspector Views
1. **Cards Logged View**: Complete inventory of cards played or seen during the match, partitioned by hero vs opponent with damage contributions.
2. **Match Play Timeline**: Turn-by-turn combat replay showing every draw, play, attack, block, damage event, and removal with London mulligan tracking.

---

### Deck Library, 3-Column Inspector & True Decklists
The **Deck Library** tracks performance per deck, format legitimacy, automatic and manual True Decklist management, and real-time MTGA client synchronization in both visual Card Grid and Table views.

<p align="center">
  <img src="screenshots/DeckLibrary_CardView.png" alt="Deck Library Card View" width="900" />
</p>

<p align="center">
  <img src="screenshots/DeckLibrary_TableView.png" alt="Deck Library Table View" width="900" />
</p>

- **Automatic True Decklist Capture**:
  - **No Manual Import Required**: Whenever you start a match or view decks in MTGA, Rhystic Tracker automatically streams and stores the full, genuine decklist directly from the game's network payload into your local database (`source = 'auto'`).
  - **Full Commander Integration**: Brawl and Commander decks automatically synthesize the Commander card into the canonical 100-card decklist, rendering a dedicated top-left `COMMANDER (1)` header block above Creatures in the Deck Inspector.
  - **Manual Import / Export Still Available**: You can still import or export `.txt` decklists via clipboard anytime for offline deck planning.
- **Persistent MTGA UUID Synchronization & Auto-Rename**:
  - **Card Modifications**: Changing cards in MTGA immediately updates the stored True Decklist without disturbing historical match records.
  - **Deck Renaming**: Renaming a deck inside MTGA (e.g., from *"A Wizard Is Never Late"* to *"Fireworks in the Shire"*) automatically updates the deck's name in Rhystic Tracker and **seamlessly migrates all past matches, win rates, and game stats** over to the new name without creating duplicate entries.
- **Legitimacy Verification**: Rhystic Tracker automatically filters out preset and starter decks to prevent skewed collection and win-rate analytics.
- **Responsive 3-Column Decklist Expansion**:
  - Automatically organizes card types (*Creatures, Instants, Sorceries, Lands, Artifacts, Enchantments, Planeswalkers*) into **3 height-balanced columns** (`colA`, `colB`, `colC`) on wide screens.
  - Eliminates excessive scrolling for 60-card and 100-card Commander lists.
- **Floating Header Analytics**:
  - **Mana Distribution Pie Chart**: Distinct colored slices precisely matching authentic MTG mana pips without dark enclosures.
  - **Mana Value Curve Histogram**: Full-height histogram with centered translucent floating title badge (`MANA VALUE`).
  - **Card Types Breakdown Bars**: Visual proportional representation of deck makeup.

---

### Card Library, Full-Card View & Real-Time Ownership Sync
The **Card Library** provides an interactive visual explorer available in both **Card Grid** and **Table View**, paired with a 3-panel **Card Inspector** that tracks lifetime combat statistics.

<p align="center">
  <img src="screenshots/CardLibrary_CardView.png" alt="Card Library Card View" width="900" />
</p>

<p align="center">
  <img src="screenshots/CardLibrary_TableView.png" alt="Card Library Table View" width="900" />
</p>

#### How Collection Ownership Works
Because MTGA no longer dumps complete raw collections into `Player.log`, Rhystic Tracker maintains data integrity through:
1. **Automatic Deck Capture & True Decklists**: Genuine decklists played or imported in MTGA automatically register verified owned counts (up to playset cap 4) in your collection.
2. **Theft & Copy Protection**: Cards generated in-game via *tokens, copies, clones (e.g. Spark Double), conjure, heist, or theft effects (e.g. Gonti, Ragavan)* never falsely inflate your owned collection.
3. **Interactive 4-Diamond Ownership Selector**: In manual/log-derived mode, adjust owned copies directly in the card detail modal with instant persistence and real-time cross-view synchronization. When **Live Library Sync** owns the collection, the diamonds become display-only and show **“Synchronized from live client”** on hover; restoring a pre-sync snapshot returns to editable mode.
4. **Exact Live Library Sync (Opt-in, Linux)**: In **Settings → MTGA Connection**, enable **Live Library Sync** to read exact collection, economy, ranked ladder, daily quests and daily/weekly win progress directly from the running Arena client. See the dedicated section below for setup, safety, and rollback details.

<p align="center">
  <img src="screenshots/CardLibrary_CardInspector.png" alt="3-Panel Card Inspector" width="900" />
</p>

#### Full Card Frame View
The Card Library displays every card as a complete **full card frame** with rules text in a calibrated 4×3 portrait grid. Cards render in their native 63:88 aspect ratio with mana cost, rarity, and type faithfully reproduced.

#### Persistent Alternate Set Printings & Universes Beyond Titles
When inspecting any card, selecting an alternate set printing from the **Card Style / Set** dropdown immediately updates the card artwork and the displayed card title for that printing. Standard printings show the primary rules name (for example, *Phyrexian Tower*), while Universes Beyond renamed printings show their alternate title (for example, *Starfleet HQ, Under Assault*) only when that printing is selected in the Card Inspector, set as the chosen default art, or actually used by a deck. Card lists keep the primary name by default. You can also save a printing with **Set as Default** to apply it across the app.

---

### Live Library Sync: Exact Client Data & Snapshot Rollback

**Live Library Sync** is an opt-in, read-only Linux feature that reads your own visible MTG Arena profile data directly from the running client, replacing log-derived guesses with exact values. It is off by default.

#### What It Syncs
- **Exact Collection Ownership**: every owned card printing and copy count (1–4), validated against the local card database before applying.
- **Economy & Inventory**: Gold, Gems, Common/Uncommon/Rare/Mythic Wildcards, wildcard track position, Vault percentage, Draft/Jump-In tokens, Golden Pack progress, Mastery Orbs, and unopened Booster Packs.
- **Ranked Ladder**: current season, Constructed and Limited tier, level, step, wins, and losses.
- **Daily Quests**: active daily quests, progress, goals, rewards, and reroll availability, synced with the existing Quests dashboard.
- **Daily / Weekly Win Progress**: reward-track win counts, keeping the reset timestamps learned from the log.
- **Snapshots & Rollback**: every sync stores the collection state before applying, the validated snapshot applied, and checksums; the panel lists recent snapshots with one-click restore.

#### How to Enable & Use
1. **First-Launch Welcome Wizard:** The first time you open Rhystic Tracker v1.10.0, a guided 3-step **Live Library Sync Welcome Wizard** explains what it reads and how it keeps your data safe, then offers a one-click **Enable Live Library Sync** button. Brand-new users complete the normal Setup Wizard first and then see the Live Library Sync welcome. You can choose **Not now**; it won't interrupt you again, and you can enable it later in Settings.
2. **Sidebar Status & One-Click Toggle:** Just above the mana theme selector at the bottom of the sidebar, a status box shows **Live Sync On** (green, pulsing) when connected, **Live Sync Off** (gray) when disabled, or a red error reason such as **Arena Not Running**. Hover it to see details and last sync status, or click **Turn On / Turn Off Live Sync** (or click the box itself) to toggle without visiting Settings.
3. Open **Settings → MTGA Connection** and locate **Live Library Sync (Read-Only Memory Reader)** at any time.
4. Turn **Enable Live Library Sync** on. While enabled, Rhystic syncs automatically about every 30 seconds whenever Arena is running and logged in.
5. Use **Sync Now** for an immediate sync, or **Refresh** to re-check status and access mode.
6. The status panel shows the active transport, last sync time, per-section results, and snapshot history. If the last attempt failed, the outcome line and red reason explain why (for example **Failed — Arena not running** with *MTG Arena is not running — open the client to sync*).
7. If direct read is denied by your kernel, expand **Optional helper setup** for the small `rhystic-memread` helper instructions (or use **Sync as Admin** for a one-time polkit prompt). Direct reading normally works automatically on Steam/Proton, umu, and Lutris pressure-vessel setups.

#### Safety & Privacy
- **Opt-in and off by default**; nothing reads Arena memory while disabled. Log-derived collection and telemetry continue working as the fallback.
- **Read-only, own profile only**: only your visible collection, inventory, rank, quests, and win progress are read. Opponent data, hidden game state, account credentials, and match memory are never read.
- **No injection, hooks, memory writes, game-file edits, or network calls** are involved.
- **Validated before applying**: empty or malformed reads are rejected; counts are bounded; card IDs must exist in `cards_cache`. Rejected reads never wipe your existing data.
- **History guaranteed**: matches, match cards, turn events, decklists, booster openings, and `draw_seen` are never modified by collection sync or rollback. When memory ownership is active, log replay cannot overwrite the exact counts.

#### Snapshot History & Restoring
In the Live Library Sync panel, **Collection Snapshot History & Rollback** lists recent snapshots:
- **Before memory sync** — the log-derived state replaced by a sync.
- **Memory snapshot** — the exact validated state applied.
- **Before restore** / **Restore point** — created when you roll back, so a restore can itself be undone.

Click **Restore → Confirm Restore** to roll collection ownership back. Restoring rewrites only collection ownership/provenance and preserves matches, decks, and draw history. In memory ownership mode the Card Inspector diamonds are display-only; if you restore a log-derived snapshot, manual ownership editing is available again.

#### Platform Notes & What's Next
Live Library Sync memory reading is currently **Linux-only**; macOS and Windows continue using log-derived collection and telemetry. **Windows and macOS memory-reading support is on the roadmap** alongside historical pack-opening capture and an in-app deck building environment. The helper `rhystic-memread` is bundled with Linux release packages and requires `CAP_SYS_PTRACE` only when the kernel denies direct access.

---

### Packs, Cosmetics, Collection Completion & Arena Achievements (v2.1.0)

#### 📦 Packs & Rewards, In-Game Rewards & Pack/Reward History
The **Packs & Rewards** sidebar page tracks booster openings from MTGA's `Player.log` (`CrackBoostersV3` / `cardsOpened`) and, on Linux, directly from memory `inventory_updates` (`Booster Open` source 23), collection diffs, wildcard wheel crossings, Vault progress, gem deltas, and **In-Game Rewards** (Mastery Track, daily wins, and event card/wildcard/cosmetic rewards) via Live Library Sync.
- **Unopened Packs & Progress:** Displays unopened boosters plus taller Uncommon/Rare-Mythic wildcard wheels, Vault progress, and Golden Pack progress.
- **Pack Openings Analytics:** Shared 7D/30D/90D/1Y/All filter; 4 visual telemetry cards; per-set stacked **Packs & Rewards Over Time** chart (Day/Week/Month/Year) where in-game rewards fill 1/8 pack per item in purple and set colors match the Mastery Pass theme engine; **Card Rarity Breakdown** with clickable purple **Wildcards** drill-down; **Pulls by Color Identity** (with vintage gold-foil clickable **Multicolor** pair drill-down) & **Card Type** toggle; **By Set Breakdown** and 17Lands GIH WR weighted **Top Pulls** in the right sidebar.
- **Pack & Card Reward History:** Switch to the **Pack & Card Reward History** tab next to **Pack Openings**. Daily Wins and In-Game Rewards are combined into one section per day beneath full-day dotted separators, with horizontal tiles and inline source labels (`Daily Win` / `In-Game Reward`), filters (**Packs Only**, **Rewards**, **Wildcards**, **Rares / Mythics**, **Duplicates**), 5 entries per page, and a pinned centered pagination footer. Click pack openings for the detail modal; click reward cards for Card Inspector or cosmetics to jump to their focused Cosmetics tab and previewer.

#### 🎨 Cosmetics & Synchronize Cosmetics
Click **Cosmetics** in the sidebar (directly under Packs).
- **Overview (Default Landing Page):** Mirrors the MTGA client Cosmetics screen in a unified full-viewport layout showing your equipped **Companion**, **Card Sleeve** (5:7), **Avatar** + custom ornate **Title** plaque directly underneath, up to 15 **Stickers**, and up to 15 speech-bubble **Emotes**.
- **Synchronize Cosmetics:** Open **Settings → Storage → Arena Cosmetics Asset Cache** (or the First-Time Setup Wizard) and click **Synchronize Cosmetics** to extract Avatars, Card Sleeves, Companions, and static Stickers directly from your local MTGA client with live progress counts.
- **Separate Tabs & Click-to-Preview:** Browse **Sleeves**, **Avatars**, **Pets**, **Titles**, **Stickers**, **Emotes**, and **Card Styles** independently. Click any Sleeve, Avatar, Pet, Sticker, or Card Style (art crop only) to inspect it in the blurred-backdrop **Cosmetics Previewer** modal (`Esc` or click outside to close).

#### 🏅 Collection Completion
Available under **Card Library → Completion** at the top. Shows an Arena-inspired set gallery with large set-symbol progress rings, gold (1+ copy) / emerald (full playset) completion states, sky playset progress, wildcard crafting costs, set-type/status filters and sorts. Click a set for the detail modal with missing-only checkbox, rarity/color/type filters, collector numbers, and click-through to Card Inspector.

#### 🏆 Arena Achievements
Available under **Achievements**. Native Arena achievement graphs are localized and grouped like the client (Core Achievements, Color Masteries, Wizards Play Network, Star Trek, Reality Fracture). Categories open to subgroup headings, achievement groups are collapsed by default, and expanded/collapsed state is remembered across tabs and restarts. Completion shows left-to-right fills (gold Core, mana colors, amber WPN, set colors for TRK/FRA) and completed cards are highlighted in emerald.

#### 🧮 Mastery XP Calculator & Profile Sync
Open the **XP Calc** action in the Mastery Pass widget to estimate XP to any target level from remaining daily/weekly win rewards, active quests, and season expiry. Live Library Sync captures periodic reward reset timestamps, Mastery progression, richer rank snapshots (draws, percentile, Mythic leaderboard) and per-section diagnostics. **Arena Decks** has been removed; Tracker Decks remains the deck library.

---

### Live Draft Helper, Overlay, 40-Card Deck Builder & Pick Replay (v2.0.0)

Introduced in **v2.0.0**, the **Draft** sidebar section is a complete local-first Limited companion for **Quick Draft**, **Premier Draft**, **Traditional Draft**, and **Pick Two**.

> **Public Beta Note:** Live Arena draft recommendations have had limited real-table testing so far (the developer isn't a regular Limited player and is skipping *Star Trek* draft until the next set release). If you notice a live parsing quirk, rating edge case, or UX improvement while drafting in Arena, click **Beta Feedback** in the Draft header to open [GitHub Issues](https://github.com/Balthazzahr/Rhystic-Tracker/issues) — Pull Requests and comments are always welcome!

#### Automatic Multi-Set 17Lands Ratings (CC BY 4.0)
- **Zero-Click Sync:** Opening the **Draft** tab or starting a draft in MTGA automatically checks for and caches compact preprocessed **17Lands Public Data Sets (CC BY 4.0)** from the repository's `datasets` branch (24-hour stale-while-revalidate TTL). You do not need to click *Refresh Ratings* manually, though the button remains available for an immediate refresh.
- **Multi-Set Coverage & Weekly Automation:** Recent Arena draft sets (`TRK`, `FRA`, `HOB`, `MSH`, `SOS`, `TMT`, `ECL`, `TLA`) are pre-synced, and a weekly Monday GitHub Action automatically discovers and aggregates newly published 17Lands public sets.
- **Offline Resilience:** Once cached, every rating, colour-pair win rate, and curve target lives permanently in your local `rhystic.db`. If you are offline or GitHub is temporarily unreachable, cached sets continue working seamlessly.
- **Graceful Fallbacks:**
  - If a set lacks a dedicated **Quick Draft** dataset, Rhystic Tracker automatically falls back to **Premier Draft** ratings and labels the badge clearly.
  - Cards with fewer than **500 Games in Hand** fall back from colour-pair GIH WR to All Decks GIH WR, and then to **ATA** (Average Taken At), showing a clear `Low Sample` indicator instead of noisy percentages.
  - Brand-new sets before 17Lands publishes their public bulk CSV still track packs, pools, owned diamonds, curve, and manual deck building cleanly with a *"No ratings dataset yet"* status.

#### Understanding Pack Columns & Pick Spotlights
Every card in the active pack displays:
- **Type & Set Rarity Icons:** Authentic MTG card-type glyph + set emblem colored by rarity (Common black with white outline, Uncommon silver, Rare gold, Mythic orange-red).
- **Grade:** Circular Beleren letter grade (`A+` royal purple → `A`/`A-` blue → `B` green → `C` yellow → `D` orange → `F` red), computed deterministically via z-score over the active dataset.
- **GIH WR (Games in Hand Win Rate):** Win percentage when the card is in the opening hand or drawn during the game (green ≥ 50%, red < 50%).
- **ALSA (Average Last Seen At):** Average pick number at which the card is last seen in a pack — color-scaled green (low number, snapped up early, unlikely to wheel) to red (high number, frequently wheels).
- **IWD (Improvement When Drawn):** Percentage-point win-rate difference between games where the card was drawn versus games in the same deck where it was not drawn.
- **Owned Diamonds:** Your 0–4 collection ownership pips so you can spot unowned playsets immediately.
- **Click to Inspect:** During a live draft, clicking any card opens the full **Card Inspector** including its 17Lands Limited stats; hovering previews enlarged full card art smoothly.

Above the pack table, up to four landscape **Card Art Spotlights** summarize the pack at a glance:
- **Best Overall (Yellow):** Raw highest-rated card in the pack.
- **Best For Your Deck (Blue):** Dynamically weights raw power against your committed colours, live mana curve needs, creature/non-creature targets, and detected deck synergies.
- **Worth Switching For (Orange):** Appears only during Pack 1 through early Pack 2 when an off-colour bomb significantly outrates your current lane, explaining how many supporting cards you already have.
- **Rare-Draft Greed (Purple):** Cheekily highlights an unowned Rare or Mythic (`0` copies owned) in the pack when it isn't already a slam-dunk best pick.
- When two or more highlights land on the same card, that row displays **bold diagonal multi-colour stripes and alternating dashed borders** so overlaps are immediately readable.

#### Dynamic Curve, Colour Pairs & Archetype Advice
- **Rate Pack For (Colour-Pair Filter):** Defaults to **All Decks**. Once your pool begins taking shape (4+ picks), Rhystic Tracker surfaces the top emerging colour pairs as one-click chips (plus a **Choose Pair** picker to pin any guild manually when pivoting).
- **Embossed Mana Curve & Targets:** Displays your picked pool's mana curve with embossed mana-value symbols inside the bars and dashed winning-deck target lines per set and colour pair, alongside creature/non-creature target progress.
- **16+ Archetype & Tribal Detection:** Tracks estimated deck direction across Aggro, Midrange, Control, Tempo, Ramp, Combo, **Tribal**, Landfall, Artifacts, Enchantments, Auras/Voltron, Equipment, Aristocrats, Reanimator/Graveyard, Spellslinger, Blink, Tokens, and Lifegain, flagging high-impact build-around cards as you draft.

#### Always-On-Top Live Draft Overlay
- Click **Open Live Overlay** in the Draft header at any time — or leave **Auto-Open Live Draft Overlay** enabled in **Settings → General & Behavior** so the floating overlay automatically summons once when a real Arena draft begins (and stays closed if you dismiss it for that draft).
- Displays landscape art crops for top pick recommendations so you can identify cards on the Arena board instantly, alongside a compact sorted pack list, colour-pair chips, and curve strip.
- Upon completing the final pick, the overlay switches into a **Top-2 Suggested Builds** summary with estimated win rates, top 3 headline cards per build, and a button to focus the main window's full Deck Builder.

#### Multi-Build 40-Card Draft Deck Builder
When a draft completes, the Draft view transitions into the interactive **40-Card Deck Builder**:
- **Up to 3 Ranked Builds:** Evaluates your entire pool and proposes up to three feasible builds (2-colour and splash variants) with estimated win rates and authentic MTG **Guild / Shard / Wedge + Theme** names (e.g. *Gruul Tempo (Landfall)*).
- **Smart Land Calculator:** Allocates basic lands by exact coloured pip density, respects pure hybrid costs (never adding needless splash basics for in-deck hybrid spells), and keeps drafted nonbasic lands in the mana base.
- **Interactive Views & Export:** Switch between **Mana Value**, **Card Type**, **Colour**, and **Rating** groupings; click cards to move them between Maindeck and Sideboard; adjust land counts; and click **Copy for MTGA** to paste straight into Arena's Deck Builder.

#### Pick-by-Pick Draft Replay & Arena Match Linkage
- **Past Drafts Archive:** Every completed draft saves every pack snapshot (`P1P1` through `P3P15`), your pick, and the 17Lands #1 pick. Click **Replay** on any past draft to step pick-by-pick through the draft and inspect cumulative win-rate deltas.
- **Automatic Match W-L & Trophy Badges:** Real Arena drafts automatically link to the Draft matches you play afterward, showing your final **W-L record** and a gold **Trophy (`★`)** badge on 7-win (or 3-0 Traditional) runs.

#### Platform Notes (Linux, macOS & Windows)
- Draft tracking works identically on **Linux, macOS, and Windows** via `Player.log` (make sure **Detailed Logs** is enabled in MTGA).
- *Known Arena log limitation:* In **Premier Draft**, MTG Arena sometimes omits a `Draft.Notify` log line for Pack 1 Pick 1; Pack 1 Pick 2 through the end of the draft tracks live normally.

---

### Settings & Configuration Control Panel
The **Settings and Configuration** view is organized into 5 dedicated categorized tabs:

1. **General & Behavior**:
   - *Minimize to System Tray on Close*: Keep match tailing running silently in the background.
   - *Auto-Switch to Live Match HUD*: Automatically jump to the real-time match tracker when game start signals are detected.
   - *Auto-Open Live Deck Tracker Pop-Up*: Automatically open the floating match deck tracker overlay when a match starts.
   - *Auto-Open Live Draft Overlay*: Automatically launch the always-on-top Live Draft Overlay once per real Arena draft (enabled by default).
   - *Confirm Before Deleting Decks*: Safety prompt prevention against accidental deck deletion.
   - *Default Startup Tab*: Choose which view opens on launch (Dashboard, Live Match HUD, Draft, Match History, Deck Library, Card Library, Achievements, Leaderboards).
   - *Setup Assistant*: Re-launch First-Time Setup Wizard.
2. **Appearance & Themes**:
   - *5-Color Mana Theme Selector*: Switch between White, Blue, Black, Red, and Green themes with live previews.
   - *Default Collection Sort Order*: Choose default card sorting (Release Date, Mana Value, Rarity, Alphabetical, Ownership Count).
   - *Compact Card Preview*: Toggle dense match breakdown cards.
3. **MTGA Connection**:
   - *MTGA Log Path Configuration*: Live discovery, direct manual path entry, file browsing, and validation of `Player.log`.
   - *Engine Status*: Real-time tailer activity indicator badge.
   - *Live Library Sync (Read-Only Memory Reader)*: Opt-in exact collection/economy/rank/quest sync with snapshot history & rollback, status/transport indicator, Sync Now / Sync as Admin fallback, and optional helper capability setup instructions. Off by default; log-derived data remains the fallback.
4. **Storage & Database**:
   - *Local Card Image Cache*: Real-time disk storage footprint, cached illustration count, Cache Clear, and Pre-download Collection Art tools.
   - *SQLite Database Diagnostics*: Total recorded matches, database file size, local file path, and 1-click **Backup / Export Database** snapshot action.
   - *MTGA Card Universe*: Indexed card counts, card database re-synchronization, and Scryfall set metadata catalog updater.
5. **About & Legal**:
   - Application versioning, engine stack specifications, Wizards of the Coast Fan Content Policy disclosures, Scryfall attributions, and 17Lands Public Data Sets (CC BY 4.0) attribution.

---

### Theming Engine
Customize the entire application interface with five curated Magic color-identity themes:
- ⚪ **White (Plains)**: Solar gold and marble accents.
- 🔵 **Blue (Island)**: Cerulean and deep indigo tones.
- ⚫ **Black (Swamp)**: Onyx and dark obsidian styling.
- 🔴 **Red (Mountain)**: Fiery ember and crimson styling.
- 🟢 **Green (Forest)**: Emerald and forest leaf styling.

---

## 7. Data Storage & Privacy

All Rhystic Tracker data is stored **100% locally on your machine**:
- **Database**: `~/.config/rhystic-tracker/rhystic.db` (SQLite)
- **Settings & Theme**: Stored locally in `localStorage` inside the webview.
- **Image Cache**: Cached offline under `~/.config/rhystic-tracker/cardimg/`.
- **Zero Telemetry**: Your match records, decklists, and game logs are never uploaded to any remote server or cloud account.
- **Live Library Sync**: Opt-in Linux memory reading is local-only and read-only; snapshots and rollback history are stored in your local SQLite database. No profile data leaves your machine.

---

## 8. Frequently Asked Questions (FAQ)

#### Q: The Live Match HUD is not showing anything during my game.
1. Make sure you enabled **"Detailed Logs (Plugin Support)"** in MTGA settings and restarted MTGA.
2. Verify that MTGA is writing to `Player.log`. In Settings, check that the log path indicator shows a green checkmark.
3. If using an unusual Wine prefix or flatpak, launch Rhystic Tracker with `RHYSTIC_MTGA_LOG=/path/to/Player.log rhystic-tracker`.

#### Q: How do I backup or transfer my match history to another machine?
In **Settings**, under **Database & Storage Management**, click **Backup / Export Database**. This opens a native file dialog allowing you to save an exact copy of your SQLite database anywhere. You can restore it on another machine by placing it into `~/.config/rhystic-tracker/rhystic.db`.

#### Q: Can I run Rhystic Tracker on Steam Deck?
Yes! Rhystic Tracker runs smoothly on Steam Deck in Desktop Mode or added as a non-Steam game. The installer sets `GDK_BACKEND=x11` automatically, so it runs correctly via XWayland.

#### Q: How does Live Library Sync work, and is it safe?
It is an **opt-in**, read-only Linux feature in **Settings → MTGA Connection**. Rhystic reads only your own visible Arena profile fields (collection, inventory, ranked ladder, quests, and win progress) through `/proc/<pid>/mem`; nothing is injected, hooked, written, or sent over the network, and opponent/hidden match state is never read. Every read is validated before applying, matches/decks are untouched, and collection snapshots let you roll back. It stays off until you enable it; disable it anytime to return to log-derived updates.

#### Q: Where can I restore my collection if a sync looks wrong?
Open **Settings → MTGA Connection → Collection Snapshot History & Rollback** and restore the **Before memory sync** snapshot. A pre-restore snapshot is saved automatically, so the restore can be undone. Match history, decks, and draw history are preserved.

#### Q: Why are some cards showing up as "Unknown Card" or missing images?
Click **Settings** $\rightarrow$ **Re-sync Cards** to index all MTGA raw database cards. If card artwork hasn't loaded yet, make sure you have an internet connection for Scryfall artwork caching, or click **Pre-download Collection Art** in Settings.

#### Q: How do Draft ratings stay up to date when new sets release, and what if I'm offline?
Rhystic Tracker fetches compact preprocessed **17Lands Public Data Sets (CC BY 4.0)** automatically from the repository's `datasets` branch via GitHub's CDN (`raw.githubusercontent.com`) and stores them in your local SQLite database (`rhystic.db`). A weekly Monday GitHub Action discovers and adds newly published sets automatically — no app update is needed. Once cached, ratings work 100% offline. Note that 17Lands publishes its free CC BY 4.0 bulk datasets after a set has accumulated games (not on Day 1); until then, live pack/pool tracking, owned pips, and deck building continue working cleanly without grades.

#### Q: Why didn't Premier Draft Pack 1 Pick 1 show up live?
MTG Arena occasionally omits the `Draft.Notify` entry for Pack 1 Pick 1 in `Player.log` during human Premier Drafts. Pack 1 Pick 2 onward tracks live normally across Linux, macOS, and Windows. If you see other draft log quirks, please drop a report on [GitHub Issues](https://github.com/Balthazzahr/Rhystic-Tracker/issues)!

#### Q: The app shows a blank or black window on Wayland.
Rhystic Tracker requires X11 or XWayland. If you launched the binary directly without the desktop launcher, prepend the environment flag:
```bash
GDK_BACKEND=x11 rhystic-tracker
```

