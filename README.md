<p align="center">
  <img src="docs/assets/RhysticTrackerLogo.svg" alt="Rhystic Tracker Logo" width="540" />
</p>

<p align="center">
  <strong>The open-source, local-first companion and combat analytics engine for Magic: The Gathering Arena on Linux, macOS & Windows.</strong>
</p>

<p align="center">
  <a href="https://github.com/Balthazzahr/Rhystic-Tracker/releases"><img src="https://img.shields.io/badge/version-2.5.0-38BDF8?style=flat-square&logo=git" alt="Version 2.5.0" /></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows%20%7C%20Steam%20Deck-1793D1?style=flat-square&logo=linux" alt="Cross-Platform" />
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%7C%20Rust%20%7C%20React-24C8D8?style=flat-square&logo=tauri" alt="Tauri" />
  <img src="https://img.shields.io/badge/database-SQLite-003B57?style=flat-square&logo=sqlite" alt="SQLite" />
  <img src="https://img.shields.io/badge/license-MIT-emerald?style=flat-square" alt="License MIT" />
</p>

<p align="center">
  <a href="https://balthazzahr.github.io/Rhystic-Tracker/"><strong>🌐 Official Website</strong></a> &nbsp;•&nbsp;
  <a href="docs/USER_GUIDE.md"><strong>📖 User Guide & Manual</strong></a> &nbsp;•&nbsp;
  <a href="docs/CHANGELOG.md"><strong>📝 Release Changelog</strong></a> &nbsp;•&nbsp;
  <a href="https://github.com/Balthazzahr/Rhystic-Tracker/releases"><strong>📦 GitHub Releases</strong></a>
</p>

---

## ⚡ What is Rhystic Tracker?

**Rhystic Tracker** is a native, ultra-responsive desktop companion for MTG Arena on Linux, macOS, and Windows. It continuously parses MTGA's `Player.log` in real time, persisting every match, mulligan, card draw, spell resolution, token creation, permanent destruction, and combat damage swing into a local SQLite database on your machine.

Built with **Tauri v2**, **Rust**, **React 18**, and **TypeScript**, it delivers maximum visual performance and instant zero-latency queries without cloud requirements, tracking accounts, or telemetry.

> **Fan Content & Data Disclaimer:** Rhystic Tracker is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Portions of the materials used are property of Wizards of the Coast. © Wizards of the Coast LLC. Card artwork and symbols are fetched via Scryfall's API. Draft card ratings and winning-deck targets are aggregated from [17Lands Public Data Sets](https://www.17lands.com/public_datasets) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (not affiliated with or endorsed by 17Lands).

---

## ✨ New in v2.5.0 — One-Click In-App Updates & Official Homepage

