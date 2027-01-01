import React, { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { CardAchievements, CardArtwork, CardColumn, CardStyleSetControl, OwnedCopiesControl } from './card_inspector/CardColumn';
import { DetailsColumn } from './card_inspector/DetailsColumn';
import { DraftPanel, CardDraftRating } from './card_inspector/DraftPanel';
import { PlayStatsPanel } from './card_inspector/PlayStatsPanel';
import {
  cardStripBackground,
  printingKey,
  resolveScryfallFace,
} from './card_inspector/helpers';
import { ManaFontPip } from './ManaFontPip';
import { parseMtgaManaCost } from '../utils/manaUtils';
import { cleanCardName } from '../utils/cardImageCache';
import { useModalEscape } from '../utils/modalStack';
import {
  InspectorAccordionMode,
  readInspectorAccordionMode,
} from '../utils/cardInspectorDefaults';

interface CardInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  deckCardOverlay: any;
  palette: any;
  overlayPrintings: any[];
  overlayPrintingsLoading: boolean;
  overlaySelected: string | null;
  setOverlaySelected: (val: string | null) => void;
  overlayScryfall: any;
  overlayScryfallLoading: boolean;
  overlayFlavors: Record<string, string>;
  overlayStats: any;
  setOverlayStats: React.Dispatch<React.SetStateAction<any>>;
  setDeckCardOverlay: React.Dispatch<React.SetStateAction<any>>;
  onSelectDeck: (deckName: string) => void;
  onOpenTrophyCase: () => void;
  onStyleChanged?: () => void;
  navInfo?: { index: number; total: number } | null;
  onNavigateCard?: (direction: -1 | 1) => void;
}

type InspectorView = 'card' | 'details' | 'full';
type NarrowTab = 'card' | 'draft' | 'record';
type StatsEntry = { scopeKey: string; idsKey: string; data: any } | null;

const DEFAULT_VIEW_KEY = 'rhystic_inspector_default_view';

const readDefaultView = (): InspectorView => {
  try {
    const saved = localStorage.getItem(DEFAULT_VIEW_KEY);
    if (saved === 'card' || saved === 'details' || saved === 'full') return saved;
  } catch {
    // ignore storage errors
  }
  return 'full';
};

const ViewIcon: React.FC<{ mode: InspectorView }> = ({ mode }) => {
  const frame = (w: number) => (
    <rect x="0.6" y="0.6" width={w - 1.2} height="14.8" stroke="currentColor" strokeWidth="1" />
  );

  const cardColumn = (x: number) => (
    <>
      <rect x={x} y="1.8" width="5" height="5.6" stroke="currentColor" strokeWidth="0.95" />
      <line x1={x} y1="9.6" x2={x + 5} y2="9.6" stroke="currentColor" strokeWidth="0.95" />
      <line x1={x} y1="12.2" x2={x + 3.2} y2="12.2" stroke="currentColor" strokeWidth="0.95" />
    </>
  );

  const dataColumn = (x: number) => (
    <g transform={`translate(${x} 0)`}>
      <line x1="0" y1="1.9" x2="5" y2="1.9" stroke="currentColor" strokeWidth="0.95" />
      <line x1="0" y1="3.9" x2="3.8" y2="3.9" stroke="currentColor" strokeWidth="0.95" />
      <rect x="0" y="5.7" width="2" height="2" fill="currentColor" />
      <rect x="3" y="5.7" width="2" height="2" fill="currentColor" />
      <line x1="0" y1="10.3" x2="5" y2="10.3" stroke="currentColor" strokeWidth="0.95" />
      <line x1="0" y1="12.7" x2="3.4" y2="12.7" stroke="currentColor" strokeWidth="0.95" />
    </g>
  );

  if (mode === 'card') {
    return (
      <svg width="10" height="18" viewBox="0 0 9 16" fill="none" aria-hidden="true">
        {frame(9)}
        {cardColumn(1.7)}
      </svg>
    );
  }

  if (mode === 'details') {
    return (
      <svg width="17" height="18" viewBox="0 0 15 16" fill="none" aria-hidden="true">
        {frame(15)}
        {cardColumn(1.7)}
        {dataColumn(7.9)}
      </svg>
    );
  }

  return (
    <svg width="23.5" height="18" viewBox="0 0 21 16" fill="none" aria-hidden="true">
      {frame(21)}
      {cardColumn(1.7)}
      {dataColumn(7.9)}
      <g transform="translate(14.1 0)">
        <rect x="0" y="1.8" width="5" height="2.3" stroke="currentColor" strokeWidth="0.95" />
        <line x1="0" y1="5.9" x2="5" y2="5.9" stroke="currentColor" strokeWidth="0.95" />
        <line x1="0" y1="8.1" x2="4.2" y2="8.1" stroke="currentColor" strokeWidth="0.95" />
        <line x1="0" y1="10.3" x2="5" y2="10.3" stroke="currentColor" strokeWidth="0.95" />
        <rect x="0" y="11.8" width="5" height="2.6" stroke="currentColor" strokeWidth="0.95" />
      </g>
    </svg>
  );
};

