import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Pin, X, ExternalLink } from 'lucide-react';
import { ManaPip } from '../ManaPip';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';
import {
  startOverlayDrag,
  useOverlayBoundsPersistence,
} from '../../hooks/useOverlayWindowBounds';
import { DraftManaCurve } from './DraftManaCurve';
import {
  DraftGradeBadge,
  DraftReasonText,
  DraftRaritySymbol,
  alsaToneClass,
  mtgRarityColor,
  findCheekyRareDraft,
} from './DraftGradeBadge';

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
  active_source: string;
  memory_verified: boolean;
  last_updated: string | null;
  fallback_reason: string | null;
  memory_locked_to_log: boolean;
  winning_source_reason: string | null;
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
  dataset: {
    expansion: string;
    format: string;
    dataset_date: string;
    is_test_fixture: boolean;
    fallback_label: string | null;
  } | null;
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

interface SuggestedBuildCardPreview {
  grp_id: number;
  name: string;
  set_code: string | null;
  mana_cost: string | null;
  letter_grade: string | null;
  gih_wr: number | null;
}

interface SuggestedDeckOption {
  id: string;
  name: string;
  color_pair: string;
  splash_colors: string[];
  allow_splash: boolean;
  style: string;
  primary_theme: string | null;
  maindeck_nonlands: number;
  total_lands: number;
  creature_count: number;
  estimated_win_rate: number;
  wr_delta_vs_best: number;
  summary: string;
  top_cards: SuggestedBuildCardPreview[];
  is_recommended: boolean;
}

interface OverlayCompletedBuild {
  color_pair: string;
  estimated_win_rate: number;
  suggested_builds: SuggestedDeckOption[];
}

const GUILD_PAIRS = ['WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU'] as const;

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

const rarityColor = (rarity: number): string => {
  switch (rarity) {
    case 5:
      return '#F97316';
    case 4:
      return '#FBBF24';
    case 3:
      return '#38BDF8';
    default:
      return '#94A3B8';
  }
};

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

const gradeToneClass = (grade: string | null): string => {
  if (!grade) return 'text-amber-300';
  if (grade.startsWith('A')) return 'text-emerald-400';
  if (grade.startsWith('B')) return 'text-teal-300';
  if (grade.startsWith('C')) return 'text-neutral-200';
  if (grade.startsWith('D')) return 'text-amber-400';
  return 'text-rose-400';
};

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
        bg: 'bg-rose-500/[0.08]',
        accent: 'text-rose-300',
      };
    case 'Tempo':
      return {
        icon: 'ms-instant',
        border: 'border-cyan-400/45',
        bg: 'bg-cyan-500/[0.08]',
        accent: 'text-cyan-300',
      };
    case 'Ramp':
      return {
        icon: 'ms-land',
        border: 'border-emerald-400/45',
        bg: 'bg-emerald-500/[0.08]',
        accent: 'text-emerald-300',
      };
    case 'Control':
      return {
        icon: 'ms-ability-ward',
        border: 'border-sky-400/45',
        bg: 'bg-sky-500/[0.08]',
        accent: 'text-sky-300',
      };
    case 'Combo':
      return {
        icon: 'ms-ability-activated',
        border: 'border-purple-400/50',
        bg: 'bg-purple-500/[0.09]',
        accent: 'text-purple-300',
      };
    case 'Building Around':
      return {
        icon: 'ms-ability-vigilance',
        border: 'border-teal-400/45',
        bg: 'bg-teal-500/[0.08]',
        accent: 'text-teal-300',
      };
    default:
      return {
        icon: 'ms-battle',
        border: 'border-amber-400/45',
        bg: 'bg-amber-500/[0.08]',
        accent: 'text-amber-300',
      };
  }
};

