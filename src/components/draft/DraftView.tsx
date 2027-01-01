import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ChevronDown, ChevronRight, Pin, ExternalLink, Download, X, RefreshCw } from 'lucide-react';
import { RHYSTIC_GITHUB_ISSUES_URL } from '../WhatsNewModal';
import { ManaPip } from '../ManaPip';
import { DraftCardsGlyph } from '../common/SectionGlyphs';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';
import { useModalEscape } from '../../utils/modalStack';
import {
  refreshDraftRatingsFromDatasetsBranch,
  ensureFreshDraftRatings,
  fetchDraftDatasetsManifest,
  downloadDraftDatasetsFromManifest,
  DraftRatingsDatasetSummary,
  DatasetManifest,
  DatasetManifestEntry,
} from '../../utils/draftDatasets';
import { DraftReplayModal, DraftSessionSummary } from './DraftReplayModal';
import { DraftManaCurve } from './DraftManaCurve';
import { DraftDeckBuilder } from './DraftDeckBuilder';
import {
  DraftGradeBadge,
  DraftReasonText,
  DraftRaritySymbol,
  DraftCardHoverPreview,
  HoveredCardPreviewData,
  alsaToneClass,
  mtgRarityColor,
  findCheekyRareDraft,
  buildPackRowHighlightStyle,
} from './DraftGradeBadge';
import { SetSymbol } from '../common/SetSymbol';

interface DraftViewProps {
  palette?: {
    accent?: string;
    border?: string;
    text?: string;
    subtext?: string;
    surface?: string;
  } | null;
  isTestEnv?: boolean;
  onShowCard?: (card: any, isCommander?: boolean, list?: any[]) => void;
}

type TestScenarioId =
  | 'quick'
  | 'premier-missing-p1p1'
  | 'pick-two'
  | 'mid-draft-launch'
  | 'duplicate-lines'
  | 'unknown-grpid';

type MemoryTestMode = 'match' | 'mismatch' | 'unavailable';

const draftDatasetEntryKey = (entry: { expansion: string; format: string }) =>
  `${entry.expansion.toUpperCase()}|${entry.format}`;

const draftDatasetFormatLabel = (format: string): string => {
  switch (format) {
    case 'PremierDraftCombined':
    case 'PremierDraft':
      return 'Premier';
    case 'QuickDraft':
      return 'Quick';
    case 'PickTwoDraft':
      return 'Pick Two';
    case 'TradDraft':
      return 'Traditional';
    case 'TestFixture':
      return 'Test Fixture';
    default:
      return format;
  }
};

interface DraftCardInfo {
  grp_id: number;
  name: string;
  mana_cost: string | null;
  cmc: number;
  card_type: string | null;
  colors: string;
  set_code: string | null;
  rarity: number;
  owned_count: number;
  known: boolean;
}

interface DraftTraceEntry {
  id: number;
  timestamp: string;
  raw_line: string;
  format_tag: string;
  parser_summary: string;
  resulting_state: string;
  status: string;
  error_detail: string | null;
}

interface DraftStateView {
  phase: 'idle' | 'drafting' | 'completed';
  draft_id: string | null;
  event_name: string | null;
  set_code: string | null;
  format: string;
  pack_number: number;
  pick_number: number;
  picks_per_step: number;
  current_pack: DraftCardInfo[];
  picked_pool: DraftCardInfo[];
  active_source: string; // "Idle" | "Memory" | "Log"
  memory_verified: boolean;
  last_updated: string | null;
  fallback_reason: string | null;
  memory_locked_to_log: boolean;
  winning_source_reason: string | null;
}

interface DraftSimStatus {
  running: boolean;
  auto_playing: boolean;
  scenario: TestScenarioId | null;
  memory_mode: MemoryTestMode;
  pack_source: string;
  fake_log_path: string | null;
  fixture_verified_count: number;
  provisional_count: number;
  trace: DraftTraceEntry[];
  state: DraftStateView;
}

interface ScoredPackCard {
  grp_id: number;
  letter_grade: string | null;
  gih_wr: number | null;
  gih_games: number;
  alsa: number | null;
  ata: number | null;
  iwd: number | null;
  low_sample: boolean;
  rank_method: string;
  overall_score: number;
  color_score: number;
  is_on_color: boolean;
  is_pivot_candidate: boolean;
  reason: string;
}

interface PickHighlight {
  grp_id: number;
  card_name: string;
  letter_grade: string | null;
  gih_wr: number | null;
  reason: string;
}

interface EmergingColorPair {
  pair: string;
  score: number;
  pool_matches: number;
  archetype_win_rate: number | null;
}

interface DeckCompositionTargetView {
  color_filter: string;
  games: number;
  archetype_win_rate: number | null;
  target_creatures_min: number;
  target_creatures_max: number;
  target_spells_min: number;
  target_spells_max: number;
  target_lands: number;
  curve: number[];
}

interface DeckThemeTag {
  name: string;
  count: number;
  has_anchor: boolean;
}

interface DeckDirectionCard {
  grp_id: number;
  card_name: string;
  letter_grade: string | null;
  themes: string[];
}

interface DeckStyleEstimate {
  style: string;
  confidence: string;
  nonland_count: number;
  avg_mana_value: number;
  creature_ratio: number;
  early_plays: number;
  top_end: number;
  suggested_lands: number;
  themes: DeckThemeTag[];
  direction_cards: DeckDirectionCard[];
  set_theme_hint: string | null;
  summary: string;
  advice: string;
}

interface PackEvaluationView {
  has_data: boolean;
  no_data_reason: string | null;
  dataset: DraftRatingsDatasetSummary | null;
  attribution: string;
  active_color_filter: string;
  commitment_weight: number;
  emerging_pairs: EmergingColorPair[];
  deck_target: DeckCompositionTargetView | null;
  deck_style: DeckStyleEstimate | null;
  best_overall: PickHighlight | null;
  best_for_colors: PickHighlight | null;
  pivot_flag: PickHighlight | null;
  cards: ScoredPackCard[];
}

type ColorGroupKey = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C' | 'L' | 'X';

const GUILD_PAIRS = ['WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU'] as const;

const COLOR_GROUP_META: { key: ColorGroupKey; label: string }[] = [
  { key: 'W', label: 'White' },
  { key: 'U', label: 'Blue' },
  { key: 'B', label: 'Black' },
  { key: 'R', label: 'Red' },
  { key: 'G', label: 'Green' },
  { key: 'M', label: 'Multicolor' },
  { key: 'C', label: 'Colorless' },
  { key: 'L', label: 'Lands' },
  { key: 'X', label: 'Unknown' },
];

const TEST_SCENARIOS: { id: TestScenarioId; label: string; summary: string }[] = [
  { id: 'quick', label: 'Quick Draft', summary: 'Bot draft pack & pick flow' },
  { id: 'premier-missing-p1p1', label: 'Premier (Missing P1P1)', summary: 'EventJoin without P1P1 Draft.Notify' },
  { id: 'pick-two', label: 'Pick Two', summary: 'Two picks per step, pack shrinks by 2' },
  { id: 'mid-draft-launch', label: 'Mid-Draft Launch', summary: 'Pre-written P1P1–P2P3 before app attach' },
  { id: 'duplicate-lines', label: 'Duplicate Lines', summary: 'Repeated pack/pick log lines (idempotency)' },
  { id: 'unknown-grpid', label: 'Unknown grpId', summary: 'Uncached grpId mixed with real cards' },
];

const MEMORY_MODES: { id: MemoryTestMode; label: string; detail: string }[] = [
  { id: 'match', label: 'Match', detail: 'Fake memory agrees with fake log' },
  { id: 'mismatch', label: 'Mismatch', detail: 'Disagrees with log — locks to log for rest of draft' },
  { id: 'unavailable', label: 'Unavailable', detail: 'Memory unavailable — log-only path' },
];

const NotBuiltBadge: React.FC<{ stage?: string }> = ({ stage }) => (
  <span className="inline-block rounded-none border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-300 whitespace-nowrap">
    {stage ? `Not built yet · ${stage}` : 'Not built yet'}
  </span>
);

const renderOwnedDiamonds = (count: number) => {
  const clamped = Math.max(0, Math.min(4, count));
  return (
    <span className="font-mono text-xs tracking-tight whitespace-nowrap" title={`${clamped} of 4 owned`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={i < clamped ? 'text-sky-400' : 'text-neutral-700'}>
          {i < clamped ? '◆' : '◇'}
        </span>
      ))}
    </span>
  );
};

const formatTimestamp = (iso: string | null) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString();
  } catch {
    return iso;
  }
};

const shortCardType = (cardType: string | null) => {
  if (!cardType) return '';
  const main = cardType.split(/[—–-]/)[0]?.trim() || cardType;
  return main.replace(/^Legendary\s+/i, 'Leg. ');
};

const cardTypeIconClass = (cardType: string | null): string => {
  const t = (cardType || '').toLowerCase();
  if (t.includes('creature')) return 'ms-creature';
  if (t.includes('planeswalker')) return 'ms-planeswalker';
  if (t.includes('instant')) return 'ms-instant';
  if (t.includes('sorcery')) return 'ms-sorcery';
  if (t.includes('enchantment')) return 'ms-enchantment';
  if (t.includes('artifact')) return 'ms-artifact';
  if (t.includes('battle')) return 'ms-battle';
  if (t.includes('land')) return 'ms-land';
  return 'ms-multiple';
};

const rarityColor = (rarity: number): string => mtgRarityColor(rarity);

const rarityShort = (rarity: number): string => {
  switch (rarity) {
    case 5:
      return 'M';
    case 4:
      return 'R';
    case 3:
      return 'U';
    case 2:
      return 'C';
    default:
      return '—';
  }
};

const packRaritySortBucket = (card: DraftCardInfo): number => {
  if (!card.known) return 5;
  const isLand = (card.card_type || '').toLowerCase().includes('land');
  if (card.rarity >= 5) return 0;
  if (card.rarity === 4) return 1;
  if (isLand) return 4;
  if (card.rarity === 3) return 2;
  return 3;
};