export const CardInspectorModal: React.FC<CardInspectorModalProps> = ({
  isOpen,
  onClose,
  deckCardOverlay,
  palette,
  overlayPrintings,
  overlayPrintingsLoading,
  overlaySelected,
  setOverlaySelected,
  overlayScryfall,
  overlayScryfallLoading,
  overlayFlavors,
  overlayStats,
  setOverlayStats,
  setDeckCardOverlay,
  onSelectDeck,
  onOpenTrophyCase,
  onStyleChanged,
  navInfo,
  onNavigateCard,
}) => {
  const cardName = cleanCardName(deckCardOverlay?.card?.name) || 'Card';
  const cardGrpId = deckCardOverlay?.card?.grp_id ? Number(deckCardOverlay.card.grp_id) : null;
  const scopeKey = `${cardName}|${cardGrpId ?? ''}`;

  const [view, setView] = useState<InspectorView>(() => readDefaultView());
  const [narrowTab, setNarrowTab] = useState<NarrowTab>('card');
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [draftRatings, setDraftRatings] = useState<CardDraftRating[]>([]);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftLoadedKey, setDraftLoadedKey] = useState<string | null>(null);
  const [selectedDraftIndex, setSelectedDraftIndex] = useState(0);
  const [draftMode, setDraftMode] = useState<InspectorAccordionMode>(() =>
    readInspectorAccordionMode('draft')
  );
  const [statsMode, setStatsMode] = useState<InspectorAccordionMode>(() =>
    readInspectorAccordionMode('stats')
  );
  const [latestStandardSets, setLatestStandardSets] = useState<string[]>([]);
  const [latestStandardLoaded, setLatestStandardLoaded] = useState(false);
  const [draftExpanded, setDraftExpanded] = useState(false);
  const [statsExpanded, setStatsExpanded] = useState(false);
  const draftManualRef = useRef(false);
  const statsManualRef = useRef(false);
  const [lightStats, setLightStats] = useState<StatsEntry>(null);
  const [detailStats, setDetailStats] = useState<StatsEntry>(null);
  const [fullStats, setFullStats] = useState<StatsEntry>(null);
  const prevOpenRef = useRef(false);
  // Track the previous card scope so smart Stats never evaluates a stale
  // overlayStats payload from the card we just navigated away from.
  const statsScopeRef = useRef(scopeKey);
  const statsAtScopeChangeRef = useRef(overlayStats);

  const printingIds = useMemo(() => {
    const ids: number[] = [];
    const seen = new Set<number>();
    const add = (value: any) => {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0 && !seen.has(n)) {
        seen.add(n);
        ids.push(n);
      }
    };
    add(cardGrpId);
    for (const p of overlayPrintings || []) add(p?.grp_id);
    return ids;
  }, [cardGrpId, overlayPrintings]);
  const idsKey = printingIds.join(',');
  const narrowFullNow = view === 'full' && viewport.w < 1448;
  const requestedStatsTier: 0 | 1 | 2 =
    view === 'card'
      ? 0
      : view === 'details'
      ? 1
      : narrowFullNow
      ? narrowTab === 'card'
        ? 1
        : 2
      : 2;

  useModalEscape(isOpen, onClose, 10);

  // Left/right arrow navigation when the card was opened from a list.
  useEffect(() => {
    if (!isOpen || !navInfo || navInfo.total <= 1 || !onNavigateCard) return;
    const isEditableTarget = (el: EventTarget | null) => {
      const node = el as HTMLElement | null;
      if (!node || typeof node.tagName !== 'string') return false;
      const tag = node.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if ((node as HTMLElement).isContentEditable) return true;
      try {
        if (node.closest?.('[data-rt-dropdown-trigger], [data-rt-dropdown-menu], [contenteditable="true"], [role="textbox"], [role="combobox"]')) {
          return true;
        }
      } catch {
        // ignore
      }
      return false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft' && navInfo.index > 0) {
        onNavigateCard(-1);
      } else if (e.key === 'ArrowRight' && navInfo.index < navInfo.total - 1) {
        onNavigateCard(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, navInfo?.index, navInfo?.total, onNavigateCard]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Clear cached inspector stats when the modal closes so reopening refreshes
  // ownership/wildcard/first-seen data.
  useEffect(() => {
    if (!isOpen) {
      setLightStats(null);
      setDetailStats(null);
      setFullStats(null);
    }
  }, [isOpen]);

  // Tiered loading: Card only -> lightweight (first seen + wildcard help);
  // Details -> deck win rates; Full / Draft / Record -> heavy play stats.
  useEffect(() => {
    if (!isOpen || overlayPrintingsLoading || printingIds.length === 0) return;
    const matches = (entry: StatsEntry) =>
      Boolean(entry && entry.scopeKey === scopeKey && entry.idsKey === idsKey);
    const haveLight = matches(lightStats);
    const haveDetail = matches(detailStats);
    const haveFull = matches(fullStats);
    if (requestedStatsTier === 0 && (haveLight || haveDetail || haveFull)) return;
    if (requestedStatsTier === 1 && (haveDetail || haveFull)) return;
    if (requestedStatsTier === 2 && haveFull) return;

    const tier = requestedStatsTier;
    let cancelled = false;
    invoke<any>('get_card_inspector_stats', {
      grpIds: printingIds,
      includeDetails: tier >= 1,
      includePlayStats: tier >= 2,
    })
      .then((data) => {
        if (cancelled) return;
        const entry = { scopeKey, idsKey, data: data || {} };
        if (tier === 2) setFullStats(entry);
        else if (tier === 1) setDetailStats(entry);
        else setLightStats(entry);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('Failed to load card inspector stats:', err);
        const entry = { scopeKey, idsKey, data: {} };
        if (tier === 2) setFullStats(entry);
        else if (tier === 1) setDetailStats(entry);
        else setLightStats(entry);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    overlayPrintingsLoading,
    printingIds,
    idsKey,
    scopeKey,
    requestedStatsTier,
    lightStats,
    detailStats,
    fullStats,
  ]);

  // Every fresh open picks up the saved default view; in-inspector switches stay temporary.
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setView(readDefaultView());
      setNarrowTab('card');
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  // Re-read accordion defaults whenever settings change while the inspector is open.
  useEffect(() => {
    const onSettingsChanged = () => {
      setDraftMode(readInspectorAccordionMode('draft'));
      setStatsMode(readInspectorAccordionMode('stats'));
      draftManualRef.current = false;
      statsManualRef.current = false;
    };
    window.addEventListener('rhystic_settings_changed', onSettingsChanged);
    return () => window.removeEventListener('rhystic_settings_changed', onSettingsChanged);
  }, []);

  // A fresh open or navigating to another card resets per-card manual overrides
  // and re-applies the saved default modes.
  useEffect(() => {
    if (!isOpen) return;
    draftManualRef.current = false;
    statsManualRef.current = false;
    setDraftMode(readInspectorAccordionMode('draft'));
    setStatsMode(readInspectorAccordionMode('stats'));
  }, [isOpen, scopeKey]);

  // Draft ratings load once per card while the inspector is open (shared with narrow summary tiles).
  useEffect(() => {
    setDraftRatings([]);
    setSelectedDraftIndex(0);
    setDraftLoadedKey(null);
    if (!isOpen || !deckCardOverlay?.card) {
      setDraftLoading(false);
      return;
    }
    let cancelled = false;
    setDraftLoading(true);
    invoke<CardDraftRating[]>('get_card_draft_ratings', {
      grpId: cardGrpId && cardGrpId > 0 ? cardGrpId : null,
      cardName: cardName || null,
    })
      .then((rows) => {
        if (cancelled) return;
        setDraftRatings(rows || []);
        setSelectedDraftIndex(0);
        setDraftLoadedKey(scopeKey);
      })
      .catch(() => {
        if (!cancelled) {
          setDraftRatings([]);
          setSelectedDraftIndex(0);
          setDraftLoadedKey(scopeKey);
        }
      })
      .finally(() => {
        if (!cancelled) setDraftLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, cardName, cardGrpId, scopeKey]);

  // Resolve the three newest released standard expansion sets for Smart Draft defaults.
  useEffect(() => {
    if (!isOpen) {
      setLatestStandardSets([]);
      setLatestStandardLoaded(false);
      return;
    }
    let cancelled = false;
    setLatestStandardLoaded(false);
    invoke<string[]>('get_latest_standard_expansions', { limit: 3 })
      .then((rows) => {
        if (cancelled) return;
        setLatestStandardSets((rows || []).map((code) => String(code).toUpperCase()));
        setLatestStandardLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLatestStandardSets([]);
        setLatestStandardLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Detect a stale overlayStats payload during card navigation before the
  // parent refresh completes.
  if (statsScopeRef.current !== scopeKey) {
    statsScopeRef.current = scopeKey;
    statsAtScopeChangeRef.current = overlayStats;
  }
  const overlayStatsIsCurrent =
    overlayStats !== null && overlayStats !== statsAtScopeChangeRef.current;

  // Draft Analytics default: Expanded / Collapsed / Smart.
  useEffect(() => {
    if (!isOpen || draftManualRef.current) return;
    if (draftMode === 'expanded') {
      setDraftExpanded(true);
      return;
    }
    if (draftMode === 'collapsed') {
      setDraftExpanded(false);
      return;
    }
    const ratingsReady = draftLoadedKey === scopeKey && !draftLoading;
    const smartExpanded =
      ratingsReady &&
      latestStandardLoaded &&
      draftRatings.length > 0 &&
      latestStandardSets.some((setCode) =>
        draftRatings.some(
          (rating) => String(rating.expansion || '').toUpperCase() === setCode
        )
      );
    setDraftExpanded(smartExpanded);
  }, [
    isOpen,
    scopeKey,
    draftMode,
    draftLoading,
    draftLoadedKey,
    draftRatings,
    latestStandardLoaded,
    latestStandardSets,
  ]);

  // Combat & Play Stats default: Expanded / Collapsed / Smart (Games Cast >= 1).
  useEffect(() => {
    if (!isOpen || statsManualRef.current) return;
    if (statsMode === 'expanded') {
      setStatsExpanded(true);
      return;
    }
    if (statsMode === 'collapsed') {
      setStatsExpanded(false);
      return;
    }
    const gamesCast = overlayStatsIsCurrent
      ? Number(overlayStats?.matches_played) || 0
      : 0;
    setStatsExpanded(gamesCast >= 1);
  }, [isOpen, scopeKey, statsMode, overlayStats, overlayStatsIsCurrent]);

  if (!isOpen || !deckCardOverlay) return null;

  const selPrinting = overlayPrintings.find((p) => printingKey(p) === overlaySelected);
  const rarity = selPrinting?.rarity ?? deckCardOverlay.card.rarity;
  const primaryCardName =
    cleanCardName(deckCardOverlay?.card?.primary_name) ||
    cleanCardName(overlayPrintings[0]?.primary_name) ||
    cleanCardName(overlayPrintings[0]?.name) ||
    cardName;
  const displayCardName = cleanCardName(selPrinting?.name) || primaryCardName;
  const displayNameLower = displayCardName.toLowerCase();
  const activeFace = resolveScryfallFace(overlayScryfall, primaryCardName, displayNameLower);
  const headerManaCost =
    activeFace?.mana_cost ??
    overlayScryfall?.mana_cost ??
    selPrinting?.mana_cost ??
    deckCardOverlay?.card?.mana_cost ??
    '';
  const headerPips = parseMtgaManaCost(headerManaCost || '');
  const stripBackground = cardStripBackground(
    selPrinting?.colors ??
      deckCardOverlay?.card?.colors ??
      selPrinting?.color_identity ??
      deckCardOverlay?.card?.color_identity,
    headerManaCost || selPrinting?.mana_cost || deckCardOverlay?.card?.mana_cost
  );
  const cardCmcRaw = selPrinting?.cmc ?? deckCardOverlay?.card?.cmc;
  const cardCmc =
    typeof cardCmcRaw === 'number' && Number.isFinite(cardCmcRaw) ? cardCmcRaw : 0;

  const isTokenCard =
    /token/i.test(
      String(selPrinting?.card_type || deckCardOverlay?.card?.card_type || '')
    ) ||
    Number(rarity) === 0;
  const isSingleView = view === 'card';
  const narrowFull = narrowFullNow;
  const stackedDetails = view === 'details' && viewport.w < 730;
  const modalWidth =
    isSingleView
      ? 'min(92vw, 470px)'
      : view === 'details'
      ? 'min(92vw, 860px)'
      : 'min(94vw, 1800px)';
  const modalHeight = isSingleView ? 'auto' : 'min(860px, calc(100vh - 32px))';

  const inspectorStats =
    (fullStats && fullStats.scopeKey === scopeKey && fullStats.idsKey === idsKey
      ? fullStats.data
      : null) ||
    (detailStats && detailStats.scopeKey === scopeKey && detailStats.idsKey === idsKey
      ? detailStats.data
      : null) ||
    (lightStats && lightStats.scopeKey === scopeKey && lightStats.idsKey === idsKey
      ? lightStats.data
      : null);

  const selectedDraftRating = draftRatings[selectedDraftIndex] || draftRatings[0] || null;
  const summaryYourWr =
    overlayStats?.matches_played > 0 ? `${overlayStats.win_rate}%` : '—';
  const summaryYourWrColor =
    overlayStats?.matches_played > 0 && overlayStats.matches_played >= 5
      ? overlayStats.win_rate >= 50
        ? 'var(--rt-green)'
        : 'var(--rt-red)'
      : 'var(--rt-subtext)';

  const renderSwitcher = () => (
    <div className="flex items-center gap-1.5">
      {(
        [
          { id: 'card' as const, title: 'Single column' },
          { id: 'details' as const, title: 'Double column' },
          { id: 'full' as const, title: 'Triple column' },
        ]
      ).map((item) => {
        const active = view === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.title}
            aria-label={item.title}
            aria-pressed={active}
            onClick={() => setView(item.id)}
            className="w-9 h-[31px] flex items-center justify-center border cursor-pointer rounded-none transition-colors"
            style={{
              borderColor: active ? 'var(--rt-accent)' : 'var(--rt-border)',
              backgroundColor: active ? 'var(--rt-surface)' : 'transparent',
              color: active ? 'var(--rt-text)' : 'var(--rt-subtext)',
            }}
          >
            <ViewIcon mode={item.id} />
          </button>
        );
      })}
    </div>
  );

  const showNav = Boolean(navInfo && navInfo.total > 1 && onNavigateCard);
  const canGoPrev = Boolean(showNav && navInfo && navInfo.index > 0);
  const canGoNext = Boolean(showNav && navInfo && navInfo.index < navInfo.total - 1);
  const renderNav = () => {
    if (!showNav) return null;
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!canGoPrev}
          onClick={() => onNavigateCard?.(-1)}
          title="Previous card (←)"
          aria-label="Previous card"
          className="w-9 h-[31px] flex items-center justify-center border cursor-pointer rounded-none disabled:opacity-30 disabled:cursor-not-allowed"
          style={{ borderColor: 'var(--rt-border)', color: 'var(--rt-text)' }}
        >
          <ChevronLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          disabled={!canGoNext}
          onClick={() => onNavigateCard?.(1)}
          title="Next card (→)"
          aria-label="Next card"
          className="w-9 h-[31px] flex items-center justify-center border cursor-pointer rounded-none disabled:opacity-30 disabled:cursor-not-allowed"
          style={{ borderColor: 'var(--rt-border)', color: 'var(--rt-text)' }}
        >
          <ChevronRight className="w-[18px] h-[18px]" />
        </button>
      </div>
    );
  };

  const closeButton = (
    <button
      type="button"
      onClick={onClose}
      className="w-8 h-8 flex items-center justify-center cursor-pointer rounded-none bg-transparent hover:bg-white/[0.08] text-[var(--rt-text)]"
      title="Close (Esc)"
      aria-label="Close (Esc)"
    >
      <X className="w-[18px] h-[18px]" />
    </button>
  );

  const cardColumnProps = {
    isOpen,
    deckCardOverlay,
    palette,
    overlayPrintings,
    overlayPrintingsLoading,
    overlaySelected,
    setOverlaySelected,
    cardName,
    primaryCardName,
    displayCardName,
    selPrinting,
    overlayStats,
    inspectorStats,
    setOverlayStats,
    setDeckCardOverlay,
    onStyleChanged,
    onOpenTrophyCase,
  };

  const detailsColumn = (
    <DetailsColumn
      deckCardOverlay={deckCardOverlay}
      primaryCardName={primaryCardName}
      displayCardName={displayCardName}
      displayNameLower={displayNameLower}
      rarity={rarity}
      selPrinting={selPrinting}
      overlayScryfall={overlayScryfall}
      overlayScryfallLoading={overlayScryfallLoading}
      overlayFlavors={overlayFlavors}
      overlaySelected={overlaySelected}
      overlayStats={overlayStats}
      inspectorStats={inspectorStats}
      onSelectDeck={onSelectDeck}
    />
  );

  const draftPanel = (
    <DraftPanel
      ratings={draftRatings}
      selectedIndex={selectedDraftIndex}
      onSelectIndex={setSelectedDraftIndex}
      loading={draftLoading}
      inspectorStats={inspectorStats}
      expanded={narrowFull ? true : draftExpanded}
      onToggleExpanded={
        narrowFull
          ? undefined
          : () => {
              draftManualRef.current = true;
              setDraftExpanded((v) => !v);
            }
      }
    />
  );

  const playStatsPanel = (
    <PlayStatsPanel
      overlayStats={overlayStats}
      inspectorStats={inspectorStats}
      cardCmc={cardCmc}
      expanded={narrowFull ? true : statsExpanded}
      onToggleExpanded={
        narrowFull
          ? undefined
          : () => {
              statsManualRef.current = true;
              setStatsExpanded((v) => !v);
            }
      }
    />
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/[0.93] select-none"
      onClick={onClose}
    >
      <div
        className="flex flex-col overflow-hidden border shadow-2xl rounded-none"
        style={{
          width: modalWidth,
          height: modalHeight,
          maxWidth: '100%',
          maxHeight: 'calc(100vh - 32px)',
          backgroundColor: 'var(--rt-mantle)',
          borderColor: 'var(--rt-border)',
          color: 'var(--rt-text)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 5px card color strip */}
        <div className="shrink-0" style={{ height: '5px', background: stripBackground }} />

        {/* Title bar: two compact rows in Single view; single row otherwise */}
        {isSingleView ? (
          <div
            className="shrink-0 flex flex-col gap-1.5 px-3.5 py-2.5 border-b"
            style={{ borderColor: 'var(--rt-border)' }}
          >
            <div className="flex items-center justify-end gap-1.5 w-full">
              {renderNav()}
              {renderSwitcher()}
              {closeButton}
            </div>
            <div className="flex items-start gap-[9px] min-w-0">
              {headerPips.length > 0 && (
                <div className="flex items-center gap-0.5 shrink-0 pt-[3px]">
                  {headerPips.map((symbol, i) => (
                    <ManaFontPip key={i} symbol={symbol} size={20} />
                  ))}
                </div>
              )}
              <span
                className="min-w-0 text-[22.5px] font-sans font-bold uppercase tracking-wide text-[var(--rt-text)] leading-tight break-words"
                title={displayCardName}
              >
                {displayCardName}
              </span>
            </div>
          </div>
        ) : (
          <div
            className="h-[58px] shrink-0 flex items-center justify-between gap-[9px] px-3.5 border-b"
            style={{ borderColor: 'var(--rt-border)' }}
          >
            <div className="flex items-center gap-[9px] min-w-0 flex-1">
              {headerPips.length > 0 && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {headerPips.map((symbol, i) => (
                    <ManaFontPip key={i} symbol={symbol} size={20} />
                  ))}
                </div>
              )}
              <span
                className="min-w-0 text-[22.5px] font-sans font-bold uppercase tracking-wide text-[var(--rt-text)] truncate leading-none"
                title={displayCardName}
              >
                {displayCardName}
              </span>
            </div>
            <div className="flex items-center gap-1.5 ml-auto shrink-0">
              {renderNav()}
              {renderSwitcher()}
              {closeButton}
            </div>
          </div>
        )}

        {view === 'card' ? (
          <div className="flex-auto min-h-0 overflow-y-auto custom-scrollbar p-4">
            <div className="mx-auto w-full max-w-[358px]">
              <CardColumn {...cardColumnProps} />
            </div>
          </div>
        ) : narrowFull ? (
          <div className="flex-auto min-h-0 flex flex-col overflow-hidden">
            {/* Top block stays put */}
            <div
              className="shrink-0 max-h-[56%] overflow-y-auto custom-scrollbar border-b p-4"
              style={{ borderColor: 'var(--rt-border)' }}
            >
              <div className="flex flex-col md:flex-row gap-4">
                <div className="w-full md:w-[clamp(180px,22vw,230px)] shrink-0">
                  <CardArtwork
                    deckCardOverlay={deckCardOverlay}
                    selPrinting={selPrinting}
                    primaryCardName={primaryCardName}
                    displayCardName={displayCardName}
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-3">
                  <CardStyleSetControl
                    isOpen={isOpen}
                    deckCardOverlay={deckCardOverlay}
                    palette={palette}
                    overlayPrintings={overlayPrintings}
                    overlayPrintingsLoading={overlayPrintingsLoading}
                    overlaySelected={overlaySelected}
                    setOverlaySelected={setOverlaySelected}
                    cardName={cardName}
                    primaryCardName={primaryCardName}
                    selPrinting={selPrinting}
                    onStyleChanged={onStyleChanged}
                  />
                  {!isTokenCard && (
                    <OwnedCopiesControl
                      isOpen={isOpen}
                      deckCardOverlay={deckCardOverlay}
                      selPrinting={selPrinting}
                      overlayPrintings={overlayPrintings}
                      overlayStats={overlayStats}
                      inspectorStats={inspectorStats}
                      setOverlayStats={setOverlayStats}
                      setDeckCardOverlay={setDeckCardOverlay}
                      onStyleChanged={onStyleChanged}
                      palette={palette}
                      compact
                    />
                  )}
                  <CardAchievements
                    overlayStats={overlayStats}
                    onOpenTrophyCase={onOpenTrophyCase}
                    compact
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div className="border border-[var(--rt-border)] bg-[var(--rt-surface)] p-2">
                      <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                        Grade
                      </p>
                      <p
                        className="text-lg font-mono font-bold leading-tight mt-0.5"
                        style={{ color: 'var(--rt-yellow)' }}
                      >
                        {selectedDraftRating?.letter_grade || '—'}
                      </p>
                    </div>
                    <div className="border border-[var(--rt-border)] bg-[var(--rt-surface)] p-2">
                      <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                        GIH WR
                      </p>
                      <p className="text-lg font-mono font-bold tabular-nums leading-tight text-[var(--rt-text)] mt-0.5">
                        {selectedDraftRating?.gih_wr !== null &&
                        selectedDraftRating?.gih_wr !== undefined
                          ? `${(selectedDraftRating.gih_wr * 100).toFixed(1)}%`
                          : '—'}
                      </p>
                    </div>
                    <div className="border border-[var(--rt-border)] bg-[var(--rt-surface)] p-2">
                      <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                        Your WR
                      </p>
                      <p
                        className="text-lg font-mono font-bold tabular-nums leading-tight mt-0.5"
                        style={{ color: summaryYourWrColor }}
                      >
                        {summaryYourWr}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div
              className="shrink-0 grid grid-cols-3 border-b"
              style={{ borderColor: 'var(--rt-border)' }}
            >
              {(
                [
                  { id: 'card' as const, label: 'Card' },
                  { id: 'draft' as const, label: 'Draft' },
                  { id: 'record' as const, label: 'Your record' },
                ]
              ).map((tab) => {
                const active = narrowTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNarrowTab(tab.id)}
                    className="py-2 text-xs font-sans font-semibold cursor-pointer rounded-none border-b-2"
                    style={{
                      borderBottomColor: active ? 'var(--rt-accent)' : 'transparent',
                      color: active ? 'var(--rt-text)' : 'var(--rt-subtext)',
                      backgroundColor: active ? 'var(--rt-surface)' : 'transparent',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex-auto min-h-0 overflow-y-auto custom-scrollbar p-4">
              {narrowTab === 'card'
                ? detailsColumn
                : narrowTab === 'draft'
                ? draftPanel
                : playStatsPanel}
            </div>
          </div>
        ) : stackedDetails ? (
          <div className="flex-auto min-h-0 overflow-y-auto custom-scrollbar p-4 space-y-4">
            <div className="max-w-[358px] mx-auto w-full">
              <CardColumn {...cardColumnProps} />
            </div>
            {detailsColumn}
          </div>
        ) : view === 'details' ? (
          <div
            className="flex-auto min-h-0 overflow-hidden"
            style={{
              display: 'grid',
              gridTemplateColumns: 'clamp(300px, 34vw, 390px) minmax(0, 1fr)',
              gridTemplateRows: 'minmax(0, 1fr)',
            }}
          >
            <div
              className="min-h-0 overflow-y-auto custom-scrollbar p-4 border-r"
              style={{ borderColor: 'var(--rt-border)' }}
            >
              <CardColumn {...cardColumnProps} />
            </div>
            <div className="min-w-0 min-h-0 overflow-y-auto custom-scrollbar p-4">
              {detailsColumn}
            </div>
          </div>
        ) : (
          <div
            className="flex-auto min-h-0 overflow-hidden"
            style={{
              display: 'grid',
              gridTemplateColumns:
                'clamp(300px, 24vw, 390px) minmax(420px, 430px) minmax(0, 1fr)',
              gridTemplateRows: 'minmax(0, 1fr)',
            }}
          >
            <div
              className="min-h-0 overflow-y-auto custom-scrollbar p-4 border-r"
              style={{ borderColor: 'var(--rt-border)' }}
            >
              <CardColumn {...cardColumnProps} />
            </div>
            <div
              className="min-h-0 overflow-y-auto custom-scrollbar p-4 border-r"
              style={{ borderColor: 'var(--rt-border)' }}
            >
              {detailsColumn}
            </div>
            <div className="min-w-0 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-3">
              {draftPanel}
              {playStatsPanel}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CardInspectorModal;
