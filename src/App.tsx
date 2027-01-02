import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Layers, 
  PanelLeftClose, 
  PanelLeftOpen, 
} from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ManaPip } from './components/ManaPip';
import { getCardStylePref } from './utils/cardStylePrefs';
import { cleanCardName } from './utils/cardImageCache';
import { SettingsView } from './components/SettingsView';
import { UpdateBanner } from './components/UpdateBanner';
import { useUpdater } from './hooks/useUpdater';
import { CardItem } from './components/CardBreakdown';
import { FullMatchInfoModal } from './components/FullMatchInfoModal';
import { OpponentH2HModal } from './components/OpponentH2HModal';
import { DeckDetailView } from './components/DeckDetailView';
import { DashboardView } from './components/DashboardView';
import { Dashboard2View } from './components/dashboard/Dashboard2View';
import { CardNameTooltip } from './components/CardNameTooltip';
import { CardImage } from './components/CardImage';
import { CardTrophyCaseModal } from './components/CardTrophyCaseModal';
import { AchievementsView } from './components/AchievementsView';
import { LeaderboardsView } from './components/LeaderboardsView';
import CollectionView from './components/CollectionView';
import { MatchHistoryView } from './components/MatchHistoryView';
import { RankedLadderView } from './components/RankedLadderView';
import { DeckLibraryView } from './components/DeckLibraryView';
import { PackOpeningsView } from './components/PackOpeningsView';
import { CosmeticsPanel } from './components/CosmeticsPanel';
import { LiveHUDView } from './components/LiveHUDView';
import { DraftView } from './components/draft/DraftView';
import { ensureFreshDraftRatings } from './utils/draftDatasets';
import { CardInspectorModal } from './components/CardInspectorModal';
import { FirstTimeSetupWizard } from './components/FirstTimeSetupWizard';
import { AvatarOnboardingModal } from './components/AvatarOnboardingModal';
import { LiveLibrarySyncWelcomeModal } from './components/LiveLibrarySyncWelcomeModal';
import { LiveSyncStatusIndicator } from './components/LiveSyncStatusIndicator';
import { BoosterPackGlyph, DraftCardsGlyph } from './components/common/SectionGlyphs';
import {
  WhatsNewModal,
  RHYSTIC_GITHUB_ISSUES_URL,
} from './components/WhatsNewModal';
import { NewSetReminderModal, DetectedSet } from './components/NewSetReminderModal';
import { ensureSetIconDataUrl, hasKeyruneGlyph } from './utils/setIconCache';
import { ensureSetTheme } from './utils/setThemeEngine';
import { NewAvatarReminderModal } from './components/NewAvatarReminderModal';
import { BlurredCardBackground } from './components/BlurredCardBackground';
import { MemoryStatsPanel } from './components/MemoryStatsPanel';
import logoImg from './assets/RhysticTrackerLogo.svg';
import symbolIcon from './assets/RhysticTrackerICON.svg';
import { APP_VERSION } from './version';
import { useModalEscape } from './utils/modalStack';

type CardNavItem = { card: any; isCommander: boolean };

const normalizeCardNavItems = (list: any[]): CardNavItem[] => {
  const items: CardNavItem[] = [];
  for (const raw of list || []) {
    if (!raw) continue;
    const isWrapper =
      raw.card &&
      typeof raw.card === 'object' &&
      raw.name === undefined &&
      raw.card_name === undefined &&
      raw.grp_id === undefined &&
      raw.primary_name === undefined;
    const card = isWrapper ? raw.card : raw;
    if (!card) continue;
    const name = card.name || card.card_name || card.primary_name;
    if (!name && !card.grp_id) continue;
    items.push({ card, isCommander: Boolean(raw.isCommander) });
  }
  return items;
};

const findCardNavIndex = (items: CardNavItem[], card: any): number => {
  if (!card) return -1;
  const grpId = Number(card.grp_id || 0);
  if (grpId > 0) {
    const byId = items.findIndex((e) => Number(e.card?.grp_id || 0) === grpId);
    if (byId >= 0) return byId;
  }
  const rawName = card.name || card.card_name || card.primary_name || '';
  const nameKey = cleanCardName(rawName).trim().toLowerCase();
  if (nameKey) {
    const byName = items.findIndex((e) => {
      const en = cleanCardName(
        e.card?.name || e.card?.card_name || e.card?.primary_name || ''
      )
        .trim()
        .toLowerCase();
      return en === nameKey;
    });
    if (byName >= 0) return byName;
  }
  return items.findIndex((e) => e.card === card);
};

// Renders a Nerd Font glyph (from the bundled NerdFontSymbols font) as an
// inline icon. `glyph` is one of the `.nf-*` classes defined in index.css.
const NerdIcon = ({ glyph, className = '', style }: { glyph: string; className?: string; style?: React.CSSProperties }) => (
  <i className={`nf ${glyph} ${className}`} style={style} aria-hidden="true" />
);

const PodiumIcon = ({ className = 'w-4 h-4', style }: { className?: string; style?: React.CSSProperties }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
  >
    <path d="M4 21v-7h4v7H4z" />
    <path d="M10 21V9h4v12h-4z" />
    <path d="M16 21v-4h4v4h-4z" />
  </svg>
);

const DEFAULT_SIDEBAR_ICONS: Record<string, string> = {
  dashboard: 'ms-ability-party',
  matches: 'ms-battle',
  ranked: 'ms-ability-ascend',
  collection: 'ms-library',
  decks: 'ms-ability-adventure',
  achievements: 'ms-ability-duels-renowned',
  leaderboards: 'ms-ability-kicker',
  live: 'ms-instant',
  draft: 'ms-conspiracy',
  pack_openings: 'custom-pack',
  cosmetics: 'ms-ability-constellation',
  settings: 'ms-ability-prototype',
};

// In-memory cache of Scryfall card JSON (keyed by card name) so repeated overlay
// opens don't re-hit the rate-limited API while the app is running.
const scryfallCardCache = new Map<string, any>();

// Normalize MTGA set codes to Scryfall set codes (e.g. DAR -> DOM)
export const normalizeScryfallSetCode = (code?: string | null): string => {
  if (!code) return '';
  const c = code.trim().toLowerCase();
  if (c === 'dar') return 'dom';
  if (c === 'arenasup') return 'spg';
  if (c === 'conf') return 'con';
  return c;
};

