import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { Copy, Check, RotateCcw, Info } from 'lucide-react';
import { ManaPip } from '../ManaPip';
import { CardImage } from '../CardImage';
import { RenderManaCost } from '../../utils/manaUtils';
import { DraftManaCurve } from './DraftManaCurve';
import { DraftGradeBadge, mtgRarityColor } from './DraftGradeBadge';

interface BuilderCardInfo {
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

interface BasicLandRec {
  name: string;
  color: string;
  count: number;
  pip_count: number;
}

interface BuiltDeckCard {
  instance_id: number;
  card: BuilderCardInfo;
  letter_grade: string | null;
  gih_wr: number | null;
  deck_score: number;
  in_maindeck: boolean;
  role_note: string;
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
  is_recommended: boolean;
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

interface DeckTarget {
  color_filter: string;
  target_creatures_min: number;
  target_creatures_max: number;
  target_spells_min: number;
  target_spells_max: number;
  target_lands: number;
  curve: number[];
}

interface DraftDeckBuildView {
  set_code: string;
  format: string;
  color_pair: string;
  candidate_pairs: string[];
  allow_splash: boolean;
  total_pool_cards: number;
  maindeck_nonlands: number;
  maindeck_nonbasic_lands: number;
  total_lands: number;
  total_deck_size: number;
  estimated_win_rate: number;
  suggested_builds: SuggestedDeckOption[];
  basic_lands: BasicLandRec[];
  cards: BuiltDeckCard[];
  deck_style: DeckStyleEstimate | null;
  deck_target: DeckTarget | null;
  mtga_export: string;
}

interface DraftDeckBuilderProps {
  /** Optional saved draft_id (for Replay); omit to build from the active/completed live draft. */
  draftId?: string | null;
  onShowCard?: (card: any) => void;
  compact?: boolean;
}

type MaindeckGroupMode = 'mv' | 'type' | 'color' | 'rating';

const ALL_GUILD_PAIRS = ['WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU'] as const;

const GROUP_MODES: { id: MaindeckGroupMode; label: string }[] = [
  { id: 'mv', label: 'Mana Value' },
  { id: 'type', label: 'Card Type' },
  { id: 'color', label: 'Colour' },
  { id: 'rating', label: 'Rating' },
];

const BASIC_LAND_NAMES: Record<string, string> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

function primaryCardTypeBucket(cardType: string | null): string {
  const t = (cardType || '').toLowerCase();
  if (t.includes('creature')) return 'Creatures';
  if (t.includes('planeswalker')) return 'Planeswalkers';
  if (t.includes('instant')) return 'Instants';
  if (t.includes('sorcery')) return 'Sorceries';
  if (t.includes('enchantment')) return 'Enchantments';
  if (t.includes('artifact')) return 'Artifacts';
  if (t.includes('battle')) return 'Battles';
  return 'Other Spells';
}

function cardColorBucket(card: BuilderCardInfo): string {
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
    for (const m of card.mana_cost.toUpperCase().matchAll(/(?:O|\{|\(|\/)([WUBRG])/g)) {
      found.add(m[1]);
    }
  }
  if (found.size === 0) return 'Colorless';
  if (found.size > 1) return 'Multicolor';
  const c = Array.from(found)[0];
  switch (c) {
    case 'W': return 'White';
    case 'U': return 'Blue';
    case 'B': return 'Black';
    case 'R': return 'Red';
    case 'G': return 'Green';
    default: return 'Colorless';
  }
}

function ratingTierBucket(grade: string | null): string {
  if (!grade) return 'Low Sample / Unrated';
  if (grade.startsWith('A')) return 'Bombs (A)';
  if (grade.startsWith('B')) return 'Strong (B)';
  if (grade.startsWith('C')) return 'Playables (C)';
  return 'Filler (D–F)';
}

interface StackedCardRow {
  representative: BuiltDeckCard;
  instanceIds: number[];
  qty: number;
}

function stackCards(items: BuiltDeckCard[]): StackedCardRow[] {
  const map = new Map<number, StackedCardRow>();
  for (const item of items) {
    const existing = map.get(item.card.grp_id);
    if (existing) {
      existing.instanceIds.push(item.instance_id);
      existing.qty += 1;
    } else {
      map.set(item.card.grp_id, {
        representative: item,
        instanceIds: [item.instance_id],
        qty: 1,
      });
    }
  }
  return Array.from(map.values());
}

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

/**
 * Live client-side pip-weighted basic land calculator.
 * Resolves hybrid mana symbols (e.g. `{B/R}{B/R}`) cleanly into the deck's
 * required colours so pure hybrid cards never inject unneeded basic types.
 */
function recalcBasicLands(
  mainNonlands: BuiltDeckCard[],
  colorPair: string,
  basicSlots: number
): BasicLandRec[] {
  if (basicSlots <= 0) return [];
  const weights: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const rawPips: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const numMap: Record<string, string> = { '1': 'W', '2': 'U', '3': 'B', '4': 'R', '5': 'G' };

  // Pass 1: Identify required colours (core pair + any non-hybrid pips in maindeck).
  const required = new Set<string>();
  for (const ch of colorPair.toUpperCase()) {
    if (weights[ch] !== undefined) required.add(ch);
  }
  for (const entry of mainNonlands) {
    const c = entry.card;
    const mc = (c.mana_cost || '').toUpperCase();
    const stripped = mc.replace(/[({][WUBRG]\/[WUBRG][)}]/g, '');
    let sawSymbol = /[({][WUBRG]\/[WUBRG][)}]/.test(mc);
    for (const m of stripped.matchAll(/(?:O|\{)([WUBRG])/g)) {
      required.add(m[1]);
      sawSymbol = true;
    }
    if (!sawSymbol && c.colors) {
      for (const tok of c.colors.split(/[\s,]+/)) {
        const up = tok.trim().toUpperCase();
        const col = numMap[up] || (['W', 'U', 'B', 'R', 'G'].includes(up) ? up : '');
        if (col) required.add(col);
      }
    }
  }

  // Pass 2: Sum pips, resolving hybrid groups to required deck colours.
  for (const entry of mainNonlands) {
    const c = entry.card;
    const earlyMult = (c.cmc || 0) <= 2 ? 1.25 : 1.0;
    const mc = (c.mana_cost || '').toUpperCase();
    let foundAny = false;

    for (const m of mc.matchAll(/[({]([WUBRG])\/([WUBRG])[)}]/g)) {
      const c1 = m[1];
      const c2 = m[2];
      const has1 = required.has(c1);
      const has2 = required.has(c2);
      if (has1 && !has2) {
        weights[c1] += earlyMult;
        rawPips[c1] += 1;
      } else if (has2 && !has1) {
        weights[c2] += earlyMult;
        rawPips[c2] += 1;
      } else {
        weights[c1] += 0.5 * earlyMult;
        weights[c2] += 0.5 * earlyMult;
        rawPips[c1] += 1;
        rawPips[c2] += 1;
      }
      foundAny = true;
    }

    const stripped = mc.replace(/[({][WUBRG]\/[WUBRG][)}]/g, '');
    for (const m of stripped.matchAll(/(?:O|\{)([WUBRG])/g)) {
      weights[m[1]] += earlyMult;
      rawPips[m[1]] += 1;
      foundAny = true;
    }

    if (!foundAny && c.colors) {
      for (const tok of c.colors.split(/[\s,]+/)) {
        const up = tok.trim().toUpperCase();
        const col = numMap[up] || (['W', 'U', 'B', 'R', 'G'].includes(up) ? up : '');
        if (col && (required.size === 0 || required.has(col))) {
          weights[col] += earlyMult;
          rawPips[col] += 1;
        }
      }
    }
  }

  for (const ch of colorPair) {
    if (weights[ch] !== undefined && weights[ch] === 0) {
      weights[ch] = 1.0;
    }
  }

  const active = ['W', 'U', 'B', 'R', 'G'].filter((c) => weights[c] > 0);
  if (active.length === 0) return [];
  const totalW = active.reduce((s, c) => s + weights[c], 0) || 1;

  const counts: Record<string, number> = {};
  const rems: { c: string; rem: number }[] = [];
  let allocated = 0;
  for (const c of active) {
    const exact = (weights[c] / totalW) * basicSlots;
    const fl = Math.max(1, Math.floor(exact));
    counts[c] = fl;
    allocated += fl;
    rems.push({ c, rem: exact - Math.floor(exact) });
  }
  while (allocated > basicSlots) {
    const trim = active
      .filter((c) => counts[c] > 1)
      .sort((a, b) => weights[a] - weights[b])[0];
    if (!trim) break;
    counts[trim] -= 1;
    allocated -= 1;
  }
  rems.sort((a, b) => b.rem - a.rem);
  let i = 0;
  while (allocated < basicSlots && rems.length > 0) {
    counts[rems[i % rems.length].c] += 1;
    allocated += 1;
    i += 1;
  }
  return active
    .filter((c) => counts[c] > 0)
    .map((c) => ({
      name: BASIC_LAND_NAMES[c] || 'Wastes',
      color: c,
      count: counts[c],
      pip_count: rawPips[c] || 0,
    }));
}

function buildMtgaExportText(cards: BuiltDeckCard[], basicLands: BasicLandRec[]): string {
  const main = new Map<string, number>();
  const side = new Map<string, number>();
  for (const e of cards) {
    if (!e.card.known) continue;
    const bucket = e.in_maindeck ? main : side;
    bucket.set(e.card.name, (bucket.get(e.card.name) || 0) + 1);
  }
  const mainLines = Array.from(main.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, qty]) => `${qty} ${name}`);
  for (const bl of basicLands) {
    if (bl.count > 0) mainLines.push(`${bl.count} ${bl.name}`);
  }
  const sideLines = Array.from(side.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, qty]) => `${qty} ${name}`);