**Rhystic Tracker 2.5** adds a signed, single-click in-app updater, moves Linux to a recommended auto-updating AppImage, and launches the official homepage at **[balthazzahr.github.io/Rhystic-Tracker](https://balthazzahr.github.io/Rhystic-Tracker/)**.

- **In-app updates:** production builds check signed GitHub Releases on launch (configurable auto-check, default ON). A dismissible banner shows new versions with an **Update Now** button that downloads with progress, verifies the signature, installs and relaunches — preserving your SQLite database and settings.
- **Never interrupts a match:** if a live match is active, the update downloads but **Install & Restart** stays locked until the match ends.
- **Settings → About & Updates:** current version, manual **Check for Updates**, auto-check toggle, inline checking/downloading/ready/error states (offline, timeout, missing manifest, invalid signature, permission) and release-notes/website links.
- **Test Environment safety:** updates are hard-disabled in Test Environment and debug builds, so test sessions can never overwrite the production app.
- **Linux AppImage (auto-updating):** CI now builds and signs `rhystic-tracker-linux-x86_64.AppImage` with the `rhystic-memread` helper bundled inside. The one-line installer installs the AppImage with a launcher wrapper and desktop entry. The raw tarball remains available as manual-update legacy.
- **macOS & Windows:** universal macOS `.app` is ad-hoc signed in CI and updates via a signed `.app.tar.gz` (first launch still right-click → Open; not notarized yet). Windows NSIS setup supports signed passive updates; unsigned installers may show SmartScreen → **More info → Run anyway**.
- **Official homepage:** OS-specific downloads, copyable install command, approved 1920×1080 screenshots, feature highlights, FAQ, and legal/17Lands/WotC notices — static, fast, and analytics-free.
- **Community Q&A:** a new Community page powered by **GitHub Discussions** — ask questions, get accepted answers, share ideas and show off decks with your GitHub account.
- **Verification:** 466 tests passing (193 lib + 8 helper + 265 app); `npm run build` passing; signed AppImage update verified end-to-end.

---

## ✨ v2.4 Highlights — Card Inspector Overhaul & Community Feedback

**Rhystic Tracker 2.4** is a major feature and community-feedback release: the **Card Inspector is rebuilt from the ground up** with three responsive layouts, full **Draft Analytics** and **Combat & Play Stats** panels, mechanic reminders and previous/next navigation; **Smart fold defaults**; a **17Lands Dataset Browser**; a continuous time-axis **Ranked Ladder** chart; and Packs/Rewards fixes.

### 🃏 Card Inspector Rebuilt
- **Single / Double / Triple-column layouts** plus narrow-screen **Card / Draft / Your record** tabs, with a configurable default view and larger title bar.
- **Card column:** artwork, print/style selector with **Set as Default / Reset Art**, owned-copy diamonds with wildcard guidance, and up to four **Card Achievements** with Trophy Case link.
- **Details column:** metadata chips, clickable **mechanic chips** with offline rules reminders, fixed-height Oracle box with Show more/Show less and italic keyword highlighting, floating P/T badge, **Legal In** chips, and **Decks** rows with color pips, `Games Played · Cast xN` sorting, and round-trip return navigation.
- **Draft Analytics:** header format selector (newest/popularity ordered, max two buttons + More), enlarged grade badge and F–A scale, pick-advice mapping (MAX PRIORITY / PICK EARLY / MID-PACK / LATE PICK / DON'T TOUCH), GIH/OH/IWD, set-average comparison, color/rarity rank, up to four **Best Color Pairs**, Last Seen vs Taken track and 4-tile collapsed mini-card.
- **Combat & Play Stats:** compact header and 3-tile folded strip; Games Cast / WR / Damage KPIs; weighted **Deck Win Rate**, **Card Impact** and **Deck WR When Cast**; Last 10 Played slots; Mulligan Profile; Turn Played On heat gradient; damage splits; play/draw and inverted Opponent Win Rate.
- **Navigation & performance:** previous/next arrows and ←/→ keys across Collection, Decks, Packs, Draft, Matches, Live HUD and Leaderboards; new covering indexes cut Card Inspector “not cast” queries from ~16.5s to ~20ms; legacy matches without hero turn-event coverage are excluded from WR Not Cast.

### ⚙️ Smart Defaults
- Independent **Draft Analytics** and **Combat & Play Stats** defaults in **Settings → General → Card Inspector**, each with **Expanded / Collapsed / Smart** (fresh installs default **Smart**).
- Smart Draft opens for cards with 17Lands ratings from one of the **three newest released standard expansion sets** (currently TRK, FRA, HOB; excludes commander, special guest/masterpiece, tokens, promos and future sets).
- Smart Combat & Play Stats opens only when **Games Cast ≥ 1**. Manual toggles stay per-card and never overwrite saved defaults.

### 🎲 Draft, Ranked Ladder & Packs
- **17Lands Dataset Browser:** browse every published dataset, see cached/update/missing status, download individual sets or **Download Missing** in one click, with clearer guidance when the active draft set isn’t published yet.
- **Ranked Ladder Season Progression:** true time-axis chart using official season start/end metadata, fixed 1D/7D/30D/60D windows, boundary gaps, dynamic Current/Full Season filter and historical full-span mode.
- **Fun Facts — Toughest Matchups:** art-crop cards with commander name, auto-rotating the top three every 5 seconds.
- **Packs fixes:** memory capture no longer double-counts retained inventory updates or creates phantom wheel rewards, with an idempotent startup repair migration; reward history cards sort Mythic → Common with subtle rarity borders.
- **Visual polish:** 8 bundled modern-frame card placeholders and a lightweight CSS loading spinner across the app; fixed Deck Library commander art thumbnails; Scryfall external links allowed.
- **Verification:** 461 tests passing (192 lib + 8 helper + 261 app), production builds on Linux, macOS and Windows.

---

## 📸 Screenshots Showcase

Every screenshot is an exact **1920×1080** capture from the production app. The new **Card Inspector — Full View** screenshot is from **v2.4.0**; the remaining workspace showcase retains the approved **v2.3.0** capture baseline. (Draft and Live Match HUD show the current no-draft/idle states and carry clarity watermarks; opponent names are blurred for privacy.)

### 🆕 Card Inspector — Full View (v2.4.0)

<p align="center">
  <img src="docs/screenshots/card_inspector.png" alt="Card Inspector — Full View" width="100%" />
</p>

| Dashboard | Match History |
| :---: | :---: |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Match History](docs/screenshots/match_history.png) |

| Ranked Ladder | Card Library — Card View |
| :---: | :---: |
| ![Ranked Ladder](docs/screenshots/ranked_ladder.png) | ![Card Library Card View](docs/screenshots/card_library_cards.png) |

| Card Library — Table View | Deck Library — Card View |
| :---: | :---: |
| ![Card Library Table View](docs/screenshots/card_library_table.png) | ![Deck Library Card View](docs/screenshots/deck_library_cards.png) |

| Deck Library — Table View | Packs & Rewards — Pack Openings |
| :---: | :---: |
| ![Deck Library Table View](docs/screenshots/deck_library_table.png) | ![Packs & Rewards](docs/screenshots/packs_openings.png) |

| Packs & Rewards — Pack & Card Reward History | Cosmetics — Overview |
| :---: | :---: |
| ![Pack & Card Reward History](docs/screenshots/packs_reward_history.png) | ![Cosmetics Overview](docs/screenshots/cosmetics_overview.png) |

| Cosmetics — Avatars | Cosmetics — Titles |
| :---: | :---: |
| ![Cosmetics Avatars](docs/screenshots/cosmetics_avatars.png) | ![Cosmetics Titles](docs/screenshots/cosmetics_titles.png) |

| Achievements — Card View | Achievements — Table View |
| :---: | :---: |
| ![Achievements Card View](docs/screenshots/achievements_cards.png) | ![Achievements Table View](docs/screenshots/achievements_table.png) |

| Achievements — Arena Tab | Leaderboards |
| :---: | :---: |
| ![Achievements Arena](docs/screenshots/achievements_arena.png) | ![Leaderboards](docs/screenshots/leaderboards.png) |

| Leaderboards — Highest Single-Hit Strike Top 25 | Draft Workspace |
| :---: | :---: |
| ![Leaderboard Top 25 Modal](docs/screenshots/leaderboards_single_hit_modal.png) | ![Draft Workspace](docs/screenshots/draft.png) |

| Live Match HUD (Idle Screen) | Settings — General & Behavior |
| :---: | :---: |
| ![Live Match HUD Idle](docs/screenshots/live_hud_idle.png) | ![Settings General & Behavior](docs/screenshots/settings_general.png) |

---

## ✨ Features at a Glance

- 🖼️ **Classic & Modern Frame Backgrounds + Frame Darkness**: Seamless 2048px WUBRG frame textures, per-color brightness normalization, Random/Preset/No Image modes, and an independent 0/25/50/75% darkness overlay.
- 🧊 **Unified Translucent Interface**: Shared sidebar-baseline surfaces (`--rt-panel`), standardized modal/dropdown/tooltip styling, normalized selected/unselected tabs, and centered readable Settings.
- ⚡ **Cached Live Leaderboards**: Instant snapshot loads, revision-aware background refresh, animated rank moves with green/red arrows left of artwork, NEW/value-change badges, persistent row highlights until leaving the page, and manual refresh.
- 🎨 **Authentic MTG Visual Aesthetic**: Sharp geometry (`rounded-none`), official **Beleren Bold** & **Plantin MTG** typography, authentic `mana-font` and `keyrune` icons, and five mana color-identity themes.
- 🃏 **Live Draft Helper (Public Beta)**: 17Lands CC BY 4.0 ratings with an in-app **Dataset Browser**, pick spotlights, Live Draft Overlay, Multi-Build 40-Card Deck Builder, Pick-by-Pick Replay, and automatic Draft match W-L / trophy linkage.
- 📦 **Packs & Rewards**: Unopened pack shelf, wildcard wheels/vault/golden progress, reward-inclusive stacked charts, card rarity/color/type breakdowns, Top Pulls, and tabbed **Pack & Card Reward History** with in-game cosmetic reward focus.
- 🎨 **Cosmetics**: MTGA-style equipped Overview (Companion, Card Sleeve, Avatar, Title, Stickers, Emotes), separate tabs, local asset Synchronize Cosmetics, and blurred-backdrop Previewer.
- 🏅 **Collection Completion & Arena Achievements**: Set completion gallery with progress rings and detail modal; localized Arena achievement categories with collapsible groups and completion fills.
- 🏆 **Global Card Achievements & Trophy Case**: 26 custom badges across 8 categories with 6-tier progression, MVP card previews, drill-down rosters, and animated card/table views.
- 📊 **Dashboard & Match Analytics**: Customizable multi-page Bento dashboard, time-series win-rate trends, format breakdown, fun facts, active quests, economy/inventory, wildcards/vault, and Mastery Pass widgets.
- 🔍 **Match History & Full Match Inspector**: Advanced commander/card autocomplete filters, dedicated commander columns, Cards Logged and Match Play Timeline views with London mulligan replay.
- 🎴 **Deck Library & Card Library**: True Decklist capture and MTGA UUID sync, 3-column Deck Inspector, full-card grid + table views, modular **Card Inspector** with Single/Double/Triple layouts, Draft Analytics, Combat & Play Stats, mechanic reminders, previous/next navigation and Smart fold defaults, plus optional **Live Library Sync** for exact collection/economy/rank/quest data with snapshot rollback.
- 🧭 **Draft Dataset Browser & Ranked Time-Axis**: browse/download 17Lands datasets on demand (including missing sets), and view Ranked Ladder progression on a true season time axis with transparent rolling windows.
- ⚔️ **Live Match HUD & Deck Tracker Overlay**: Real-time life/combat feed, timeline, floating deck tracker with hypergeometric draw odds, sorting and card previews.
- 🍏 **Cross-Platform**: Native Linux, macOS and Windows builds; Linux packages include `rhystic-memread` for Live Library Sync.

---

## 📜 Release History

- **[v2.5.0](docs/releases/v2.5.0.md)** — One-Click In-App Updates & Official Homepage: signed single-click updater, auto-updating Linux AppImage, macOS/Windows update artifacts, Settings → About update center, and the official GitHub Pages homepage.
- **[v2.4.1](docs/releases/v2.4.1.md)** — Packs & Rewards memory-capture hotfix: records repeated identical pack openings reliably and hardens quest/Live Library Sync resilience.
- **[v2.4.0](docs/releases/v2.4.0.md)** — Card Inspector Overhaul & Community Feedback: rebuilt Card Inspector, Draft Analytics, Combat & Play Stats, Smart defaults, 17Lands Dataset Browser, Ranked Ladder time-axis and Packs fixes.
- **[v2.3.0](docs/releases/v2.3.0.md)** — A New Look & Live Leaderboards: frame backgrounds, unified surfaces, cached leaderboards with live change animations, settings readability, reward/history fixes.
- **[v2.2.1](docs/releases/v2.2.1.md)** — Packs & Rewards polish, tabbed Pack & Card Reward History, cosmetic in-game reward capture.
- **v2.2.0** — MTGA-style Cosmetics Showcase & Previewer, Synchronize Cosmetics, Packs & in-game rewards overhaul.
- **v2.1.0** — Packs & Rewards with memory capture, Cosmetics gallery, Collection Completion, Arena Achievements, Mastery XP Calculator.
- **v2.0.0** — The Live Draft Helper (Public Beta), Live Draft Overlay, 40-Card Deck Builder & Pick-by-Pick Replay.
- **v1.10.x** — Live Library Sync (read-only Linux memory reader), Mastery Pass schedules, dynamic set theming, Ranked Ladder.

See the full [Changelog](docs/CHANGELOG.md) for detailed notes on every release.

---

## 🚀 Quick Start & Installation

### Option 1: One-Line Installer (Recommended — Linux AppImage, Auto-Updating)

Run the automated installer in your terminal. On Linux it fetches the latest release AppImage, installs it with the bundled `rhystic-memread` helper, creates the launcher icon/desktop entry, and enables signed in-app updates:

```bash
curl -fsSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash
```

_(Alternatively using `wget`: `wget -qO- https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash`)_

The installer places the AppImage at `~/.local/bin/rhystic-tracker.AppImage`, creates a `rhystic-tracker` launcher wrapper in `~/.local/bin/`, registers high-resolution application icons into `~/.local/share/icons/`, and creates the desktop entry so Rhystic Tracker appears in your application launcher (**GNOME**, **Pop Launcher**, **Cosmic**, **Rofi**, **Wofi**, **KDE Plasma**).

- **In-app updates:** Linux AppImage, Windows NSIS setup and the macOS app bundle update themselves from signed GitHub Releases. Use the update banner (**Update Now**) or **Settings → About & Updates → Check for Updates**. Test Environment builds never update or overwrite production binaries.
- **X11/Wayland:** the launcher wrapper sets `GDK_BACKEND=x11` and `WEBKIT_DISABLE_COMPOSITING_MODE=1` so the app works on both X11 and Wayland sessions (via XWayland).
- **Older releases:** if the latest release has no AppImage asset yet, `install.sh` falls back to the legacy tarball automatically.

> **Linux package channels:** Rhystic Tracker is not published in any OS package repository yet. Use the installer/AppImage, direct GitHub Releases downloads, or build from source.

### Option 2: Manual Download from GitHub Releases

- **Linux (`x86_64`) — Auto-Updating AppImage (Recommended):**
  1. Download `rhystic-tracker-linux-x86_64.AppImage` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest) and make it executable (`chmod +x rhystic-tracker-linux-x86_64.AppImage`).
  2. Run it directly, or use the one-line installer above for desktop integration. In-app updates are supported and replace the AppImage in place.
  3. **Legacy tarball (manual updates only):** `rhystic-tracker-linux-x86_64.tar.gz` is still published. Extract it and run `./install.sh`; this installs the raw binary and does not auto-update — migrate to the AppImage for one-click updates.