// Clean MTGA raw collector number strings (e.g. "'16'" -> "16", "0" -> "")
export const cleanCollectorNumber = (cn?: string | number | null): string => {
  if (cn === undefined || cn === null) return '';
  const s = String(cn).replace(/['"]/g, '').trim();
  return (s === '' || s === '0') ? '' : s;
};

// Key a printing uniquely by set + collector number (the dropdown value).
const printingKey = (p: any) => `${normalizeScryfallSetCode(p.set_code)}|${cleanCollectorNumber(p.collector_number)}`;

// Build the Scryfall image URL for a specific printing. The /cards/{set}/{cn}
// image endpoint resolves to that exact printing; fall back to the named URL
// (newest printing) when set/collector are missing OR the collector number is 0
// (many MTGA cache rows store 0, which Scryfall 404s on).
const scryfallPrintingImageUrl = (name: string, p?: any): string => {
  const setCode = normalizeScryfallSetCode(p?.set_code);
  const cn = cleanCollectorNumber(p?.collector_number);
  if (setCode && cn) {
    return `https://api.scryfall.com/cards/${encodeURIComponent(setCode)}/${encodeURIComponent(cn)}?format=image&version=normal`;
  }
  return `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=normal`;
};

export const formatMatchDuration = (seconds?: number): string => {
  if (!seconds || seconds <= 0) return '< 1m';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m}m`;
  return `${m}m ${s}s`;
};

// Converts a theme hex color into an rgba() string for the unified surface tokens.
const hexToRgba = (color: string, alpha: number): string => {
  const c = (color || '').trim();
  const hex = c.startsWith('#') ? c.slice(1) : c;
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return c || `rgba(21, 21, 24, ${alpha})`;
};

interface ManaTheme {
  id: string;
  name: string;
  is_dark: boolean;
  base: string;
  mantle: string;
  surface: string;
  border: string;
  text: string;
  subtext: string;
  accent: string;
  accent_hover: string;
  green: string;
  red: string;
  yellow: string;
  blue: string;
}

interface MatchRecord {
  match_id: string;
  timestamp: string;
  date_str: string;
  format_name: string;
  result: string;
  result_reason?: string;
  duration_seconds: number;
  turns: number;
  going_first: boolean;
  player_deck_name: string;
  player_commander_id?: number;
  player_life_end?: number;
  player_mulligans?: number;
  opponent_name?: string;
  opponent_commander_id?: number;
  opponent_mulligans?: number;
  opponent_life_end?: number;
  mana_curve?: number[];
  deck_colors?: string[];
  opponent_colors?: string[];
}

export default function App() {
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  // Responsive Breakpoints
  const SIDEBAR_BREAKPOINT = 900;

  // Manual Overrides (sidebar collapse persisted)
  const [isSidebarCollapsedManual, setIsSidebarCollapsedManual] = useState<boolean | null>(() => {
    const saved = localStorage.getItem('sidebarCollapsed');
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return null;
  });
  useEffect(() => {
    if (isSidebarCollapsedManual !== null) {
      localStorage.setItem('sidebarCollapsed', String(isSidebarCollapsedManual));
    }
  }, [isSidebarCollapsedManual]);

  // Navigation & Filter State: Respect defaultStartupTab from settings, falling back to 'dashboard'
  const [activeTab, setActiveTab] = useState<'dashboard' | 'matches' | 'ranked' | 'live' | 'draft' | 'decks' | 'pack_openings' | 'cosmetics' | 'collection' | 'achievements' | 'leaderboards' | 'settings'>(() => {
    const savedDefault = localStorage.getItem('defaultStartupTab');
    if (savedDefault && ['dashboard', 'matches', 'ranked', 'live', 'draft', 'decks', 'pack_openings', 'cosmetics', 'collection', 'achievements', 'leaderboards', 'settings'].includes(savedDefault)) {
      return savedDefault as any;
    }
    return 'dashboard';
  });
  useEffect(() => {
    localStorage.setItem('activeTab', activeTab);
  }, [activeTab]);

  // Reward → Cosmetics navigation focus (set when clicking a cosmetic reward in Packs & Rewards).
  const [cosmeticFocus, setCosmeticFocus] = useState<{
    kind: string;
    item_id: string;
    name?: string | null;
    art_id?: number | null;
    variant?: string | null;
    token: number;
  } | null>(null);
  const cosmeticFocusSeq = useRef(0);
  const openCosmeticFromReward = useCallback(
    (target: {
      kind: string;
      item_id: string;
      name?: string | null;
      art_id?: number | null;
      variant?: string | null;
    }) => {
      cosmeticFocusSeq.current += 1;
      setCosmeticFocus({ ...target, token: cosmeticFocusSeq.current });
      setActiveTab('cosmetics');
    },
    []
  );
  useEffect(() => {
    if (activeTab !== 'cosmetics') setCosmeticFocus(null);
  }, [activeTab]);

  // Allow overlay windows (e.g. Completed Draft Overlay) to jump straight back to the Draft tab
  useEffect(() => {
    const unlistenPromise = listen('navigate-to-draft', () => {
      setActiveTab('draft');
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, []);

  // Auto-open Live Draft Overlay once per real MTGA draft + auto-fetch 17Lands ratings for the active set
  const autoOpenedDraftIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    let mounted = true;
    const handleDraftUpdate = async () => {
      try {
        const state = await invoke<{
          phase: string;
          draft_id: string | null;
          set_code: string | null;
        }>('get_draft_state');
        if (!mounted || !state) return;
        if (state.set_code) {
          ensureFreshDraftRatings(state.set_code).catch(() => {});
        }
        const isRealLiveDraft =
          state.phase === 'drafting' &&
          Boolean(state.draft_id) &&
          !state.draft_id!.startsWith('sim-');
        if (
          isRealLiveDraft &&
          state.draft_id &&
          !autoOpenedDraftIdsRef.current.has(state.draft_id) &&
          localStorage.getItem('autoOpenDraftOverlay') !== 'false'
        ) {
          autoOpenedDraftIdsRef.current.add(state.draft_id);
          invoke('open_draft_overlay_window').catch(console.error);
        }
      } catch {
        // Ignore transient IPC errors on startup
      }
    };
    const unlistenPromise = listen('draft-state-updated', () => {
      handleDraftUpdate();
    });
    return () => {
      mounted = false;
      unlistenPromise.then((fn) => fn());
    };
  }, []);

  // Sidebar custom MTG icon selections
  const [sidebarIcons, setSidebarIcons] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('sidebarIcons');
      return saved ? { ...DEFAULT_SIDEBAR_ICONS, ...JSON.parse(saved) } : DEFAULT_SIDEBAR_ICONS;
    } catch {
      return DEFAULT_SIDEBAR_ICONS;
    }
  });

  const updateSidebarIcon = (tabId: string, iconClass: string) => {
    const updated = { ...sidebarIcons, [tabId]: iconClass };
    setSidebarIcons(updated);
    localStorage.setItem('sidebarIcons', JSON.stringify(updated));
  };

  // Deck Box Visual Flair state from Settings
  const [deckBoxFlair, setDeckBoxFlair] = useState(() => {
    return localStorage.getItem('deckBoxFlair') !== 'false';
  });
  useEffect(() => {
    const handleSettingsChange = () => {
      setDeckBoxFlair(localStorage.getItem('deckBoxFlair') !== 'false');
    };
    window.addEventListener('rhystic_settings_changed', handleSettingsChange);
    window.addEventListener('storage', handleSettingsChange);
    return () => {
      window.removeEventListener('rhystic_settings_changed', handleSettingsChange);
      window.removeEventListener('storage', handleSettingsChange);
    };
  }, []);

  // First-launch Splash Screen State (2.0s duration, instant dismiss)
  const [showSplash, setShowSplash] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setShowSplash(false);
    }, 2000);
    return () => clearTimeout(t);
  }, []);

  // One-time Avatar Feature Onboarding Modal
  const [showAvatarOnboarding, setShowAvatarOnboarding] = useState(false);
  useEffect(() => {
    const dismissed = localStorage.getItem('rhystic_avatar_onboarding_dismissed');
    if (!dismissed) {
      setShowAvatarOnboarding(true);
    }
  }, []);

  // New Avatars Reminder Modal
  const [showAvatarReminder, setShowAvatarReminder] = useState(false);
  const [avatarReminderData, setAvatarReminderData] = useState<{ cachedCount: number; bundleMtime: number }>({
    cachedCount: 0,
    bundleMtime: 0,
  });

  useEffect(() => {
    let cancelled = false;
    const checkNewAvatars = async () => {
      try {
        const status = await invoke<{
          new_avatars_available: boolean;
          client_detected: boolean;
          client_bundle_mtime: number;
          last_synced_mtime: number;
          cached_avatar_count: number;
        }>('check_new_avatars_status');

        if (cancelled) return;

        const dismissedMtime = Number(localStorage.getItem('rhystic_dismissed_avatar_bundle_mtime') || '0');
        if (
          status.new_avatars_available &&
          status.client_bundle_mtime > dismissedMtime
        ) {
          setAvatarReminderData({
            cachedCount: status.cached_avatar_count,
            bundleMtime: status.client_bundle_mtime,
          });
          setShowAvatarReminder(true);
        }
      } catch (err) {
        // Silently ignore if MTGA not installed or status check error
      }
    };

    const timer = setTimeout(checkNewAvatars, 3500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // One-time Live Library Sync Welcome Wizard (v1.10.0)
  const [showLiveSyncWelcome, setShowLiveSyncWelcome] = useState(false);
  useEffect(() => {
    const seen = localStorage.getItem('rhystic_live_sync_welcome_v1_10_seen');
    if (!seen) {
      setShowLiveSyncWelcome(true);
    }
  }, []);

  const handleDismissLiveSyncWelcome = () => {
    localStorage.setItem('rhystic_live_sync_welcome_v1_10_seen', 'true');
    setShowLiveSyncWelcome(false);
  };

  const handleOpenSettingsFromLiveSyncWelcome = () => {
    handleDismissLiveSyncWelcome();
    setActiveTab('settings');
  };

  // One-time What's New Splash Modal for v2.5.0 (in-app updates, AppImage, official homepage)
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  useEffect(() => {
    const seen = localStorage.getItem('rhystic_whats_new_2_5_0_seen');
    if (!seen) {
      setShowWhatsNew(true);
    }
  }, []);

  const handleDismissWhatsNew = () => {
    localStorage.setItem('rhystic_whats_new_2_5_0_seen', 'true');
    setShowWhatsNew(false);
  };

  const handleOpenCardLibraryFromWhatsNew = () => {
    handleDismissWhatsNew();
    setActiveTab('collection');
  };

  const handleOpenGitHubIssues = () => {
    invoke('open_external_url', { url: RHYSTIC_GITHUB_ISSUES_URL }).catch(console.error);
  };

  // Listen for navigation events from the system tray menu
  useEffect(() => {
    const unlisten = listen<string>('navigate-to-tab', (event) => {
      if (event.payload === 'live' || event.payload === 'dashboard' || event.payload === 'matches' || event.payload === 'decks' || event.payload === 'collection' || event.payload === 'settings' || event.payload === 'achievements') {
        setActiveTab(event.payload as any);
      }
    });
    return () => {
      unlisten.then(f => f());
    };
  }, []);

  // Global handler to switch to Achievements tab and dismiss card modals when inspecting an achievement
  const [initialAchievementName, setInitialAchievementName] = useState<string | null>(null);
  useEffect(() => {
    const handleOpenAch = (e: any) => {
      const achName = e.detail?.name || e.detail?.achievement;
      if (achName) {
        setInitialAchievementName(achName);
      }
      setActiveTab('achievements');
      setDeckCardOverlay(null);
      setCardNav(null);
      setCardTrophyModalOpen(false);
    };
    window.addEventListener('rhystic-open-achievement', handleOpenAch);
    return () => window.removeEventListener('rhystic-open-achievement', handleOpenAch);
  }, []);

  // Environment info (test environment vs production)
  const [envInfo, setEnvInfo] = useState<{ environment: string; is_test: boolean; db_name: string } | null>(null);
  useEffect(() => {
    invoke<any>('get_app_environment')
      .then(info => setEnvInfo(info))
      .catch(err => console.error('Failed to get app environment:', err));
  }, []);

  // First-time Setup Wizard State
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [setupStatusChecked, setSetupStatusChecked] = useState(false);
  useEffect(() => {
    invoke<{ setup_completed: boolean; card_count: number }>('get_setup_status')
      .then(status => {
        if (!status.setup_completed) {
          setShowSetupWizard(true);
        }
      })
      .catch(err => console.error('Failed to check setup status:', err))
      .finally(() => setSetupStatusChecked(true));

    const handleOpenWizard = () => setShowSetupWizard(true);
    window.addEventListener('open-setup-wizard', handleOpenWizard);
    return () => window.removeEventListener('open-setup-wizard', handleOpenWizard);
  }, []);

  const [matchHistorySearch, setMatchHistorySearch] = useState('');

  // Match Inspection & Real Data State
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [matchCount, setMatchCount] = useState<number>(0);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [selectedMatchCards, setSelectedMatchCards] = useState<CardItem[]>([]);
  const [isFullInfoOpen, setIsFullInfoOpen] = useState<boolean>(false);
  const [targetOpponentName, setTargetOpponentName] = useState<string | null>(null);
  const [isH2HOpen, setIsH2HOpen] = useState<boolean>(false);
  const [impactfulCards, setImpactfulCards] = useState<any[]>([]);
  const [impactfulIndex, setImpactfulIndex] = useState<number>(0);
  const [deckOverview, setDeckOverview] = useState<any[]>([]);
  const [selectedDeckName, setSelectedDeckName] = useState<string | null>(null);
  const [deckToDelete, setDeckToDelete] = useState<string | null>(null);
  const [deckDetail, setDeckDetail] = useState<any>(null);
  const [deckCardOverlay, setDeckCardOverlay] = useState<any>(null);
  const [cardNav, setCardNav] = useState<{ items: CardNavItem[]; index: number } | null>(null);
  const [deckReturnToCard, setDeckReturnToCard] = useState<{
    overlay: any;
    nav: { items: CardNavItem[]; index: number } | null;
  } | null>(null);
  const [cardTrophyModalOpen, setCardTrophyModalOpen] = useState(false);
  const [overlayPrintings, setOverlayPrintings] = useState<any[]>([]);
  const [overlayPrintingsLoading, setOverlayPrintingsLoading] = useState(false);
  const [overlayStats, setOverlayStats] = useState<any>(null);
  const [overlayScryfall, setOverlayScryfall] = useState<any>(null);
  const [overlayScryfallLoading, setOverlayScryfallLoading] = useState(false);
  const [overlaySelected, setOverlaySelected] = useState<string | null>(null);
  const [overlayImgFailed, setOverlayImgFailed] = useState(false);
  const [overlayImgTriedNamed, setOverlayImgTriedNamed] = useState(false);
  const [overlayFlavors, setOverlayFlavors] = useState<Record<string, string>>({});
  const [collectionRefreshTrigger, setCollectionRefreshTrigger] = useState(0);

  // Live Library Sync updates (and collection snapshot restores) emit this
  // event; refresh the card library and dashboard widgets immediately.
  useEffect(() => {
    const unlisten = listen('live-library-synced', () => {
      setCollectionRefreshTrigger((n) => n + 1);
      window.dispatchEvent(new CustomEvent('rhystic-collection-updated', { detail: {} }));
      window.dispatchEvent(new Event('rhystic-economy-updated'));
      window.dispatchEvent(new Event('rhystic-quests-updated'));
      window.dispatchEvent(new Event('rhystic-reward-tracks-updated'));
      window.dispatchEvent(new Event('rhystic-rank-updated'));
      window.dispatchEvent(new Event('rhystic-mastery-updated'));
      window.dispatchEvent(new Event('rhystic-arena-achievements-updated'));
      window.dispatchEvent(new Event('rhystic-pack-openings-updated'));
      window.dispatchEvent(new Event('rhystic-cosmetics-updated'));
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen('pack-openings-updated', () => {
      window.dispatchEvent(new Event('rhystic-pack-openings-updated'));
      window.dispatchEvent(new Event('rhystic-economy-updated'));
      window.dispatchEvent(new Event('rhystic-collection-updated'));
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  // Dynamic Scryfall New Set Release Detection & Reminder Popup
  const [detectedNewSets, setDetectedNewSets] = useState<DetectedSet[]>([]);
  const [allScryfallSets, setAllScryfallSets] = useState<any[]>([]);
  const [showNewSetReminder, setShowNewSetReminder] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const checkNewSets = async () => {
      try {
        const localMeta = await invoke<any>('get_set_metadata');
        const localKnownCodes = new Set<string>(
          (localMeta?.sets || []).map((s: any) => String(s.set_code || '').toUpperCase())
        );

        const resp = await fetch('https://api.scryfall.com/sets');
        if (!resp.ok) return;
        const data = await resp.json();
        const rawSets = data.data || [];
        if (cancelled) return;
        setAllScryfallSets(rawSets);

        const relevantTypes = new Set([
          'core',
          'expansion',
          'masters',
          'alchemy',
          'commander',
          'draft_innovation',
          'funny',
          'starter',
        ]);

        const dismissedCodes: string[] = JSON.parse(
          localStorage.getItem('rhystic_dismissed_sets') || '[]'
        );
        const dismissedSet = new Set(dismissedCodes.map((c) => c.toUpperCase()));

        const newlyDiscovered: DetectedSet[] = [];
        for (const s of rawSets) {
          const code = String(s.code || '').toUpperCase();
          if (!code) continue;
          if (relevantTypes.has(s.set_type) && !localKnownCodes.has(code) && !dismissedSet.has(code)) {
            newlyDiscovered.push({
              code: s.code,
              name: s.name,
              released_at: s.released_at || null,
              icon_svg_uri: s.icon_svg_uri || null,
              set_type: s.set_type,
            });
          }
        }

        if (newlyDiscovered.length > 0 && !cancelled) {
          // Automatically sync new Scryfall set metadata, cache missing set
          // SVG icons on disk, and refresh the local MTGA card database in the
          // background without interrupting the user with a modal.
          const setsPayload = rawSets.map((s: any) => ({
            code: s.code,
            name: s.name,
            released_at: s.released_at || null,
            icon_svg_uri: s.icon_svg_uri || null,
          }));
          await invoke('refresh_set_metadata', { sets: setsPayload });

          await Promise.allSettled([
            ...newlyDiscovered
              .filter((s) => !hasKeyruneGlyph(s.code))
              .map((s) => ensureSetIconDataUrl(s.code, s.icon_svg_uri)),
            ...newlyDiscovered
              .filter((s) => s.set_type === 'expansion' || s.set_type === 'core')
              .slice(0, 3)
              .map((s) => ensureSetTheme(s.code)),
          ]);

          await invoke('sync_card_database').catch(() => {});

          const updatedDismissed = Array.from(
            new Set([
              ...dismissedCodes.map((c) => c.toUpperCase()),
              ...newlyDiscovered.map((s) => s.code.toUpperCase()),
            ])
          );
          localStorage.setItem('rhystic_dismissed_sets', JSON.stringify(updatedDismissed));

          if (!cancelled) {
            window.dispatchEvent(new Event('rhystic_settings_changed'));
            window.dispatchEvent(new CustomEvent('rhystic-collection-updated', { detail: {} }));
            window.dispatchEvent(new Event('rhystic-mastery-updated'));
          }
        }
      } catch (e) {
        // Network or Scryfall offline, quietly ignore
      }
    };

    const timer = setTimeout(checkNewSets, 2500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [collectionRefreshTrigger]);

  // Show a card immediately, then enrich lightweight card refs ({name}/{grp_id})
  // with full metadata asynchronously to ensure 0ms click latency.
  const showCardOverlayNow = useCallback((card: any, isCommander: boolean) => {
    setOverlayImgFailed(false);
    setOverlayImgTriedNamed(false);
    setDeckCardOverlay({ card, isCommander });

    const hasMeta =
      card &&
      (card.cmc !== undefined || card.mana_cost !== undefined) &&
      (card.set_code !== undefined || card.rarity !== undefined);
    if (card && !hasMeta) {
      (async () => {
        try {
          let meta: any = null;
          if (card.grp_id) {
            meta = await invoke('get_card_info', { grpId: card.grp_id });
          }
          if (!meta && card.name) {
            meta = await invoke('get_card_info_by_name', { name: card.name });
          }
          if (meta) {
            setDeckCardOverlay((prev) => {
              if (!prev) return prev;
              const prevCard = prev.card;
              const sameCard =
                card.grp_id && prevCard?.grp_id
                  ? Number(card.grp_id) === Number(prevCard.grp_id)
                  : cleanCardName(card.name) === cleanCardName(prevCard?.name);
              return sameCard ? { ...prev, card: { ...prev.card, ...meta } } : prev;
            });
          }
        } catch (e) {
          console.error('Failed to enrich card metadata:', e);
        }
      })();
    }
  }, []);

  // Open the card overlay; optional list enables previous/next navigation.
  const openCardOverlay = useCallback(
    (card: any, isCommander: boolean, list?: any[]) => {
      setDeckReturnToCard(null);
      let nav: { items: CardNavItem[]; index: number } | null = null;
      if (Array.isArray(list) && list.length > 0) {
        const items = normalizeCardNavItems(list);
        if (items.length > 0) {
          let idx = findCardNavIndex(items, card);
          if (idx < 0) {
            const name = card?.name || card?.card_name || card?.primary_name;
            if (name || card?.grp_id) {
              items.unshift({ card, isCommander });
              idx = 0;
            }
          }
          if (idx >= 0) nav = { items, index: idx };
        }
      }
      setCardNav(nav);
      showCardOverlayNow(card, isCommander);
    },
    [showCardOverlayNow]
  );

  const navigateCardOverlay = useCallback(
    (direction: -1 | 1) => {
      setDeckReturnToCard(null);
      if (!cardNav || cardNav.index < 0) return;
      const nextIndex = cardNav.index + direction;
      if (nextIndex < 0 || nextIndex >= cardNav.items.length) return;
      const next = cardNav.items[nextIndex];
      setCardNav({ ...cardNav, index: nextIndex });
      showCardOverlayNow(next.card, next.isCommander);
    },
    [cardNav, showCardOverlayNow]
  );

  const closeCardOverlay = useCallback(() => {
    setDeckReturnToCard(null);
    setDeckCardOverlay(null);
    setCardNav(null);
  }, []);

  // Dashboard view mode: '2.0' (default) or 'legacy', persisted locally.
  const [dashboardMode, setDashboardMode] = useState<'2.0' | 'legacy'>(() => {
    const saved = localStorage.getItem('rhystic_dashboard_mode');
    return saved === '2.0' ? '2.0' : 'legacy';
  });
  const handleSetDashboardMode = useCallback((mode: '2.0' | 'legacy') => {
    setDashboardMode(mode);
    localStorage.setItem('rhystic_dashboard_mode', mode);
  }, []);

  const handleSelectMatch = useCallback((matchId: string) => {
    setSelectedMatchId(matchId);
    setIsFullInfoOpen(true);
  }, []);

  const handleSelectDeck = useCallback((deckName: string) => {
    setSelectedDeckName(deckName);
  }, []);

  const handleFilterOpponent = useCallback((oppName: string) => {
    setMatchHistorySearch(oppName);
    setActiveTab('matches');
  }, []);

  const handleCloseLiveMatch = useCallback(() => {
    setLiveMatchState(null);
  }, []);

  const handleDeleteDeckRequest = useCallback((deckName: string) => {
    setDeckToDelete(deckName);
  }, []);

  const handleClearInitialAchievement = useCallback(() => {
    setInitialAchievementName(null);
  }, []);

  // Hover state for theme selector preview
  const [hoveredThemeId, setHoveredThemeId] = useState<string | null>(null);

  // Workspace Container Reference
  const workspaceRef = useRef<HTMLDivElement>(null);

  // Mana Theme Engine State (persisted)
  const [activeThemeId, setActiveThemeId] = useState<string>(() => {
    const saved = localStorage.getItem('activeThemeId');
    return ['white', 'blue', 'black', 'red', 'green'].includes(saved || '') ? (saved as string) : 'blue';
  });
  const [palette, setPalette] = useState<ManaTheme | null>(null);

  useEffect(() => {
    localStorage.setItem('activeThemeId', activeThemeId);
  }, [activeThemeId]);

  // Load Mana Theme via Tauri IPC
  const loadTheme = async (themeId: string) => {
    try {
      const manaTheme = await invoke<ManaTheme>('get_active_theme', { themeId });
      setPalette(manaTheme);
    } catch (e) {
      console.error('Failed to load mana theme:', e);
    }
  };

  const loadData = async (autoSelectLatest = false) => {
    try {
      const count = await invoke<number>('get_matches_count');
      setMatchCount(count);
      const recentMatches = await invoke<MatchRecord[]>('get_recent_matches', { limit: 3000 });
      setMatches([...recentMatches]);
      if (recentMatches.length > 0 && (!selectedMatchId || autoSelectLatest)) {
        setSelectedMatchId(recentMatches[0].match_id);
      }
      loadDeckOverview();
    } catch (e) {
      console.error('Failed to load SQLite match data:', e);
    }
  };

  const loadDeckOverview = async () => {
    try {
      const decks = await invoke<any[]>('get_deck_overview');
      setDeckOverview(decks);
    } catch (e) {
      console.error('Failed to load deck overview:', e);
    }
  };

  // Delete a deck: removes its true decklist (if any) and all its match history.
  // Cards stay in the library's collection — only the deck + its matches go.
  const confirmDeleteDeck = async (deleteMatches: boolean) => {
    if (!deckToDelete) return;
    try {
      await invoke('delete_deck', { deckName: deckToDelete, deleteMatches });
      // Close the (possibly open) deck detail, refresh the deck overview, and
      // refresh match history (matches may have been removed for this deck).
      if (selectedDeckName === deckToDelete) {
        setSelectedDeckName(null);
        setDeckReturnToCard(null);
      }
      setDeckToDelete(null);
      await loadDeckOverview();
      await loadData();
    } catch (e) {
      console.error('Failed to delete deck:', e);
      setDeckToDelete(null);
    }
  };

  // Load deck detail when a deck is selected.
  useEffect(() => {
    if (!selectedDeckName) { setDeckDetail(null); return; }
    const fetchDetail = async () => {
      try {
        const detail = await invoke<any>('get_deck_detail', { deckName: selectedDeckName });
        setDeckDetail(detail);
      } catch (e) {
        console.error('Failed to load deck detail:', e);
        setDeckDetail(null);
      }
    };
    fetchDetail();
  }, [selectedDeckName]);

  const [commanderInfo, setCommanderInfo] = useState<{ player_commander: any; opponent_commander: any } | null>(null);

  // Load cards and commander metadata for selected match via Tauri IPC
  useEffect(() => {
    if (!selectedMatchId) {
      setSelectedMatchCards([]);
      setImpactfulCards([]);
      setCommanderInfo(null);
      return;
    }
    // Clear previous match data immediately to prevent card art flash
    setSelectedMatchCards([]);
    setImpactfulCards([]);
    setCommanderInfo(null);

    const fetchMatchCards = async () => {
      try {
        const cards = await invoke<CardItem[]>('get_match_cards', { matchId: selectedMatchId });
        setSelectedMatchCards(cards);

        const currentMatch = matches.find(m => m.match_id === selectedMatchId);
        if (currentMatch) {
          const commanderInfoRes = await invoke<{ player_commander: any; opponent_commander: any }>('get_commander_info', {
            playerCommanderId: currentMatch.player_commander_id ?? null,
            opponentCommanderId: currentMatch.opponent_commander_id ?? null
          });
          setCommanderInfo(commanderInfoRes);
        }

        // Fetch impactful cards (cards that dealt damage / caused life swings).
        try {
          const impactfulRes = await invoke<any>('get_impactful_cards', { matchId: selectedMatchId });
          const impactful = (impactfulRes && impactfulRes.cards) ? impactfulRes.cards : [];
          setImpactfulCards(impactful);
          setImpactfulIndex(0);
        } catch (e) {
          console.error('Failed to fetch impactful cards:', e);
          setImpactfulCards([]);
        }
      } catch (e) {
        console.error('Failed to fetch match cards:', e);
      }
    };
    fetchMatchCards();
  }, [selectedMatchId, matches]);

  // Impactful cards carousel: cycle through cards on a timer.
  useEffect(() => {
    if (impactfulCards.length <= 1) return;
    const timer = setInterval(() => {
      setImpactfulIndex((prev) => (prev + 1) % impactfulCards.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [impactfulCards]);

  // Global Escape key integrations for top-level dialogs
  useModalEscape(!!deckToDelete, () => setDeckToDelete(null), 30);
  useModalEscape(showSplash, () => setShowSplash(false), 50);

  // Fetch printings + stats (IPC) and Scryfall card JSON whenever the overlay opens.
  useEffect(() => {
    setOverlayPrintings([]);
    setOverlayPrintingsLoading(false);
    setOverlayStats(null);
    setOverlayScryfall(null);
    setOverlayScryfallLoading(false);
    setOverlaySelected(null);
    setOverlayFlavors({});
    const name = deckCardOverlay?.card?.name as string | undefined;
    if (!name) return;
    let cancelled = false;

    setOverlayPrintingsLoading(true);
    setOverlayScryfallLoading(true);
    (async () => {
      let printings: any[] = [];
      let initialKey: string | null = null;
      try {
        const res = await invoke<any>('get_card_printings', { name });
        if (cancelled) return;
        printings = res?.printings || [];
        setOverlayPrintings(printings);
        setOverlayStats(res?.stats || null);
        if (printings.length > 0) {
          const openedName = (cleanCardName(deckCardOverlay?.card?.name) || '').toLowerCase();
          const openedGrpId = Number(deckCardOverlay?.card?.grp_id || 0);
          const canonicalName = cleanCardName(
            res?.primary_name || printings[0]?.primary_name || printings[0]?.name || name
          );
          const nameMatches = (p: any) =>
            !openedName || (cleanCardName(p?.name) || '').toLowerCase() === openedName;

          // 1. Explicit saved default printing wins.
          // 2. Otherwise keep the printing the card came from when its display
          //    name matches (e.g. a deck using the Universes Beyond alt printing).
          // 3. If the source card only carries the primary name (e.g. merged
          //    collection rows whose newest printing is the alt art), prefer an
          //    owned primary-name printing so the default stays the primary title.
          const pref =
            getCardStylePref(canonicalName) ||
            (canonicalName !== name ? getCardStylePref(name) : null);
          const prefKey =
            pref?.setCode && pref?.collectorNumber
              ? `${normalizeScryfallSetCode(pref.setCode)}|${cleanCollectorNumber(pref.collectorNumber)}`
              : null;
          const savedByPref = prefKey
            ? printings.find((p: any) => printingKey(p) === prefKey)
            : null;
          const exactGrp = printings.find(
            (p: any) => openedGrpId > 0 && Number(p.grp_id) === openedGrpId && nameMatches(p)
          );
          const matchingName = printings.filter(nameMatches);
          const ownedMatching = matchingName.find((p: any) => Number(p.owned_count || 0) > 0);
          const chosen =
            savedByPref ||
            exactGrp ||
            ownedMatching ||
            matchingName[0] ||
            printings.find((p: any) => openedGrpId > 0 && Number(p.grp_id) === openedGrpId) ||
            printings[0];
          initialKey = chosen ? printingKey(chosen) : null;
          setOverlaySelected(initialKey);
        }
      } catch (e) {
        console.error('Failed to fetch card printings:', e);
      } finally {
        if (!cancelled) setOverlayPrintingsLoading(false);
      }
      if (cancelled) return;

      const activePrinting =
        printings.find((p) => printingKey(p) === initialKey) || printings[0] || null;
      const openedCard = deckCardOverlay?.card || {};
      const isTokenCard =
        /token/i.test(String(activePrinting?.card_type || openedCard.card_type || '')) ||
        /token/i.test(String(name || '')) ||
        Number(activePrinting?.rarity ?? openedCard.rarity) === 0;

      if (activePrinting) {
        const key = printingKey(activePrinting);
        try {
          const rawSet = normalizeScryfallSetCode(activePrinting.set_code);
          const tokenSet = isTokenCard && !rawSet.startsWith('t') ? `t${rawSet}` : rawSet;
          const url = activePrinting.set_code && activePrinting.collector_number
            ? `https://api.scryfall.com/cards/${tokenSet}/${encodeURIComponent(cleanCollectorNumber(activePrinting.collector_number))}?format=json`
            : `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=json`;
          const resp = await fetch(url);
          if (resp.ok && !cancelled) {
            const data = await resp.json();
            const face = data.card_faces?.find((f: any) =>
              f.name?.toLowerCase().trim() === name.toLowerCase().trim() ||
              f.name?.toLowerCase().includes(name.toLowerCase()) ||
              name.toLowerCase().includes(f.name?.toLowerCase())
            ) || data.card_faces?.[0] || null;
            const ft = data.flavor_text || face?.flavor_text || '';
            if (ft) setOverlayFlavors({ [key]: ft });
          }
        } catch (e) {
          // ignore
        }
      }

      try {
        const cacheKey = `${name}|${activePrinting?.set_code || ''}|${activePrinting?.collector_number || ''}|${isTokenCard ? 'token' : 'card'}`;
        let data = scryfallCardCache.get(cacheKey);
        if (!data) {
          let url = `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=json`;
          if (isTokenCard && activePrinting?.set_code && activePrinting?.collector_number) {
            const rawSet = normalizeScryfallSetCode(activePrinting.set_code);
            const tokenSet = rawSet.startsWith('t') ? rawSet : `t${rawSet}`;
            url = `https://api.scryfall.com/cards/${tokenSet}/${encodeURIComponent(cleanCollectorNumber(activePrinting.collector_number))}?format=json`;
          }
          let resp = await fetch(url);
          if (!resp.ok && isTokenCard) {
            resp = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=json`);
          }
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          data = await resp.json();
          scryfallCardCache.set(cacheKey, data);
        }
        if (!cancelled) setOverlayScryfall(data);
      } catch (e) {
        console.error('Failed to fetch Scryfall card:', e);
        if (!cancelled) setOverlayScryfall(null);
      } finally {
        if (!cancelled) setOverlayScryfallLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [deckCardOverlay?.card?.name, deckCardOverlay?.card?.grp_id]);

  const [liveMatchState, setLiveMatchState] = useState<{
    status: string;
    match_id?: string;
    turn?: number;
    round?: number;
    format?: string;
    player_life?: number;
    opponent_life?: number;
    opponent_name?: string;
    player_deck_name?: string;
    player_commander?: { grp_id: number; name: string };
    opponent_commander?: { grp_id: number; name: string };
    player_colors?: string[];
    opponent_colors?: string[];
    player_cards_seen?: number;
    opponent_cards_seen?: number;
    last_event?: { type: string; grp_id: number; seat_id: number; is_player: boolean };
    recent_events?: { type: string; grp_id: number; seat_id: number; is_player: boolean; name: string; delta?: number }[];
    duration_seconds?: number;
    turns?: number;
    timestamp?: string;
    impactful_cards?: { grp_id: number; name: string; total_damage: number; max_hit: number; damage_combat: number; damage_spell: number }[];
    earned_achievements?: {
      is_deck?: boolean;
      grp_id?: number;
      card_name?: string;
      title: string;
      raw_title: string;
      tier: string;
      achievement_id?: string;
      deck_name?: string;
    }[];
    just_completed?: boolean;
    result?: string;
    result_reason?: string;
    reason_label?: string;
  } | null>(null);

  const updater = useUpdater(liveMatchState?.status === 'IN_MATCH');

  useEffect(() => {
    loadTheme(activeThemeId);
    loadData();
    loadDeckOverview();

    let wasActive = false;
    let lastLiveSig = 'IDLE';

    const pollInterval = setInterval(async () => {
      try {
        const liveState = await invoke<any>('get_live_match_state');
        if (liveState && liveState.is_active) {
          if (!wasActive) {
            wasActive = true;
            if (localStorage.getItem('autoSwitchLiveHud') === 'true') {
              setActiveTab('live');
            }
            if (localStorage.getItem('autoOpenDeckTracker') === 'true') {
              invoke('open_deck_tracker_window').catch(console.error);
            }
          }
          const sig = `ACTIVE|${liveState.match_id}|${liveState.turn}|${liveState.round}|${liveState.player_life}|${liveState.opponent_life}|${liveState.player_cards_seen}|${liveState.opponent_cards_seen}|${liveState.recent_events?.length || 0}|${liveState.last_event?.grp_id || 0}|${liveState.deck_tracker?.library_remaining ?? ''}`;
          if (sig !== lastLiveSig) {
            lastLiveSig = sig;
            setLiveMatchState({
              status: 'IN_MATCH',
              match_id: liveState.match_id,
              turn: liveState.turn || 1,
              round: liveState.round || 1,
              format: liveState.format,
              going_first: liveState.going_first,
              player_life: liveState.player_life ?? 20,
              opponent_life: liveState.opponent_life ?? 20,
              opponent_name: liveState.opponent_name,
              player_deck_name: liveState.player_deck_name,
              player_commander: liveState.player_commander,
              opponent_commander: liveState.opponent_commander,
              player_colors: liveState.player_colors || [],
              opponent_colors: liveState.opponent_colors || [],
              player_cards_seen: liveState.player_cards_seen || 0,
              opponent_cards_seen: liveState.opponent_cards_seen || 0,
              last_event: liveState.last_event,
              recent_events: liveState.recent_events || [],
              deck_tracker: liveState.deck_tracker || null,
            });
          }
        } else if (liveState && liveState.just_completed) {
          // Keep the HUD up showing the result overlay instead of blanking.
          const sig = `COMPLETED|${liveState.match_id}|${liveState.result}|${liveState.turns}`;
          if (sig !== lastLiveSig) {
            lastLiveSig = sig;
            setLiveMatchState((prev: any) => ({
              status: 'COMPLETED',
              match_id: liveState.match_id,
              format: liveState.format,
              going_first: liveState.going_first ?? prev?.going_first,
              player_deck_name: liveState.player_deck_name,
              opponent_name: liveState.opponent_name,
              player_life: liveState.player_life,
              opponent_life: liveState.opponent_life,
              duration_seconds: liveState.duration_seconds,
              turns: liveState.turns,
              turn: liveState.turns,
              round: Math.ceil((liveState.turns || 1) / 2),
              timestamp: liveState.timestamp,
              impactful_cards: liveState.impactful_cards || [],
              earned_achievements: liveState.earned_achievements || [],
              just_completed: true,
              result: liveState.result,
              result_reason: liveState.result_reason,
              reason_label: liveState.reason_label,
              player_commander: prev?.player_commander,
              opponent_commander: prev?.opponent_commander,
              player_colors: prev?.player_colors || [],
              opponent_colors: prev?.opponent_colors || [],
              player_cards_seen: prev?.player_cards_seen || 0,
              opponent_cards_seen: prev?.opponent_cards_seen || 0,
              recent_events: (liveState.recent_events && liveState.recent_events.length > 0)
                ? liveState.recent_events
                : (prev?.match_id === liveState.match_id ? prev.recent_events || [] : []),
            }));
          }
          if (wasActive) {
            wasActive = false;
            await loadData(true);
          }
        } else {
          // Keep completed match permanently visible on screen until user explicitly closes it,
          // navigates away to another UI view, or a new match begins.
          if (lastLiveSig !== 'IDLE') {
            lastLiveSig = 'IDLE';
            setLiveMatchState((prev: any) => {
              if (!prev || prev.status === 'COMPLETED') {
                return prev;
              }
              return null;
            });
          }
          if (wasActive) {
            wasActive = false;
            await loadData(true);
          }
        }
      } catch (e) {
        console.error('Failed polling live match state:', e);
      }
    }, 1500);

    return () => {
      clearInterval(pollInterval);
    };
  }, [activeThemeId]);

  useEffect(() => {
    if (activeTab === 'decks') {
      loadDeckOverview();
    }
  }, [activeTab]);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isSidebarCollapsed = isSidebarCollapsedManual !== null 
    ? isSidebarCollapsedManual 
    : windowWidth < SIDEBAR_BREAKPOINT;

  // Selected Match Object
  const selectedMatch = useMemo(() => {
    return matches.find(m => m.match_id === selectedMatchId) || null;
  }, [matches, selectedMatchId]);

  const manaThemeOptions = [
    { id: 'white', label: 'White (Order)', symbol: 'W', color: '#E8E2CC' },
    { id: 'blue', label: 'Blue (Progress)', symbol: 'U', color: '#4A7FA3' },
    { id: 'black', label: 'Black (Ambition)', symbol: 'B', color: '#374151' },
    { id: 'red', label: 'Red (Chaos)', symbol: 'R', color: '#B8503A' },
    { id: 'green', label: 'Green (Nature)', symbol: 'G', color: '#4A7856' },
  ];

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', manaIcon: 'ms-ability-party' },
    { id: 'matches', label: 'Match History', manaIcon: 'ms-battle' },
    { id: 'ranked', label: 'Ranked Ladder', manaIcon: 'ms-ability-ascend' },
    { id: 'collection', label: 'Card Library', manaIcon: 'ms-library' },
    { id: 'decks', label: 'Deck Library', manaIcon: 'ms-ability-adventure' },
    { id: 'pack_openings', label: 'Packs & Rewards', manaIcon: 'custom-pack' },
    { id: 'cosmetics', label: 'Cosmetics', manaIcon: 'ms-ability-constellation' },
    { id: 'achievements', label: 'Achievements', manaIcon: 'ms-ability-duels-renowned' },
    { id: 'leaderboards', label: 'Leaderboards', manaIcon: 'ms-ability-kicker' },
    { id: 'draft', label: 'Draft', manaIcon: 'custom-draft' },
    { id: 'live', label: 'Live Match HUD', manaIcon: 'ms-instant' },
    { id: 'settings', label: 'Settings', manaIcon: 'ms-ability-prototype' },
  ];

  const formatOptions = useMemo(() => {
    const baseFormats = [
      'Alchemy',
      'Alchemy Ranked',
      'Bot Match',
      'Brawl',
      'Brawl - Competitive',
      'Brawl - Standard',
      'Standard Brawl',
      'Direct Challenge',
      'Draft',
      'Explorer',
      'Explorer Ranked',
      'Gladiator',
      'Historic',
      'Historic Ranked',
      'Midweek Magic',
      'Pioneer',
      'Pioneer Ranked',
      'Sealed',
      'Standard',
      'Standard Ranked',
      'Timeless',
      'Timeless Ranked',
    ];
    const seen = new Set<string>();
    const formatList: string[] = [];

    // 1. Gather formats present in match history
    for (const m of matches) {
      if (m.format_name && !seen.has(m.format_name.toUpperCase())) {
        seen.add(m.format_name.toUpperCase());
        formatList.push(m.format_name);
      }
    }

    // 2. Append base curated formats
    for (const bf of baseFormats) {
      if (!seen.has(bf.toUpperCase())) {
        seen.add(bf.toUpperCase());
        formatList.push(bf);
      }
    }

    // 3. Sort alphabetically (case-insensitive)
    formatList.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

    return [
      { value: 'ALL', label: 'All Formats' },
      ...formatList.map(fmt => ({ value: fmt.toUpperCase(), label: fmt }))
    ];
  }, [matches]);

  const timeOptions = [
    { value: 'TODAY', label: 'Today' },
    { value: '7D', label: 'Past 7 Days' },
    { value: '14D', label: 'Past 14 Days' },
    { value: '30D', label: 'Past 30 Days' },
    { value: '12M', label: 'Past 12 Months' },
    { value: 'ALL', label: 'All Time' },
  ];

  const renderManaHistogram = useCallback((curve?: number[]) => {
    const bins = curve || [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const startIdx = (bins[0] || 0) > 0 ? 0 : 1;
    const visible = bins.slice(startIdx);
    const maxVal = Math.max(...visible, 1);

    return (
      <div 
        className="flex items-end gap-1 h-[32px] w-[136px] px-1.5 py-1 rounded bg-black/40 border border-white/5 mx-auto" 
        title={`Mana Curve (${startIdx === 0 ? '0-8+' : '1-8+'}): ${visible.join(', ')}`}
      >
        {visible.map((val, idx) => {
          const heightPct = val > 0 ? Math.max((val / maxVal) * 100, 15) : 0;
          return (
            <div 
              key={idx} 
              className="flex-1 rounded-t-sm"
              style={{ 
                height: `${heightPct}%`, 
                backgroundColor: val > 0 ? (palette?.accent || '#38BDF8') : 'rgba(255,255,255,0.06)'
              }}
            />
          );
        })}
      </div>
    );
  }, [palette?.accent]);

  const renderDeckColorIdentity = useCallback((colors?: string[], size: number = 14, justify: string = 'justify-center') => {
    if (!colors || colors.length === 0) {
      return <ManaPip symbol="C" size={size} className="shrink-0" />;
    }
    return (
      <div className={`flex flex-wrap items-center ${justify} gap-1 shrink-0`}>
        {colors.map((c) => (
          <ManaPip key={c} symbol={c} size={size} className="shrink-0" />
        ))}
      </div>
    );
  }, []);

  // Muted format-chip colors, inspired by the mana pip palette but toned down.
  const formatChipColor = useCallback((format: string): { bg: string; fg: string; border: string } => {
    const f = (format || '').toLowerCase();
    if (f.includes('brawl - standard') || f.includes('standard brawl')) {
      return { bg: '#4A7FA318', fg: '#7FAAC9', border: '#4A7FA338' };
    } else if (f.includes('brawl - competitive') || f.includes('competitive brawl')) {
      return { bg: '#8a719d18', fg: '#b39ec4', border: '#8a719d38' };
    } else if (f.includes('brawl')) {
      return { bg: '#4A7FA318', fg: '#7FAAC9', border: '#4A7FA338' };
    } else if (f.includes('standard')) {
      return { bg: '#B8503A18', fg: '#D57C69', border: '#B8503A38' };
    } else if (f.includes('historic')) {
      return { bg: '#4A785618', fg: '#76A382', border: '#4A785638' };
    } else if (f.includes('timeless')) {
      return { bg: '#8a719d18', fg: '#b39ec4', border: '#8a719d38' };
    } else if (f.includes('alchemy')) {
      return { bg: '#D4A23718', fg: '#E2BF6F', border: '#D4A23738' };
    } else if (f.includes('explorer') || f.includes('pioneer')) {
      return { bg: '#5B699418', fg: '#8C9AC4', border: '#5B699438' };
    } else if (f.includes('draft') || f.includes('sealed') || f.includes('limited')) {
      return { bg: '#D4A23718', fg: '#E2BF6F', border: '#D4A23738' };
    } else if (f.includes('starter deck') || f.includes('precon')) {
      return { bg: '#3D7D7D18', fg: '#6EA8A8', border: '#3D7D7D38' };
    } else if (f.includes('bot') || f.includes('sparky')) {
      return { bg: '#3D7D7D18', fg: '#6EA8A8', border: '#3D7D7D38' };
    } else if (f.includes('direct') || f.includes('challenge') || f.includes('friendly')) {
      return { bg: '#B8503A18', fg: '#D57C69', border: '#B8503A38' };
    } else if (f.includes('mwm') || f.includes('midweek')) {
      return { bg: '#9E5B8E18', fg: '#C48EB6', border: '#9E5B8E38' };
    } else if (f.includes('gladiator')) {
      return { bg: '#6E8A4218', fg: '#98B36D', border: '#6E8A4238' };
    }
    return { bg: '#94A3B818', fg: '#CBD5E1', border: '#94A3B838' };
  }, []);

  // Format timestamp as "14 Aug 26 14:52" (day, short month, 2-digit year, HH:MM)
  const formatDateShort = useCallback((ts: string): string => {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return ts || '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const day = d.getDate();
    const mon = months[d.getMonth()];
    const yr = String(d.getFullYear()).slice(2);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${mon} ${yr} ${hh}:${mm}`;
  }, []);

  // Win-rate gradient: interpolate between the ManaPip theme colors — red
  // (#F87171) at 0%, yellow mid, green (#34D399) at 100%. Matches the app's
  // mana pip palette rather than a fluorescent HSL ramp.
  const winRateColor = useCallback((rate: string): string => {
    const pct = Math.max(0, Math.min(100, parseFloat(rate) || 0)) / 100;
    const red: [number, number, number] = [0xF8, 0x71, 0x71];
    const yellow: [number, number, number] = [0xF8, 0xCB, 0x6B];
    const green: [number, number, number] = [0x34, 0xD3, 0x99];
    let r: number, g: number, b: number;
    if (pct <= 0.5) {
      const t = pct * 2;
      r = red[0] + (yellow[0] - red[0]) * t;
      g = red[1] + (yellow[1] - red[1]) * t;
      b = red[2] + (yellow[2] - red[2]) * t;
    } else {
      const t = (pct - 0.5) * 2;
      r = yellow[0] + (green[0] - yellow[0]) * t;
      g = yellow[1] + (green[1] - yellow[1]) * t;
      b = yellow[2] + (green[2] - yellow[2]) * t;
    }
    return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
  }, []);

  // Representative art thumbnail for a deck row: dominant commander (Brawl) or
  // random non-land card (non-commander). Clicking opens the card overlay.
  const renderDeckArt = useCallback((d: any, size: string = 'w-7 h-7') => {
    const artName = d.top_commander_name || d.top_card_name;
    const openOverlay = (e: React.MouseEvent) => {
      e.stopPropagation();
      const entry = d.key_cards?.find((k: any) => k.name === artName)
        || (artName ? { name: artName, grp_id: d.top_commander_grp_id || d.top_card_grp_id } : null);
      if (entry) openCardOverlay(entry, d.top_commander_name === artName);
    };
    if (!artName) {
      return (
        <div className={`${size} rounded-none bg-black/40 border border-white/10 shrink-0 flex items-center justify-center`}>
          <Layers className="w-3.5 h-3.5 opacity-30" />
        </div>
      );
    }
    return (
      <CardNameTooltip name={artName} className={`${size} shrink-0`}>
        <div className="w-full h-full overflow-hidden border border-white/10 shadow-sm bg-neutral-900">
          <CardImage
            name={artName}
            version="art_crop"
            alt={artName}
            onClick={openOverlay}
            className="w-full h-full object-cover shrink-0 cursor-pointer transition-transform duration-150 group-hover:scale-110"
          />
        </div>
      </CardNameTooltip>
    );
  }, [openCardOverlay]);

  return (
    <div 
      className="flex h-screen overflow-hidden select-none min-w-[768px] relative transition-colors duration-200"
      style={{
        backgroundColor: palette?.base || 'var(--rt-base)',
        color: palette?.text || 'var(--rt-text)',
        ['--rt-base' as any]: palette?.base || '#0E0E10',
        ['--rt-mantle' as any]: palette?.mantle || '#151518',
        ['--rt-surface' as any]: palette?.surface || '#1D1D22',
        ['--rt-border' as any]: palette?.border || '#2A2A32',
        ['--rt-text' as any]: palette?.text || '#F4F4F6',
        ['--rt-subtext' as any]: palette?.subtext || '#92929D',
        ['--rt-accent' as any]: palette?.accent || '#4A7FA3',
        ['--rt-accent-hover' as any]: palette?.accent_hover || '#6097BC',
        ['--rt-green' as any]: palette?.green || '#3FA66C',
        ['--rt-red' as any]: palette?.red || '#C24E42',
        ['--rt-yellow' as any]: palette?.yellow || '#D4A237',
        ['--rt-blue' as any]: palette?.blue || '#4A7FA3',
        ['--rt-track' as any]: palette?.surface || '#1D1D22',
        // Unified surface system — --rt-panel is the exact sidebar baseline.
        ['--rt-panel' as any]: hexToRgba(palette?.mantle || '#151518', 0.92),
        ['--rt-panel-border' as any]: palette?.border || '#2A2A32',
        ['--rt-panel-inset' as any]: 'rgba(0, 0, 0, 0.28)',
        ['--rt-panel-elevated' as any]: 'rgba(255, 255, 255, 0.055)',
        ['--rt-panel-solid' as any]: hexToRgba(palette?.mantle || '#151518', 0.97),
        ['--rt-tab-unselected' as any]: 'rgba(0, 0, 0, 0.34)',
        ['--rt-tab-unselected-hover' as any]: 'rgba(0, 0, 0, 0.20)',
        ['--rt-tab-selected' as any]: 'rgba(255, 255, 255, 0.17)',
        ['--rt-tab-selected-border' as any]: 'rgba(255, 255, 255, 0.34)',
      }}
    >
      {/* Blurred card-art background (always mounted, pre-warms across tabs) */}
      <BlurredCardBackground
        deckOverview={deckOverview}
        palette={palette}
        activeTab={activeTab}
      />

      {/* Dev/test-only memory readout */}
      <MemoryStatsPanel isTestEnv={envInfo?.is_test} />

      {/* COLUMN 1: Left Sidebar (in-flow bar) */}
      <aside 
        className="h-full border-r flex flex-col justify-between p-4 shrink-0 transition-[width] duration-200 ease-out z-10"
        style={{ 
          backgroundColor: 'var(--rt-panel)', 
          borderColor: palette?.border || '#2A2F3D',
          width: isSidebarCollapsed ? '72px' : '240px'
        }}
      >
        <div className="flex flex-col flex-1 min-h-0">
          {/* Logo Brand Section: Logo image above symbol icon */}
          <div 
            className={`flex flex-col items-center justify-center shrink-0 pt-2 pb-3.5 ${
              isSidebarCollapsed ? 'px-0' : 'px-2'
            }`}
          >
            {!isSidebarCollapsed && (
              <img 
                src={logoImg} 
                alt="Rhystic Tracker" 
                className="h-8 w-auto object-contain mb-2.5"
              />
            )}
            <img 
              src={symbolIcon} 
              alt="Rhystic Tracker Icon" 
              className={`object-contain w-auto ${
                isSidebarCollapsed ? 'h-8' : 'h-[50px]'
              }`}
            />
            {envInfo?.is_test && (
              <div 
                className={`mt-2 rounded-full border font-mono font-bold tracking-wider select-none flex items-center justify-center gap-1.5 shadow-sm ${
                  isSidebarCollapsed ? 'text-[8px] px-1 py-0.5' : 'text-[10px] px-3 py-0.5'
                }`}
                style={{
                  backgroundColor: 'rgba(147, 51, 234, 0.2)',
                  borderColor: 'rgba(168, 85, 247, 0.5)',
                  color: '#E9D5FF',
                }}
                title="Running in safe isolated test environment against rhystic_dev.db"
              >
                <span className="text-[11px] leading-none">🧙</span>
                {!isSidebarCollapsed && <span>TEST ENV</span>}
              </div>
            )}
          </div>

          {/* Navigation Links — stays in place below the icon whether the sidebar
              is open or collapsed (no vertical centering on collapse). */}
          <nav className={`${
            isSidebarCollapsed ? 'space-y-0.5' : 'space-y-1.5'
          }`}>
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              const isLiveMatchActive = item.id === 'live' && liveMatchState && liveMatchState.status === 'IN_MATCH';

              let itemColor = isActive ? (palette?.accent || '#38BDF8') : (palette?.text || '#F8FAFC');
              let itemBg = isActive ? `${palette?.accent || '#38BDF8'}1F` : 'transparent';
              let itemBorder = !isSidebarCollapsed && isActive ? `3px solid ${palette?.accent || '#38BDF8'}` : 'none';

              if (isLiveMatchActive) {
                itemColor = '#F97316'; // Bright orange
                if (isActive) {
                  itemBg = 'rgba(249, 115, 22, 0.2)';
                  itemBorder = '3px solid #F97316';
                }
              }

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id !== 'live' && liveMatchState?.status === 'COMPLETED') {
                      setLiveMatchState(null);
                    }
                    if (item.id === 'cosmetics') setCosmeticFocus(null);
                    setActiveTab(item.id as any);
                  }}
                  title={isSidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center py-2.5 rounded-none font-medium text-sm transition-colors cursor-pointer hover:bg-white/[0.04] overflow-hidden ${
                    isSidebarCollapsed ? 'justify-center px-0' : 'justify-start px-3.5'
                  }`}
                  style={{
                    backgroundColor: itemBg,
                    color: itemColor,
                    borderLeft: itemBorder,
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0 w-full">
                    {item.manaIcon === 'custom-pack' ? (
                      <span className="w-5 flex items-center justify-center shrink-0" style={{ color: itemColor }}>
                        <BoosterPackGlyph className="w-[17px] h-[17px]" />
                      </span>
                    ) : item.manaIcon === 'custom-draft' ? (
                      <span className="w-5 flex items-center justify-center shrink-0" style={{ color: itemColor }}>
                        <DraftCardsGlyph className="w-[17px] h-[17px]" />
                      </span>
                    ) : (
                      <span
                        className={`ms ${item.manaIcon} text-[16px] w-5 text-center shrink-0 leading-none`}
                        style={{ color: itemColor }}
                      />
                    )}
                    {!isSidebarCollapsed && (
                      <span className="truncate tracking-wide whitespace-nowrap">{item.label}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Live Library Sync status: above the mana theme selector */}
        <div className={`shrink-0 ${isSidebarCollapsed ? 'mb-2' : 'mb-2.5'}`}>
          <LiveSyncStatusIndicator
            isCollapsed={isSidebarCollapsed}
            onOpenSettings={() => setActiveTab('settings')}
          />
        </div>

        {/* Sidebar Footer: mana theme selector + collapse chevron. When the
            sidebar is open the chevron sits on the left of the pips in one row;
            when collapsed the pips stack vertically with the chevron below. */}
        <div className={`flex items-center ${
          isSidebarCollapsed ? 'flex-col' : 'justify-center gap-3'
        }`}>
          {/* Collapse chevron — bare icon, no pill/button around it */}
          <button
            onClick={() => setIsSidebarCollapsedManual(!isSidebarCollapsed)}
            className={`shrink-0 p-1 transition-opacity hover:opacity-70 ${isSidebarCollapsed ? 'order-2 mt-8' : 'order-1'}`}
            title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          >
            {isSidebarCollapsed
              ? <PanelLeftOpen className="w-[18px] h-[18px]" style={{ color: palette?.subtext || '#94A3B8' }} />
              : <PanelLeftClose className="w-[18px] h-[18px]" style={{ color: palette?.subtext || '#94A3B8' }} />}
          </button>

          {/* Mana theme pips */}
          <div className={`flex items-center ${
            isSidebarCollapsed ? 'flex-col space-y-1 order-1' : 'gap-0.5 order-2'
          }`}>
            {manaThemeOptions.map((t) => {
              const isSelected = activeThemeId === t.id;
              const isHovered = hoveredThemeId === t.id;
              const isLit = isSelected || isHovered;

              return (
                <button
                  key={t.id}
                  onClick={() => setActiveThemeId(t.id)}
                  onMouseEnter={() => setHoveredThemeId(t.id)}
                  onMouseLeave={() => setHoveredThemeId(null)}
                  title={t.label}
                  className={`transition-transform duration-150 p-0.5 ${
                    isLit ? 'scale-125' : 'opacity-60 scale-100 hover:opacity-100'
                  }`}
                >
                  <ManaPip 
                    symbol={t.symbol} 
                    size={isSidebarCollapsed ? 18 : 22} 
                    colorOverride={t.color}
                    grayscale={!isLit}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* COLUMN 2: Main Workspace Container */}
      <main ref={workspaceRef} className="flex-1 min-w-[400px] h-full p-6 overflow-hidden flex flex-col space-y-4 relative">
        
        {/* IN-APP UPDATE BANNER (non-intrusive, never blocks the app) */}
        <UpdateBanner updater={updater} />

        {/* VIEW 1: Dashboard (default landing view) */}
        {activeTab === 'dashboard' && (
          dashboardMode === '2.0' ? (
            <Dashboard2View
              matches={matches}
              deckOverview={deckOverview}
              palette={palette}
              formatOptions={formatOptions}
              timeOptions={timeOptions}
              onSelectMatch={handleSelectMatch}
              onSelectDeck={handleSelectDeck}
              onShowCard={openCardOverlay}
              onFilterOpponent={handleFilterOpponent}
              isTestEnv={envInfo?.is_test}
              dashboardMode={dashboardMode}
              setDashboardMode={handleSetDashboardMode}
            />
          ) : (
            <DashboardView
              matches={matches}
              deckOverview={deckOverview}
              palette={palette}
              formatOptions={formatOptions}
              timeOptions={timeOptions}
              onSelectMatch={handleSelectMatch}
              onSelectDeck={handleSelectDeck}
              onShowCard={openCardOverlay}
              isTestEnv={envInfo?.is_test}
              dashboardMode={dashboardMode}
              setDashboardMode={handleSetDashboardMode}
            />
          )
        )}

        {/* VIEW 2: Settings Screen */}
        {activeTab === 'settings' && (
          <SettingsView 
            palette={palette} 
            activeThemeId={activeThemeId} 
            setActiveThemeId={setActiveThemeId}
            version={APP_VERSION}
            isTestEnv={envInfo?.is_test}
            updater={updater}
          />
        )}

        {/* VIEW 2: Collection */}
        {activeTab === 'collection' && (
          <CollectionView
            palette={palette}
            onShowCard={openCardOverlay}
            refreshTrigger={collectionRefreshTrigger}
          />
        )}

        {/* VIEW 3: Live Match HUD */}
        {activeTab === 'live' && (
          <LiveHUDView
            palette={palette}
            liveMatchState={liveMatchState}
            onShowCard={openCardOverlay}
            formatChipColor={formatChipColor}
            onCloseMatch={handleCloseLiveMatch}
            onSelectMatch={handleSelectMatch}
          />
        )}

        {/* VIEW 3B: Draft Helper & Test Panel */}
        {activeTab === 'draft' && (
          <DraftView
            palette={palette}
            isTestEnv={Boolean(envInfo?.is_test)}
            onShowCard={openCardOverlay}
          />
        )}

        {/* VIEW 4A: Deck Library */}
        {activeTab === 'decks' && (
          <div className="flex-1 min-h-0 flex flex-col" style={{ display: selectedDeckName ? 'none' : 'flex' }}>
            <DeckLibraryView
              deckOverview={deckOverview}
              palette={palette}
              showFlair={deckBoxFlair}
              onSelectDeck={handleSelectDeck}
              onDeleteDeck={handleDeleteDeckRequest}
              onOpenCardOverlay={openCardOverlay}
              formatChipColor={formatChipColor}
              winRateColor={winRateColor}
              renderDeckArt={renderDeckArt}
              renderDeckColorIdentity={renderDeckColorIdentity}
              renderManaHistogram={renderManaHistogram}
            />
          </div>
        )}

        {/* VIEW 4B: Pack Openings */}
        {activeTab === 'pack_openings' && (
          <PackOpeningsView
            palette={palette}
            onShowCard={openCardOverlay}
            onOpenCosmetic={openCosmeticFromReward}
          />
        )}

        {/* VIEW 4C: Cosmetics */}
        {activeTab === 'cosmetics' && (
          <div className="flex-1 min-h-0 flex flex-col space-y-3 px-8 py-4 overflow-hidden select-none">
            <div className="flex items-center justify-between pb-2 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="ms ms-ability-constellation text-2xl leading-none" style={{ color: palette?.accent || '#A855F7' }} />
                <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
                  COSMETICS
                </h1>
                <span className="text-xs text-neutral-400 font-sans ml-2">
                  (owned card styles, avatars, pets, sleeves, titles, stickers & emotes)
                </span>
              </div>
            </div>
            <CosmeticsPanel palette={palette} focus={cosmeticFocus} />
          </div>
        )}

        {/* VIEW 2: Overhauled Modern Match History View */}
        {activeTab === 'matches' && (
          <MatchHistoryView
            matches={matches}
            deckOverview={deckOverview}
            palette={palette}
            formatOptions={formatOptions}
            onSelectMatch={handleSelectMatch}
            onSelectDeck={handleSelectDeck}
            onShowCard={openCardOverlay}
            initialSearch={matchHistorySearch}
            onSearchChange={setMatchHistorySearch}
            onDeleteMatch={() => loadData()}
          />
        )}

        {/* VIEW 2B: Dedicated Ranked Ladder View */}
        {activeTab === 'ranked' && (
          <RankedLadderView
            palette={palette}
            matches={matches}
            deckOverview={deckOverview}
            onSelectMatch={handleSelectMatch}
            onSelectDeck={handleSelectDeck}
            onShowCard={openCardOverlay}
          />
        )}

        {/* VIEW 5: Global Achievements */}
        {activeTab === 'achievements' && (
          <AchievementsView
            palette={palette}
            initialAchievement={initialAchievementName}
            onClearInitialAchievement={handleClearInitialAchievement}
            onShowCard={openCardOverlay}
            onSelectMatch={handleSelectMatch}
          />
        )}

        {/* VIEW 6: Global Leaderboards */}
        {activeTab === 'leaderboards' && (
          <LeaderboardsView
            palette={palette}
            onShowCard={openCardOverlay}
          />
        )}
      </main>

      {/* Deck Detail Modal (overlay, browser-style back) */}
      <DeckDetailView
        isOpen={!!selectedDeckName}
        deckName={selectedDeckName || ''}
        detail={deckDetail}
        palette={palette}
        onBack={() => {
          setSelectedDeckName(null);
          if (deckReturnToCard) {
            const restore = deckReturnToCard;
            setDeckReturnToCard(null);
            setDeckCardOverlay(restore.overlay);
            setCardNav(restore.nav);
          }
        }}
        onSelectMatch={(matchId) => {
          setSelectedMatchId(matchId);
          setIsFullInfoOpen(true);
        }}
        onViewAll={() => {
          setDeckReturnToCard(null);
          setMatchHistorySearch(deckDetail?.deck_name || '');
          setSelectedDeckName(null);
          setActiveTab('matches');
        }}
        onDeckListImported={async () => {
          // Refresh deck detail (charts follow the True Decklist now) AND the
          // deck overview, so the true-decklist source icon updates live.
          if (!selectedDeckName) return;
          try {
            const detail = await invoke<any>('get_deck_detail', { deckName: selectedDeckName });
            setDeckDetail(detail);
            await loadDeckOverview();
          } catch (e) {
            console.error('Failed to refresh deck detail after import:', e);
          }
        }}
        formatDateShort={formatDateShort}
        onShowCard={(card, isCommander, list) => openCardOverlay(card, isCommander, list)}
        onDeleteDeck={(name) => setDeckToDelete(name)}
      />

      {/* Stage 5B: Full Match Info Overlay Modal */}
      <FullMatchInfoModal
        isOpen={isFullInfoOpen}
        onClose={() => setIsFullInfoOpen(false)}
        selectedMatch={selectedMatch}
        cards={selectedMatchCards}
        commanderInfo={commanderInfo}
        palette={palette}
        impactfulGrpIds={new Set(impactfulCards.map((c) => c.grp_id))}
        impactfulCards={impactfulCards}
        onSelectDeck={(deckName) => {
          setIsFullInfoOpen(false);
          setSelectedDeckName(deckName);
        }}
        onSelectOpponent={(oppName) => {
          setIsFullInfoOpen(false);
          setTargetOpponentName(oppName);
          setIsH2HOpen(true);
        }}
        onShowCard={(card, isCommander, list) => openCardOverlay(card, isCommander, list)}
      />

      {/* Stage 5D: Opponent Head-to-Head Statistics Modal */}
      <OpponentH2HModal
        isOpen={isH2HOpen}
        onClose={() => setIsH2HOpen(false)}
        opponentName={targetOpponentName}
        palette={palette}
        onSelectMatch={(matchId) => {
          setSelectedMatchId(matchId);
          setIsFullInfoOpen(true);
        }}
      />
      {/* Card Inspector Modal */}
      <CardInspectorModal
        isOpen={!!deckCardOverlay}
        onClose={closeCardOverlay}
        deckCardOverlay={deckCardOverlay}
        palette={palette}
        overlayPrintings={overlayPrintings}
        overlayPrintingsLoading={overlayPrintingsLoading}
        overlaySelected={overlaySelected}
        setOverlaySelected={setOverlaySelected}
        overlayScryfall={overlayScryfall}
        overlayScryfallLoading={overlayScryfallLoading}
        overlayFlavors={overlayFlavors}
        overlayStats={overlayStats}
        setOverlayStats={setOverlayStats}
        setDeckCardOverlay={setDeckCardOverlay}
        onSelectDeck={(deckName) => {
          setDeckReturnToCard(
            deckCardOverlay ? { overlay: deckCardOverlay, nav: cardNav } : null
          );
          setDeckCardOverlay(null);
          setCardNav(null);
          setSelectedDeckName(deckName);
        }}
        onOpenTrophyCase={() => setCardTrophyModalOpen(true)}
        onStyleChanged={() => setCollectionRefreshTrigger((t) => t + 1)}
        navInfo={cardNav ? { index: cardNav.index, total: cardNav.items.length } : null}
        onNavigateCard={navigateCardOverlay}
      />

      {/* Individual Card Trophy Case Modal */}
      <CardTrophyCaseModal
        isOpen={cardTrophyModalOpen}
        onClose={() => setCardTrophyModalOpen(false)}
        cardName={deckCardOverlay?.card?.name || 'Card'}
        titles={overlayStats?.lifetime_titles || {}}
        palette={palette}
        onSelectMatch={(matchId) => {
          setCardTrophyModalOpen(false);
          closeCardOverlay();
          setSelectedMatchId(matchId);
          setIsFullInfoOpen(true);
        }}
      />

      {/* Delete-deck confirmation modal */}
      {deckToDelete && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-black/85"
          onClick={() => setDeckToDelete(null)}
        >
          <div
            className="w-[440px] max-w-full rounded-2xl border shadow-2xl p-6 space-y-4"
            style={{ backgroundColor: palette?.surface, borderColor: palette?.border }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="rt-card-title" style={{ color: '#F87171' }}>
              Delete Deck
            </h3>
            <p className="text-sm leading-relaxed" style={{ color: palette?.text }}>
              Deleting <strong>{deckToDelete}</strong> will remove its deck list from the library.
            </p>
            <p className="text-sm" style={{ color: palette?.text }}>
              Do you want to keep the match history, or delete the deck and its matches too?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                onClick={() => setDeckToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold border transition-colors hover:bg-white/5"
                style={{ borderColor: palette?.border, color: palette?.text }}
              >
                Cancel
              </button>
              <button
                onClick={() => confirmDeleteDeck(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold border transition-colors"
                style={{ borderColor: palette?.border, color: palette?.text, backgroundColor: palette?.mantle }}
              >
                Keep Match History
              </button>
              <button
                onClick={() => confirmDeleteDeck(true)}
                className="px-4 py-2 rounded-xl text-xs font-bold transition-colors"
                style={{ backgroundColor: '#DC2626', color: '#FFF' }}
              >
                Delete Both
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FIRST-TIME SETUP WIZARD */}
      {showSetupWizard && !showSplash && (
        <FirstTimeSetupWizard
          theme={palette}
          activeThemeId={activeThemeId}
          setActiveThemeId={setActiveThemeId}
          onFinish={() => {
            setShowSetupWizard(false);
            setCollectionRefreshTrigger(prev => prev + 1);
          }}
        />
      )}

      {/* ONE-TIME LIVE LIBRARY SYNC WELCOME WIZARD (v1.10.0) */}
      {setupStatusChecked && showLiveSyncWelcome && !showSplash && !showSetupWizard && (
        <LiveLibrarySyncWelcomeModal
          isOpen={showLiveSyncWelcome}
          palette={palette}
          onDismiss={handleDismissLiveSyncWelcome}
          onOpenSettings={handleOpenSettingsFromLiveSyncWelcome}
        />
      )}

      {/* ONE-TIME AVATAR ONBOARDING MODAL */}
      {setupStatusChecked && showAvatarOnboarding && !showSplash && !showSetupWizard && !showLiveSyncWelcome && (
        <AvatarOnboardingModal onClose={() => setShowAvatarOnboarding(false)} />
      )}

      {/* ONE-TIME WHAT'S NEW SPLASH MODAL (v2.5.0) */}
      {setupStatusChecked && showWhatsNew && !showSplash && !showSetupWizard && !showAvatarOnboarding && !showLiveSyncWelcome && (
        <WhatsNewModal
          isOpen={showWhatsNew}
          onClose={handleDismissWhatsNew}
          onOpenCardLibrary={handleOpenCardLibraryFromWhatsNew}
          onOpenGitHubIssues={handleOpenGitHubIssues}
        />
      )}

      {/* NEW SETS DETECTED REMINDER MODAL */}
      {setupStatusChecked && showNewSetReminder && !showSplash && !showSetupWizard && !showLiveSyncWelcome && (
        <NewSetReminderModal
          isOpen={showNewSetReminder}
          onClose={() => setShowNewSetReminder(false)}
          newSets={detectedNewSets}
          allScryfallSets={allScryfallSets}
          palette={palette}
          onSyncComplete={() => {
            setCollectionRefreshTrigger((prev) => prev + 1);
          }}
        />
      )}

      {/* NEW AVATARS DETECTED REMINDER MODAL */}
      {setupStatusChecked && showAvatarReminder && !showSplash && !showSetupWizard && !showAvatarOnboarding && !showLiveSyncWelcome && (
        <NewAvatarReminderModal
          isOpen={showAvatarReminder}
          onClose={() => setShowAvatarReminder(false)}
          cachedCount={avatarReminderData.cachedCount}
          bundleMtime={avatarReminderData.bundleMtime}
          onSyncComplete={(count) => {
            setAvatarReminderData(prev => ({ ...prev, cachedCount: count }));
          }}
        />
      )}

      {/* SPLASH SCREEN */}
      {showSplash && (
        <div
          onClick={() => setShowSplash(false)}
          className="fixed inset-0 z-50 flex items-center justify-center cursor-pointer select-none bg-black/90"
        >
          <div className="flex flex-col items-center justify-center space-y-6">
            <img
              src={symbolIcon}
              alt="Rhystic Tracker"
              className="w-auto h-[145px] object-contain drop-shadow-[0_20px_50px_rgba(56,189,248,0.6)]"
            />
            <img
              src={logoImg}
              alt="Rhystic Tracker"
              className="w-auto h-[110px] max-w-[85vw] object-contain drop-shadow-[0_20px_50px_rgba(0,0,0,0.95)]"
            />
            <div className="pt-3 text-center">
              <span className="text-base font-mono font-extrabold tracking-widest text-white drop-shadow-md uppercase">
                v{APP_VERSION}{envInfo?.is_test ? ' — Test Environment' : ''}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
