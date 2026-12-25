import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { ManaPip } from '../ManaPip';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';
import { useModalEscape } from '../../utils/modalStack';
import { DraftManaCurve } from './DraftManaCurve';
import { DraftDeckBuilder } from './DraftDeckBuilder';

export interface DraftSessionSummary {
  draft_id: string;
  event_name: string;
  set_code: string;
  format: string;
  picks_per_step: number;
  source: string;
  is_simulated: boolean;
  started_at: string;
  completed_at: string | null;
  pick_count: number;
  pool_count: number;
  rated_picks: number;
  matched_top_count: number;
  matched_deck_count: number;
  avg_wr_delta: number | null;
}

interface ReplayCardInfo {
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

interface ReplayPackCard {
  card: ReplayCardInfo;
  letter_grade: string | null;
  gih_wr: number | null;
  gih_games: number;
  alsa: number | null;
  iwd: number | null;
  is_picked: boolean;
  is_top_rated: boolean;
  is_best_deck: boolean;
}

interface DraftReplayPick {
  pack_number: number;
  pick_number: number;
  picks_expected: number;
  active_color_filter: string;
  source: string;
  timestamp: string;
  picked_grp_ids: number[];
  picked_cards: ReplayCardInfo[];
  top_rated_grp_id: number | null;
  best_deck_grp_id: number | null;
  top_gih_wr: number | null;
  picked_gih_wr: number | null;
  wr_delta: number | null;
  matched_top: boolean;
  matched_deck: boolean;
  pack_cards: ReplayPackCard[];
  pool_before_pick: ReplayCardInfo[];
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
  themes: { name: string; count: number; has_anchor: boolean }[];
  direction_cards: { grp_id: number; card_name: string; letter_grade: string | null; themes: string[] }[];
  set_theme_hint: string | null;
  summary: string;
  advice: string;
}

interface DraftReplayDetail {
  session: DraftSessionSummary;
  picks: DraftReplayPick[];
  final_pool: ReplayCardInfo[];
  final_deck_style: DeckStyleEstimate | null;
}

interface DraftReplayModalProps {
  draftId: string | null;
  onClose: () => void;
  onShowCard?: (card: any) => void;
}

type ColorGroupKey = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C' | 'L' | 'X';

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

const packRaritySortBucket = (card: ReplayCardInfo): number => {
  if (!card.known) return 5;
  const isLand = (card.card_type || '').toLowerCase().includes('land');
  if (card.rarity >= 5) return 0;
  if (card.rarity === 4) return 1;
  if (isLand) return 4;
  if (card.rarity === 3) return 2;
  return 3;
};

const classifyColorGroup = (card: ReplayCardInfo): ColorGroupKey => {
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

const formatDateTime = (iso: string) => {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const formatDeltaPct = (delta: number) => {
  const pct = delta * 100;
  if (Math.abs(pct) < 0.05) return '0.0%';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
};

const deltaToneClass = (delta: number) => {
  const pct = delta * 100;
  if (pct >= -0.2) return 'text-emerald-400';
  if (pct >= -2.0) return 'text-amber-300';
  return 'text-rose-400';
};

export const DraftReplayModal: React.FC<DraftReplayModalProps> = ({
  draftId,
  onClose,
  onShowCard,
}) => {
  const isOpen = Boolean(draftId);
  useModalEscape(isOpen, onClose, 15);

  const [detail, setDetail] = useState<DraftReplayDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [pickIdx, setPickIdx] = useState<number>(0);
  const [poolView, setPoolView] = useState<'before' | 'final' | 'builder'>('before');
  const [hoveredCard, setHoveredCard] = useState<{
    card: ReplayCardInfo;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!draftId) {
      setDetail(null);
      setError(null);
      setHoveredCard(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPickIdx(0);
    setPoolView('before');
    invoke<DraftReplayDetail>('get_draft_replay', { draftId })
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
          setPickIdx(0);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draftId]);

  const picks = detail?.picks || [];
  const activePick = picks[pickIdx] || null;

  // Keyboard left/right stepping between picks
  useEffect(() => {
    if (!isOpen || picks.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPickIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPickIdx((i) => Math.min(picks.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, picks.length]);

  const packNumbers = useMemo(() => {
    const nums = new Set<number>();
    for (const p of picks) nums.add(p.pack_number);
    return Array.from(nums).sort((a, b) => a - b);
  }, [picks]);

  const activePackNumber = activePick?.pack_number ?? packNumbers[0] ?? 1;

  const picksInActivePack = useMemo(() => {
    return picks
      .map((p, idx) => ({ pick: p, idx }))
      .filter((entry) => entry.pick.pack_number === activePackNumber);
  }, [picks, activePackNumber]);

  const sortedPackCards = useMemo(() => {
    if (!activePick) return [];
    return [...activePick.pack_cards].sort((a, b) => {
      const bucketDiff = packRaritySortBucket(a.card) - packRaritySortBucket(b.card);
      if (bucketDiff !== 0) return bucketDiff;
      const wa = a.gih_wr ?? -1;
      const wb = b.gih_wr ?? -1;
      if (Math.abs(wb - wa) > 0.0001) return wb - wa;
      return a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name);
    });
  }, [activePick]);

  const displayPool = useMemo(() => {
    if (!detail) return [];
    if (poolView === 'final') return detail.final_pool;
    return activePick?.pool_before_pick || [];
  }, [detail, activePick, poolView]);

  const poolCurve = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0, 0];
    for (const c of displayPool) {
      if ((c.card_type || '').toLowerCase().includes('land')) continue;
      const mv = c.cmc || 0;
      const idx = mv <= 1 ? 0 : mv >= 6 ? 5 : mv - 1;
      buckets[idx] += 1;
    }
    return buckets;
  }, [displayPool]);

  const groupedPool = useMemo(() => {
    const buckets = new Map<ColorGroupKey, Map<number, { card: ReplayCardInfo; qty: number }>>();
    for (const card of displayPool) {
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
  }, [displayPool]);

  const creatureCount = displayPool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('creature')
  ).length;
  const landCount = displayPool.filter((c) =>
    (c.card_type || '').toLowerCase().includes('land')
  ).length;
  const spellCount = Math.max(0, displayPool.length - creatureCount - landCount);

  if (!isOpen) return null;

  const inspectCard = (card: ReplayCardInfo) => {
    if (card.known && onShowCard) {
      onShowCard({
        name: card.name,
        grp_id: card.grp_id,
        set_code: card.set_code,
        owned_count: card.owned_count,
      });
    }
  };

  const showPreview = (card: ReplayCardInfo, e: React.MouseEvent) => {
    if (!card.known) {
      setHoveredCard(null);
      return;
    }
    setHoveredCard({ card, x: e.clientX, y: e.clientY });
  };

  const topCardInPack = activePick?.pack_cards.find((c) => c.is_top_rated) || null;
  const deckCardInPack = activePick?.pack_cards.find((c) => c.is_best_deck) || null;
  const pickedInPack = activePick?.pack_cards.filter((c) => c.is_picked) || [];

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-neutral-950 border border-white/20 shadow-2xl rounded-none w-full max-w-[1280px] h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/15 bg-black/40 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            {detail?.session.set_code && (
              <span
                className={`ss ss-${detail.session.set_code.toLowerCase()} text-lg text-teal-300 shrink-0`}
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] font-sans font-bold uppercase tracking-wider text-white">
                  Draft Replay
                  {detail
                    ? ` · ${detail.session.set_code} ${detail.session.format}`
                    : ''}
                </h2>
                {detail?.session.is_simulated && (
                  <span className="border border-purple-400/40 bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-purple-200">
                    Simulated
                  </span>
                )}
                {detail && !detail.session.completed_at && (
                  <span className="border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-300">
                    In Progress
                  </span>
                )}
              </div>
              {detail && (
                <div className="text-xs font-mono text-neutral-400 flex items-center gap-2.5 flex-wrap mt-0.5">
                  <span>{formatDateTime(detail.session.started_at)}</span>
                  <span className="text-white/15">|</span>
                  <span>Source: {detail.session.source}</span>
                  <span className="text-white/15">|</span>
                  <span className="tabular-nums">{detail.session.pick_count} picks</span>
                  {detail.session.rated_picks > 0 && (
                    <>
                      <span className="text-white/15">|</span>
                      <span className="tabular-nums text-teal-300">
                        Top Match: {detail.session.matched_top_count}/{detail.session.rated_picks}
                      </span>
                      <span className="text-white/15">|</span>
                      <span className="tabular-nums text-sky-300">
                        Deck Match: {detail.session.matched_deck_count}/{detail.session.rated_picks}
                      </span>
                      {detail.session.avg_wr_delta !== null && (
                        <>
                          <span className="text-white/15">|</span>
                          <span
                            className={`tabular-nums ${deltaToneClass(detail.session.avg_wr_delta)}`}
                            title="Average GIH Win Rate difference between your pick and the #1 17Lands card in each rated pack"
                          >
                            Avg WR Δ: {formatDeltaPct(detail.session.avg_wr_delta)}
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close replay modal"
            className="p-1.5 rounded-none border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-neutral-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-xs font-mono text-neutral-400">
            Loading draft replay…
          </div>
        ) : error ? (
          <div className="flex-1 flex items-center justify-center text-xs font-mono text-rose-400 px-6 text-center">
            {error}
          </div>
        ) : !detail || picks.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-xs font-sans text-neutral-400">
            No pick snapshots were recorded for this draft.
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Pack & Pick Stepper Bar */}
            <div className="px-4 py-2.5 border-b border-white/10 bg-white/[0.015] space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                {/* Pack selector tabs */}
                <div className="flex items-center gap-1">
                  {packNumbers.map((pn) => {
                    const active = pn === activePackNumber;
                    return (
                      <button
                        key={pn}
                        type="button"
                        onClick={() => {
                          const firstIdx = picks.findIndex((p) => p.pack_number === pn);
                          if (firstIdx >= 0) setPickIdx(firstIdx);
                        }}
                        className={`px-3 py-1 rounded-none border text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                          active
                            ? 'border-teal-400/70 bg-teal-500/15 text-white'
                            : 'border-white/15 bg-white/[0.03] text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                        }`}
                      >
                        Pack {pn}
                      </button>
                    );
                  })}
                </div>

                {/* Prev / Next + Keyboard Hint */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-neutral-500 hidden sm:inline">
                    Use ← / → keys
                  </span>
                  <button
                    type="button"
                    disabled={pickIdx <= 0}
                    onClick={() => setPickIdx((i) => Math.max(0, i - 1))}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-none border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-neutral-200 text-xs font-mono cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="font-mono text-[13px] font-semibold tabular-nums text-white px-2">
                    P{activePick.pack_number}P{activePick.pick_number}
                    <span className="text-neutral-500 font-normal ml-1.5">
                      ({pickIdx + 1}/{picks.length})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={pickIdx >= picks.length - 1}
                    onClick={() => setPickIdx((i) => Math.min(picks.length - 1, i + 1))}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-none border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-neutral-200 text-xs font-mono cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Pick stepper chips for active pack */}
              <div className="flex items-center gap-1 flex-wrap">
                {picksInActivePack.map(({ pick, idx }) => {
                  const isCurrent = idx === pickIdx;
                  const tone = isCurrent
                    ? 'border-white bg-white/15 text-white'
                    : pick.matched_top
                    ? 'border-teal-500/50 bg-teal-500/10 text-teal-200 hover:bg-teal-500/20'
                    : pick.matched_deck
                    ? 'border-sky-500/50 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
                    : pick.top_rated_grp_id !== null
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                    : 'border-white/15 bg-white/[0.03] text-neutral-400 hover:text-white';
                  return (
                    <button
                      key={`${pick.pack_number}-${pick.pick_number}`}
                      type="button"
                      onClick={() => setPickIdx(idx)}
                      title={`P${pick.pack_number}P${pick.pick_number}${
                        pick.matched_top
                          ? ' · Matched Best Overall'
                          : pick.matched_deck
                          ? ' · Matched Best For Deck'
                          : pick.wr_delta !== null
                          ? ` · WR Δ ${formatDeltaPct(pick.wr_delta)}`
                          : ''
                      }`}
                      className={`px-2.5 py-0.5 rounded-none border font-mono text-[11px] tabular-nums cursor-pointer ${tone}`}
                    >
                      P{pick.pick_number}
                    </button>
                  );
                })}
                <div className="ml-auto flex items-center gap-3 text-[11px] font-mono text-neutral-400">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2 h-2 bg-teal-400/70" />
                    Top
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2 h-2 bg-sky-400/70" />
                    Deck
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2 h-2 bg-amber-400/70" />
                    Diverged
                  </span>
                </div>
              </div>
            </div>

            {/* Active Pick Comparison Strip */}
            <div className="px-4 py-2.5 border-b border-white/10 grid grid-cols-1 md:grid-cols-3 gap-2.5 shrink-0 bg-black/25">
              {/* Your Pick */}
              <div className="border border-purple-400/45 bg-purple-500/10 px-3 py-2 rounded-none">
                <div className="flex items-center justify-between text-[11px] font-sans font-bold uppercase tracking-wider text-purple-200">
                  <span>
                    {activePick.picked_cards.length > 1 ? 'Your Picks (Pick Two)' : 'Your Pick'}
                  </span>
                  {activePick.picked_gih_wr !== null && (
                    <span
                      className={`font-mono tabular-nums ${winRateToneClass(
                        activePick.picked_gih_wr
                      )}`}
                    >
                      {(activePick.picked_gih_wr * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                <div className="text-[14px] font-sans font-semibold text-white truncate mt-0.5">
                  {activePick.picked_cards.length > 0
                    ? activePick.picked_cards.map((c) => c.name).join(' + ')
                    : pickedInPack.map((c) => c.card.name).join(' + ') || '—'}
                </div>
                <div className="text-xs font-mono text-neutral-300 mt-0.5">
                  {activePick.matched_top && activePick.matched_deck
                    ? 'Matched both Best Overall & Best For Your Deck'
                    : activePick.matched_top
                    ? 'Matched 17Lands Best Overall'
                    : activePick.matched_deck
                    ? 'Matched Best For Your Deck'
                    : activePick.wr_delta !== null
                    ? `WR Δ vs Top: ${formatDeltaPct(activePick.wr_delta)}`
                    : 'No 17Lands rating comparison recorded'}
                </div>
              </div>

              {/* 17Lands Best Overall */}
              <div className="border border-teal-500/40 bg-teal-500/[0.08] px-3 py-2 rounded-none">
                <div className="flex items-center justify-between text-[11px] font-sans font-bold uppercase tracking-wider text-teal-300">
                  <span>17Lands Best Overall</span>
                  {activePick.top_gih_wr !== null && (
                    <span className="font-mono tabular-nums text-teal-200">
                      {topCardInPack?.letter_grade ? `${topCardInPack.letter_grade} · ` : ''}
                      {(activePick.top_gih_wr * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                <div className="text-[14px] font-sans font-semibold text-white truncate mt-0.5">
                  {topCardInPack ? topCardInPack.card.name : '—'}
                </div>
                <div className="text-xs font-mono mt-0.5">
                  {activePick.wr_delta !== null ? (
                    <span className={deltaToneClass(activePick.wr_delta)}>
                      Value Delta: {formatDeltaPct(activePick.wr_delta)}
                    </span>
                  ) : (
                    <span className="text-neutral-500">Unrated / pack unavailable</span>
                  )}
                </div>
              </div>

              {/* Best For Your Deck */}
              <div className="border border-sky-500/40 bg-sky-500/[0.08] px-3 py-2 rounded-none">
                <div className="flex items-center justify-between text-[11px] font-sans font-bold uppercase tracking-wider text-sky-300">
                  <span>Best For Your Deck</span>
                  {deckCardInPack?.gih_wr !== null && deckCardInPack?.gih_wr !== undefined && (
                    <span className="font-mono tabular-nums text-sky-200">
                      {deckCardInPack.letter_grade ? `${deckCardInPack.letter_grade} · ` : ''}
                      {(deckCardInPack.gih_wr * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                <div className="text-[14px] font-sans font-semibold text-white truncate mt-0.5">
                  {deckCardInPack ? deckCardInPack.card.name : '—'}
                </div>
                <div className="text-xs font-mono text-neutral-300 mt-0.5">
                  Filter at pick time: {activePick.active_color_filter}
                </div>
              </div>
            </div>

            {/* Two-column Replay Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 grid grid-cols-1 lg:grid-cols-[minmax(0,620px)_minmax(0,1fr)] gap-5">
              {/* Left: Offered Pack */}
              <div className="min-w-0 flex flex-col">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                  <span className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-200">
                    Offered Pack · P{activePick.pack_number}P{activePick.pick_number}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-neutral-400">
                    {sortedPackCards.length}{' '}
                    {sortedPackCards.length === 1 ? 'card' : 'cards'}
                  </span>
                </div>

                {sortedPackCards.length === 0 ? (
                  <div className="py-5 px-3 space-y-2 border border-amber-400/25 bg-amber-500/[0.06] mt-2">
                    <p className="text-xs font-sans text-amber-200">
                      Arena&apos;s Player.log did not include the offered pack contents for this pick
                      (common on Premier Draft P1P1 when memory reading is off).
                    </p>
                    {activePick.picked_cards.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                          Recorded Pick(s)
                        </div>
                        {activePick.picked_cards.map((c) => (
                          <div
                            key={c.grp_id}
                            onClick={() => inspectCard(c)}
                            onMouseEnter={(e) => showPreview(c, e)}
                            onMouseMove={(e) => showPreview(c, e)}
                            onMouseLeave={() => setHoveredCard(null)}
                            className="flex items-center justify-between gap-2 px-2 py-1 border border-purple-400/60 bg-purple-500/15 cursor-pointer hover:bg-purple-500/25"
                          >
                            <span className="text-xs font-sans text-white font-medium">
                              {c.name}
                            </span>
                            {c.mana_cost && <RenderManaCost costStr={c.mana_cost} size={12} />}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 px-1.5 py-2 border-b border-white/10 text-xs font-sans font-bold text-neutral-200">
                      <div className="w-[18px] shrink-0" />
                      <div className="w-[22px] shrink-0 text-center">Rar</div>
                      <div className="flex-1 min-w-0">Card</div>
                      <div className="w-[78px] shrink-0 text-right">Cost</div>
                      <div className="w-[46px] shrink-0 text-center">Grade</div>
                      <div className="w-[54px] shrink-0 text-center">WR</div>
                      <div className="w-[44px] shrink-0 text-center hidden sm:block">ALSA</div>
                      <div className="w-[48px] shrink-0 text-center hidden sm:block">IWD</div>
                    </div>

                    <div className="divide-y divide-white/5">
                      {sortedPackCards.map((entry) => {
                        const { card } = entry;
                        const isDualRec = entry.is_top_rated && entry.is_best_deck;
                        const matchedRec =
                          entry.is_picked && (entry.is_top_rated || entry.is_best_deck);

                        const rowClass = entry.is_picked
                          ? matchedRec
                            ? 'bg-emerald-500/12 border-2 border-emerald-400/80'
                            : 'bg-purple-500/12 border-2 border-purple-400/80'
                          : isDualRec
                          ? 'hover:bg-teal-500/15'
                          : entry.is_top_rated
                          ? 'bg-teal-500/[0.08] border border-teal-400/75 hover:bg-teal-500/15'
                          : entry.is_best_deck
                          ? 'bg-sky-500/[0.08] border border-sky-400/75 hover:bg-sky-500/15'
                          : 'border border-transparent hover:bg-white/[0.04]';

                        const dualRecStyle: React.CSSProperties | undefined =
                          !entry.is_picked && isDualRec
                            ? {
                                backgroundImage:
                                  'repeating-linear-gradient(-45deg, rgba(45,212,191,0.16) 0px, rgba(45,212,191,0.16) 10px, rgba(56,189,248,0.16) 10px, rgba(56,189,248,0.16) 20px)',
                                borderWidth: '2px',
                                borderStyle: 'solid',
                                borderImage:
                                  'repeating-linear-gradient(90deg, #2dd4bf 0px, #2dd4bf 10px, #38bdf8 10px, #38bdf8 20px) 1',
                              }
                            : undefined;

                        return (
                          <div
                            key={`${card.grp_id}-${card.name}`}
                            style={dualRecStyle}
                            onClick={() => inspectCard(card)}
                            onMouseEnter={(e) => showPreview(card, e)}
                            onMouseMove={(e) => showPreview(card, e)}
                            onMouseLeave={() => setHoveredCard(null)}
                            className={`flex items-center gap-2 px-1.5 py-1.5 text-[13px] transition-colors cursor-pointer ${rowClass}`}
                          >
                            <div className="w-[18px] shrink-0 flex items-center justify-center">
                              {card.known ? (
                                <span
                                  className={`ms ${cardTypeIconClass(card.card_type)} text-[14px]`}
                                  style={{ color: rarityColor(card.rarity) }}
                                  title={shortCardType(card.card_type)}
                                />
                              ) : (
                                <span className="font-mono text-xs text-rose-400">?</span>
                              )}
                            </div>

                            <div className="w-[22px] shrink-0 flex items-center justify-center">
                              <span
                                className="inline-block w-[18px] text-center py-0 font-mono text-[10px] font-bold border"
                                style={{
                                  color: rarityColor(card.rarity),
                                  borderColor: `${rarityColor(card.rarity)}55`,
                                  backgroundColor: `${rarityColor(card.rarity)}14`,
                                }}
                              >
                                {rarityShort(card.rarity)}
                              </span>
                            </div>

                            <div className="flex-1 min-w-0 flex items-center gap-1.5">
                              <span
                                className={`truncate font-semibold ${
                                  card.known
                                    ? 'text-neutral-100 font-sans'
                                    : 'text-rose-300 font-mono'
                                }`}
                                title={card.name}
                              >
                                {card.name}
                              </span>
                              {entry.is_picked && (
                                <span
                                  className={`shrink-0 px-1 py-0 text-[10px] font-mono uppercase border ${
                                    matchedRec
                                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                                      : 'border-purple-400/70 bg-purple-500/20 text-purple-200'
                                  }`}
                                >
                                  Picked
                                </span>
                              )}
                              {entry.is_top_rated && (
                                <span className="shrink-0 px-1 py-0 text-[10px] font-mono uppercase border border-teal-400/60 bg-teal-500/15 text-teal-200">
                                  Top
                                </span>
                              )}
                              {entry.is_best_deck && (
                                <span className="shrink-0 px-1 py-0 text-[10px] font-mono uppercase border border-sky-400/60 bg-sky-500/15 text-sky-200">
                                  Deck
                                </span>
                              )}
                            </div>

                            <div className="w-[78px] shrink-0 flex items-center justify-end">
                              {card.known && card.mana_cost ? (
                                <RenderManaCost costStr={card.mana_cost} size={14} />
                              ) : (
                                <span className="font-mono text-xs text-neutral-600">—</span>
                              )}
                            </div>

                            <div className="w-[46px] shrink-0 text-center font-mono text-xs font-bold tabular-nums">
                              {entry.letter_grade ? (
                                <span className={gradeToneClass(entry.letter_grade)}>
                                  {entry.letter_grade}
                                </span>
                              ) : entry.gih_games > 0 ? (
                                <span className="text-amber-300 text-[11px]">Low</span>
                              ) : (
                                <span className="text-neutral-600">—</span>
                              )}
                            </div>

                            <div className="w-[54px] shrink-0 text-center font-mono text-xs tabular-nums">
                              {entry.gih_wr !== null ? (
                                <span className={winRateToneClass(entry.gih_wr)}>
                                  {(entry.gih_wr * 100).toFixed(1)}%
                                </span>
                              ) : entry.gih_games > 0 ? (
                                <span className="text-amber-300/80 text-[11px]">
                                  {entry.gih_games}g
                                </span>
                              ) : (
                                <span className="text-neutral-600">—</span>
                              )}
                            </div>

                            <div className="w-[44px] shrink-0 text-center font-mono text-xs tabular-nums hidden sm:block">
                              {entry.alsa !== null ? (
                                <span
                                  className={
                                    entry.alsa >= 6.5 ? 'text-amber-300' : 'text-neutral-300'
                                  }
                                >
                                  {entry.alsa.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-neutral-600">—</span>
                              )}
                            </div>

                            <div className="w-[48px] shrink-0 text-center font-mono text-xs tabular-nums hidden sm:block">
                              {entry.iwd !== null ? (
                                <span
                                  className={
                                    entry.iwd >= 0.02
                                      ? 'text-emerald-400'
                                      : entry.iwd <= -0.02
                                      ? 'text-rose-400'
                                      : 'text-neutral-300'
                                  }
                                >
                                  {entry.iwd >= 0 ? '+' : ''}
                                  {(entry.iwd * 100).toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-neutral-600">—</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Pool Up To This Pick / Final Pool */}
              <div className="min-w-0 flex flex-col border-t lg:border-t-0 lg:border-l border-white/10 pt-3 lg:pt-0 lg:pl-5">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPoolView('before')}
                      className={`px-2.5 py-0.5 rounded-none border text-[11px] font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                        poolView === 'before'
                          ? 'border-teal-400/60 bg-teal-500/15 text-white'
                          : 'border-white/15 bg-white/[0.03] text-neutral-400 hover:text-white'
                      }`}
                    >
                      Pool Before Pick
                    </button>
                    <button
                      type="button"
                      onClick={() => setPoolView('final')}
                      className={`px-2.5 py-0.5 rounded-none border text-[11px] font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                        poolView === 'final'
                          ? 'border-teal-400/60 bg-teal-500/15 text-white'
                          : 'border-white/15 bg-white/[0.03] text-neutral-400 hover:text-white'
                      }`}
                    >
                      Final Pool
                    </button>
                    <button
                      type="button"
                      onClick={() => setPoolView('builder')}
                      className={`px-2.5 py-0.5 rounded-none border text-[11px] font-sans font-semibold uppercase tracking-wider cursor-pointer ${
                        poolView === 'builder'
                          ? 'border-teal-400/60 bg-teal-500/15 text-white'
                          : 'border-white/15 bg-white/[0.03] text-neutral-400 hover:text-white'
                      }`}
                    >
                      40-Card Build
                    </button>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-neutral-400">
                    {poolView === 'builder'
                      ? `${detail.final_pool.length} drafted`
                      : `${displayPool.length} ${displayPool.length === 1 ? 'card' : 'cards'}`}
                  </span>
                </div>

                {poolView === 'builder' ? (
                  <div className="pt-2.5">
                    <DraftDeckBuilder
                      draftId={detail.session.draft_id}
                      onShowCard={onShowCard}
                      compact
                    />
                  </div>
                ) : (
                  <>

                {/* Compact Mana Curve + Counts */}
                <div className="py-2.5 border-b border-white/10 space-y-2">
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-neutral-200">
                    <span className="flex items-center gap-1">
                      <span className="ms ms-creature text-sm text-neutral-300" />
                      {creatureCount} Creatures
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="ms ms-instant text-sm text-neutral-300" />
                      {spellCount} Spells
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="ms ms-land text-sm text-neutral-300" />
                      {landCount} Lands
                    </span>
                  </div>

                  <DraftManaCurve curve={poolCurve} size="medium" />

                  {poolView === 'final' && detail.final_deck_style && (
                    <div className="px-2.5 py-1.5 border border-white/15 bg-white/[0.03] rounded-none space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-sans font-bold uppercase tracking-wider text-teal-300">
                            {detail.final_deck_style.style}
                          </span>
                          {(detail.final_deck_style.themes || []).map((t) => (
                            <span
                              key={t.name}
                              className="px-1.5 py-0 font-mono text-[10px] uppercase border border-white/20 bg-white/[0.05] text-neutral-200"
                            >
                              {t.name}
                            </span>
                          ))}
                          <span className="font-mono text-[10px] text-neutral-400">
                            ({detail.final_deck_style.confidence})
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-neutral-300">
                          MV {detail.final_deck_style.avg_mana_value.toFixed(2)} · ~{detail.final_deck_style.suggested_lands}L
                        </span>
                      </div>
                      <div className="text-xs font-sans text-neutral-300">
                        {detail.final_deck_style.advice}
                      </div>
                    </div>
                  )}
                </div>

                {/* Grouped Pool Cards */}
                {groupedPool.length === 0 ? (
                  <div className="py-8 text-center text-[13px] font-sans text-neutral-400">
                    {poolView === 'before'
                      ? 'No cards in pool before this pick (opening pick).'
                      : 'No cards recorded in final pool.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-x-4 gap-y-3.5 pt-3 items-start">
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
                              onClick={() => inspectCard(card)}
                              onMouseEnter={(e) => showPreview(card, e)}
                              onMouseMove={(e) => showPreview(card, e)}
                              onMouseLeave={() => setHoveredCard(null)}
                              className="flex items-center justify-between gap-2 py-1.5 px-1 text-[13px] cursor-pointer hover:bg-white/[0.05]"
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
                                <span className="truncate font-medium text-neutral-100 font-sans">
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
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating Card Art Hover Preview */}
      {hoveredCard &&
        createPortal(
          (() => {
            const previewW = 236;
            const previewH = 335;
            const nearRight = hoveredCard.x + 18 + previewW > window.innerWidth - 12;
            const left = nearRight
              ? Math.max(12, hoveredCard.x - previewW - 18)
              : hoveredCard.x + 18;
            const top = Math.min(
              Math.max(12, hoveredCard.y - 36),
              Math.max(12, window.innerHeight - previewH - 12)
            );
            return (
              <div
                style={{ left: `${left}px`, top: `${top}px`, width: `${previewW}px` }}
                className="fixed z-[9999] pointer-events-none bg-neutral-950 border border-white/25 p-1.5 rounded-none"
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
    </div>,
    document.body
  );
};
