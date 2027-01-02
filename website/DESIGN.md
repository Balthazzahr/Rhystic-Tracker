# Rhystic Tracker Website — Design System (`DESIGN.md`)

> Status: **Proposed (Step 1)** — awaiting green light before refactoring `website/`.  
> Sources of truth: `DESIGN_SYSTEM.md`, `src-tauri/src/theme.rs`, `src/index.css`, `src/utils/frameBackgrounds.ts`, and the 21 approved `1920×1080` production captures in `docs/screenshots/`.

---

## 1. Design Direction & Identity Shift

- **Primary visual anchor:** Rhystic Tracker's own desktop UI — sharp corners, matte translucent ink panels, Classic 1993 Alpha/Beta and Modern M15 card-frame textures, restrained WUBRG accents, and real unretouched screenshots.
- **Craft references:** **Linear** and **Raycast** for calm dark-mode hierarchy, tight typography, and letting real UI carry the page; **Scryfall** for fast, uncluttered card-utility clarity and tabular data density. Noticeably calmer and sharper than esports-style trackers (Untapped.gg, 17Lands).
- **What we are removing from the current site:**
  - Generic dark-gold SaaS accents (`#E5C678` everywhere) → replaced with the app's **Blue (Progress) `#4A7FA3`** default palette + switchable **WUBRG** mana themes.
  - Radial blur glow blobs (`hero-glow-*`) → replaced with real `2048px` **Classic 1993 / Modern M15** card-frame textures and a calibrated `50%` black scrim + `42%` radial vignette.
  - Fake macOS traffic-light window bars → replaced with Rhystic Tracker's sharp `1px`-bordered frame and top accent rule (no decorative window chrome).
  - Cookie-cutter 3-column SVG icon-card grids → replaced with varied asymmetric editorial splits, hairline spec ledgers, and an interactive filterable screenshot archive.
  - Emoji category icons on `community.html` and generic inline SVGs → replaced with authentic **`mana-font`** and **`keyrune`** glyphs.
  - Glassmorphism / `backdrop-filter` blur cards → replaced with matte `92%`-alpha ink panels matching `--rt-panel` in the desktop app.

---

## 2. Typography & Font Pairing

No Inter, Roboto, or system defaults for the marketing site. Every role has a distinct voice:

| Role | Family | Weight / Style | Sizing & Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Display & Brand** | `Beleren` *(bundled `beleren-bold.woff`)* | `700` | Hero: `clamp(36px, 4.4vw, 54px)`, `-0.015em`. App section headers: `22px–28px` uppercase, `+0.10em` to `+0.12em` | Wordmark, hero headline, major section anchors **only** (matches `DESIGN_SYSTEM.md` §4). Never used for body text, small cards, or numbers. |
| **Body & UI Sans** | `IBM Plex Sans` | `400, 500, 600, 700` | Body: `15px–16px`, line-height `1.6`. Micro-labels (`rt-label`): `11px` uppercase, `600`, `+0.08em` | Prose, navigation, tabs, buttons, specs, FAQ, discussion summaries. |
| **Data, Code & Meta** | `JetBrains Mono` | `400, 500, 600, 700` | `11.5px–14px`, mandatory `tabular-nums lining-nums` | Version chip, win rates, pack counts, match records, CLI install commands, timestamps, reply counts. |
| **Editorial / Lore** | `MPlantin` *(bundled `mplantin.woff`)* | `400` / italic | `14px–15.5px`, line-height `1.55` | Sparingly for short MTG flavor footnotes and colophon/attribution notes. |

### Iconography
- **`mana-font`** (`mana.woff2` from `node_modules/mana-font/fonts/`) — exact glyphs from Rhystic Tracker's sidebar and UI:
  - Dashboard: `ms-ability-party` · Match History: `ms-battle` · Card Library: `ms-library`
  - Deck Library: `ms-ability-adventure` · Achievements: `ms-ability-duels-renowned` · Leaderboards: `ms-ability-kicker`
  - Live Match HUD: `ms-instant` · Draft: `ms-conspiracy` · Settings: `ms-ability-prototype`
  - Theme selector pips: `ms-w`, `ms-u`, `ms-b`, `ms-r`, `ms-g`
