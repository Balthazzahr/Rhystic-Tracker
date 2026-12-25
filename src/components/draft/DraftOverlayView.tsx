import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Pin, X } from 'lucide-react';
import { ManaPip } from '../ManaPip';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';
import {
  startOverlayDrag,
  useOverlayBoundsPersistence,
} from '../../hooks/useOverlayWindowBounds';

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
  best_overall: PickHighlight | null;
  best_for_colors: PickHighlight | null;
  pivot_flag: PickHighlight | null;
  cards: ScoredPackCard[];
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

export const DraftOverlayView: React.FC = () => {
  useOverlayBoundsPersistence('save_draft_overlay_bounds', 'rememberDraftOverlayBounds');

  const [draftState, setDraftState] = useState<DraftStateView | null>(null);
  const [evaluation, setEvaluation] = useState<PackEvaluationView | null>(null);
  const [colorFilter, setColorFilter] = useState<string>('ALL');
  const [pinnedPair, setPinnedPair] = useState<string | null>(null);
  const [showAllPairsPicker, setShowAllPairsPicker] = useState<boolean>(false);
  const [hoveredCard, setHoveredCard] = useState<{
    card: DraftCardInfo;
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
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-neutral-900/95 border-b border-white/10 shrink-0 cursor-move"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="ms ms-conspiracy text-base text-teal-300 shrink-0" />
          <span className="font-display font-bold tracking-[0.12em] uppercase text-sm text-white leading-none">
            DRAFT
          </span>
          <span className="text-[11px] font-mono tabular-nums text-neutral-300 truncate">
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
            className={`px-1.5 py-0.5 border text-[9px] font-mono uppercase ${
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
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Square Colour-Pair Filter Chips */}
      <div className="px-2.5 py-1.5 border-b border-white/10 bg-neutral-950 shrink-0 space-y-1">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[9px] font-sans font-semibold uppercase tracking-wider text-neutral-500 mr-0.5">
            Rate For:
          </span>
          <button
            type="button"
            onClick={() => {
              setPinnedPair(null);
              setColorFilter('ALL');
            }}
            className={`px-1.5 py-0.5 rounded-none border text-[10px] font-mono cursor-pointer ${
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
                className={`px-1.5 py-0.5 rounded-none border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'border-teal-400/60 bg-teal-500/15 text-teal-200 font-semibold'
                    : 'border-white/15 bg-white/[0.02] text-neutral-300 hover:bg-white/[0.06]'
                }`}
              >
                <ManaPip symbol={ep.pair[0]} size={10} />
                <ManaPip symbol={ep.pair[1]} size={10} />
                <span>{ep.pair}</span>
              </button>
            );
          })}
          {pinnedPair &&
            !(evaluation?.emerging_pairs || []).some((e) => e.pair === pinnedPair) && (
              <button
                type="button"
                onClick={() => setPinnedPair(null)}
                className="px-1.5 py-0.5 rounded-none border border-amber-400/50 bg-amber-500/15 text-amber-200 text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
              >
                <Pin className="w-2.5 h-2.5" />
                <span>{pinnedPair} ×</span>
              </button>
            )}
          <button
            type="button"
            onClick={() => setShowAllPairsPicker((v) => !v)}
            className="ml-auto px-1.5 py-0.5 rounded-none border border-white/15 bg-white/[0.02] hover:bg-white/[0.06] text-neutral-300 text-[9px] font-mono uppercase cursor-pointer"
          >
            {showAllPairsPicker ? 'Close' : 'Pair ▾'}
          </button>
        </div>

        {showAllPairsPicker && (
          <div className="flex items-center gap-1 flex-wrap pt-1 border-t border-white/5">
            {GUILD_PAIRS.map((pair) => (
              <button
                key={pair}
                type="button"
                onClick={() => {
                  setPinnedPair(pinnedPair === pair ? null : pair);
                  setShowAllPairsPicker(false);
                }}
                className={`px-1.5 py-0.5 rounded-none border text-[10px] font-mono inline-flex items-center gap-0.5 cursor-pointer ${
                  pinnedPair === pair
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/15 bg-white/[0.02] text-neutral-300 hover:bg-white/[0.06]'
                }`}
              >
                <ManaPip symbol={pair[0]} size={10} />
                <ManaPip symbol={pair[1]} size={10} />
                <span>{pair}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Pick Highlights (same engine as DraftView) */}
      {pack.length > 0 && evaluation?.has_data && (
        <div className="px-2.5 py-1.5 border-b border-white/10 space-y-1 shrink-0 bg-neutral-950">
          {evaluation.best_overall && (
            <div className="px-2 py-1 border border-teal-500/40 bg-teal-500/[0.07] rounded-none">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-sans font-semibold uppercase tracking-wider text-teal-300">
                  Best Overall
                </span>
                <span className="font-mono text-white font-semibold truncate">
                  {evaluation.best_overall.card_name}
                </span>
              </div>
              <div className="text-[10px] font-sans text-neutral-400 truncate">
                {evaluation.best_overall.reason}
              </div>
            </div>
          )}
          {evaluation.best_for_colors && (
            <div className="px-2 py-1 border border-sky-500/40 bg-sky-500/[0.07] rounded-none">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-sans font-semibold uppercase tracking-wider text-sky-300">
                  Best For Your Deck
                </span>
                <span className="font-mono text-white font-semibold truncate">
                  {evaluation.best_for_colors.card_name}
                </span>
              </div>
              <div className="text-[10px] font-sans text-neutral-400 truncate">
                {evaluation.best_for_colors.reason}
              </div>
            </div>
          )}
          {evaluation.pivot_flag && (
            <div className="px-2 py-1 border border-amber-400/50 bg-amber-500/[0.08] rounded-none">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-sans font-semibold uppercase tracking-wider text-amber-300">
                  Worth Switching For
                </span>
                <span className="font-mono text-white font-semibold truncate">
                  {evaluation.pivot_flag.card_name}
                </span>
              </div>
              <div className="text-[10px] font-sans text-amber-200/80 truncate">
                {evaluation.pivot_flag.reason}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pack Table Header */}
      <div className="flex items-center gap-1.5 px-2.5 py-1 border-b border-white/10 text-[9px] font-sans font-semibold uppercase tracking-wider text-neutral-400 shrink-0">
        <div className="w-4 shrink-0" />
        <div className="w-5 shrink-0 text-center">R</div>
        <div className="flex-1 min-w-0 text-left">Card</div>
        <div className="w-[52px] shrink-0 text-right">Cost</div>
        <div className="w-[34px] shrink-0 text-center">Grd</div>
        <div className="w-[46px] shrink-0 text-center">WR</div>
        <div className="w-[34px] shrink-0 text-center">ALSA</div>
      </div>

      {/* Scrollable Pack List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/5">
        {pack.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-400 font-sans">
            {draftState?.phase === 'completed'
              ? `Draft complete — ${pool.length} cards picked.`
              : draftState?.phase === 'drafting'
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
            const rColor = card.known ? rarityColor(card.rarity) : '#FB7185';
            const leftAccent = card.known && card.rarity >= 3 ? rColor : 'rgba(148,163,184,0.25)';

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
                  card.known && setHoveredCard({ card, x: e.clientX, y: e.clientY })
                }
                onMouseMove={(e) =>
                  card.known && setHoveredCard({ card, x: e.clientX, y: e.clientY })
                }
                onMouseLeave={() => setHoveredCard(null)}
                style={rowStyle}
                className={`flex items-center gap-1.5 px-2 py-1 text-[11px] hover:bg-white/[0.06] ${ringClass}`}
              >
                <div className="w-4 shrink-0 flex items-center justify-center">
                  {card.known ? (
                    <span
                      className={`ms ${cardTypeIconClass(card.card_type)} text-xs leading-none`}
                      style={{ color: rColor }}
                    />
                  ) : (
                    <span className="font-mono text-[10px] text-rose-400">?</span>
                  )}
                </div>
                <div className="w-5 shrink-0 flex items-center justify-center">
                  <span
                    className="inline-flex items-center justify-center w-4 h-3.5 rounded-none border font-mono text-[9px] font-bold leading-none"
                    style={{
                      backgroundColor: `${rColor}22`,
                      borderColor: `${rColor}66`,
                      color: rColor,
                    }}
                  >
                    {card.known ? rarityShort(card.rarity) : '?'}
                  </span>
                </div>
                <div className="flex-1 min-w-0 flex items-center gap-1 overflow-hidden">
                  <span
                    className={`truncate font-medium ${
                      card.known ? 'text-neutral-100 font-sans' : 'text-rose-300 font-mono'
                    }`}
                  >
                    {card.name}
                  </span>
                  {isBestOverall && (
                    <span className="shrink-0 border border-teal-400/60 bg-teal-500/20 px-1 text-[8px] font-mono font-bold uppercase text-teal-200">
                      Top
                    </span>
                  )}
                  {isBestDeck && (
                    <span className="shrink-0 border border-sky-400/60 bg-sky-500/20 px-1 text-[8px] font-mono font-bold uppercase text-sky-200">
                      Deck
                    </span>
                  )}
                </div>
                <div className="w-[52px] shrink-0 flex items-center justify-end">
                  {card.known && card.mana_cost ? (
                    <RenderManaCost costStr={card.mana_cost} size={11} />
                  ) : (
                    <span className="text-neutral-600 font-mono">—</span>
                  )}
                </div>
                <div className="w-[34px] shrink-0 text-center font-mono font-bold tabular-nums">
                  {score ? (
                    score.letter_grade ? (
                      <span className={gradeToneClass(score.letter_grade)}>
                        {score.letter_grade}
                      </span>
                    ) : (
                      <span className="text-amber-300 text-[9px] font-normal">Low</span>
                    )
                  ) : (
                    <span className="text-neutral-600 font-normal">—</span>
                  )}
                </div>
                <div className="w-[46px] shrink-0 text-center font-mono tabular-nums">
                  {score ? (
                    score.gih_wr !== null ? (
                      <span className={winRateToneClass(score.gih_wr)}>
                        {(score.gih_wr * 100).toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-amber-300/80 text-[9px]">{score.gih_games}g</span>
                    )
                  ) : (
                    <span className="text-neutral-600">—</span>
                  )}
                </div>
                <div className="w-[34px] shrink-0 text-center font-mono tabular-nums">
                  {score?.alsa !== null && score?.alsa !== undefined ? (
                    <span className={score.alsa >= 6.5 ? 'text-amber-300' : 'text-neutral-300'}>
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

      {/* Compact Pool + Mana Curve Footer Strip */}
      <div className="px-2.5 py-2 border-t border-white/10 bg-neutral-900/80 shrink-0 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-neutral-300">
          <span>Pool: {pool.length}</span>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center gap-1">
              <span className="ms ms-creature text-[11px]" />
              {creatureCount}
              {deckTarget ? `/${deckTarget.target_creatures_min}-${deckTarget.target_creatures_max}` : ''}
            </span>
            <span className="flex items-center gap-1">
              <span className="ms ms-instant text-[11px]" />
              {spellCount}
              {deckTarget ? `/${deckTarget.target_spells_min}-${deckTarget.target_spells_max}` : ''}
            </span>
            <span className="flex items-center gap-1">
              <span className="ms ms-land text-[11px]" />
              {landCount}
              {deckTarget ? `/${deckTarget.target_lands}` : ''}
            </span>
          </div>
        </div>

        {/* Mini 6-bucket curve with generic mana pips above */}
        <div className="grid grid-cols-6 gap-1.5 items-end">
          {(() => {
            const maxVal = Math.max(...poolCurve, ...(deckTarget?.curve || [0]), 6);
            return ['1', '2', '3', '4', '5', '6+'].map((label, i) => {
              const cur = poolCurve[i];
              const tgt = deckTarget?.curve?.[i];
              const curPct = Math.round((cur / maxVal) * 100);
              const tgtPct =
                tgt !== undefined ? Math.min(100, Math.round((tgt / maxVal) * 100)) : null;
              return (
                <div
                  key={label}
                  className="flex flex-col items-center gap-0.5"
                  title={
                    tgt !== undefined
                      ? `${label} Mana: ${cur} card(s) (target: ${tgt.toFixed(1)})`
                      : `${label} Mana: ${cur} card(s)`
                  }
                >
                  <ManaPip symbol={label} size={13} />
                  <div className="relative w-full h-8 bg-white/[0.03] border border-white/10 flex items-end cursor-help">
                    {cur > 0 && (
                      <div
                        className="w-full bg-teal-500/55 border-t border-teal-300/70"
                        style={{ height: `${Math.max(12, curPct)}%` }}
                      />
                    )}
                    {tgtPct !== null && (
                      <div
                        className="absolute left-0 right-0 border-t border-dashed border-amber-300/80 pointer-events-none"
                        style={{ bottom: `${tgtPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            });
          })()}
        </div>

        <div className="flex items-center justify-between text-[9px] font-mono text-neutral-500 pr-3">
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
                  name={hoveredCard.card.name}
                  setCode={hoveredCard.card.set_code || undefined}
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
