<p align="center">
  <img src="docs/assets/RhysticTrackerLogo.svg" alt="Rhystic Tracker Logo" width="540" />
</p>

<p align="center">
  <strong>The open-source, local-first companion and combat analytics engine for Magic: The Gathering Arena on Linux, macOS & Windows.</strong>
</p>

<p align="center">
  <a href="https://github.com/Balthazzahr/Rhystic-Tracker/releases"><img src="https://img.shields.io/badge/version-2.3.0-38BDF8?style=flat-square&logo=git" alt="Version 2.3.0" /></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows%20%7C%20Steam%20Deck-1793D1?style=flat-square&logo=linux" alt="Cross-Platform" />
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%7C%20Rust%20%7C%20React-24C8D8?style=flat-square&logo=tauri" alt="Tauri" />
  <img src="https://img.shields.io/badge/database-SQLite-003B57?style=flat-square&logo=sqlite" alt="SQLite" />
  <img src="https://img.shields.io/badge/license-MIT-emerald?style=flat-square" alt="License MIT" />
</p>

<p align="center">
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

## ✨ New in v2.3.0 — A New Look & Live Leaderboards

**Rhystic Tracker 2.3** is a major visual, performance and polish milestone: a unified translucent interface, all-new Classic & Modern frame backgrounds, instant cached Leaderboards with live movement animations, readable Settings, and a round of reliability fixes.

### 🖼️ Classic & Modern Frame Backgrounds
- **Classic Frame (1993 Alpha/Beta)** and **Modern Frame (M15/2015)** wallpaper modes, using 12 bundled seamless 2048×2048 WebP textures (White, Blue, Black, Red, Green + fallback) with per-color brightness normalization so every theme stays legible.
- **Dedicated Frame Darkness selector** (`Full Bright`, `25%`, `50%`, `75%`, default `50%`), independent from Glass Opacity, plus the existing Random, Preset and No Image modes.
- **Unified Translucent Surface System** built around `--rt-panel`, the exact sidebar baseline (theme mantle at 92% alpha). Every page panel, modal, dropdown, tooltip, table shell and tab now shares consistent **inset**, **elevated** and **near-opaque** tiers.
- **Clear Tab Hierarchy Everywhere:** selected tabs get a bright wash and border; unselected tabs are darker and more transparent than the page baseline — normalized across Card Library, Deck Library, Packs & Rewards, Cosmetics, Achievements, Leaderboards, Draft, Settings and view toggles.
- **Live Match HUD watermark** brightened; **Settings** now centers its content column and scales typography up across every tab, dropdown and dialog.
- **Focused Polish:** Card Library / Deck Library card views and Rhystic Achievements card view no longer draw an unnecessary outer background layer (individual achievement cards keep their own panel background); Cosmetics overview hover backgrounds are removed, the avatar name floats above the hero artwork, and the Titles plaque sits lower in its panel.

### ⚡ Instant Leaderboards with Live Change Animations
- **Persistent SQLite Snapshot Cache:** Leaderboards paint the last saved snapshot instantly on open. Cheap data-revision triggers on matches, impactful cards, turn events and card metadata let revisits skip the heavy 8-query recompute entirely when nothing changed.
- **Background Review & Racing-Style Movement:** When records change, rows slide into their new positions and stay highlighted in green (risers) or red (fallers) with **▲ / ▼** rank badges in a dedicated slot to the left of the card artwork, **NEW ▲** badges for new entrants, and **+/-** value-change pills. The arrows and row highlight persist until you leave the Leaderboards page and return, when the updated snapshot takes over cleanly.
- **Snapshot status chip + manual Refresh button** in the toolbar; the expanded **Top 25** modal animates live too; dashboard leaderboard widgets share a separate `live` cache slot so they never consume the page's pending animation.

### 🎁 Reward History, Cosmetics & Reliability
- **Reward Capture & History:** In-game card, wildcard and cosmetic rewards are captured with collision-proof keys and shown alongside pack openings in **Pack & Card Reward History**, with day-grouped sections, horizontal reward tiles, 5 entries/page and click-through focus into Cosmetics.
- **Fixed Achievements Resize Crash:** Replaced an inline callback ref in the Rhystic Achievements card view with a stable `ResizeObserver` callback ref, eliminating the React error #185 (maximum update depth) loop when resizing the window.
- **Verification:** 444 Rust tests passing (189 lib + 8 helper + 247 app), production builds passing on Linux, macOS and Windows.

---

## 📸 Screenshots Showcase