  let out = `Deck\n${mainLines.join('\n')}\n`;
  if (sideLines.length > 0) {
    out += `\nSideboard\n${sideLines.join('\n')}\n`;
  }
  return out;
}

export const DraftDeckBuilder: React.FC<DraftDeckBuilderProps> = ({
  draftId = null,
  onShowCard,
  compact = false,
}) => {
  const [build, setBuild] = useState<DraftDeckBuildView | null>(null);
  const [cards, setCards] = useState<BuiltDeckCard[]>([]);
  const [selectedPair, setSelectedPair] = useState<string | null>(null);
  const [allowSplash, setAllowSplash] = useState<boolean>(false);
  const [targetLands, setTargetLands] = useState<number>(17);
  const [groupMode, setGroupMode] = useState<MaindeckGroupMode>('mv');
  const [showOtherPairs, setShowOtherPairs] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredCard, setHoveredCard] = useState<{
    card: BuilderCardInfo;
    x: number;
    y: number;
  } | null>(null);

  const runAutoBuild = useCallback(
    async (pair: string | null, splash: boolean, lands: number | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await invoke<DraftDeckBuildView>('build_draft_deck', {
          draftId: draftId || null,
          colorPair: pair,
          allowSplash: splash,
          totalLands: lands,
        });
        setBuild(res);
        setCards(res.cards);
        setSelectedPair(res.color_pair);
        setAllowSplash(res.allow_splash);
        setTargetLands(res.total_lands);
      } catch (err) {
        setError(String(err));
      } finally {
        setLoading(false);
      }
    },
    [draftId]
  );

  useEffect(() => {
    runAutoBuild(null, false, null);
  }, [runAutoBuild]);

  const toggleCardZone = (instanceId: number) => {
    setCards((prev) =>
      prev.map((c) =>
        c.instance_id === instanceId
          ? {
              ...c,
              in_maindeck: !c.in_maindeck,
              role_note: !c.in_maindeck ? 'Manual add' : 'Manual cut',
            }
          : c
      )
    );
  };

  const maindeckCards = useMemo(() => cards.filter((c) => c.in_maindeck), [cards]);
  const sideboardCards = useMemo(
    () =>
      cards
        .filter((c) => !c.in_maindeck)
        .sort((a, b) => b.deck_score - a.deck_score || a.card.name.localeCompare(b.card.name)),
    [cards]
  );

  const mainNonlands = useMemo(
    () =>
      maindeckCards.filter(
        (c) => !(c.card.card_type || '').toLowerCase().includes('land')
      ),
    [maindeckCards]
  );
  const mainNonbasicLands = useMemo(
    () =>
      maindeckCards.filter((c) =>
        (c.card.card_type || '').toLowerCase().includes('land')
      ),
    [maindeckCards]
  );

  const basicSlots = Math.max(0, targetLands - mainNonbasicLands.length);
  const liveBasicLands = useMemo(
    () => recalcBasicLands(mainNonlands, selectedPair || build?.color_pair || 'WU', basicSlots),
    [mainNonlands, selectedPair, build?.color_pair, basicSlots]
  );

  const totalBasicCount = liveBasicLands.reduce((s, b) => s + b.count, 0);
  const totalLandsLive = mainNonbasicLands.length + totalBasicCount;
  const totalDeckSize = mainNonlands.length + totalLandsLive;

  const mainCreatures = mainNonlands.filter((c) =>
    (c.card.card_type || '').toLowerCase().includes('creature')
  ).length;
  const mainSpells = Math.max(0, mainNonlands.length - mainCreatures);

  const mainCurve = useMemo(() => {
    const b = [0, 0, 0, 0, 0, 0];
    for (const entry of mainNonlands) {
      const mv = entry.card.cmc || 0;
      const idx = mv <= 1 ? 0 : mv >= 6 ? 5 : mv - 1;
      b[idx] += 1;
    }
    return b;
  }, [mainNonlands]);

  const groupedMain = useMemo(() => {
    const map = new Map<string, BuiltDeckCard[]>();
    let order: string[] = [];

    if (groupMode === 'mv') {
      order = ['1 MV', '2 MV', '3 MV', '4 MV', '5 MV', '6+ MV'];
      for (const entry of mainNonlands) {
        const mv = entry.card.cmc || 0;
        const lbl = mv <= 1 ? '1 MV' : mv >= 6 ? '6+ MV' : `${mv} MV`;
        const arr = map.get(lbl) || [];
        arr.push(entry);
        map.set(lbl, arr);
      }
    } else if (groupMode === 'type') {
      order = ['Creatures', 'Instants', 'Sorceries', 'Artifacts', 'Enchantments', 'Planeswalkers', 'Battles', 'Other Spells'];
      for (const entry of mainNonlands) {
        const lbl = primaryCardTypeBucket(entry.card.card_type);
        const arr = map.get(lbl) || [];
        arr.push(entry);
        map.set(lbl, arr);
      }
    } else if (groupMode === 'color') {
      order = ['White', 'Blue', 'Black', 'Red', 'Green', 'Multicolor', 'Colorless'];
      for (const entry of mainNonlands) {
        const lbl = cardColorBucket(entry.card);
        const arr = map.get(lbl) || [];
        arr.push(entry);
        map.set(lbl, arr);
      }
    } else {
      order = ['Bombs (A)', 'Strong (B)', 'Playables (C)', 'Filler (D–F)', 'Low Sample / Unrated'];
      for (const entry of mainNonlands) {
        const lbl = ratingTierBucket(entry.letter_grade);
        const arr = map.get(lbl) || [];
        arr.push(entry);
        map.set(lbl, arr);
      }
    }

    return order
      .filter((lbl) => (map.get(lbl)?.length || 0) > 0)
      .map((label) => {
        const raw = map.get(label)!;
        raw.sort((a, b) =>
          groupMode === 'mv' || groupMode === 'rating'
            ? b.deck_score - a.deck_score || a.card.name.localeCompare(b.card.name)
            : a.card.cmc - b.card.cmc || b.deck_score - a.deck_score || a.card.name.localeCompare(b.card.name)
        );
        return { label, total: raw.length, rows: stackCards(raw) };
      });
  }, [mainNonlands, groupMode]);

  const stackedSideboard = useMemo(() => stackCards(sideboardCards), [sideboardCards]);

  const liveMtgaExport = useMemo(
    () => buildMtgaExportText(cards, liveBasicLands),
    [cards, liveBasicLands]
  );

  const handleCopyMtga = async () => {
    try {
      await navigator.clipboard.writeText(liveMtgaExport);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      if (draftId) {
        invoke('save_built_draft_deck', {
          draftId,
          builtDeckJson: JSON.stringify({
            color_pair: selectedPair,
            total_lands: totalLandsLive,
            basic_lands: liveBasicLands,
            mtga_export: liveMtgaExport,
          }),
        }).catch(() => {});
      }
    } catch (err) {
      setError(`Copy failed: ${String(err)}`);
    }
  };

  const inspectCard = (card: BuilderCardInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    if (card.known && onShowCard) {
      onShowCard({
        name: card.name,
        grp_id: card.grp_id,
        set_code: card.set_code,
        owned_count: card.owned_count,
      });
    }
  };

  if (loading && !build) {
    return (
      <div className="py-8 text-center text-xs font-mono text-neutral-400">
        Auto-building optimal 40-card draft deck…
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-4 px-3 text-xs font-mono text-rose-400 border border-rose-400/30 bg-rose-500/10">
        {error}
      </div>
    );
  }

  if (!build || cards.length === 0) {
    return (
      <div className="py-8 text-center text-xs font-sans text-neutral-400">
        No drafted cards available to build a 40-card deck yet.
      </div>
    );
  }

  const suggestedBuilds = build.suggested_builds || [];
  const visibleThemes = (build.deck_style?.themes || []).slice(0, 2);
  const extraThemes = (build.deck_style?.themes || []).slice(2);
  const activeMatchesSuggestion = suggestedBuilds.some(
    (opt) => opt.color_pair === selectedPair && opt.allow_splash === allowSplash
  );

  return (
    <div className="space-y-3 min-w-0">
      {/* Zone 1: Up to 3 Suggested Deck Cards + Compact Action Utilities */}
      <div className="flex flex-col xl:flex-row xl:items-stretch justify-between gap-2.5 pb-2.5 border-b border-white/10">
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 min-w-0">
          {suggestedBuilds.map((opt) => {
            const active = selectedPair === opt.color_pair && allowSplash === opt.allow_splash;
            const wrPct = (opt.estimated_win_rate * 100).toFixed(1);
            const deltaPct = opt.wr_delta_vs_best * 100;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setShowOtherPairs(false);
                  runAutoBuild(opt.color_pair, opt.allow_splash, null);
                }}
                title={`Estimated deck strength from 17Lands card GIH WR, archetype baseline, and mana consistency (${opt.maindeck_nonlands} spells + ${opt.total_lands} lands). Click to load this build.`}
                className={`text-left px-3 py-2 rounded-none border transition-colors cursor-pointer min-w-0 ${
                  active
                    ? 'border-teal-400/75 bg-teal-500/[0.12]'
                    : 'border-white/15 bg-white/[0.02] hover:bg-white/[0.06]'
                }`}
              >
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
                    <span className="font-sans text-[13px] font-semibold text-white truncate">
                      {opt.name}
                    </span>
                  </div>
                  {opt.is_recommended ? (
                    <span className="shrink-0 px-1.5 py-0 border border-teal-400/60 bg-teal-500/20 font-mono text-[10px] font-bold uppercase text-teal-200">
                      #1 Best
                    </span>
                  ) : (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
                      {deltaPct.toFixed(1)}%
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="text-[11px] font-sans text-neutral-400 truncate">
                    {opt.summary}
                  </span>
                  <span
                    className={`shrink-0 font-mono text-xs font-bold tabular-nums ${winRateToneClass(
                      opt.estimated_win_rate
                    )}`}
                  >
                    ~{wrPct}%{' '}
                    <span className="font-normal text-[10px] text-neutral-400 uppercase">Est</span>
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap xl:flex-nowrap xl:self-center">
          <button
            type="button"
            onClick={() => setShowOtherPairs((v) => !v)}
            title="Manually try any of the 10 colour pairs or toggle bomb splashing"
            className={`px-2.5 py-1.5 rounded-none border text-xs font-mono cursor-pointer ${
              showOtherPairs || !activeMatchesSuggestion
                ? 'border-amber-400/55 bg-amber-500/15 text-amber-200'
                : 'border-white/15 bg-white/[0.02] hover:bg-white/[0.07] text-neutral-300'
            }`}
          >
            {showOtherPairs ? 'Close Pairs' : 'Other Pair ▾'}
          </button>

          <button
            type="button"
            onClick={() => runAutoBuild(selectedPair, allowSplash, targetLands)}
            title="Reset manual cuts back to the 17Lands auto-build"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-none border border-white/20 bg-white/[0.03] hover:bg-white/[0.08] text-neutral-200 text-xs font-mono cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleCopyMtga}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-none border border-teal-500/55 bg-teal-500/15 hover:bg-teal-500/25 text-teal-100 text-xs font-sans font-semibold uppercase tracking-wider cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied!' : 'Copy for MTGA'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Manual Pair & Splash Drawer */}
      {showOtherPairs && (
        <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-white/10">
          <div className="flex items-center gap-1.5 flex-wrap">
            {ALL_GUILD_PAIRS.map((pair) => (
              <button
                key={pair}
                type="button"
                onClick={() => {
                  setShowOtherPairs(false);
                  runAutoBuild(pair, allowSplash, null);
                }}
                className={`px-2 py-0.5 rounded-none border text-xs font-mono inline-flex items-center gap-1 cursor-pointer ${
                  selectedPair === pair
                    ? 'border-teal-400/70 bg-teal-500/15 text-teal-200'
                    : 'border-white/15 bg-white/[0.02] text-neutral-300 hover:bg-white/[0.06]'
                }`}
              >
                <ManaPip symbol={pair[0]} size={12} />
                <ManaPip symbol={pair[1]} size={12} />
                <span>{pair}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !allowSplash;
              setAllowSplash(next);
              runAutoBuild(selectedPair, next, targetLands);
            }}
            title="Allow splashing a single-pip A-tier off-colour bomb"
            className={`px-2.5 py-0.5 rounded-none border text-xs font-mono cursor-pointer ${
              allowSplash
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-200 font-semibold'
                : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:text-neutral-200'
            }`}
          >
            Splash Bombs: {allowSplash ? 'On' : 'Off'}
          </button>
        </div>
      )}

      {/* Zone 2: Compact Deck Vitals + Embossed Mana Curve */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(360px,46%)] gap-4 items-center pb-2.5 border-b border-white/10">
        <div className="space-y-2 min-w-0">
          {/* Vitals row: 40/40 + Creatures/Spells + Inline Lands stepper + Style */}
          <div className="flex items-center gap-2.5 flex-wrap font-mono text-xs tabular-nums">
            <span
              className={`px-2 py-0.5 border font-bold ${
                totalDeckSize === 40
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
              }`}
            >
              {totalDeckSize} / 40
            </span>
            <span className="flex items-center gap-1 text-neutral-200" title="Creatures vs winning-deck target">
              <span className="ms ms-creature text-sm text-neutral-300" />
              {mainCreatures}
              {build.deck_target
                ? `/${build.deck_target.target_creatures_min}–${build.deck_target.target_creatures_max}`
                : ''}
            </span>
            <span className="flex items-center gap-1 text-neutral-200" title="Non-creature spells vs winning-deck target">
              <span className="ms ms-instant text-sm text-neutral-300" />
              {mainSpells}
              {build.deck_target
                ? `/${build.deck_target.target_spells_min}–${build.deck_target.target_spells_max}`
                : ''}
            </span>

            {/* Inline Lands stepper */}
            <div
              className="inline-flex items-center border border-white/15 bg-white/[0.03] rounded-none"
              title="Adjust total land count (basic lands rebalance automatically)"
            >
              <span className="px-1.5 text-[11px] font-sans uppercase tracking-wider text-neutral-400">
                Lands
              </span>
              <button
                type="button"
                onClick={() => setTargetLands((l) => Math.max(14, l - 1))}
                className="px-1.5 py-0 border-l border-white/10 text-xs font-mono text-neutral-200 hover:bg-white/[0.08] cursor-pointer"
              >
                −
              </button>
              <span className="px-2 py-0 font-mono text-xs font-bold tabular-nums text-white">
                {totalLandsLive}
              </span>
              <button
                type="button"
                onClick={() => setTargetLands((l) => Math.min(20, l + 1))}
                className="px-1.5 py-0 border-l border-white/10 text-xs font-mono text-neutral-200 hover:bg-white/[0.08] cursor-pointer"
              >
                +
              </button>
            </div>

            {build.deck_style && (
              <div
                className="inline-flex items-center gap-1.5 flex-wrap cursor-help"
                title={`${build.deck_style.style} (${build.deck_style.confidence}) — ${build.deck_style.summary}${
                  extraThemes.length > 0
                    ? ` · Also detected: ${extraThemes.map((t) => t.name).join(', ')}`
                    : ''
                }`}
              >
                <span className="text-white/15">|</span>
                <span className="font-sans font-bold uppercase tracking-wider text-teal-300">
                  {build.deck_style.style}
                </span>
                {visibleThemes.map((t) => (
                  <span
                    key={t.name}
                    className="px-1.5 py-0 font-mono text-[10px] uppercase border border-white/20 bg-white/[0.05] text-neutral-200"
                  >
                    {t.name}
                  </span>
                ))}
                {extraThemes.length > 0 && (
                  <span className="font-mono text-[10px] text-neutral-400">
                    +{extraThemes.length}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Pip-Weighted Basic Lands Strip */}
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="ms ms-land text-sm text-neutral-400"
              title="Auto-calculated basic land split weighted by coloured mana pips (hybrid costs resolved to deck colours)"
            />
            {liveBasicLands.map((bl) => (
              <span
                key={bl.color}
                title={`${bl.count}× ${bl.name} (${bl.pip_count} coloured pips in maindeck)`}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-white/15 bg-white/[0.04] font-mono text-xs tabular-nums text-neutral-100"
              >
                <ManaPip symbol={bl.color} size={13} />
                <strong className="text-white">{bl.count}×</strong>
                <span>{bl.name}</span>
              </span>
            ))}
            {!activeMatchesSuggestion && (
              <span
                className={`ml-auto font-mono text-xs font-bold tabular-nums ${winRateToneClass(
                  build.estimated_win_rate
                )}`}
                title="Estimated deck strength for this custom pair"
              >
                ~{(build.estimated_win_rate * 100).toFixed(1)}% Est. WR
              </span>
            )}
          </div>
        </div>

        {/* Live Maindeck Embossed Mana Curve */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-sans uppercase tracking-wider text-neutral-400">
            <span
              className="cursor-help underline decoration-dotted decoration-white/25"
              title={
                build.deck_target
                  ? `Maindeck spell curve. Dashed line marks winning ${build.deck_target.color_filter} deck target.`
                  : 'Maindeck spell mana curve (hover bars for counts).'
              }
            >
              Mana Curve
            </span>
          </div>
          <DraftManaCurve
            curve={mainCurve}
            targetCurve={build.deck_target?.curve}
            targetLabel={build.deck_target?.color_filter}
            size={compact ? 'medium' : 'normal'}
          />
        </div>
      </div>

      {/* 2-Column Interactive Maindeck <-> Compact Sideboard Rail */}
      <div
        className={`grid grid-cols-1 ${
          compact
            ? 'lg:grid-cols-[minmax(0,1fr)_280px]'
            : 'lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]'
        } gap-5 items-start`}
      >
        {/* Left: Maindeck */}
        <div className="min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10 flex-wrap">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span
                className="text-xs font-sans font-bold uppercase tracking-wider text-teal-300 cursor-help"
                title="Click any card below to cut 1 copy to Sideboard"
              >
                Maindeck
              </span>
              <div className="inline-flex items-center gap-1">
                {GROUP_MODES.map((m) => {
                  const active = groupMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setGroupMode(m.id)}
                      className={`px-2 py-0.5 rounded-none border text-[11px] font-mono cursor-pointer ${
                        active
                          ? 'border-teal-400/70 bg-teal-500/15 text-teal-200 font-semibold'
                          : 'border-white/15 bg-white/[0.02] text-neutral-400 hover:text-neutral-200 hover:bg-white/[0.05]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(235px,1fr))] gap-x-5 gap-y-3.5 items-start">
            {groupedMain.map((group) => {
              const renderGroupHeader = () => {
                if (groupMode === 'mv') {
                  const isSixPlus = group.label.startsWith('6');
                  const sym = isSixPlus ? '6' : group.label.split(' ')[0];
                  return (
                    <span
                      className="inline-flex items-center gap-1"
                      title={`${group.label} (${group.total} ${group.total === 1 ? 'card' : 'cards'})`}
                    >
                      <ManaPip symbol={sym} size={18} />
                      {isSixPlus && (
                        <span className="font-mono text-xs font-bold text-neutral-200">+</span>
                      )}
                      <span className="text-[11px] font-sans font-semibold uppercase tracking-wider text-neutral-400 ml-0.5">
                        Mana
                      </span>
                    </span>
                  );
                }
                if (groupMode === 'type') {
                  return (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`ms ${cardTypeIconClass(group.label)} text-sm text-neutral-300`}
                      />
                      <span>{group.label}</span>
                    </span>
                  );
                }
                if (groupMode === 'color') {
                  const symMap: Record<string, string> = {
                    White: 'W',
                    Blue: 'U',
                    Black: 'B',
                    Red: 'R',
                    Green: 'G',
                    Colorless: 'C',
                  };
                  const sym = symMap[group.label];
                  return (
                    <span className="inline-flex items-center gap-1.5">
                      {sym ? (
                        <ManaPip symbol={sym} size={14} />
                      ) : (
                        <span className="ms ms-multicolor text-sm text-amber-300" />
                      )}
                      <span>{group.label}</span>
                    </span>
                  );
                }
                return <span>{group.label}</span>;
              };

              return (
              <div key={group.label} className="space-y-0.5 min-w-0">
                <div className="flex items-center justify-between pb-1.5 border-b border-white/10 text-xs font-mono font-bold text-neutral-200">
                  {renderGroupHeader()}
                  <span className="text-neutral-400 tabular-nums">{group.total}</span>
                </div>
                <div className="divide-y divide-white/[0.04]">
                  {group.rows.map((row) => {
                    const entry = row.representative;
                    return (
                      <div
                        key={entry.card.grp_id}
                        onClick={() => toggleCardZone(row.instanceIds[row.instanceIds.length - 1])}
                        onMouseEnter={(e) =>
                          entry.card.known &&
                          setHoveredCard({ card: entry.card, x: e.clientX, y: e.clientY })
                        }
                        onMouseMove={(e) =>
                          entry.card.known &&
                          setHoveredCard({ card: entry.card, x: e.clientX, y: e.clientY })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        title={`Click to cut 1 copy to Sideboard · ${entry.role_note}${
                          entry.gih_wr !== null ? ` · ${(entry.gih_wr * 100).toFixed(1)}% WR` : ''
                        }`}
                        className="flex items-center justify-between gap-1.5 py-1.5 px-1.5 text-[13px] cursor-pointer hover:bg-rose-500/10 transition-colors group"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`ms ${cardTypeIconClass(entry.card.card_type)} text-[13px] shrink-0`}
                            style={{ color: rarityColor(entry.card.rarity) }}
                          />
                          {row.qty > 1 && (
                            <span className="font-mono text-xs text-teal-300 shrink-0 tabular-nums">
                              {row.qty}×
                            </span>
                          )}
                          <span className="truncate font-medium text-neutral-100 font-sans">
                            {entry.card.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {entry.letter_grade && (
                            <DraftGradeBadge grade={entry.letter_grade} size="sm" />
                          )}
                          {entry.card.mana_cost && (
                            <RenderManaCost costStr={entry.card.mana_cost} size={13} />
                          )}
                          {onShowCard && (
                            <button
                              type="button"
                              onClick={(e) => inspectCard(entry.card, e)}
                              title="Inspect card & 17Lands stats"
                              className="p-0.5 text-neutral-500 hover:text-white opacity-60 group-hover:opacity-100 cursor-pointer"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}

            {/* Lands bucket */}
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center justify-between pb-1 border-b border-white/10 text-xs font-mono font-bold text-neutral-200">
                <span className="flex items-center gap-1.5">
                  <span className="ms ms-land text-sm text-neutral-300" />
                  <span>Lands</span>
                </span>
                <span className="text-neutral-400 tabular-nums">{totalLandsLive}</span>
              </div>
              <div className="divide-y divide-white/[0.04]">
                {mainNonbasicLands.map((entry) => (
                  <div
                    key={entry.instance_id}
                    onClick={() => toggleCardZone(entry.instance_id)}
                    onMouseEnter={(e) =>
                      entry.card.known &&
                      setHoveredCard({ card: entry.card, x: e.clientX, y: e.clientY })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    title="Click to cut non-basic land to Sideboard"
                    className="flex items-center justify-between gap-2 py-1.5 px-1.5 text-[13px] cursor-pointer hover:bg-rose-500/10"
                  >
                    <span className="truncate font-medium text-neutral-100 font-sans">
                      {entry.card.name}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-teal-300 shrink-0">
                      Drafted
                    </span>
                  </div>
                ))}
                {liveBasicLands.map((bl) => (
                  <div
                    key={bl.color}
                    className="flex items-center justify-between gap-2 py-1.5 px-1.5 text-[13px] text-neutral-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <ManaPip symbol={bl.color} size={14} />
                      <span className="font-mono text-xs text-teal-300 tabular-nums">
                        {bl.count}×
                      </span>
                      <span className="font-sans font-medium">{bl.name}</span>
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                      {bl.pip_count} pips
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Compact Sideboard / Cuts Rail */}
        <div className="min-w-0 border-t lg:border-t-0 lg:border-l border-white/10 pt-3 lg:pt-0 lg:pl-4 space-y-1.5">
          <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
            <span
              className="text-xs font-sans font-bold uppercase tracking-wider text-neutral-300 cursor-help"
              title="Click any sideboard card to add 1 copy into your Maindeck"
            >
              Sideboard ({sideboardCards.length})
            </span>
          </div>

          {stackedSideboard.length === 0 ? (
            <div className="py-6 text-center text-xs font-sans text-neutral-500">
              All drafted cards are currently in your Maindeck.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05] max-h-[460px] overflow-y-auto">
              {stackedSideboard.map((row) => {
                const entry = row.representative;
                return (
                  <div
                    key={entry.card.grp_id}
                    onClick={() => toggleCardZone(row.instanceIds[0])}
                    onMouseEnter={(e) =>
                      entry.card.known &&
                      setHoveredCard({ card: entry.card, x: e.clientX, y: e.clientY })
                    }
                    onMouseMove={(e) =>
                      entry.card.known &&
                      setHoveredCard({ card: entry.card, x: e.clientX, y: e.clientY })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    title={`Click to add 1 copy to Maindeck · ${entry.role_note}${
                      entry.gih_wr !== null ? ` · ${(entry.gih_wr * 100).toFixed(1)}% WR` : ''
                    }`}
                    className="flex items-center justify-between gap-1.5 py-1.5 px-1 text-[13px] cursor-pointer hover:bg-teal-500/10 transition-colors group"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`ms ${cardTypeIconClass(entry.card.card_type)} text-[12px] shrink-0 opacity-75`}
                        style={{ color: rarityColor(entry.card.rarity) }}
                      />
                      {row.qty > 1 && (
                        <span className="font-mono text-xs text-neutral-400 shrink-0 tabular-nums">
                          {row.qty}×
                        </span>
                      )}
                      <span className="truncate font-medium text-neutral-300 group-hover:text-white font-sans">
                        {entry.card.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.letter_grade && (
                        <DraftGradeBadge grade={entry.letter_grade} size="sm" />
                      )}
                      {entry.gih_wr !== null && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${winRateToneClass(
                            entry.gih_wr
                          )}`}
                        >
                          {(entry.gih_wr * 100).toFixed(1)}%
                        </span>
                      )}
                      {entry.card.mana_cost && (
                        <RenderManaCost costStr={entry.card.mana_cost} size={12} />
                      )}
                      {onShowCard && (
                        <button
                          type="button"
                          onClick={(e) => inspectCard(entry.card, e)}
                          title="Inspect card & 17Lands stats"
                          className="p-0.5 text-neutral-500 hover:text-white opacity-60 group-hover:opacity-100 cursor-pointer"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Hover Card Art Preview */}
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
    </div>
  );
};