export const DraftOverlayView: React.FC = () => {
  useOverlayBoundsPersistence('save_draft_overlay_bounds', 'rememberDraftOverlayBounds');

  const [draftState, setDraftState] = useState<DraftStateView | null>(null);
  const [evaluation, setEvaluation] = useState<PackEvaluationView | null>(null);
  const [completedBuild, setCompletedBuild] = useState<OverlayCompletedBuild | null>(null);
  const [colorFilter, setColorFilter] = useState<string>('ALL');
  const [pinnedPair, setPinnedPair] = useState<string | null>(null);
  const [showAllPairsPicker, setShowAllPairsPicker] = useState<boolean>(false);
  const [hoveredCard, setHoveredCard] = useState<{
    name: string;
    set_code: string | null;
    x: number;
    y: number;
  } | null>(null);

  const effectiveColorFilter = pinnedPair || colorFilter;

  const refresh = useCallback(async () => {
    try {
      const [state, evalRes] = await Promise.all([
        invoke<DraftStateView>('get_draft_state'),
        invoke<PackEvaluationView>('get_draft_pack_evaluation', {
          colorFilter: effectiveColorFilter,
        }),
      ]);
      setDraftState(state);
      setEvaluation(evalRes);
    } catch (err) {
      console.error('Draft overlay refresh failed:', err);
    }
  }, [effectiveColorFilter]);

  useEffect(() => {
    refresh();
    const unlistenPromise = listen('draft-state-updated', () => {
      refresh();
    });
    const poll = setInterval(refresh, 2000);
    return () => {
      clearInterval(poll);
      unlistenPromise.then((fn) => fn());
    };
  }, [refresh]);

  useEffect(() => {
    setHoveredCard(null);
  }, [draftState?.pack_number, draftState?.pick_number, draftState?.phase]);

  // Fetch suggested 40-card deck builds automatically when the draft completes.
  const completedPoolLen = draftState?.picked_pool?.length || 0;
  const completedDraftId = draftState?.draft_id || null;
  const isCompleted = draftState?.phase === 'completed';

  useEffect(() => {
    if (!isCompleted || completedPoolLen === 0) {
      setCompletedBuild(null);
      return;
    }
    let cancelled = false;
    invoke<OverlayCompletedBuild>('build_draft_deck', {
      draftId: completedDraftId,
      colorPair: null,
      allowSplash: false,
      totalLands: null,
    })
      .then((res) => {
        if (!cancelled) setCompletedBuild(res);
      })
      .catch((err) => {
        console.error('Overlay completed build load failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [isCompleted, completedDraftId, completedPoolLen]);

  const handleOpenDeckBuilder = () => {
    invoke('focus_main_window_draft').catch(console.error);
  };

  const handleClose = () => {
    invoke('close_draft_overlay_window').catch(console.error);
  };

  const handleResizeStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    getCurrentWindow().startResizeDragging('SouthEast').catch(console.error);
  };

  const scoreByGrp = useMemo(() => {
    const m = new Map<number, ScoredPackCard>();
    for (const c of evaluation?.cards || []) {
      m.set(c.grp_id, c);
    }
    return m;
  }, [evaluation?.cards]);

  const rawPack = draftState?.current_pack || [];
  const packByGrp = useMemo(() => {
    const m = new Map<number, DraftCardInfo>();
    for (const c of rawPack) {
      m.set(c.grp_id, c);
    }
    return m;
  }, [rawPack]);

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

  const pool = draftState?.picked_pool || [];
  const creatureCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('creature')
  ).length;
  const landCount = pool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('land')
  ).length;
  const spellCount = Math.max(0, pool.length - creatureCount - landCount);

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

  const activeSource = draftState?.active_source || 'Idle';
  const deckTarget = evaluation?.deck_target || null;

  return (
    <div className="h-screen w-screen bg-neutral-950 text-neutral-100 border border-white/20 rounded-none flex flex-col overflow-hidden select-none relative">
      {/* Drag Handle Title Bar */}
      <div
        onMouseDown={startOverlayDrag}
        className="flex items-center justify-between gap-2 px-3 py-2 bg-neutral-900/95 border-b border-white/10 shrink-0 cursor-move"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="ms ms-conspiracy text-lg text-teal-300 shrink-0" />
          <span className="font-display font-bold tracking-[0.12em] uppercase text-base text-white leading-none">
            DRAFT
          </span>
          <span className="text-xs font-mono tabular-nums text-neutral-300 truncate">
            {draftState?.phase === 'drafting'
              ? `${draftState.set_code || '?'} · P${draftState.pack_number}P${draftState.pick_number}${
                  draftState.picks_per_step > 1 ? ` (×${draftState.picks_per_step})` : ''
                }`
              : draftState?.phase === 'completed'
              ? `${draftState.set_code || '?'} · Complete`
              : 'Idle'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0" data-no-drag>
          <span
            className={`px-2 py-0.5 border text-[10px] font-mono uppercase ${
              activeSource === 'Idle'
                ? 'border-white/15 bg-white/[0.03] text-neutral-400'
                : activeSource === 'Memory'
                ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
                : 'border-teal-500/40 bg-teal-500/10 text-teal-300'
            }`}
          >
            {activeSource === 'Memory'
              ? `Mem${draftState?.memory_verified ? '' : ' (Unv)'}`
              : activeSource}
          </span>
          <button
            type="button"
            onClick={handleClose}
            title="Close Live Draft Overlay"
            className="w-6 h-6 flex items-center justify-center rounded-none border border-white/15 bg-white/[0.03] hover:bg-rose-500/20 hover:border-rose-400/50 text-neutral-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Square Colour-Pair Filter Chips (hidden when draft is completed) */}
      {!isCompleted && (
      <div className="px-3 py-2 border-b border-white/10 bg-neutral-950 shrink-0 space-y-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-400 mr-0.5">
            Rate For:
          </span>
          <button
            type="button"
            onClick={() => {
              setPinnedPair(null);
              setColorFilter('ALL');
            }}
            className={`px-2 py-0.5 rounded-none border text-xs font-mono cursor-pointer ${
              effectiveColorFilter === 'ALL'
                ? 'border-white/50 bg-white/[0.12] text-white font-semibold'
                : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:text-neutral-200'
            }`}
          >
            All Decks
          </button>
          {(evaluation?.emerging_pairs || []).map((ep) => {
            const active = effectiveColorFilter === ep.pair;
            return (
              <button
                key={ep.pair}
                type="button"
                onClick={() => {
                  setPinnedPair(null);
                  setColorFilter(ep.pair);
                }}
                className={`px-2 py-0.5 rounded-none border text-xs font-mono inline-flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'border-teal-400/60 bg-teal-500/15 text-teal-200 font-semibold'
                    : 'border-white/15 bg-white/[0.02] text-neutral-300 hover:bg-white/[0.06]'
                }`}
              >
                <ManaPip symbol={ep.pair[0]} size={12} />
                <ManaPip symbol={ep.pair[1]} size={12} />
                <span>{ep.pair}</span>
              </button>
            );
          })}
          {pinnedPair &&
            !(evaluation?.emerging_pairs || []).some((e) => e.pair === pinnedPair) && (
              <button
                type="button"
                onClick={() => setPinnedPair(null)}
                className="px-2 py-0.5 rounded-none border border-amber-400/50 bg-amber-500/15 text-amber-200 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
              >
                <Pin className="w-3 h-3" />
                <span>{pinnedPair} ×</span>
              </button>
            )}
          <button
            type="button"
            onClick={() => setShowAllPairsPicker((v) => !v)}
            className="ml-auto px-2 py-0.5 rounded-none border border-white/15 bg-white/[0.02] hover:bg-white/[0.06] text-neutral-300 text-[11px] font-mono uppercase cursor-pointer"
          >
            {showAllPairsPicker ? 'Close' : 'Pair ▾'}
          </button>
        </div>

        {showAllPairsPicker && (
          <div className="flex items-center gap-1 flex-wrap pt-1.5 border-t border-white/5">
            {GUILD_PAIRS.map((pair) => (
              <button
                key={pair}
                type="button"
                onClick={() => {
                  setPinnedPair(pinnedPair === pair ? null : pair);
                  setShowAllPairsPicker(false);
                }}
                className={`px-2 py-0.5 rounded-none border text-xs font-mono inline-flex items-center gap-1 cursor-pointer ${
                  pinnedPair === pair
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/15 bg-white/[0.02] text-neutral-300 hover:bg-white/[0.06]'
                }`}
              >
                <ManaPip symbol={pair[0]} size={12} />
                <ManaPip symbol={pair[1]} size={12} />
                <span>{pair}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Visual Pick Spotlights with Cropped Card Art (instant recognition in Arena) */}
      {!isCompleted && pack.length > 0 && evaluation?.has_data && (
        (() => {
          const bestOv = evaluation.best_overall;
          const bestDk = evaluation.best_for_colors;
          const pivot = evaluation.pivot_flag;
          const rareDraft = findCheekyRareDraft(pack, scoreByGrp, bestDk?.grp_id);
          const samePick = Boolean(bestOv && bestDk && bestOv.grp_id === bestDk.grp_id);

          const renderGradeWr = (hl: PickHighlight) => (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tabular-nums shrink-0">
              <DraftGradeBadge grade={hl.letter_grade} size="sm" />
              {hl.gih_wr !== null && (
                <span className={winRateToneClass(hl.gih_wr)}>
                  {(hl.gih_wr * 100).toFixed(1)}%
                </span>
              )}
            </span>
          );

          const renderSplitCard = (
            hl: PickHighlight,
            label: string,
            tone: 'teal' | 'sky'
          ) => {
            const cardInfo = packByGrp.get(hl.grp_id);
            const borderCls =
              tone === 'teal'
                ? 'border-teal-500/50 bg-teal-500/[0.06]'
                : 'border-sky-500/50 bg-sky-500/[0.06]';
            const labelCls = tone === 'teal' ? 'text-teal-300' : 'text-sky-300';
            return (
              <div
                onMouseEnter={(e) =>
                  cardInfo?.known &&
                  setHoveredCard({ name: cardInfo.name, set_code: cardInfo.set_code, x: e.clientX, y: e.clientY })
                }
                onMouseMove={(e) =>
                  cardInfo?.known &&
                  setHoveredCard({ name: cardInfo.name, set_code: cardInfo.set_code, x: e.clientX, y: e.clientY })
                }
                onMouseLeave={() => setHoveredCard(null)}
                title={`${hl.card_name} — ${hl.reason}`}
                className={`border ${borderCls} rounded-none overflow-hidden min-w-0 flex flex-col cursor-pointer hover:brightness-110 transition-all`}
              >
                {/* Header strip above art */}
                <div className="flex items-center justify-between gap-1.5 px-2 py-1 bg-neutral-950/80">
                  <span
                    className={`font-sans font-bold uppercase tracking-wider text-[10px] truncate ${labelCls}`}
                  >
                    {label}
                  </span>
                  {renderGradeWr(hl)}
                </div>

                {/* Landscape cropped card art */}
                <div className="w-full h-[74px] border-y border-white/10 bg-neutral-900 overflow-hidden shrink-0">
                  <CardImage
                    name={hl.card_name}
                    version="art_crop"
                    printing={
                      cardInfo?.set_code ? { setCode: cardInfo.set_code } : undefined
                    }
                    className="w-full h-full"
                  />
                </div>

                {/* Card name + mana cost + 2-3 wrapped lines of readable advice below art */}
                <div className="px-2 py-1.5 space-y-1 min-w-0 flex-1 flex flex-col">
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="font-sans text-[12px] font-semibold text-white truncate">
                      {hl.card_name}
                    </span>
                    {cardInfo?.known && cardInfo.mana_cost && (
                      <span className="shrink-0">
                        <RenderManaCost costStr={cardInfo.mana_cost} size={12} />
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-sans text-neutral-300 leading-snug line-clamp-3">
                    <DraftReasonText text={hl.reason} stripLeadingGrade pipSize={11} />
                  </div>
                </div>
              </div>
            );
          };

          return (
            <div className="px-3 py-2 border-b border-white/10 space-y-2 shrink-0 bg-neutral-950">
              {samePick && bestOv ? (
                (() => {
                  const cardInfo = packByGrp.get(bestOv.grp_id);
                  const reasonText =
                    bestDk && bestDk.reason !== bestOv.reason
                      ? bestDk.reason
                      : bestOv.reason;
                  return (
                    <div
                      onMouseEnter={(e) =>
                        cardInfo?.known &&
                        setHoveredCard({ name: cardInfo.name, set_code: cardInfo.set_code, x: e.clientX, y: e.clientY })
                      }
                      onMouseMove={(e) =>
                        cardInfo?.known &&
                        setHoveredCard({ name: cardInfo.name, set_code: cardInfo.set_code, x: e.clientX, y: e.clientY })
                      }
                      onMouseLeave={() => setHoveredCard(null)}
                      title={`${bestOv.card_name} — ${reasonText}`}
                      style={{
                        border: '1px solid rgba(45, 212, 191, 0.65)',
                        backgroundImage:
                          'linear-gradient(90deg, rgba(20, 184, 166, 0.11) 0%, rgba(56, 189, 248, 0.09) 100%)',
                      }}
                      className="rounded-none p-2 flex items-stretch gap-2.5 cursor-pointer hover:brightness-110 transition-all"
                    >
                      <div className="w-[112px] h-[82px] shrink-0 border border-white/15 bg-neutral-900 overflow-hidden">
                        <CardImage
                          name={bestOv.card_name}
                          version="art_crop"
                          printing={
                            cardInfo?.set_code ? { setCode: cardInfo.set_code } : undefined
                          }
                          className="w-full h-full"
                        />
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5 gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-sans font-bold uppercase tracking-wider text-[10px] text-teal-300">
                              Best Overall
                            </span>
                            <span className="text-white/25 text-[10px]">·</span>
                            <span className="font-sans font-bold uppercase tracking-wider text-[10px] text-sky-300 truncate">
                              Best For Deck
                            </span>
                          </div>
                          {renderGradeWr(bestOv)}
                        </div>

                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="font-sans text-[13px] font-bold text-white truncate">
                            {bestOv.card_name}
                          </span>
                          {cardInfo?.known && cardInfo.mana_cost && (
                            <span className="shrink-0">
                              <RenderManaCost costStr={cardInfo.mana_cost} size={13} />
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] font-sans text-neutral-200 leading-snug line-clamp-2">
                          <DraftReasonText text={reasonText} stripLeadingGrade pipSize={11} />
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div
                  className={`grid gap-2 ${
                    bestOv && bestDk ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {bestOv && renderSplitCard(bestOv, 'Best Overall', 'teal')}
                  {bestDk && renderSplitCard(bestDk, 'Best For Deck', 'sky')}
                </div>
              )}

              {/* Spacious Worth Switching For Panel — full multi-line pivot & support advice */}
              {pivot && (() => {
                const pivotInfo = packByGrp.get(pivot.grp_id);
                return (
                  <div
                    onMouseEnter={(e) =>
                      pivotInfo?.known &&
                      setHoveredCard({ name: pivotInfo.name, set_code: pivotInfo.set_code, x: e.clientX, y: e.clientY })
                    }
                    onMouseMove={(e) =>
                      pivotInfo?.known &&
                      setHoveredCard({ name: pivotInfo.name, set_code: pivotInfo.set_code, x: e.clientX, y: e.clientY })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    className="p-2.5 border border-amber-400/60 bg-amber-500/[0.10] rounded-none space-y-1.5 cursor-pointer hover:brightness-110"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans font-bold uppercase tracking-wider text-amber-300 text-[10px]">
                        Worth Switching For
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {pivotInfo?.known && pivotInfo.mana_cost && (
                          <RenderManaCost costStr={pivotInfo.mana_cost} size={12} />
                        )}
                        {renderGradeWr(pivot)}
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <div className="w-[70px] h-[52px] shrink-0 border border-amber-400/40 bg-neutral-900 overflow-hidden mt-0.5">
                        <CardImage
                          name={pivot.card_name}
                          version="art_crop"
                          printing={
                            pivotInfo?.set_code ? { setCode: pivotInfo.set_code } : undefined
                          }
                          className="w-full h-full"
                        />
                      </div>
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="font-sans text-[13px] text-white font-bold leading-tight truncate">
                          {pivot.card_name}
                        </div>
                        <div className="text-[11px] font-sans text-amber-100/90 leading-snug">
                          <DraftReasonText text={pivot.reason} pipSize={11} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Cheeky Purple Rare-Draft Spotlight (0/4 owned Rare or Mythic in pack) */}
              {rareDraft && (
                <div
                  onMouseEnter={(e) =>
                    setHoveredCard({
                      name: rareDraft.name,
                      set_code: rareDraft.set_code,
                      x: e.clientX,
                      y: e.clientY,
                    })
                  }
                  onMouseMove={(e) =>
                    setHoveredCard({
                      name: rareDraft.name,
                      set_code: rareDraft.set_code,
                      x: e.clientX,
                      y: e.clientY,
                    })
                  }
                  onMouseLeave={() => setHoveredCard(null)}
                  className="p-2 border border-purple-400/65 bg-purple-500/[0.11] rounded-none space-y-1 cursor-pointer hover:brightness-110"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-sans font-bold uppercase tracking-wider text-purple-300 text-[10px]">
                      <DraftRaritySymbol
                        setCode={rareDraft.set_code || draftState?.set_code}
                        rarity={rareDraft.rarity}
                        sizeClass="text-[13px]"
                      />
                      <span>{rareDraft.headline}</span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {rareDraft.mana_cost && (
                        <RenderManaCost costStr={rareDraft.mana_cost} size={11} />
                      )}
                      <DraftGradeBadge grade={rareDraft.letter_grade} size="sm" />
                      {rareDraft.gih_wr !== null && (
                        <span
                          className={`font-mono text-[11px] font-bold tabular-nums ${winRateToneClass(
                            rareDraft.gih_wr
                          )}`}
                        >
                          {(rareDraft.gih_wr * 100).toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <div className="w-[62px] h-[46px] shrink-0 border border-purple-400/45 bg-neutral-900 overflow-hidden mt-0.5">
                      <CardImage
                        name={rareDraft.name}
                        version="art_crop"
                        printing={
                          rareDraft.set_code ? { setCode: rareDraft.set_code } : undefined
                        }
                        className="w-full h-full"
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="font-sans text-[12px] text-white font-bold leading-tight truncate">
                        {rareDraft.name}
                      </div>
                      <div className="text-[11px] font-sans text-purple-100/90 leading-snug">
                        {rareDraft.cheeky_line}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Main Content: Either Completed Draft Top-2 Builds OR Live Pack Table */}
      {isCompleted ? (
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <span className="font-sans text-xs font-bold uppercase tracking-wider text-teal-300">
              Top Suggested 40-Card Builds
            </span>
            <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
              {pool.length} cards drafted
            </span>
          </div>

          {!completedBuild ? (
            <div className="py-6 text-center text-xs font-mono text-neutral-400">
              Evaluating your best 40-card builds…
            </div>
          ) : completedBuild.suggested_builds.length === 0 ? (
            <div className="py-6 text-center text-xs font-sans text-neutral-400">
              Draft complete — open Rhystic Tracker to build your 40-card deck.
            </div>
          ) : (
            <div className="space-y-2.5">
              {completedBuild.suggested_builds.slice(0, 2).map((opt) => {
                const wrPct = (opt.estimated_win_rate * 100).toFixed(1);
                const deltaPct = opt.wr_delta_vs_best * 100;
                return (
                  <div
                    key={opt.id}
                    className={`border rounded-none p-2.5 space-y-2 ${
                      opt.is_recommended
                        ? 'border-teal-400/65 bg-teal-500/[0.08]'
                        : 'border-white/15 bg-white/[0.03]'
                    }`}
                  >
                    {/* Build Header: Colours + Auto-Name + Predicted WR */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-0.5 shrink-0">
                          <ManaPip symbol={opt.color_pair[0]} size={13} />
                          <ManaPip symbol={opt.color_pair[1]} size={13} />
                          {opt.splash_colors.length > 0 && (
                            <>
                              <span className="font-mono text-[10px] text-amber-300 px-0.5">+</span>
                              {opt.splash_colors.map((sc) => (
                                <ManaPip key={sc} symbol={sc} size={12} />
                              ))}
                            </>
                          )}
                        </span>
                        <span className="font-sans text-[13px] font-bold text-white truncate">
                          {opt.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-xs tabular-nums">
                        <span className={`font-bold ${winRateToneClass(opt.estimated_win_rate)}`}>
                          ~{wrPct}%
                        </span>
                        {opt.is_recommended ? (
                          <span className="px-1.5 py-0 border border-teal-400/60 bg-teal-500/20 text-[9px] font-bold uppercase text-teal-200">
                            #1 Best
                          </span>
                        ) : (
                          <span className="text-[11px] text-neutral-400">
                            {deltaPct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] font-sans text-neutral-300">
                      {opt.summary}
                    </div>

                    {/* Top 3 Headline Cards in this build */}
                    {opt.top_cards && opt.top_cards.length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                        {opt.top_cards.slice(0, 3).map((tc) => (
                          <div
                            key={tc.grp_id}
                            onMouseEnter={(e) =>
                              setHoveredCard({
                                name: tc.name,
                                set_code: tc.set_code,
                                x: e.clientX,
                                y: e.clientY,
                              })
                            }
                            onMouseMove={(e) =>
                              setHoveredCard({
                                name: tc.name,
                                set_code: tc.set_code,
                                x: e.clientX,
                                y: e.clientY,
                              })
                            }
                            onMouseLeave={() => setHoveredCard(null)}
                            title={`${tc.name}${
                              tc.gih_wr !== null ? ` · ${(tc.gih_wr * 100).toFixed(1)}% WR` : ''
                            }`}
                            className="border border-white/12 bg-neutral-950/90 rounded-none overflow-hidden min-w-0 cursor-pointer hover:border-white/30"
                          >
                            <div className="relative w-full h-[46px] bg-neutral-900 overflow-hidden">
                              <CardImage
                                name={tc.name}
                                version="art_crop"
                                printing={tc.set_code ? { setCode: tc.set_code } : undefined}
                                className="w-full h-full"
                              />
                              <div className="absolute top-1 right-1">
                                <DraftGradeBadge grade={tc.letter_grade} size="sm" />
                              </div>
                            </div>
                            <div className="px-1.5 py-1 space-y-0.5">
                              <div className="font-sans text-[11px] font-semibold text-neutral-100 truncate">
                                {tc.name}
                              </div>
                              <div className="flex items-center justify-between gap-1">
                                {tc.mana_cost ? (
                                  <RenderManaCost costStr={tc.mana_cost} size={11} />
                                ) : (
                                  <span className="font-mono text-[10px] text-neutral-500">—</span>
                                )}
                                {tc.gih_wr !== null && (
                                  <span
                                    className={`font-mono text-[10px] tabular-nums ${winRateToneClass(
                                      tc.gih_wr
                                    )}`}
                                  >
                                    {(tc.gih_wr * 100).toFixed(0)}%
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={handleOpenDeckBuilder}
            className="w-full py-2.5 px-3 rounded-none border border-teal-400/65 bg-teal-500/20 hover:bg-teal-500/30 text-teal-100 font-sans text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Deck Builder in Rhystic Tracker</span>
          </button>
        </div>
      ) : (
        <>
          {/* Pack Table Header */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-white/10 text-xs font-sans font-bold text-neutral-200 shrink-0">
            <div className="w-4 shrink-0" />
            <div className="w-5 shrink-0 text-center">R</div>
            <div className="flex-1 min-w-0 text-left">Card</div>
            <div className="w-[62px] shrink-0 text-right">Cost</div>
            <div className="w-[34px] shrink-0 text-center">Grd</div>
            <div className="w-[50px] shrink-0 text-center">WR</div>
            <div className="w-[38px] shrink-0 text-center">ALSA</div>
          </div>

          {/* Scrollable Pack List */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/5">
            {pack.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-400 font-sans">
                {draftState?.phase === 'drafting'
                  ? 'Waiting for next pack notification…'
                  : 'Waiting for an active draft (or start a scenario in Draft → Test Controls).'}
              </div>
            ) : (
              pack.map((card, idx) => {
                const score = scoreByGrp.get(card.grp_id);
                const isBestOverall = evaluation?.best_overall?.grp_id === card.grp_id;
                const isBestDeck = evaluation?.best_for_colors?.grp_id === card.grp_id;
                const isPivot = evaluation?.pivot_flag?.grp_id === card.grp_id;
                const isBoth = isBestOverall && isBestDeck;
                const rColor = card.known ? mtgRarityColor(card.rarity) : '#FB7185';
                const leftAccent =
                  card.known && card.rarity >= 4 ? rColor : 'rgba(255,255,255,0.06)';
                const isUnownedRare = card.known && card.rarity >= 4 && card.owned_count === 0;

                const rowStyle: React.CSSProperties = isBoth
                  ? {
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, rgba(20, 184, 166, 0.17) 0px, rgba(20, 184, 166, 0.17) 10px, rgba(56, 189, 248, 0.17) 10px, rgba(56, 189, 248, 0.17) 20px)',
                      borderTop: '2px solid #2DD4BF',
                      borderRight: '2px solid #2DD4BF',
                      borderBottom: '2px solid #2DD4BF',
                      borderLeft: `3px solid ${leftAccent}`,
                      outline: '2px dashed #38BDF8',
                      outlineOffset: '-2px',
                    }
                  : {
                      backgroundColor: isBestOverall
                        ? 'rgba(20, 184, 166, 0.10)'
                        : isBestDeck
                        ? 'rgba(56, 189, 248, 0.09)'
                        : isPivot
                        ? 'rgba(251, 191, 36, 0.08)'
                        : undefined,
                      borderLeft: `3px solid ${leftAccent}`,
                    };

                const ringClass = isBoth
                  ? ''
                  : isBestOverall
                  ? 'ring-2 ring-inset ring-teal-400/85'
                  : isBestDeck
                  ? 'ring-2 ring-inset ring-sky-400/85'
                  : isPivot
                  ? 'ring-2 ring-inset ring-amber-400/85'
                  : '';

                return (
                  <div
                    key={`${card.grp_id}-${idx}`}
                    onMouseEnter={(e) =>
                      card.known &&
                      setHoveredCard({ name: card.name, set_code: card.set_code, x: e.clientX, y: e.clientY })
                    }
                    onMouseMove={(e) =>
                      card.known &&
                      setHoveredCard({ name: card.name, set_code: card.set_code, x: e.clientX, y: e.clientY })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    style={rowStyle}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] hover:bg-white/[0.06] ${ringClass}`}
                  >
                    <div className="w-4 shrink-0 flex items-center justify-center">
                      {card.known ? (
                        <span
                          className={`ms ${cardTypeIconClass(card.card_type)} text-[13px] leading-none`}
                          style={{ color: card.rarity >= 4 ? rColor : '#94A3B8' }}
                        />
                      ) : (
                        <span className="font-mono text-xs text-rose-400">?</span>
                      )}
                    </div>
                    <div className="w-5 shrink-0 flex items-center justify-center">
                      <DraftRaritySymbol
                        setCode={card.set_code || draftState?.set_code}
                        rarity={card.rarity}
                        known={card.known}
                        sizeClass="text-[16px]"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden">
                      <span
                        className={`truncate font-semibold ${
                          card.known ? 'text-neutral-100 font-sans' : 'text-rose-300 font-mono'
                        }`}
                      >
                        {card.name}
                      </span>
                      {isUnownedRare && (
                        <span
                          title={`Unowned ${card.rarity >= 5 ? 'Mythic Rare' : 'Rare'} (0 of 4 in collection)`}
                          className="shrink-0 border border-purple-400/70 bg-purple-500/20 px-1 text-[9px] font-mono font-bold uppercase text-purple-200"
                        >
                          Shiny
                        </span>
                      )}
                      {isBestOverall && (
                        <span className="shrink-0 border border-teal-400/60 bg-teal-500/20 px-1 text-[9px] font-mono font-bold uppercase text-teal-200">
                          Top
                        </span>
                      )}
                      {isBestDeck && (
                        <span className="shrink-0 border border-sky-400/60 bg-sky-500/20 px-1 text-[9px] font-mono font-bold uppercase text-sky-200">
                          Deck
                        </span>
                      )}
                    </div>
                    <div className="w-[62px] shrink-0 flex items-center justify-end">
                      {card.known && card.mana_cost ? (
                        <RenderManaCost costStr={card.mana_cost} size={13} />
                      ) : (
                        <span className="text-neutral-600 font-mono text-xs">—</span>
                      )}
                    </div>
                    <div className="w-[34px] shrink-0 flex items-center justify-center">
                      {score ? (
                        <DraftGradeBadge
                          grade={score.letter_grade}
                          lowSample={score.low_sample}
                          size="sm"
                          title={score.reason}
                        />
                      ) : (
                        <span className="text-neutral-600 font-mono text-xs">—</span>
                      )}
                    </div>
                    <div className="w-[50px] shrink-0 text-center font-mono text-xs tabular-nums">
                      {score ? (
                        score.gih_wr !== null ? (
                          <span className={winRateToneClass(score.gih_wr)}>
                            {(score.gih_wr * 100).toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-amber-300/80 text-[11px]">{score.gih_games}g</span>
                        )
                      ) : (
                        <span className="text-neutral-600">—</span>
                      )}
                    </div>
                    <div className="w-[38px] shrink-0 text-center font-mono text-xs tabular-nums">
                      {score?.alsa !== null && score?.alsa !== undefined ? (
                        <span className={alsaToneClass(score.alsa)}>
                          {score.alsa.toFixed(1)}
                        </span>
                      ) : (
                        <span className="text-neutral-600">—</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Compact Pool + Mana Curve Footer Strip */}
      <div className="px-3 py-2 border-t border-white/10 bg-neutral-900/80 shrink-0 space-y-2">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-neutral-200">
          <span>Pool: {pool.length}</span>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="ms ms-creature text-xs" />
              {creatureCount}
              {deckTarget ? `/${deckTarget.target_creatures_min}-${deckTarget.target_creatures_max}` : ''}
            </span>
            <span className="flex items-center gap-1">
              <span className="ms ms-instant text-xs" />
              {spellCount}
              {deckTarget ? `/${deckTarget.target_spells_min}-${deckTarget.target_spells_max}` : ''}
            </span>
            <span className="flex items-center gap-1">
              <span className="ms ms-land text-xs" />
              {landCount}
              {deckTarget ? `/${deckTarget.target_lands}` : ''}
            </span>
          </div>
        </div>

        {/* Stage F: Deck-Style & Themes Estimate strip */}
        {evaluation?.deck_style &&
          (() => {
            const ds = evaluation.deck_style;
            const meta = deckStyleMeta(ds.style);
            const topTheme = ds.themes?.[0]?.name || ds.set_theme_hint || null;
            return (
              <div
                className={`px-2.5 py-1.5 border rounded-none cursor-help ${meta.border} ${meta.bg}`}
                title={`${ds.summary}. ${ds.advice}`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className={`ms ${meta.icon} text-xs ${meta.accent} shrink-0`} />
                    <span className={`font-sans font-bold uppercase tracking-wider text-[11px] ${meta.accent}`}>
                      {ds.style}
                    </span>
                    {topTheme && (
                      <span className="border border-teal-400/40 bg-teal-500/15 px-1 py-0 font-mono text-[9px] uppercase text-teal-200 truncate max-w-[130px]">
                        {topTheme}
                      </span>
                    )}
                    <span className="border border-white/20 bg-white/[0.06] px-1 py-0 font-mono text-[9px] uppercase text-neutral-300 shrink-0">
                      Estimate
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-neutral-300 shrink-0">
                    MV {ds.avg_mana_value.toFixed(1)} · ~{ds.suggested_lands}L
                  </span>
                </div>
                <div className="text-xs font-sans text-neutral-200 truncate mt-0.5">
                  {ds.advice}
                </div>
              </div>
            );
          })()}

        {/* 6-bucket embossed-pip-in-bar mana curve */}
        <DraftManaCurve
          curve={poolCurve}
          targetCurve={deckTarget?.curve}
          targetLabel={deckTarget?.color_filter}
          size="compact"
        />

        <div className="flex items-center justify-between text-[10px] font-mono text-neutral-500 pr-3">
          <span className="truncate">
            {evaluation?.dataset?.is_test_fixture
              ? 'Synthetic Test Fixture'
              : '17Lands Public Data (CC BY 4.0)'}
          </span>
          {evaluation?.dataset && (
            <span className="shrink-0">
              {evaluation.dataset.expansion} · {evaluation.dataset.dataset_date}
            </span>
          )}
        </div>
      </div>

      {/* Explicit bottom-right frameless resize grip */}
      <div
        onMouseDown={handleResizeStart}
        title="Drag to resize overlay"
        className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize"
        style={{
          backgroundImage:
            'linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.28) 50%, rgba(255,255,255,0.28) 65%, transparent 65%, transparent 78%, rgba(255,255,255,0.4) 78%)',
        }}
      />

      {/* Hover Card Art Preview */}
      {hoveredCard &&
        createPortal(
          (() => {
            const previewW = 190;
            const previewH = 270;
            const nearRight = hoveredCard.x + 14 + previewW > window.innerWidth - 8;
            const left = nearRight
              ? Math.max(8, hoveredCard.x - previewW - 14)
              : hoveredCard.x + 14;
            const top = Math.min(
              Math.max(8, hoveredCard.y - 24),
              Math.max(8, window.innerHeight - previewH - 8)
            );
            return (
              <div
                style={{ left: `${left}px`, top: `${top}px`, width: `${previewW}px` }}
                className="fixed z-[9999] pointer-events-none bg-neutral-950 border border-white/25 p-1 rounded-none"
              >
                <CardImage
                  name={hoveredCard.name}
                  printing={
                    hoveredCard.set_code ? { setCode: hoveredCard.set_code } : undefined
                  }
                  version="normal"
                  className="w-full h-auto block"
                />
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
};