Every screenshot below is an exact **1920×1080** capture from the production **v2.3.0** build. (Draft and Live Match HUD show the current no-draft/idle states and carry clarity watermarks; opponent names are blurred for privacy.)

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
- 🃏 **Live Draft Helper (Public Beta)**: 17Lands CC BY 4.0 ratings, pick spotlights, Live Draft Overlay, Multi-Build 40-Card Deck Builder, Pick-by-Pick Replay, and automatic Draft match W-L / trophy linkage.
- 📦 **Packs & Rewards**: Unopened pack shelf, wildcard wheels/vault/golden progress, reward-inclusive stacked charts, card rarity/color/type breakdowns, Top Pulls, and tabbed **Pack & Card Reward History** with in-game cosmetic reward focus.
- 🎨 **Cosmetics**: MTGA-style equipped Overview (Companion, Card Sleeve, Avatar, Title, Stickers, Emotes), separate tabs, local asset Synchronize Cosmetics, and blurred-backdrop Previewer.
- 🏅 **Collection Completion & Arena Achievements**: Set completion gallery with progress rings and detail modal; localized Arena achievement categories with collapsible groups and completion fills.
- 🏆 **Global Card Achievements & Trophy Case**: 26 custom badges across 8 categories with 6-tier progression, MVP card previews, drill-down rosters, and animated card/table views.
- 📊 **Dashboard & Match Analytics**: Customizable multi-page Bento dashboard, time-series win-rate trends, format breakdown, fun facts, active quests, economy/inventory, wildcards/vault, and Mastery Pass widgets.
- 🔍 **Match History & Full Match Inspector**: Advanced commander/card autocomplete filters, dedicated commander columns, Cards Logged and Match Play Timeline views with London mulligan replay.
- 🎴 **Deck Library & Card Library**: True Decklist capture and MTGA UUID sync, 3-column Deck Inspector, full-card grid + table views, Card Inspector with lifetime stats, and optional **Live Library Sync** for exact collection/economy/rank/quest data with snapshot rollback.
- ⚔️ **Live Match HUD & Deck Tracker Overlay**: Real-time life/combat feed, timeline, floating deck tracker with hypergeometric draw odds, sorting and card previews.
- 🍏 **Cross-Platform**: Native Linux, macOS and Windows builds; Linux packages include `rhystic-memread` for Live Library Sync.

---

## 📜 Release History

- **[v2.3.0](docs/releases/v2.3.0.md)** — A New Look & Live Leaderboards: frame backgrounds, unified surfaces, cached leaderboards with live change animations, settings readability, reward/history fixes.
- **[v2.2.1](docs/releases/v2.2.1.md)** — Packs & Rewards polish, tabbed Pack & Card Reward History, cosmetic in-game reward capture.
- **v2.2.0** — MTGA-style Cosmetics Showcase & Previewer, Synchronize Cosmetics, Packs & in-game rewards overhaul.
- **v2.1.0** — Packs & Rewards with memory capture, Cosmetics gallery, Collection Completion, Arena Achievements, Mastery XP Calculator.
- **v2.0.0** — The Live Draft Helper (Public Beta), Live Draft Overlay, 40-Card Deck Builder & Pick-by-Pick Replay.
- **v1.10.x** — Live Library Sync (read-only Linux memory reader), Mastery Pass schedules, dynamic set theming, Ranked Ladder.

See the full [Changelog](docs/CHANGELOG.md) for detailed notes on every release.

---

## 🚀 Quick Start & Installation

### Option 1: One-Line Installer (Recommended)

Run the automated installer in your terminal. It automatically fetches the latest release, installs the binary, registers the application icon, and sets up your desktop launcher:

```bash
curl -sSL https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash
```

_(Alternatively using `wget`: `wget -qO- https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/main/install.sh | bash`)_

The installer copies the binary to `~/.local/bin/rhystic-tracker`, registers high-resolution application icons into `~/.local/share/icons/`, and creates the desktop entry so Rhystic Tracker appears immediately in your application launcher (**GNOME**, **Pop Launcher**, **Cosmic**, **Rofi**, **Wofi**, **KDE Plasma**).

> **Note:** `install.sh` automatically sets `GDK_BACKEND=x11` in the desktop launcher so the app works correctly on both X11 and Wayland sessions (via XWayland).

### Option 2: Arch Linux (AUR)

For **Arch Linux**, **Omarchy**, **CachyOS**, **Manjaro**, and **EndeavourOS** users:

```bash
# Install pre-compiled binary package
yay -S rhystic-tracker-bin
# or build latest from git master
yay -S rhystic-tracker-git
```

*(Or build manually using `makepkg -si` inside `packaging/aur/rhystic-tracker-bin/`)*

### Option 3: Manual Download from GitHub Releases

- **Linux (`x86_64`)**:
  1. Download `rhystic-tracker-linux-x86_64.tar.gz` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
  2. Extract and run `./install.sh`:
     ```bash
     tar -xzf rhystic-tracker-linux-x86_64.tar.gz
     ./install.sh
     ```

- **macOS (Universal - Apple Silicon & Intel)**:
  1. Download `rhystic-tracker-macos-universal.dmg` from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
  2. Open the `.dmg` and drag **Rhystic Tracker** to your **Applications** folder.
  3. *First launch Gatekeeper bypass*: Right-click (or Control-click) **Rhystic Tracker** in Applications, select **Open**, and confirm **Open**.

- **Windows (`x86_64`)** — *(Community Verified / CI Built)*:
  1. Download `rhystic-tracker-windows-setup.exe` (or `rhystic-tracker-windows-x86_64.zip`) from [GitHub Releases](https://github.com/Balthazzahr/Rhystic-Tracker/releases/latest).
  2. Run the setup installer (or extract the `.zip` archive) and launch `rhystic-tracker.exe`.
  > **⚠️ Windows Community Release Note**: Windows binaries are built automatically via GitHub Actions CI from our cross-platform codebase. Since primary development and testing takes place on Linux, Windows releases have not undergone direct local QA. If you discover any bugs or path issues on Windows, please report them on [GitHub Issues](https://github.com/Balthazzahr/Rhystic-Tracker/issues)!

---

### Option 4: Build from Source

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