const classifyColorGroup = (card: DraftCardInfo): ColorGroupKey => {
  if (!card.known) return 'X';
  if ((card.card_type || '').toLowerCase().includes('land')) return 'L';
  const found = new Set<string>();
  const numMap: Record<string, string> = { '1': 'W', '2': 'U', '3': 'B', '4': 'R', '5': 'G' };
  for (const tok of (card.colors || '').split(/[\s,]+/)) {
    const up = tok.trim().toUpperCase();
    if (numMap[up]) {
      found.add(numMap[up]);
    } else {
      for (const ch of up) {
        if (['W', 'U', 'B', 'R', 'G'].includes(ch)) found.add(ch);
      }
    }
  }
  if (found.size === 0 && card.mana_cost) {
    const mc = card.mana_cost.toUpperCase();
    for (const m of mc.matchAll(/(?:O|\{|\(|\/)([WUBRG])/g)) {
      found.add(m[1]);
    }
  }
  if (found.size === 0) return 'C';
  if (found.size > 1) return 'M';
  return Array.from(found)[0] as ColorGroupKey;
};

const renderGroupIcon = (key: ColorGroupKey) => {
  if (key === 'W' || key === 'U' || key === 'B' || key === 'R' || key === 'G' || key === 'C') {
    return <ManaPip symbol={key} size={14} />;
  }
  if (key === 'M') {
    return <span className="ms ms-multicolor text-sm text-amber-300" />;
  }
  if (key === 'L') {
    return <span className="ms ms-land text-sm text-neutral-300" />;
  }
  return <span className="font-mono text-xs text-rose-300">?</span>;
};

// Progressive grade colour scale: A (emerald) -> B (teal) -> C (neutral) -> D (amber) -> F (coral-red)
const gradeToneClass = (grade: string | null): string => {
  if (!grade) return 'text-amber-300';
  if (grade.startsWith('A')) return 'text-emerald-400';
  if (grade.startsWith('B')) return 'text-teal-300';
  if (grade.startsWith('C')) return 'text-neutral-200';
  if (grade.startsWith('D')) return 'text-amber-400';
  return 'text-rose-400';
};

// Win rate colour rule: >50% green, <50% red, 50% neutral
const winRateToneClass = (wr: number): string => {
  const pct = wr * 100;
  if (pct >= 55.0) return 'text-emerald-400';
  if (pct > 50.0) return 'text-emerald-300/90';
  if (pct < 50.0) return 'text-rose-400';
  return 'text-neutral-300';
};

const deckStyleMeta = (style: string) => {
  switch (style) {
    case 'Aggro':
      return {
        icon: 'ms-ability-haste',
        border: 'border-rose-400/45',
        bg: 'bg-rose-500/[0.07]',
        accent: 'text-rose-300',
      };
    case 'Tempo':
      return {
        icon: 'ms-instant',
        border: 'border-cyan-400/45',
        bg: 'bg-cyan-500/[0.07]',
        accent: 'text-cyan-300',
      };
    case 'Ramp':
      return {
        icon: 'ms-land',
        border: 'border-emerald-400/45',
        bg: 'bg-emerald-500/[0.07]',
        accent: 'text-emerald-300',
      };
    case 'Control':
      return {
        icon: 'ms-ability-ward',
        border: 'border-sky-400/45',
        bg: 'bg-sky-500/[0.07]',
        accent: 'text-sky-300',
      };
    case 'Combo':
      return {
        icon: 'ms-ability-activated',
        border: 'border-purple-400/50',
        bg: 'bg-purple-500/[0.08]',
        accent: 'text-purple-300',
      };
    case 'Building Around':
      return {
        icon: 'ms-ability-vigilance',
        border: 'border-teal-400/45',
        bg: 'bg-teal-500/[0.07]',
        accent: 'text-teal-300',
      };
    default:
      return {
        icon: 'ms-battle',
        border: 'border-amber-400/45',
        bg: 'bg-amber-500/[0.07]',
        accent: 'text-amber-300',
      };
  }
};

export const DraftView: React.FC<DraftViewProps> = ({
  palette,
  isTestEnv = false,
  onShowCard,
}) => {
  const accentColor = palette?.accent || '#4A7FA3';
  const [selectedScenario, setSelectedScenario] = useState<TestScenarioId>('quick');
  const [selectedMemoryMode, setSelectedMemoryMode] = useState<MemoryTestMode>('unavailable');
  const [testControlsExpanded, setTestControlsExpanded] = useState<boolean>(true);
  const [pastDraftsExpanded, setPastDraftsExpanded] = useState<boolean>(true);
  const [completedTab, setCompletedTab] = useState<'builder' | 'pool'>('builder');
  const [traceExpanded, setTraceExpanded] = useState<boolean>(false);

  const [draftState, setDraftState] = useState<DraftStateView | null>(null);
  const [simStatus, setSimStatus] = useState<DraftSimStatus | null>(null);
  const [evaluation, setEvaluation] = useState<PackEvaluationView | null>(null);
  const [cachedDatasets, setCachedDatasets] = useState<DraftRatingsDatasetSummary[]>([]);
  const [colorFilter, setColorFilter] = useState<string>('ALL');
  const [pinnedPair, setPinnedPair] = useState<string | null>(null);
  const [showAllPairsPicker, setShowAllPairsPicker] = useState<boolean>(false);
  const [refreshingRatings, setRefreshingRatings] = useState<boolean>(false);
  const [ratingsMessage, setRatingsMessage] = useState<string | null>(null);

  // Browse & download additional 17Lands datasets (beyond the active draft set).
  const [datasetBrowserOpen, setDatasetBrowserOpen] = useState(false);
  const [datasetManifest, setDatasetManifest] = useState<DatasetManifest | null>(null);
  const [datasetManifestLoading, setDatasetManifestLoading] = useState(false);
  const [datasetManifestError, setDatasetManifestError] = useState<string | null>(null);
  const [datasetBrowserMessage, setDatasetBrowserMessage] = useState<string | null>(null);
  const [downloadingDatasetKey, setDownloadingDatasetKey] = useState<string | null>(null);

  useModalEscape(datasetBrowserOpen, () => setDatasetBrowserOpen(false), 20);

  const [pendingPicks, setPendingPicks] = useState<number[]>([]);
  const [draftHistory, setDraftHistory] = useState<DraftSessionSummary[]>([]);
  const [replayDraftId, setReplayDraftId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hoveredCard, setHoveredCard] = useState<HoveredCardPreviewData | null>(null);

  const effectiveColorFilter = pinnedPair || colorFilter;

  const refresh = useCallback(async () => {
    try {
      if (isTestEnv) {
        const status = await invoke<DraftSimStatus>('get_draft_sim_status');
        setSimStatus(status);
        setDraftState(status.state);
        if (status.scenario) {
          setSelectedScenario(status.scenario);
        }
        setSelectedMemoryMode(status.memory_mode);
      } else {
        const state = await invoke<DraftStateView>('get_draft_state');
        setDraftState(state);
      }
      const [evalRes, dsList, historyList] = await Promise.all([
        invoke<PackEvaluationView>('get_draft_pack_evaluation', {
          colorFilter: effectiveColorFilter,
        }),
        invoke<DraftRatingsDatasetSummary[]>('get_draft_datasets_status'),
        invoke<DraftSessionSummary[]>('get_draft_history', { limit: 50 }),
      ]);
      setEvaluation(evalRes);
      setCachedDatasets(dsList || []);
      setDraftHistory(historyList || []);
    } catch (err) {
      setErrorMsg(String(err));
    }
  }, [isTestEnv, effectiveColorFilter]);

  useEffect(() => {
    refresh();
    const unlistenPromise = listen('draft-state-updated', () => {
      refresh();
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [refresh]);

  // Automatic stale-while-revalidate ratings fetch: quietly loads 17Lands ratings
  // on first open or whenever entering a new draft set (zero manual Refresh clicks needed).
  useEffect(() => {
    let cancelled = false;
    ensureFreshDraftRatings(draftState?.set_code)
      .then((res) => {
        if (!cancelled && res && res.loaded.length > 0) {
          refresh();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [draftState?.set_code, refresh]);

  useEffect(() => {
    setPendingPicks([]);
    setHoveredCard(null);
  }, [draftState?.pack_number, draftState?.pick_number, draftState?.phase]);

  // Auto-collapse Past Drafts while actively drafting so Current Draft gets full vertical room;
  // auto-expand again when idle or when the draft completes, and default completed view to 40-Card Deck Builder.
  useEffect(() => {
    if (draftState?.phase === 'drafting') {
      setPastDraftsExpanded(false);
    } else if (draftState?.phase === 'completed') {
      setPastDraftsExpanded(true);
      setCompletedTab('builder');
    } else if (draftState?.phase === 'idle') {
      setPastDraftsExpanded(true);
    }
  }, [draftState?.phase]);

  const handleRefreshRatings = async () => {
    setRefreshingRatings(true);
    setRatingsMessage(null);
    setErrorMsg(null);
    try {
      const res = await refreshDraftRatingsFromDatasetsBranch(draftState?.set_code);
      setRatingsMessage(res.message);
      await refresh();
    } catch (err) {
      setRatingsMessage(String(err));
    } finally {
      setRefreshingRatings(false);
    }
  };

  const handleSeedTestRatings = async () => {
    setRefreshingRatings(true);
    setRatingsMessage(null);
    setErrorMsg(null);
    try {
      const summary = await invoke<DraftRatingsDatasetSummary>('draft_seed_test_ratings', {
        expansion: draftState?.set_code || 'TRK',
      });
      setRatingsMessage(
        `Loaded synthetic test fixture for ${summary.expansion} (${summary.card_count} cards — not real 17Lands data).`
      );
      await refresh();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setRefreshingRatings(false);
    }
  };

  const loadDatasetManifest = useCallback(async () => {
    setDatasetManifestLoading(true);
    setDatasetManifestError(null);
    try {
      const manifest = await fetchDraftDatasetsManifest();
      setDatasetManifest(manifest);
    } catch (err) {
      setDatasetManifest(null);
      setDatasetManifestError(err instanceof Error ? err.message : String(err));
    } finally {
      setDatasetManifestLoading(false);
    }
  }, []);

  const openDatasetBrowser = () => {
    setDatasetBrowserOpen(true);
    setDatasetBrowserMessage(null);
    setDatasetManifestError(null);
    loadDatasetManifest();
  };

  const cachedRealDatasetMap = useMemo(() => {
    const map = new Map<string, DraftRatingsDatasetSummary>();
    for (const d of cachedDatasets) {
      if (d.is_test_fixture) continue;
      map.set(draftDatasetEntryKey(d), d);
    }
    return map;
  }, [cachedDatasets]);

  const sortedManifestEntries = useMemo(() => {
    const entries = datasetManifest?.datasets || [];
    return [...entries].sort(
      (a, b) =>
        (b.dataset_date || '').localeCompare(a.dataset_date || '') ||
        a.expansion.localeCompare(b.expansion) ||
        a.format.localeCompare(b.format)
    );
  }, [datasetManifest]);

  const missingManifestEntries = useMemo(
    () =>
      sortedManifestEntries.filter((entry) => {
        const cached = cachedRealDatasetMap.get(draftDatasetEntryKey(entry));
        return !cached || (cached.dataset_date || '') < (entry.dataset_date || '');
      }),
    [sortedManifestEntries, cachedRealDatasetMap]
  );

  const handleDownloadDatasets = async (entries: DatasetManifestEntry[]) => {
    if (entries.length === 0 || downloadingDatasetKey) return;
    setDatasetManifestError(null);
    setDatasetBrowserMessage(null);
    setDownloadingDatasetKey(entries.length === 1 ? draftDatasetEntryKey(entries[0]) : '__ALL__');
    try {
      const res = await downloadDraftDatasetsFromManifest(entries);
      setDatasetBrowserMessage(res.message);
      setRatingsMessage(res.message);
      await refresh();
    } catch (err) {
      setDatasetManifestError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingDatasetKey(null);
    }
  };

  const handleStart = async () => {
    setBusy(true);
    setErrorMsg(null);
    setPendingPicks([]);
    setPinnedPair(null);
    setColorFilter('ALL');
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_start', {
        scenario: selectedScenario,
        memoryMode: selectedMemoryMode,
      });
      setSimStatus(status);
      setDraftState(status.state);
      setTestControlsExpanded(false);
      await refresh();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePick = async (grpIds: number[]) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_pick', { grpIds });
      setSimStatus(status);
      setDraftState(status.state);
      setPendingPicks([]);
      await refresh();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePackCardClick = (card: DraftCardInfo, list?: DraftCardInfo[]) => {
    // In Test Environment step mode, clicking a pack card picks it.
    if (isTestEnv && simStatus?.running && !simStatus.auto_playing && !busy) {
      const needed = Math.min(
        draftState?.picks_per_step || 1,
        draftState?.current_pack.length || 1
      );
      if (needed <= 1) {
        handlePick([card.grp_id]);
        return;
      }
      if (pendingPicks.includes(card.grp_id)) {
        setPendingPicks(pendingPicks.filter((id) => id !== card.grp_id));
        return;
      }
      const next = [...pendingPicks, card.grp_id];
      if (next.length >= needed) {
        handlePick(next);
      } else {
        setPendingPicks(next);
      }
      return;
    }
    // In a real live draft (or paused/idle), clicking a known card opens Card Inspector.
    if (card.known && onShowCard) {
      onShowCard(
        {
          name: card.name,
          grp_id: card.grp_id,
          set_code: card.set_code,
          owned_count: card.owned_count,
        },
        false,
        list?.map((c) => ({
          name: c.name,
          grp_id: c.grp_id,
          set_code: c.set_code,
          owned_count: c.owned_count,
        }))
      );
    }
  };

  const handlePoolCardClick = (card: DraftCardInfo, list?: DraftCardInfo[]) => {
    if (card.known && onShowCard) {
      onShowCard(
        {
          name: card.name,
          grp_id: card.grp_id,
          set_code: card.set_code,
          owned_count: card.owned_count,
        },
        false,
        list?.map((c) => ({
          name: c.name,
          grp_id: c.grp_id,
          set_code: c.set_code,
          owned_count: c.owned_count,
        }))
      );
    }
  };

  const handleSetAuto = async (enabled: boolean) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_set_auto', {
        enabled,
        delayMs: 850,
      });
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMemoryModeChange = async (mode: MemoryTestMode) => {
    setSelectedMemoryMode(mode);
    if (!isTestEnv) return;
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_set_memory_mode', {
        memoryMode: mode,
      });
      setSimStatus(status);
      setDraftState(status.state);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setErrorMsg(null);
    setPendingPicks([]);
    setHoveredCard(null);
    setPinnedPair(null);
    setColorFilter('ALL');
    try {
      const status = await invoke<DraftSimStatus>('draft_sim_reset');
      setSimStatus(status);
      setDraftState(status.state);
      setTestControlsExpanded(false);
      await refresh();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHistory = async (draftId: string) => {
    if (confirmDeleteId !== draftId) {
      setConfirmDeleteId(draftId);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await invoke('delete_draft_session', { draftId });
      if (replayDraftId === draftId) setReplayDraftId(null);
      await refresh();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const activeSource = draftState?.active_source || 'Idle';
  const isIdle = activeSource === 'Idle';
  const pool = draftState?.picked_pool || [];
  const rawPack = draftState?.current_pack || [];
  const picksPerStep = draftState?.picks_per_step || 1;

  const scoreByGrp = useMemo(() => {
    const m = new Map<number, ScoredPackCard>();
    for (const c of evaluation?.cards || []) {
      m.set(c.grp_id, c);
    }
    return m;
  }, [evaluation?.cards]);

  // Sort pack: by rarity (Mythic -> Rare incl. Rare Lands -> Uncommon -> Common -> non-rare Lands -> Unknown),
  // with higher overall rating breaking ties inside each rarity tier (or ratings-first if user prefers later).
  const pack = useMemo(() => {
    return [...rawPack].sort((a, b) => {
      const bucketDiff = packRaritySortBucket(a) - packRaritySortBucket(b);
      if (bucketDiff !== 0) return bucketDiff;
      const sa = scoreByGrp.get(a.grp_id)?.overall_score ?? -99;
      const sb = scoreByGrp.get(b.grp_id)?.overall_score ?? -99;
      if (Math.abs(sb - sa) > 0.001) return sb - sa;
      return a.cmc - b.cmc || a.name.localeCompare(b.name);
    });
  }, [rawPack, scoreByGrp]);

  const creatureCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('creature')
  ).length;
  const landCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('land')
  ).length;
  const spellCount = Math.max(0, pool.length - creatureCount - landCount);

  // Non-land mana curve buckets: [1, 2, 3, 4, 5, 6+]
  const poolCurve = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0, 0];
    for (const c of pool) {
      if ((c.card_type || '').toLowerCase().includes('land')) continue;
      const mv = c.cmc || 0;
      const idx = mv <= 1 ? 0 : mv >= 6 ? 5 : mv - 1;
      buckets[idx] += 1;
    }
    return buckets;
  }, [pool]);

  const groupedPool = useMemo(() => {
    const buckets = new Map<ColorGroupKey, Map<number, { card: DraftCardInfo; qty: number }>>();
    for (const card of pool) {
      const key = classifyColorGroup(card);
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = new Map();
        buckets.set(key, bucket);
      }
      const existing = bucket.get(card.grp_id);
      if (existing) {
        existing.qty += 1;
      } else {
        bucket.set(card.grp_id, { card, qty: 1 });
      }
    }
    return COLOR_GROUP_META.filter((m) => buckets.has(m.key)).map((m) => {
      const items = Array.from(buckets.get(m.key)!.values()).sort(
        (a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)
      );
      const total = items.reduce((sum, it) => sum + it.qty, 0);
      return { ...m, items, total };
    });
  }, [pool]);

  const trace = simStatus?.trace || [];
  const errorCount = trace.filter((t) => t.status === 'error').length;
  const ignoredCount = trace.filter((t) => t.status === 'ignored').length;

  const activeMemoryModeMeta =
    MEMORY_MODES.find((m) => m.id === selectedMemoryMode) || MEMORY_MODES[2];
  const canClickPick = Boolean(isTestEnv && simStatus?.running && !simStatus.auto_playing && !busy);

  const activeDataset = evaluation?.dataset || cachedDatasets[0] || null;
  const activeDraftSet = (draftState?.set_code || '').toUpperCase();
  const activeSetMissingInManifest = Boolean(
    activeDraftSet &&
      datasetManifest &&
      (datasetManifest.datasets || []).length > 0 &&
      !(datasetManifest.datasets || []).some(
        (e) => e.expansion.toUpperCase() === activeDraftSet
      )
  );
  const deckTarget = evaluation?.deck_target || null;

  const showCardPreview = (card: DraftCardInfo, e: React.MouseEvent) => {
    if (!card.known) {
      setHoveredCard(null);
      return;
    }
    setHoveredCard({ name: card.name, set_code: card.set_code, x: e.clientX, y: e.clientY });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden select-none">
      {/* Page Header & Global Draft Toolbar (Data Source merged cleanly inline) */}
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/10 shrink-0 flex-wrap">
        <div className="flex items-center gap-2.5 flex-wrap">
          <DraftCardsGlyph className="w-6 h-6" style={{ color: accentColor }} />
          <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            DRAFT
          </h1>
          {/* Compact inline Data Source indicator (replaces full-width Data Source bar) */}
          <span
            title={`Data Source: ${activeSource}${
              activeSource === 'Memory' && !draftState?.memory_verified ? ' (Unverified)' : ''
            } · Last Updated: ${formatTimestamp(draftState?.last_updated || null)}${
              draftState?.fallback_reason ? ` · Fallback: ${draftState.fallback_reason}` : ''
            }`}
            className={`ml-1 inline-flex items-center gap-1.5 px-2 py-0.5 border rounded-none font-mono text-[11px] tabular-nums cursor-help ${
              draftState?.fallback_reason
                ? 'border-amber-400/45 bg-amber-500/10 text-amber-200'
                : isIdle
                ? 'border-white/15 bg-white/[0.03] text-neutral-400'
                : activeSource === 'Memory'
                ? 'border-amber-400/45 bg-amber-500/10 text-amber-200'
                : 'border-teal-500/40 bg-teal-500/10 text-teal-200'
            }`}
          >
            <span className="uppercase font-semibold">
              {isIdle
                ? 'Idle'
                : activeSource === 'Memory'
                ? `Memory${draftState?.memory_verified ? '' : ' (Unverified)'}`
                : 'Log'}
            </span>
            {!isIdle && draftState?.last_updated && (
              <span className="text-neutral-400">· {formatTimestamp(draftState.last_updated)}</span>
            )}
            {draftState?.fallback_reason && (
              <span className="text-amber-300" aria-label="Fallback active">
                !
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 rt-panel border border-white/10 rounded-none"
            title="Cached 17Lands Public Dataset (CC BY 4.0)"
          >
            {activeDataset ? (
              <span className="text-xs font-mono tabular-nums text-neutral-200 flex items-center gap-1.5">
                <span>
                  {activeDataset.expansion} · {activeDataset.format} · {activeDataset.dataset_date}
                </span>
                {activeDataset.is_test_fixture && (
                  <span className="border border-purple-400/40 bg-purple-500/15 px-1 py-0 text-[9px] uppercase text-purple-200">
                    Test Fixture
                  </span>
                )}
                {activeDataset.fallback_label && !activeDataset.is_test_fixture && (
                  <span className="border border-amber-400/35 bg-amber-500/10 px-1 py-0 text-[9px] uppercase text-amber-300">
                    {activeDataset.fallback_label}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-xs font-mono text-neutral-400">
                No ratings cached
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={refreshingRatings}
            onClick={handleRefreshRatings}
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 text-teal-200 text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer disabled:opacity-40"
          >
            <span>{refreshingRatings ? 'Refreshing…' : 'Refresh Ratings'}</span>
          </button>

          <button
            type="button"
            onClick={openDatasetBrowser}
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-white/20 bg-white/[0.04] hover:bg-white/[0.1] text-neutral-200 text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer"
            title="Browse and download additional 17Lands ratings datasets"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Browse Datasets</span>
          </button>

          <button
            type="button"
            onClick={() => invoke('open_draft_overlay_window').catch((err) => setErrorMsg(String(err)))}
            title="Open separate always-on-top Live Draft Overlay window"
            className="flex items-center gap-2 px-3 py-1.5 rounded-none border border-sky-500/45 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer"
          >
            <span>Open Live Overlay</span>
          </button>

          <button
            type="button"
            onClick={() =>
              invoke('open_external_url', { url: RHYSTIC_GITHUB_ISSUES_URL }).catch((err) =>
                setErrorMsg(String(err))
              )
            }
            title="Live Draft Helper is in Public Beta — report bugs, share pick feedback, or open a PR on GitHub!"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-none border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer"
          >
            <span>Beta Feedback</span>
            <ExternalLink className="w-3 h-3 text-amber-300" />
          </button>
        </div>
      </div>

      {/* Scrollable Workspace Body (fills full header width) */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        <div className="w-full space-y-2.5 pb-4">
          {/* Contextual notification banner (only shown when there is a status/error message) */}
          {(ratingsMessage || errorMsg) && (
            <div className="flex items-center justify-between gap-3 px-3 py-1.5 rt-panel border border-white/15 rounded-none text-xs font-mono">
              <div className="flex items-center gap-3 flex-wrap">
                {ratingsMessage && <span className="text-teal-300">{ratingsMessage}</span>}
                {errorMsg && <span className="text-rose-400">{errorMsg}</span>}
              </div>
              <button
                type="button"
                onClick={() => {
                  setRatingsMessage(null);
                  setErrorMsg(null);
                }}
                className="text-neutral-400 hover:text-white px-1 cursor-pointer"
                title="Dismiss"
              >
                ×
              </button>
            </div>
          )}

          {/* 1. Compact Test Controls — STRICTLY Test Environment Only, auto-tucks to 1-line bar on Start */}
          {isTestEnv && (
            <section className="rt-panel border border-purple-500/35 rounded-none px-3.5 py-2 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setTestControlsExpanded((v) => !v)}
                    className="flex items-center gap-1.5 text-left cursor-pointer hover:opacity-90"
                  >
                    {testControlsExpanded ? (
                      <ChevronDown className="w-4 h-4 text-purple-300" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-purple-300" />
                    )}
                    <span className="text-xs font-sans font-bold uppercase tracking-wider text-purple-200">
                      Test Controls
                    </span>
                  </button>
                  <span className="rounded-none border border-purple-400/35 bg-purple-500/15 px-1.5 py-0 font-mono text-[10px] uppercase tracking-wider text-purple-200">
                    {TEST_SCENARIOS.find((s) => s.id === selectedScenario)?.label || selectedScenario}
                  </span>
                  {simStatus?.running && (
                    <span className="rounded-none border border-teal-500/40 bg-teal-500/10 px-1.5 py-0 font-mono text-[10px] uppercase text-teal-300">
                      {simStatus.auto_playing ? 'Auto' : 'Step'}
                    </span>
                  )}
                </div>

                {/* Single-line playback strip always available even when collapsed */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStart}
                    className="px-2.5 py-0.5 rounded-none border border-teal-500/50 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 text-xs font-mono uppercase cursor-pointer disabled:opacity-40"
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.running || simStatus.auto_playing}
                    onClick={() => handlePick([])}
                    className="px-2.5 py-0.5 rounded-none border border-white/25 bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200 text-xs font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Next Pick
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.running || simStatus.auto_playing}
                    onClick={() => handleSetAuto(true)}
                    className="px-2.5 py-0.5 rounded-none border border-white/25 bg-white/[0.06] hover:bg-white/[0.12] text-neutral-200 text-xs font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    disabled={busy || !simStatus?.auto_playing}
                    onClick={() => handleSetAuto(false)}
                    className="px-2.5 py-0.5 rounded-none border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-mono uppercase cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    Pause
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReset}
                    className="px-2.5 py-0.5 rounded-none border border-white/20 bg-white/[0.03] hover:bg-white/[0.08] text-neutral-300 text-xs font-mono uppercase cursor-pointer disabled:opacity-40"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setTestControlsExpanded((v) => !v)}
                    className="ml-1 px-2 py-0.5 rounded-none border border-white/15 rt-panel-elevated hover:bg-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-neutral-300 hover:text-white cursor-pointer"
                  >
                    {testControlsExpanded ? 'Hide Options' : 'Options ▾'}
                  </button>
                </div>
              </div>

              {testControlsExpanded && (
                <>
                  {/* Row 1: Scenarios + Test Ratings Seed */}
                  <div className="flex items-center justify-between gap-3 flex-wrap pt-1.5 border-t border-white/10">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-400 mr-1">
                        Scenario:
                      </span>
                      {TEST_SCENARIOS.map((sc) => {
                        const active = sc.id === selectedScenario;
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => setSelectedScenario(sc.id)}
                            title={sc.summary}
                            className={`px-2.5 py-0.5 rounded-none border text-xs font-mono transition-colors cursor-pointer ${
                              active
                                ? 'rt-tab-selected shadow-sm'
                                : 'rt-tab-unselected'
                            }`}
                          >
                            {sc.label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={refreshingRatings}
                      onClick={handleSeedTestRatings}
                      title="Load synthetic test ratings into rhystic_dev.db to test Stage C scoring offline"
                      className="px-2.5 py-0.5 rounded-none border border-purple-400/40 bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 text-xs font-mono uppercase cursor-pointer disabled:opacity-40"
                    >
                      Load Test Ratings
                    </button>
                  </div>

                  {/* Row 2: Memory Test Mode + Pack Source & Line Format Provenance */}
                  <div className="flex items-center justify-between gap-3 flex-wrap pt-1.5 border-t border-white/5 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-400 mr-0.5">
                        Fake Memory:
                      </span>
                      {MEMORY_MODES.map((m) => {
                        const active = m.id === selectedMemoryMode;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleMemoryModeChange(m.id)}
                            title={m.detail}
                            className={`px-2.5 py-0.5 rounded-none border text-xs font-mono transition-colors cursor-pointer ${
                              active
                                ? 'rt-tab-selected shadow-sm'
                                : 'rt-tab-unselected'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                      <span className="text-neutral-400 font-sans ml-1">
                        {draftState?.winning_source_reason || activeMemoryModeMeta.detail}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-mono flex-wrap">
                      <span className="text-neutral-400">
                        Source:{' '}
                        <span className="text-neutral-200">
                          {simStatus?.pack_source || 'None'}
                        </span>
                      </span>
                      <span className="border border-teal-500/40 bg-teal-500/10 px-1.5 py-0 text-[11px] text-teal-300 tabular-nums">
                        verified: {simStatus?.fixture_verified_count ?? 0}
                      </span>
                      <span className="border border-amber-400/35 bg-amber-500/10 px-1.5 py-0 text-[11px] text-amber-300 tabular-nums">
                        provisional: {simStatus?.provisional_count ?? 0}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* 3. Current Draft Section */}
          <section className="rt-panel border border-white/10 rounded-none px-4 py-3 space-y-3">
            <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/10 flex-wrap">
              <div className="flex items-center gap-4 flex-wrap">
                <h2 className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                  Current Draft
                </h2>
                <div className="flex items-center gap-3 text-[13px] font-mono tabular-nums text-neutral-400">
                  <span>
                    Set: <strong className="text-white">{draftState?.set_code || '—'}</strong>
                  </span>
                  <span className="text-white/15">|</span>
                  <span>
                    Format:{' '}
                    <strong className="text-white">
                      {draftState && draftState.phase !== 'idle' ? draftState.format : '—'}
                    </strong>
                  </span>
                  <span className="text-white/15">|</span>
                  <span>
                    Pack / Pick:{' '}
                    <strong className="text-white">
                      {draftState && draftState.phase === 'drafting'
                        ? `P${draftState.pack_number}P${draftState.pick_number}${
                            picksPerStep > 1 ? ` (Pick ${picksPerStep})` : ''
                          }`
                        : draftState?.phase === 'completed'
                        ? 'Completed'
                        : '—'}
                    </strong>
                  </span>
                </div>
              </div>

              {/* When draft is completed, offer 1-click toggle between 40-Card Deck Builder & Full Picked Pool */}
              {draftState?.phase === 'completed' ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCompletedTab('builder')}
                    className={`px-3 py-1 rounded-none border text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                      completedTab === 'builder'
                        ? 'border-teal-400/70 bg-teal-500/25 text-teal-100 font-bold shadow-sm'
                        : 'rt-tab-unselected'
                    }`}
                  >
                    40-Card Deck Builder
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompletedTab('pool')}
                    className={`px-3 py-1 rounded-none border text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                      completedTab === 'pool'
                        ? 'rt-tab-selected shadow-sm'
                        : 'rt-tab-unselected'
                    }`}
                  >
                    Full Pool ({pool.length})
                  </button>
                </div>
              ) : (
              /* Clear colour-pair ratings filter */
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-300 mr-0.5 cursor-help underline decoration-dotted decoration-white/25"
                  title="Choose which archetype's win-rate data to use when rating this pack and calculating deck targets."
                >
                  Rate Pack For:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPinnedPair(null);
                    setColorFilter('ALL');
                  }}
                  title="Rate cards using All Decks win rates across every archetype"
                  className={`px-2.5 py-0.5 rounded-none border text-xs font-mono cursor-pointer ${
                    effectiveColorFilter === 'ALL'
                      ? 'rt-tab-selected shadow-sm'
                      : 'rt-tab-unselected'
                  }`}
                >
                  All Decks
                </button>
                {(evaluation?.emerging_pairs || []).map((ep) => {
                  const active = effectiveColorFilter === ep.pair;
                  const isPinned = pinnedPair === ep.pair;
                  return (
                    <button
                      key={ep.pair}
                      type="button"
                      onClick={() => {
                        setPinnedPair(null);
                        setColorFilter(ep.pair);
                      }}
                      title={`Detected from your pool (${ep.pool_matches} cards). Click to rate this pack specifically for ${ep.pair} decks.`}
                      className={`px-2.5 py-0.5 rounded-none border text-xs font-mono inline-flex items-center gap-1 cursor-pointer ${
                        active
                          ? 'border-teal-400/70 bg-teal-500/25 text-teal-100 font-bold shadow-sm'
                          : 'rt-tab-unselected'
                      }`}
                    >
                      <ManaPip symbol={ep.pair[0]} size={13} />
                      <ManaPip symbol={ep.pair[1]} size={13} />
                      <span>{ep.pair}</span>
                      {isPinned && <Pin className="w-3 h-3 text-amber-300" />}
                    </button>
                  );
                })}
                {pinnedPair &&
                  !(evaluation?.emerging_pairs || []).some((e) => e.pair === pinnedPair) && (
                    <button
                      type="button"
                      onClick={() => setPinnedPair(null)}
                      title={`Locked to ${pinnedPair} ratings — click to unlock`}
                      className="px-2.5 py-0.5 rounded-none border border-amber-400/50 bg-amber-500/15 text-amber-200 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pin className="w-3 h-3" />
                      <span>{pinnedPair} ×</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setShowAllPairsPicker((v) => !v)}
                  title="Manually pick any colour pair to rate this pack for (useful when pivoting colours)"
                  className="px-2.5 py-0.5 rounded-none border border-white/15 rt-panel-elevated hover:bg-white/[0.08] text-neutral-300 text-[11px] font-mono uppercase cursor-pointer"
                >
                  {showAllPairsPicker ? 'Close Pairs' : 'Choose Pair ▾'}
                </button>
              </div>
              )}
            </div>

            {draftState?.phase === 'completed' && completedTab === 'builder' ? (
              <DraftDeckBuilder
                draftId={draftState.draft_id}
                onShowCard={onShowCard}
              />
            ) : (
              <>

            {showAllPairsPicker && (
              <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b border-white/10">
                <span className="text-[11px] font-sans uppercase tracking-wider text-neutral-400 mr-1">
                  Rate &amp; target for colour pair:
                </span>
                {GUILD_PAIRS.map((pair) => {
                  const isPinned = pinnedPair === pair;
                  return (
                    <button
                      key={pair}
                      type="button"
                      onClick={() => {
                        setPinnedPair(isPinned ? null : pair);
                        setShowAllPairsPicker(false);
                      }}
                      className={`px-2 py-0.5 rounded-none border text-xs font-mono inline-flex items-center gap-1 cursor-pointer ${
                        isPinned
                          ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 font-bold shadow-sm'
                          : 'rt-tab-unselected'
                      }`}
                    >
                      <ManaPip symbol={pair[0]} size={13} />
                      <ManaPip symbol={pair[1]} size={13} />
                      <span>{pair}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Stage C Pick Highlights: Best Overall + Best For Your Deck + Pivot Flag + Cheeky Purple Rare-Draft */}
            {pack.length > 0 && evaluation && (
              evaluation.has_data ? (
                (() => {
                  const rareDraft = findCheekyRareDraft(
                    pack,
                    scoreByGrp,
                    evaluation.best_for_colors?.grp_id
                  );
                  const packByGrp = new Map<number, DraftCardInfo>();
                  for (const c of pack) packByGrp.set(c.grp_id, c);

                  interface SpotlightCardSpec {
                    key: string;
                    title: string;
                    grpId: number;
                    cardName: string;
                    grade: string | null;
                    gihWr: number | null;
                    reasonNode: React.ReactNode;
                    tone: 'yellow' | 'sky' | 'orange' | 'purple';
                  }

                  const spotlights: SpotlightCardSpec[] = [];
                  if (evaluation.best_overall) {
                    spotlights.push({
                      key: 'best-overall',
                      title: 'Best Overall',
                      grpId: evaluation.best_overall.grp_id,
                      cardName: evaluation.best_overall.card_name,
                      grade: evaluation.best_overall.letter_grade,
                      gihWr: evaluation.best_overall.gih_wr,
                      reasonNode: (
                        <DraftReasonText
                          text={evaluation.best_overall.reason}
                          stripLeadingGrade
                          pipSize={12}
                        />
                      ),
                      tone: 'yellow',
                    });
                  }
                  if (evaluation.best_for_colors) {
                    spotlights.push({
                      key: 'best-deck',
                      title: 'Best For Your Deck',
                      grpId: evaluation.best_for_colors.grp_id,
                      cardName: evaluation.best_for_colors.card_name,
                      grade: evaluation.best_for_colors.letter_grade,
                      gihWr: evaluation.best_for_colors.gih_wr,
                      reasonNode: (
                        <DraftReasonText
                          text={evaluation.best_for_colors.reason}
                          stripLeadingGrade
                          pipSize={12}
                        />
                      ),
                      tone: 'sky',
                    });
                  }
                  if (evaluation.pivot_flag) {
                    spotlights.push({
                      key: 'pivot',
                      title: 'Worth Switching For',
                      grpId: evaluation.pivot_flag.grp_id,
                      cardName: evaluation.pivot_flag.card_name,
                      grade: evaluation.pivot_flag.letter_grade,
                      gihWr: evaluation.pivot_flag.gih_wr,
                      reasonNode: (
                        <DraftReasonText text={evaluation.pivot_flag.reason} pipSize={12} />
                      ),
                      tone: 'orange',
                    });
                  }
                  if (rareDraft) {
                    spotlights.push({
                      key: 'rare-draft',
                      title: rareDraft.headline,
                      grpId: rareDraft.grp_id,
                      cardName: rareDraft.name,
                      grade: rareDraft.letter_grade,
                      gihWr: rareDraft.gih_wr,
                      reasonNode: rareDraft.cheeky_line,
                      tone: 'purple',
                    });
                  }

                  const toneStyles: Record<
                    SpotlightCardSpec['tone'],
                    { box: string; title: string; reason: string }
                  > = {
                    yellow: {
                      box: 'border-yellow-400/60 bg-yellow-500/[0.08] hover:bg-yellow-500/[0.13]',
                      title: 'text-yellow-300',
                      reason: 'text-neutral-200',
                    },
                    sky: {
                      box: 'border-sky-400/60 bg-sky-500/[0.08] hover:bg-sky-500/[0.13]',
                      title: 'text-sky-300',
                      reason: 'text-neutral-200',
                    },
                    orange: {
                      box: 'border-orange-400/60 bg-orange-500/[0.10] hover:bg-orange-500/[0.14]',
                      title: 'text-orange-300',
                      reason: 'text-orange-100/90',
                    },
                    purple: {
                      box: 'border-purple-400/65 bg-purple-500/[0.10] hover:bg-purple-500/[0.15]',
                      title: 'text-purple-300',
                      reason: 'text-purple-100/90',
                    },
                  };

                  const gridCols =
                    spotlights.length >= 4
                      ? 'grid-cols-1 lg:grid-cols-2 2xl:grid-cols-4'
                      : spotlights.length === 3
                      ? 'grid-cols-1 lg:grid-cols-2 xl:grid-cols-3'
                      : 'grid-cols-1 md:grid-cols-2';

                  return (
                    <div className={`grid ${gridCols} gap-2.5`}>
                      {spotlights.map((sp) => {
                        const cardInfo = packByGrp.get(sp.grpId);
                        const rColor = cardInfo?.known
                          ? mtgRarityColor(cardInfo.rarity)
                          : '#94A3B8';
                        const st = toneStyles[sp.tone];
                        return (
                          <div
                            key={sp.key}
                            onClick={() => cardInfo && handlePackCardClick(cardInfo, pack)}
                            onMouseEnter={(e) => cardInfo && showCardPreview(cardInfo, e)}
                            onMouseLeave={() => setHoveredCard(null)}
                            className={`border ${st.box} rounded-none overflow-hidden flex items-stretch min-w-0 cursor-pointer transition-colors`}
                          >
                            {/* Left: Landscape Cropped Card Art */}
                            <div className="w-[116px] sm:w-[132px] min-h-[86px] shrink-0 border-r border-white/10 rt-panel-inset overflow-hidden">
                              <CardImage
                                name={sp.cardName}
                                version="art_crop"
                                printing={
                                  cardInfo?.set_code
                                    ? { setCode: cardInfo.set_code }
                                    : undefined
                                }
                                placeholder={cardInfo}
                                className="w-full h-full"
                              />
                            </div>

                            {/* Right: Category Header + Card Identity + Pick Reason */}
                            <div className="flex-1 min-w-0 px-3 py-2 flex flex-col justify-between gap-1">
                              {/* Row 1: Category Title + Grade Stamp + Win Rate */}
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[11px] font-sans font-bold uppercase tracking-wider truncate ${st.title}`}
                                >
                                  {sp.title}
                                </span>
                                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold tabular-nums shrink-0">
                                  <DraftGradeBadge grade={sp.grade} size="sm" />
                                  {sp.gihWr !== null && (
                                    <span className={winRateToneClass(sp.gihWr)}>
                                      {(sp.gihWr * 100).toFixed(1)}%
                                    </span>
                                  )}
                                </span>
                              </div>

                              {/* Row 2: [Type Icon] [Set Rarity Symbol] Card Name ... [Mana Pips] */}
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {cardInfo?.known && (
                                    <span
                                      className={`ms ${cardTypeIconClass(cardInfo.card_type)} text-[14px] leading-none shrink-0`}
                                      style={{
                                        color: cardInfo.rarity >= 4 ? rColor : '#94A3B8',
                                      }}
                                      title={shortCardType(cardInfo.card_type) || undefined}
                                    />
                                  )}
                                  {cardInfo && (
                                    <span className="shrink-0 flex items-center">
                                      <DraftRaritySymbol
                                        setCode={cardInfo.set_code || draftState?.set_code}
                                        rarity={cardInfo.rarity}
                                        known={cardInfo.known}
                                        sizeClass="text-[16px]"
                                      />
                                    </span>
                                  )}
                                  <span className="text-[14px] font-sans font-bold text-white truncate">
                                    {sp.cardName}
                                  </span>
                                </div>
                                {cardInfo?.known && cardInfo.mana_cost && (
                                  <span className="shrink-0 inline-flex items-center">
                                    <RenderManaCost costStr={cardInfo.mana_cost} size={14} />
                                  </span>
                                )}
                              </div>

                              {/* Row 3: Readable Multi-Line Pick Advice */}
                              <div
                                className={`text-xs font-sans leading-snug line-clamp-2 ${st.reason}`}
                              >
                                {sp.reasonNode}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              ) : (
                <div className="px-3 py-2 rt-panel-elevated border border-white/10 rounded-none flex items-center justify-between gap-3 flex-wrap text-xs">
                  <span className="font-sans text-neutral-300">
                    <strong className="font-mono text-amber-300">No 17Lands public data yet</strong>{' '}
                    for {draftState?.set_code || 'this set'}. Click{' '}
                    <span className="font-mono text-teal-300">Browse Datasets</span> or{' '}
                    <span className="font-mono text-teal-300">Refresh Ratings</span> to check the{' '}
                    <span className="font-mono">datasets</span> branch
                    {isTestEnv ? ' or Load Test Ratings in Test Controls to test scoring offline.' : '.'}
                  </span>
                </div>
              )
            )}

            {/* Responsive split: stacked cleanly up to 2xl (1536px); balanced 50/50 split on wide/ultrawide with zero horizontal scroll */}
            <div className="grid grid-cols-1 2xl:grid-cols-[minmax(620px,50%)_minmax(0,1fr)] gap-5 items-start">
              {/* Current Pack (compact aligned columns — never scrolls horizontally) */}
              <div className="min-w-0">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                      Current Pack
                    </span>
                    {canClickPick && pack.length > 0 && (
                      <span className="text-xs font-mono text-teal-300">
                        ·{' '}
                        {picksPerStep > 1
                          ? `Click ${Math.min(picksPerStep, pack.length)} cards (${pendingPicks.length}/${Math.min(picksPerStep, pack.length)})`
                          : 'Click a card to pick'}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono tabular-nums text-neutral-400">
                    {pack.length} {pack.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>

                {/* Aligned column header matching Match History sizing with plain-language hover tooltips */}
                <div className="flex items-center gap-1.5 px-2 py-2 border-b border-white/10 text-xs font-sans font-bold text-neutral-200">
                  <div className="w-5 shrink-0 text-center" aria-label="Card Type" />
                  <div className="w-6 shrink-0 text-center" title="Card Rarity (M = Mythic, R = Rare, U = Uncommon, C = Common)">
                    Rar
                  </div>
                  <div className="flex-1 min-w-[120px] text-left">Card</div>
                  <div className="w-[70px] shrink-0 text-right">Cost</div>
                  <div className="w-[96px] shrink-0 text-left hidden lg:block">Type</div>
                  <div
                    className="w-[44px] shrink-0 text-center cursor-help underline decoration-dotted decoration-white/25"
                    title="Letter Grade computed from 17Lands Games-in-Hand Win Rate relative to the set average (A+ best to F worst)."
                  >
                    Grade
                  </div>
                  <div
                    className="w-[56px] shrink-0 text-center cursor-help underline decoration-dotted decoration-white/25"
                    title="Win Rate (GIH WR): Win rate when this card is in your opening hand or drawn during the game. Green > 50%, Red < 50%."
                  >
                    WR
                  </div>
                  <div
                    className="w-[44px] shrink-0 text-center hidden md:block cursor-help underline decoration-dotted decoration-white/25"
                    title="ALSA (Average Last Seen At): The average pick number when this card is last seen in a pack. Higher = likely to wheel; lower = taken early."
                  >
                    ALSA
                  </div>
                  <div
                    className="w-[48px] shrink-0 text-center hidden md:block cursor-help underline decoration-dotted decoration-white/25"
                    title="IWD (Improvement When Drawn): Win-rate change in percentage points when you draw this card vs. when it stays in your library."
                  >
                    IWD
                  </div>
                  <div className="w-[56px] shrink-0 text-center">Owned</div>
                </div>

                {pack.length === 0 ? (
                  <div className="py-8 px-4 text-center border-b border-white/5">
                    {draftState?.phase === 'drafting' ? (
                      <p className="text-xs font-sans text-amber-300">
                        Waiting for pack notification (Premier P1P1 has no Draft.Notify in Player.log). Click{' '}
                        <span className="font-mono">Next Pick</span> or switch Fake Memory to{' '}
                        <span className="font-mono">Match</span> to test recovery.
                      </p>
                    ) : draftState?.phase === 'completed' ? (
                      <p className="text-xs font-sans text-teal-300">
                        Draft complete — {pool.length} cards in your picked pool.
                      </p>
                    ) : (
                      <p className="text-xs font-sans text-neutral-400">
                        No active draft pack.{' '}
                        {isTestEnv
                          ? 'Choose a scenario above and click Start to run the fake Player.log simulator.'
                          : 'Enter a draft in MTG Arena to begin tracking.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-white/5">
                    {pack.map((card, idx) => {
                      const isSelected = pendingPicks.includes(card.grp_id);
                      const score = scoreByGrp.get(card.grp_id);
                      const isBestOverall = evaluation?.best_overall?.grp_id === card.grp_id;
                      const isBestColors = evaluation?.best_for_colors?.grp_id === card.grp_id;
                      const isPivot = evaluation?.pivot_flag?.grp_id === card.grp_id;
                      const isRareDraft = card.known && card.rarity >= 4 && card.owned_count === 0;
                      const compactType = shortCardType(card.card_type);
                      const rColor = card.known ? mtgRarityColor(card.rarity) : '#FB7185';
                      const rFull = !card.known
                        ? 'Unknown'
                        : card.rarity >= 5
                        ? 'Mythic Rare'
                        : card.rarity === 4
                        ? 'Rare'
                        : card.rarity === 3
                        ? 'Uncommon'
                        : 'Common';
                      const fallbackRowBg = !card.known
                        ? 'rgba(244, 63, 94, 0.10)'
                        : card.rarity >= 5
                        ? 'rgba(249, 115, 22, 0.06)'
                        : card.rarity === 4
                        ? 'rgba(251, 191, 36, 0.04)'
                        : undefined;
                      const leftAccent =
                        card.known && card.rarity >= 4
                          ? rColor
                          : 'rgba(255, 255, 255, 0.06)';
                      const highlightStyle = buildPackRowHighlightStyle(
                        {
                          isSelected,
                          isBestOverall,
                          isBestDeck: isBestColors,
                          isRareDraft,
                          isPivot,
                        },
                        fallbackRowBg,
                        leftAccent
                      );

                      return (
                        <div
                          key={`${card.grp_id}-${idx}`}
                          onClick={() => handlePackCardClick(card, pack)}
                          onMouseEnter={(e) => showCardPreview(card, e)}
                          onMouseLeave={() => setHoveredCard(null)}
                          style={highlightStyle}
                          className="flex items-center gap-1.5 px-2 py-1.5 text-[13px] transition-colors cursor-pointer hover:brightness-110"
                        >
                          <div
                            className="w-5 shrink-0 flex items-center justify-center"
                            title={`${rFull}${compactType ? ` · ${compactType}` : ''}`}
                          >
                            {card.known ? (
                              <span
                                className={`ms ${cardTypeIconClass(card.card_type)} text-[14px] leading-none`}
                                style={{ color: card.rarity >= 4 ? rColor : '#94A3B8' }}
                              />
                            ) : (
                              <span className="font-mono text-xs text-rose-400">?</span>
                            )}
                          </div>

                          <div className="w-6 shrink-0 flex items-center justify-center">
                            <DraftRaritySymbol
                              setCode={card.set_code || draftState?.set_code}
                              rarity={card.rarity}
                              known={card.known}
                              sizeClass="text-[17px]"
                            />
                          </div>

                          <div className="flex-1 min-w-[120px] flex items-center gap-1.5 overflow-hidden">
                            <span
                              className={`truncate font-semibold ${
                                card.known ? 'text-neutral-100 font-sans' : 'text-rose-300 font-mono'
                              }`}
                            >
                              {card.name}
                            </span>
                            {isBestOverall && (
                              <span className="shrink-0 border border-yellow-400/75 bg-yellow-500/20 px-1 py-0 text-[10px] font-mono font-bold uppercase text-yellow-200">
                                Top
                              </span>
                            )}
                            {isBestColors && (
                              <span className="shrink-0 border border-sky-400/75 bg-sky-500/20 px-1 py-0 text-[10px] font-mono font-bold uppercase text-sky-200">
                                Deck
                              </span>
                            )}
                            {isPivot && (
                              <span className="shrink-0 border border-orange-400/75 bg-orange-500/20 px-1 py-0 text-[10px] font-mono font-bold uppercase text-orange-200">
                                Switch?
                              </span>
                            )}
                            {isRareDraft && (
                              <span
                                title={`Unowned ${card.rarity >= 5 ? 'Mythic Rare' : 'Rare'} (0 of 4 in collection)`}
                                className="shrink-0 border border-purple-400/75 bg-purple-500/20 px-1 py-0 text-[10px] font-mono font-bold uppercase text-purple-200"
                              >
                                Shiny
                              </span>
                            )}
                            {!card.known && (
                              <span className="shrink-0 border border-rose-400/40 bg-rose-500/15 px-1 py-0 text-[10px] font-mono uppercase text-rose-300">
                                Unknown
                              </span>
                            )}
                          </div>

                          <div className="w-[70px] shrink-0 flex items-center justify-end">
                            {card.known && card.mana_cost ? (
                              <RenderManaCost costStr={card.mana_cost} size={14} />
                            ) : (
                              <span className="text-neutral-600 font-mono text-xs">—</span>
                            )}
                          </div>

                          <div
                            className="w-[96px] shrink-0 text-xs text-neutral-400 truncate hidden lg:block"
                            title={card.card_type || undefined}
                          >
                            {compactType || '—'}
                          </div>

                          {/* Separate Grade column with circular Beleren grade stamp */}
                          <div
                            className="w-[44px] shrink-0 flex items-center justify-center"
                            title={score?.reason || undefined}
                          >
                            {score ? (
                              <DraftGradeBadge
                                grade={score.letter_grade}
                                lowSample={score.low_sample}
                                size="sm"
                                title={
                                  score.letter_grade
                                    ? score.reason
                                    : `Low sample (${score.gih_games} games) — ranked by ATA`
                                }
                              />
                            ) : (
                              <span className="text-neutral-600 font-mono text-xs">—</span>
                            )}
                          </div>

                          {/* Separate Win Rate column: >50% green, <50% red */}
                          <div
                            className="w-[56px] shrink-0 text-center font-mono text-xs tabular-nums"
                            title={
                              score?.gih_wr !== null && score?.gih_wr !== undefined
                                ? `${(score.gih_wr * 100).toFixed(1)}% GIH Win Rate (${score.gih_games} games)`
                                : score
                                ? `Low sample (${score.gih_games} games) — ranked by ATA`
                                : undefined
                            }
                          >
                            {score ? (
                              score.gih_wr !== null ? (
                                <span className={winRateToneClass(score.gih_wr)}>
                                  {(score.gih_wr * 100).toFixed(1)}%
                                </span>
                              ) : (
                                <span className="text-amber-300/80 text-[11px]">
                                  {score.gih_games}g
                                </span>
                              )
                            ) : (
                              <span className="text-neutral-600">—</span>
                            )}
                          </div>

                          {/* ALSA */}
                          <div className="w-[44px] shrink-0 text-center font-mono text-xs tabular-nums hidden md:block">
                            {score?.alsa !== null && score?.alsa !== undefined ? (
                              <span className={alsaToneClass(score.alsa)}>
                                {score.alsa.toFixed(1)}
                              </span>
                            ) : (
                              <span className="text-neutral-600">—</span>
                            )}
                          </div>

                          {/* IWD */}
                          <div className="w-[48px] shrink-0 text-center font-mono text-xs tabular-nums hidden md:block">
                            {score?.iwd !== null && score?.iwd !== undefined ? (
                              <span
                                className={
                                  score.iwd >= 0.02
                                    ? 'text-emerald-400'
                                    : score.iwd <= -0.02
                                    ? 'text-rose-400'
                                    : 'text-neutral-300'
                                }
                              >
                                {score.iwd >= 0 ? '+' : ''}
                                {(score.iwd * 100).toFixed(1)}
                              </span>
                            ) : (
                              <span className="text-neutral-600">—</span>
                            )}
                          </div>

                          <div className="w-[56px] shrink-0 text-center">
                            {card.known ? (
                              renderOwnedDiamonds(card.owned_count)
                            ) : (
                              <span className="text-neutral-600 font-mono">—</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {evaluation?.has_data && (
                  <div className="pt-2 text-[11px] font-mono text-neutral-500">
                    {evaluation.attribution}
                  </div>
                )}
              </div>

              {/* Picked Pool — grouped by colour in balanced auto-fit columns, sorted by mana value */}
              <div className="min-w-0 flex flex-col border-t 2xl:border-t-0 2xl:border-l border-white/10 pt-3 2xl:pt-0 2xl:pl-5">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <span className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                    Picked Pool
                  </span>
                  <span className="text-xs font-mono tabular-nums text-neutral-400">
                    {pool.length} {pool.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>

                {/* Winning-deck composition targets + 6-bucket mana curve */}
                <div className="py-2.5 border-b border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-neutral-200 flex-wrap">
                      <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-400">
                        Deck Target ({deckTarget?.color_filter || '—'})
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="ms ms-creature text-sm text-neutral-300" />
                        {creatureCount} /{' '}
                        {deckTarget
                          ? `${deckTarget.target_creatures_min}–${deckTarget.target_creatures_max}`
                          : '—'}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="ms ms-instant text-sm text-neutral-300" />
                        {spellCount} /{' '}
                        {deckTarget
                          ? `${deckTarget.target_spells_min}–${deckTarget.target_spells_max}`
                          : '—'}
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="ms ms-land text-sm text-neutral-300" />
                        {landCount} / {deckTarget ? deckTarget.target_lands : '—'}
                      </span>
                    </div>
                    {!deckTarget && <NotBuiltBadge stage="No Data" />}
                  </div>

                  {/* Vertical Mana Curve histogram: contrasting embossed mana symbols inside the bars, counts on hover */}
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-sans uppercase tracking-wider text-neutral-400">
                      <span
                        className="cursor-help underline decoration-dotted decoration-white/25"
                        title={
                          deckTarget
                            ? `Non-land spell curve. Dashed line marks winning ${deckTarget.color_filter} deck target.`
                            : 'Non-land spell mana curve (hover bars for counts).'
                        }
                      >
                        Mana Curve
                      </span>
                    </div>
                    <DraftManaCurve
                      curve={poolCurve}
                      targetCurve={deckTarget?.curve}
                      targetLabel={deckTarget?.color_filter}
                      size="normal"
                    />
                  </div>

                  {/* Stage F: Compact 2-line Deck Style, Themes & Direction Card strip (explicitly labelled an estimate) */}
                  {evaluation?.deck_style ? (
                    (() => {
                      const ds = evaluation.deck_style;
                      const meta = deckStyleMeta(ds.style);
                      const dir = ds.direction_cards?.[0] || null;
                      const visibleThemes = (ds.themes || []).slice(0, 2);
                      const extraThemes = (ds.themes || []).slice(2);
                      return (
                        <div
                          className={`px-3 py-1.5 border rounded-none space-y-1 cursor-help ${meta.border} ${meta.bg}`}
                          title={`Estimate from ${ds.nonland_count} non-land cards — ${ds.summary}.${
                            extraThemes.length > 0
                              ? ` Additional themes: ${extraThemes.map((t) => t.name).join(', ')}.`
                              : ''
                          }${dir ? ` Direction bomb: ${dir.card_name} (${dir.themes.join(', ')}).` : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`ms ${meta.icon} text-sm ${meta.accent}`} />
                              <span className={`text-xs font-sans font-bold uppercase tracking-wider ${meta.accent}`}>
                                {ds.style}
                              </span>
                              {visibleThemes.map((t) => (
                                <span
                                  key={t.name}
                                  title={
                                    t.has_anchor
                                      ? `${t.name} (${t.count} cards, anchored by a bomb / build-around)`
                                      : `${t.name} (${t.count} cards in pool)`
                                  }
                                  className={`px-1.5 py-0 font-mono text-[10px] uppercase border ${
                                    t.has_anchor
                                      ? 'border-teal-400/50 bg-teal-500/15 text-teal-200'
                                      : 'rt-tab-selected shadow-sm'
                                  }`}
                                >
                                  {t.name}
                                </span>
                              ))}
                              {extraThemes.length > 0 && (
                                <span className="font-mono text-[10px] text-neutral-400">
                                  +{extraThemes.length}
                                </span>
                              )}
                              {ds.set_theme_hint && (
                                <span
                                  title="Set signpost two-colour draft theme"
                                  className="px-1.5 py-0 font-mono text-[10px] border border-amber-400/35 bg-amber-500/10 text-amber-200"
                                >
                                  {ds.set_theme_hint}
                                </span>
                              )}
                              <span className="font-mono text-[10px] uppercase text-neutral-400">
                                · {ds.confidence}
                              </span>
                            </div>
                            <span className="text-xs font-mono tabular-nums text-neutral-300">
                              MV {ds.avg_mana_value.toFixed(2)} · {ds.creature_ratio.toFixed(0)}% Cr · ~{ds.suggested_lands}L
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs font-sans text-neutral-200 flex-wrap">
                            <span>{ds.advice}</span>
                            {dir && (
                              <span className="font-mono text-[11px] text-teal-300 shrink-0">
                                Direction: {dir.card_name}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()
                  ) : pool.length > 0 ? (
                    <div className="text-xs font-mono text-neutral-500">
                      Deck Style (Estimate): Pick 4+ non-land cards (or a build-around bomb) to detect deck style &amp; themes.
                    </div>
                  ) : null}
                </div>

                {groupedPool.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-[13px] font-sans text-neutral-400">No cards picked yet.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-5 gap-y-4 pt-3 items-start">
                    {groupedPool.map((group) => (
                      <div key={group.key} className="space-y-0.5 min-w-0">
                        <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                          <span className="flex items-center gap-1.5 text-xs font-sans font-bold uppercase tracking-wider text-neutral-100">
                            {renderGroupIcon(group.key)}
                            <span>{group.label}</span>
                          </span>
                          <span className="text-xs font-mono tabular-nums text-neutral-400">
                            {group.total}
                          </span>
                        </div>
                        <div className="divide-y divide-white/[0.04]">
                          {group.items.map(({ card, qty }) => (
                            <div
                              key={card.grp_id}
                              onClick={() => handlePoolCardClick(card, pool)}
                              onMouseEnter={(e) => showCardPreview(card, e)}
                              onMouseLeave={() => setHoveredCard(null)}
                              className="flex items-center justify-between gap-2 py-1.5 px-1 text-[13px] cursor-pointer hover:bg-white/[0.05] transition-colors"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {card.known && (
                                  <span
                                    className={`ms ${cardTypeIconClass(card.card_type)} text-[13px] shrink-0 opacity-80`}
                                    style={{ color: rarityColor(card.rarity) }}
                                  />
                                )}
                                {qty > 1 && (
                                  <span className="font-mono text-xs text-teal-300 shrink-0 tabular-nums">
                                    {qty}×
                                  </span>
                                )}
                                <span
                                  className={`truncate font-medium ${
                                    card.known
                                      ? 'text-neutral-100 font-sans'
                                      : 'text-rose-300 font-mono'
                                  }`}
                                >
                                  {card.name}
                                </span>
                              </div>
                              <span className="shrink-0 inline-flex items-center">
                                {card.known && card.mana_cost ? (
                                  <RenderManaCost costStr={card.mana_cost} size={14} />
                                ) : (
                                  <span className="font-mono text-xs text-neutral-600">—</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
              </>
            )}
          </section>

          {/* 4. Past Drafts & Pick-by-Pick Replay (auto-collapses during active draft to maximize vertical space) */}
          <section className="rt-panel border border-white/10 rounded-none">
            <button
              type="button"
              onClick={() => setPastDraftsExpanded((v) => !v)}
              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {pastDraftsExpanded ? (
                  <ChevronDown className="w-4 h-4 text-neutral-300" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-neutral-300" />
                )}
                <h2 className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                  Past Drafts &amp; Pick-by-Pick Replay
                </h2>
                <span className="font-mono text-xs tabular-nums text-neutral-400">
                  ({draftHistory.length} saved)
                </span>
              </div>
              <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                {pastDraftsExpanded ? 'Collapse' : 'Expand'}
              </span>
            </button>

            {pastDraftsExpanded && (
              <div className="px-4 pb-3 border-t border-white/10 space-y-1">
            <div className="grid grid-cols-12 px-2 py-2 border-b border-white/10 text-xs font-sans font-bold text-neutral-200">
              <div className="col-span-3 text-left">Date</div>
              <div className="col-span-1 text-center">Set</div>
              <div className="col-span-2 text-center">Format</div>
              <div className="col-span-1 text-center">Source</div>
              <div className="col-span-3 text-center">Picks &amp; 17Lands Match</div>
              <div className="col-span-2 text-right">Actions</div>
            </div>

            {draftHistory.length === 0 ? (
              <div className="py-5 px-4 text-center">
                <p className="text-[13px] font-sans text-neutral-400">
                  No drafts recorded yet. Start a live draft (or run a test draft above) to record pick-by-pick snapshots for replay.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/5 max-h-[300px] overflow-y-auto">
                {draftHistory.map((item) => {
                  const deltaPct =
                    item.avg_wr_delta !== null ? item.avg_wr_delta * 100 : null;
                  const deltaColor =
                    deltaPct === null
                      ? 'text-neutral-500'
                      : deltaPct >= -0.2
                      ? 'text-emerald-400'
                      : deltaPct >= -2.0
                      ? 'text-amber-300'
                      : 'text-rose-400';
                  return (
                    <div
                      key={item.draft_id}
                      className="grid grid-cols-12 items-center gap-2 px-2 py-2 text-[13px] hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="col-span-3 flex items-center gap-2 min-w-0 font-mono text-xs tabular-nums text-neutral-200">
                        <span className="truncate">
                          {(() => {
                            try {
                              return new Date(item.started_at).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              });
                            } catch {
                              return item.started_at;
                            }
                          })()}
                        </span>
                        {item.is_simulated && (
                          <span className="shrink-0 border border-purple-400/40 bg-purple-500/15 px-1.5 py-0 text-[10px] uppercase text-purple-200">
                            Sim
                          </span>
                        )}
                        {!item.completed_at && (
                          <span className="shrink-0 border border-amber-400/35 bg-amber-500/10 px-1.5 py-0 text-[10px] uppercase text-amber-300">
                            Live
                          </span>
                        )}
                      </div>

                      <div className="col-span-1 flex items-center justify-center gap-1.5 font-mono text-xs font-semibold text-neutral-100">
                        <SetSymbol setCode={item.set_code} className="text-base text-neutral-300" />
                        <span>{item.set_code}</span>
                      </div>

                      <div className="col-span-2 text-center font-sans text-[13px] font-medium text-neutral-100 truncate">
                        {item.format}
                      </div>

                      <div className="col-span-1 text-center font-mono text-xs text-teal-300">
                        {item.source}
                      </div>

                      <div className="col-span-3 text-center font-mono text-xs tabular-nums text-neutral-200 flex items-center justify-center gap-2 flex-wrap">
                        {(item.match_wins > 0 || item.match_losses > 0) && (
                          <span
                            title={
                              item.is_trophy
                                ? `Trophy run! ${item.match_wins}–${item.match_losses} in linked Draft matches`
                                : `${item.match_wins}–${item.match_losses} in linked Draft matches`
                            }
                            className={`px-1.5 py-0 border font-bold ${
                              item.is_trophy
                                ? 'border-yellow-400/75 bg-yellow-500/20 text-yellow-200'
                                : item.match_wins > item.match_losses
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                                : item.match_wins < item.match_losses
                                ? 'border-rose-400/50 bg-rose-500/15 text-rose-300'
                                : 'rt-tab-selected shadow-sm'
                            }`}
                          >
                            {item.match_wins}–{item.match_losses}
                            {item.is_trophy ? ' ★' : ''}
                          </span>
                        )}
                        <span>
                          {item.pick_count}p / {item.pool_count}c
                        </span>
                        {item.rated_picks > 0 && (
                          <>
                            <span className="text-white/15">·</span>
                            <span
                              className="text-teal-300"
                              title="Picks matching 17Lands Best Overall"
                            >
                              Top {item.matched_top_count}/{item.rated_picks}
                            </span>
                            {deltaPct !== null && (
                              <span
                                className={deltaColor}
                                title="Average GIH WR difference vs #1 rated card"
                              >
                                {Math.abs(deltaPct) < 0.05
                                  ? '0.0%'
                                  : `${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)}%`}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <div className="col-span-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReplayDraftId(item.draft_id)}
                          className="px-3 py-1 rounded-none border border-teal-500/45 bg-teal-500/10 hover:bg-teal-500/20 text-teal-200 text-[11px] font-sans font-semibold uppercase tracking-wider cursor-pointer"
                        >
                          Replay
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteHistory(item.draft_id)}
                          onMouseLeave={() => {
                            if (confirmDeleteId === item.draft_id) setConfirmDeleteId(null);
                          }}
                          className={`px-2.5 py-1 rounded-none border text-[11px] font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                            confirmDeleteId === item.draft_id
                              ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                              : 'border-white/15 bg-white/[0.03] hover:bg-rose-500/15 hover:border-rose-400/40 text-neutral-400 hover:text-rose-200'
                          }`}
                        >
                          {confirmDeleteId === item.draft_id ? 'Confirm?' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
              </div>
            )}
          </section>

          {/* 5. Collapsible Event Trace — STRICTLY Test Environment Only, at bottom of page */}
          {isTestEnv && (
            <section className="rt-panel border border-purple-500/35 rounded-none">
              <button
                type="button"
                onClick={() => setTraceExpanded((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {traceExpanded ? (
                    <ChevronDown className="w-4 h-4 text-purple-300" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-purple-300" />
                  )}
                  <span className="text-xs font-sans font-bold uppercase tracking-wider text-purple-200">
                    Event Trace
                  </span>
                  <span className="text-xs font-mono tabular-nums text-neutral-400">
                    ({trace.length} events · {errorCount} errors · {ignoredCount} ignored)
                  </span>
                </div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                  {traceExpanded ? 'Collapse' : 'Expand'}
                </span>
              </button>

              {traceExpanded && (
                <div className="px-4 pb-3 border-t border-white/10 space-y-1">
                  <div className="grid grid-cols-12 px-2 py-2 border-b border-white/10 text-xs font-sans font-bold text-neutral-300">
                    <div className="col-span-1">Time</div>
                    <div className="col-span-4">Raw Line Written</div>
                    <div className="col-span-3">Parser Output</div>
                    <div className="col-span-3">Resulting Draft State</div>
                    <div className="col-span-1 text-right">Status</div>
                  </div>
                  {trace.length === 0 ? (
                    <div className="py-4 px-2 text-center text-xs font-sans text-neutral-500">
                      No trace events yet — click Start above to stream fake Player.log lines through the real tailer &amp; parser.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/5 max-h-[320px] overflow-y-auto font-mono text-xs">
                      {[...trace].reverse().map((entry) => (
                        <div
                          key={entry.id}
                          className="grid grid-cols-12 gap-2 px-2 py-1.5 items-start"
                        >
                          <div className="col-span-1 text-neutral-500 tabular-nums">
                            {entry.timestamp}
                          </div>
                          <div className="col-span-4 min-w-0 space-y-0.5">
                            <div className="text-neutral-300 truncate" title={entry.raw_line}>
                              {entry.raw_line}
                            </div>
                            <span
                              className={`inline-block px-1 py-0 text-[9px] border ${
                                entry.format_tag === 'fixture-verified'
                                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                                  : entry.format_tag === 'provisional'
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-300'
                                  : 'border-white/15 bg-white/[0.04] text-neutral-400'
                              }`}
                            >
                              {entry.format_tag}
                            </span>
                          </div>
                          <div className="col-span-3 text-neutral-200 break-words">
                            {entry.parser_summary}
                            {entry.error_detail && (
                              <div className="text-rose-400 text-[10px]">{entry.error_detail}</div>
                            )}
                          </div>
                          <div className="col-span-3 text-neutral-400 break-words">
                            {entry.resulting_state}
                          </div>
                          <div className="col-span-1 text-right">
                            <span
                              className={`inline-block px-1.5 py-0.5 text-[9px] uppercase border ${
                                entry.status === 'ok'
                                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                                  : entry.status === 'ignored'
                                  ? 'border-amber-400/35 bg-amber-500/10 text-amber-300'
                                  : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {entry.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* 17Lands Dataset Browser Modal */}
      {datasetBrowserOpen && createPortal(
        <div
          className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-4 select-none"
          onClick={() => setDatasetBrowserOpen(false)}
        >
          <div
            className="rt-panel-solid border border-white/20 shadow-2xl rounded-none w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-white/10 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Download className="w-4 h-4 text-teal-300 shrink-0" />
                  <h3 className="text-sm font-display font-bold uppercase tracking-[0.12em] text-white">
                    17Lands Draft Datasets
                  </h3>
                </div>
                <p className="text-[11px] font-sans text-neutral-400 mt-0.5">
                  Download any published set from the datasets branch to review historical drafts and Card Inspector ratings.
                </p>
                <p className="text-[10px] font-mono text-neutral-500 mt-0.5">
                  17Lands Public Data (CC BY 4.0)
                  {datasetManifest?.updated_at
                    ? ` · manifest updated ${datasetManifest.updated_at.slice(0, 10)}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDatasetBrowserOpen(false)}
                className="p-1.5 border border-white/15 hover:bg-white/[0.08] text-neutral-300 hover:text-white cursor-pointer rounded-none shrink-0"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-3 space-y-2.5">
              {activeSetMissingInManifest && (
                <div className="border border-amber-400/30 bg-amber-500/[0.06] px-3 py-2 text-[11px] font-sans text-amber-200">
                  No published dataset for{' '}
                  <span className="font-mono font-bold">{activeDraftSet}</span> in the datasets
                  branch yet. Other published sets below can still be downloaded and used by Card
                  Inspector ratings.
                </div>
              )}

              {datasetBrowserMessage && (
                <div className="border border-teal-500/35 bg-teal-500/10 px-3 py-2 text-[11px] font-sans text-teal-200">
                  {datasetBrowserMessage}
                </div>
              )}

              {datasetManifestError && (
                <div className="border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-[11px] font-sans text-rose-200 flex items-center justify-between gap-3">
                  <span className="min-w-0 break-words">{datasetManifestError}</span>
                  <button
                    type="button"
                    onClick={() => loadDatasetManifest()}
                    className="shrink-0 px-2 py-0.5 border border-rose-400/40 hover:bg-rose-500/20 text-rose-200 text-[10px] font-mono uppercase tracking-wider cursor-pointer rounded-none"
                  >
                    Retry
                  </button>
                </div>
              )}

              {datasetManifestLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs font-mono text-neutral-400">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading datasets manifest…</span>
                </div>
              ) : !datasetManifest ? (
                <div className="py-10 text-center text-xs font-sans text-neutral-400 border border-white/10 rt-panel-inset">
                  No published 17Lands datasets found on the datasets branch yet.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-neutral-400">
                      {sortedManifestEntries.length} published dataset
                      {sortedManifestEntries.length === 1 ? '' : 's'} ·{' '}
                      {cachedRealDatasetMap.size} cached
                    </span>
                    <div className="flex items-center gap-1.5">
                      {missingManifestEntries.length > 0 && (
                        <button
                          type="button"
                          disabled={!!downloadingDatasetKey}
                          onClick={() => handleDownloadDatasets(missingManifestEntries)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-none border border-teal-500/45 bg-teal-500/10 hover:bg-teal-500/20 text-teal-200 text-[10px] font-sans font-semibold uppercase tracking-wider cursor-pointer disabled:opacity-40"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {downloadingDatasetKey === '__ALL__'
                              ? 'Downloading…'
                              : `Download Missing (${missingManifestEntries.length})`}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={datasetManifestLoading || !!downloadingDatasetKey}
                        onClick={() => loadDatasetManifest()}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-none border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-neutral-300 text-[10px] font-sans font-semibold uppercase tracking-wider cursor-pointer disabled:opacity-40"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Reload</span>
                      </button>
                    </div>
                  </div>

                  <div className="border border-white/10 overflow-x-auto">
                    <div className="min-w-[640px]">
                      <div className="grid grid-cols-[60px_minmax(96px,1fr)_94px_82px_58px_88px_104px] gap-2 px-2.5 py-1.5 border-b border-white/10 text-[10px] font-sans font-bold uppercase tracking-wider text-neutral-400">
                        <span>Set</span>
                        <span>Format</span>
                        <span>Updated</span>
                        <span className="text-right">Games</span>
                        <span className="text-right">Cards</span>
                        <span>Status</span>
                        <span className="text-right">Action</span>
                      </div>
                      <div className="divide-y divide-white/5">
                        {sortedManifestEntries.map((entry) => {
                          const key = draftDatasetEntryKey(entry);
                          const cached = cachedRealDatasetMap.get(key);
                          const upToDate =
                            !!cached &&
                            (cached.dataset_date || '') >= (entry.dataset_date || '');
                          const isDownloading =
                            downloadingDatasetKey === key || downloadingDatasetKey === '__ALL__';
                          return (
                            <div
                              key={key}
                              className="grid grid-cols-[60px_minmax(96px,1fr)_94px_82px_58px_88px_104px] gap-2 px-2.5 py-2 items-center text-[11px] font-mono"
                            >
                              <span className="font-bold text-white">{entry.expansion}</span>
                              <span
                                className="text-neutral-200 truncate"
                                title={`${entry.expansion} · ${entry.format}`}
                              >
                                {draftDatasetFormatLabel(entry.format)}
                              </span>
                              <span className="text-neutral-400 tabular-nums">
                                {entry.dataset_date || '—'}
                              </span>
                              <span className="text-neutral-400 tabular-nums text-right">
                                {Number(entry.total_games || 0).toLocaleString()}
                              </span>
                              <span className="text-neutral-400 tabular-nums text-right">
                                {entry.card_count ?? '—'}
                              </span>
                              <span>
                                {cached ? (
                                  upToDate ? (
                                    <span className="inline-block px-1.5 py-0.5 border border-teal-500/40 bg-teal-500/10 text-teal-300 text-[9px] uppercase tracking-wider">
                                      Cached
                                    </span>
                                  ) : (
                                    <span className="inline-block px-1.5 py-0.5 border border-amber-400/35 bg-amber-500/10 text-amber-300 text-[9px] uppercase tracking-wider">
                                      Update
                                    </span>
                                  )
                                ) : (
                                  <span className="inline-block px-1.5 py-0.5 border border-white/15 bg-white/[0.03] text-neutral-400 text-[9px] uppercase tracking-wider">
                                    Not cached
                                  </span>
                                )}
                              </span>
                              <span className="text-right">
                                <button
                                  type="button"
                                  disabled={!!downloadingDatasetKey}
                                  onClick={() => handleDownloadDatasets([entry])}
                                  className={`px-2 py-1 rounded-none border text-[10px] font-sans font-semibold uppercase tracking-wider cursor-pointer disabled:opacity-40 ${
                                    upToDate
                                      ? 'border-white/15 bg-white/[0.03] hover:bg-white/[0.1] text-neutral-300'
                                      : 'border-teal-500/45 bg-teal-500/10 hover:bg-teal-500/20 text-teal-200'
                                  }`}
                                >
                                  {isDownloading
                                    ? 'Downloading…'
                                    : upToDate
                                    ? 'Re-download'
                                    : cached
                                    ? 'Update'
                                    : 'Download'}
                                </button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="shrink-0 px-4 py-2 border-t border-white/10 flex items-center justify-between gap-3">
              <span className="text-[10px] font-sans text-neutral-500">
                Datasets are cached locally in SQLite and available for Draft picks and Card Inspector ratings.
              </span>
              <button
                type="button"
                onClick={() => setDatasetBrowserOpen(false)}
                className="px-3 py-1 border border-white/15 hover:bg-white/[0.08] text-xs font-mono uppercase tracking-wider text-neutral-200 cursor-pointer rounded-none"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Pick-by-Pick Draft Replay Modal */}
      <DraftReplayModal
        draftId={replayDraftId}
        onClose={() => setReplayDraftId(null)}
        onShowCard={onShowCard}
      />

      {/* Zero-rerender Floating Card Art Hover Preview (+30% larger) */}
      <DraftCardHoverPreview card={hoveredCard} width={308} />
    </div>
  );
};