- **macOS (Universal - Apple Silicon & Intel)**:
  1. Download `rhystic-tracker-macos-universal.dmg` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
  2. Open the `.dmg` and drag **Rhystic Tracker** to your **Applications** folder.
  3. *First launch Gatekeeper approval*: Right-click (or Control-click) **Rhystic Tracker** in Applications, select **Open**, and confirm **Open** (the app is ad-hoc signed for updates but not notarized yet).
  4. In-app updates are supported via the signed updater bundle.

- **Windows (`x86_64`)** — *(Community Verified / CI Built)*:
  1. Download `rhystic-tracker-windows-setup.exe` (recommended — supports signed in-app updates) or the portable `rhystic-tracker-windows-x86_64.zip` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
  2. Run the setup installer (or extract the `.zip` archive) and launch `rhystic-tracker.exe`.
  3. **SmartScreen:** installers are not Authenticode-signed yet, so Windows may show “Unknown publisher” → **More info → Run anyway**.
  > **⚠️ Windows Community Release Note**: Windows binaries are built automatically via GitHub Actions CI from our cross-platform codebase. Since primary development and testing takes place on Linux, Windows releases have not undergone direct local QA. If you discover any bugs or path issues on Windows, please report them on [GitHub Issues](https://github.com/Balthazzahr/Rhystic-Tracker/issues)!

---

### Option 3: Build from Source

If you prefer to compile from source or clone the repository:

#### 1. Install System Dependencies

Rhystic Tracker uses Tauri v2, which requires WebKitGTK and standard GTK3 build libraries on Linux.

**Debian / Ubuntu / Pop!\_OS / Linux Mint:**

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev build-essential curl wget file libssl-dev libjavascriptcoregtk-4.1-dev nodejs npm
```

**Arch Linux / Omarchy / Manjaro:**

```bash
sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget openssl appmenu-gtk-module libappindicator-gtk3 librsvg nodejs npm
```

**Fedora / RHEL:**

```bash
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel openssl-devel @development-tools nodejs npm
```

**macOS:**

```bash
xcode-select --install
```

#### 2. Install Node.js & Rust (if not already installed)

- [Node.js](https://nodejs.org/) (v18+)
- [Rust](https://www.rust-lang.org/tools/install): `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`

#### 3. Clone, Build, and Install

```bash
# Clone the repository
git clone https://github.com/Balthazzahr/Rhystic-Tracker.git
cd Rhystic-Tracker

# Install dependencies and build self-contained release app
npm install
npm run build:app

# Run installer to place binary and desktop shortcuts
./install.sh
```

---

### 📦 Runtime Dependencies (For Pre-built Binaries)

If running the pre-built release binary on a minimal or newly installed Linux system, ensure the WebKitGTK 4.1 runtime is present:

- **Pop!\_OS / Ubuntu / Debian:** `sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1`
- **Arch Linux:** `sudo pacman -S webkit2gtk-4.1 libappindicator-gtk3`
- **Fedora:** `sudo dnf install webkit2gtk4.1 libappindicator-gtk3`

---

### 🖥️ Wayland / Steam Deck Note

Rhystic Tracker requires **X11** or **XWayland**. The desktop launcher installed by `install.sh` automatically sets `GDK_BACKEND=x11`, so it works on both X11 and Wayland sessions out of the box. If you launch the binary directly from a terminal on a Wayland-only session, prepend the env var:

```bash
GDK_BACKEND=x11 rhystic-tracker
```

---

### 🗑️ Uninstall

```bash
rm ~/.local/bin/rhystic-tracker \
   ~/.local/bin/rhystic-memread \
   ~/.local/share/applications/rhystic-tracker.desktop \
   ~/.local/share/icons/hicolor/512x512/apps/rhystic-tracker.png
```

Your match data in `~/.config/rhystic-tracker/rhystic.db` is preserved and can be backed up or deleted separately.

---

## 🤝 Contributors & Acknowledgements

- **Alexandra Østermark ([@cramt](https://github.com/cramt))** — originated the Linux memory-reading approach and contributed the first `rhystic-memread` prototype, Mono runtime traversal, and collection-sync foundations in PR #22. That work is the foundation of **Live Library Sync** in v1.10.0.
- **[17Lands](https://www.17lands.com/public_datasets)** — for publishing open **CC BY 4.0** Limited public data sets that make local-first, community-friendly draft analytics possible.
- Everyone who reported bugs, tested builds, opened PRs, and shared feedback — thank you for helping make Rhystic Tracker better.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