- **`keyrune`** (`keyrune.woff2` from `src/assets/keyrune/`) — set symbols where set metadata appears.
- Zero generic stock icons as decoration; zero emoji bullets anywhere on the site (including `community.html`).

### Privacy & Self-Hosting Recommendation
- **Recommended:** Self-host `.woff2` files for `IBM Plex Sans` and `JetBrains Mono` alongside the already-local `Beleren`, `MPlantin`, `mana-font`, and `keyrune` fonts under `_site/assets/fonts/` at stage time. That preserves **zero third-party CDN requests** on the website, matching the app's zero-telemetry promise. *(Open check for Step 2: confirm self-hosted WOFF2 vs Google Fonts link.)*

---

## 3. Colour Palette, Card-Frame Textures & CSS Tokens

Exact values mirrored from `src-tauri/src/theme.rs`, `src/index.css`, and `src/utils/frameBackgrounds.ts`. One restrained mana accent at a time — never purple/indigo/rainbow gradients or neon glows.

```css
/* Default theme: Blue (Progress) + Classic 1993 frame */
:root,
[data-theme="blue"] {
  --rt-base: #0F1317;
  --rt-mantle: #14191E;
  --rt-surface: #1B222A;
  --rt-border: #27333F;
  --rt-border-soft: rgba(255, 255, 255, 0.08);
  --rt-text: #F4F4F6;
  --rt-subtext: #9297A0;
  --rt-muted: #6E7681;
  --rt-accent: #4A7FA3;
  --rt-accent-hover: #6097BC;

  /* Matte translucent ink panels (matches desktop app; no backdrop-filter blur) */
  --rt-panel: rgba(20, 25, 30, 0.92);
  --rt-panel-solid: rgba(20, 25, 30, 0.97);
  --rt-panel-inset: rgba(0, 0, 0, 0.28);
  --rt-panel-elevated: rgba(255, 255, 255, 0.055);
  --rt-tab-unselected: rgba(0, 0, 0, 0.34);
  --rt-tab-unselected-hover: rgba(0, 0, 0, 0.20);
  --rt-tab-selected: rgba(255, 255, 255, 0.17);
  --rt-tab-selected-border: rgba(255, 255, 255, 0.34);

  /* Semantic accents (data & rarity only — never decorative glow) */
  --rt-green: #4A7856;
  --rt-red: #B8503A;
  --rt-gold: #D4A237;
  --rt-mythic: #D97736;

  /* Geometry & Layout */
  --radius: 0px;
  --header-h: 56px;
  --container-max: 1240px;
  --stage-max: 1280px;
  --frame-darkness: 0.50;
  --frame-vignette: 0.42;

  /* Fonts */
  --font-display: 'Beleren', Georgia, serif;
  --font-sans: 'IBM Plex Sans', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;
  --font-lore: 'MPlantin', Georgia, serif;
}

/* Switchable WUBRG themes (exact theme.rs values) */
[data-theme="white"] {
  --rt-base: #131313; --rt-mantle: #181817; --rt-surface: #21211F; --rt-border: #32312D;
  --rt-text: #F5F3EC; --rt-subtext: #9B988E; --rt-accent: #E8E2CC; --rt-accent-hover: #F4EEDB;
  --rt-panel: rgba(24, 24, 23, 0.92); --rt-panel-solid: rgba(24, 24, 23, 0.97);
}
[data-theme="black"] {
  --rt-base: #0D0E10; --rt-mantle: #131417; --rt-surface: #1A1C20; --rt-border: #282B32;
  --rt-text: #F4F4F6; --rt-subtext: #8E9299; --rt-accent: #6B7280; --rt-accent-hover: #9CA3AF;
  --rt-panel: rgba(19, 20, 23, 0.92); --rt-panel-solid: rgba(19, 20, 23, 0.97);
}
[data-theme="red"] {
  --rt-base: #141010; --rt-mantle: #1A1414; --rt-surface: #241B1B; --rt-border: #372727;
  --rt-text: #F5F4F4; --rt-subtext: #9B9090; --rt-accent: #B8503A; --rt-accent-hover: #D0644C;
  --rt-panel: rgba(26, 20, 20, 0.92); --rt-panel-solid: rgba(26, 20, 20, 0.97);
}
[data-theme="green"] {
  --rt-base: #0F1310; --rt-mantle: #141915; --rt-surface: #1B231D; --rt-border: #27342B;
  --rt-text: #F4F5F4; --rt-subtext: #909892; --rt-accent: #4A7856; --rt-accent-hover: #5E946E;
  --rt-panel: rgba(20, 25, 21, 0.92); --rt-panel-solid: rgba(20, 25, 21, 0.97);
}

/* Tactile card-frame background layer */
[data-frame="classic"][data-theme="blue"]  { --rt-frame-img: url('assets/backgrounds/classic_frame_blue.webp'); }
[data-frame="modern"][data-theme="blue"]   { --rt-frame-img: url('assets/backgrounds/modern_frame_blue.webp'); }
/* ...same mapping for white, black, red, green (10 WebP tiles total). */
```

### Frame Texture & Darkness Rules
- Tiles come directly from `src/assets/backgrounds/{classic,modern}_frame_{white,blue,black,red,green}.webp` (`2048px`, repeating, `center top`).
- Layered exactly like `BlurredCardBackground.tsx`: base fallback colour → repeating WebP texture → solid black scrim at `0.50` opacity → radial edge vignette (`rgba(0,0,0,0) 42% → rgba(0,0,0,0.42) 100%`).
- An interactive **Classic 1993 / Modern M15** toggle and **W / U / B / R / G** mana pips live in the header (persisted in `localStorage`) so visitors immediately experience the app's signature frame/mana theming. *(Open check for Step 2: confirm header placement.)*

---

## 4. Layout Rhythm, Geometry & Spacing

- **Max widths:** `--container-max: 1240px` (`24px` mobile / `32px` desktop gutters); primary app preview stage and screenshot lightbox expand to `--stage-max: 1280px`.
- **Corner radius:** `0px` everywhere. Zero rounded pill cards, zero rounded pill buttons.
- **Borders & surface discipline:**
  - Outer panel edges: `1px solid var(--rt-border)`.
  - Internal dividers / ledger rows: `1px solid var(--rt-border-soft)`.
  - Active accent cues: `2px`–`3px` solid top or left bar in `var(--rt-accent)` (mirroring the app's active sidebar item and Card Inspector modal top bar).
  - **No box-in-a-box nesting:** content sits directly on `--rt-panel` or open background space, separated by whitespace and hairlines.
- **Spacing scale (`4px` base unit):** `4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96px`.
  - Section vertical padding: `72px` mobile / `96px` desktop.
  - Compact internal data density: `12px–16px` inside ledgers, toolbars, and tab strips.

### Section Cadence (`index.html`)
Varied layouts so no two adjacent bands repeat the same structure:

1. **Header (`56px`, solid `--rt-mantle`, `1px` bottom rule):** Rhystic emblem + Beleren wordmark · quiet nav (`Overview`, `Screens`, `Download`, `Community`, `Docs`) · Classic/Modern toggle + WUBRG mana pips · GitHub link. Collapses cleanly on mobile with keyboard-accessible menu.
2. **Hero + Interactive App Preview Stage:** Left-aligned editorial lead (`v2.5.0` mono tag, Beleren headline, understated player-to-player pitch, OS-detected primary download button + inline Linux `curl` one-liner) flowing straight into a full-width `1920×1080` interactive screenshot viewer switched via Rhystic's segmented tabs (`Dashboard`, `Card Inspector`, `Packs & Rewards`, `Ranked Ladder`, `Deck Library`, `Leaderboards`, `Match History`, `Cosmetics`, `Achievements`).
3. **Editorial Feature Splits (zero 3-column icon-card grids):**
   - **Card Inspector** — 60/40 image-left split (`card_inspector.png`) + hairline spec ledger (no boxed sub-cards).
   - **Packs, Rewards & Economy** — 40/60 reversed split with live toggle between `packs_openings.png` and `packs_reward_history.png`.
   - **Classic 1993 vs Modern M15 + Technical Feature Index** — interactive side-by-side frame swatch band showing the real texture switch, followed by a clean 2-column hairline ledger covering Match Analytics, Draft Helper & 17Lands, Live Library Sync *(Linux)*, Leaderboards, Achievements, Collection & Cosmetics, and Live Match HUD.
4. **Screen Archive (Filterable Editorial Contact Sheet):** Uses the broader set of approved production captures (`dashboard`, `match_history`, `ranked_ladder`, `card_library_cards`, `card_library_table`, `deck_library_cards`, `deck_library_table`, `packs_openings`, `packs_reward_history`, `cosmetics_overview`, `cosmetics_avatars`, `cosmetics_titles`, `achievements_cards`, `achievements_table`, `achievements_arena`, `leaderboards`, `leaderboards_single_hit_modal`, `draft`, `live_hud_idle`, `card_inspector`, `settings_general`) with Rhystic's borderless filter bar (`All`, `Matches & Ladder`, `Cards & Decks`, `Packs & Cosmetics`, `Trophies & HUD`, `Table Views`) and an asymmetric contact sheet opening into a Rhystic-style floating-header modal lightbox (keyboard `←/→/Esc`).
5. **Download & Signed In-App Updates:** Asymmetric split — left: OS-tabbed installer (`Linux` AppImage + copyable `install.sh`, `macOS` Universal DMG + Gatekeeper note, `Windows` NSIS Setup + Portable ZIP + SmartScreen note); right: concise technical brief on Minisign-verified single-click updates via **Settings → About & Updates** (live-match safe; disabled in Test Environment).
6. **FAQ & Community Q&A:** 2-column split — sticky heading + Community Q&A CTA on the left, clean hairline `<details>` rows on the right.
7. **Footer:** Restrained technical colophon — WotC Fan Content Policy, Scryfall, 17Lands CC BY 4.0, MIT license, repository links, subtle `MPlantin` colophon line.

### Community Page (`community.html`)
- Same header shell, Classic/Modern + WUBRG theme switcher, and `0px` matte panel system.
- Replace emoji category icons with **`mana-font`** glyphs.
- Discussion threads rendered as sharp hairline ledger rows with tabular reply/upvote counts and restrained `Answered` / `Needs answer` tags.

---

## 5. Copy, Motion & Technical Guardrails

- **Voice:** Written by a Magic player for Magic players — dry, specific, understated. Ban hype/filler words (*Unleash, Elevate, Next-generation, Seamless, Dominate the meta*).
- **Accuracy:**
  - Always refer to **Settings → About & Updates** (not "About").
  - Describe updates as **Minisign-signed artifacts** with a `latest.json` manifest containing signatures (not "signed latest.json").
  - Zero AUR mentions and zero claims of unlisted package managers.
  - Zero analytics or telemetry.
- **Motion:** Minimal and physical — `120ms–160ms ease` border, surface, and opacity transitions only. Zero bouncing elements, zero scroll-jacking, full `@media (prefers-reduced-motion: reduce)` compliance.
- **Contrast & Responsiveness:** Maintain AA+ contrast across all five WUBRG themes (especially `white` warm ivory `#E8E2CC` and `black` slate `#6B7280` accents), test desktop (`1440px`), tablet (`1024px`), and mobile (`390px`) with zero horizontal overflow.
- **Staging (for Step 3):** Update `scripts/stage_website.sh` to copy the 10 `classic_frame_*` / `modern_frame_*` WebP tiles, `mana.woff2` + trimmed CSS, self-hosted fonts, and all referenced approved screenshots from `docs/screenshots/`, while **excluding `DESIGN.md`** from `_site/`.
