import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Package, RefreshCw, Sparkles, X, Coins, Gem, Award, Layers, Lock, Unlock, ChevronLeft, ChevronRight } from 'lucide-react';
import { GlassSearchInput } from './common';
import { CardImage } from './CardImage';
import { SetSymbol } from './common/SetSymbol';
import { usePlayerEconomy, getWildcardWheelProgress } from './dashboard/widgets/economyCommon';
import { BoosterPackGroup } from './dashboard/widgets/CurrenciesVaultWidget';
import { WildcardLotusCard } from './dashboard/widgets/WildcardLotusCard';
import { ManaPip } from './ManaPip';
import { useModalEscape } from '../utils/modalStack';

interface WheelReward {
  wheel: string;
  reward: string;
  count: number;
  position_before?: number;
  position_after?: number;
  completed?: boolean;
}

interface PackCard {
  grp_id: number;
  name?: string | null;
  mana_cost?: string | null;
  cmc?: number;
  card_type?: string | null;
  rarity?: number;
  set_code?: string | null;
  card_set_code?: string | null;
  colors?: string | null;
  color_identity?: string | null;
  added_to_inventory: boolean;
  is_first?: boolean;
  vault_progress?: number | null;
  gold_awarded: number;
  gems_awarded: number;
}

interface PackOpening {
  id: number;
  timestamp: string;
  pack_id: string | null;
  set_code: string | null;
  set_name: string | null;
  pack_kind: string | null;
  pack_count: number;
  cards: PackCard[];
  wildcards: Record<string, number>;
  vault_delta: number | null;
  gold_awarded: number;
  gems_awarded: number;
  capture_source?: string;
  collation_id?: number | null;
  cards_opened_count?: number;
  wheel_rewards?: WheelReward[];
}

interface PackOpeningsViewProps {
  palette: any;
  onShowCard?: (card: { name: string; grp_id?: number }) => void;
}

type TimeRange = '7d' | '30d' | '90d' | '1y' | 'all';
type GroupBy = 'day' | 'week' | 'month' | 'year';

const RARITY: Record<number, { label: string; color: string }> = {
  1: { label: 'Land', color: '#9CA3AF' },
  2: { label: 'Common', color: '#E5E7EB' },
  3: { label: 'Uncommon', color: '#CBD5E1' },
  4: { label: 'Rare', color: '#D4AF37' },
  5: { label: 'Mythic', color: '#F97316' },
};

const WHEEL_REWARD_LABELS: Record<string, string> = {
  uncommon_wildcard: 'Uncommon Wildcard',
  rare_wildcard: 'Rare Wildcard',
  mythic_wildcard: 'Mythic Wildcard',
  rare_or_mythic_wildcard: 'Rare/Mythic Wildcard',
  common_wildcard: 'Common Wildcard',
};

const SET_BAR_COLORS = [
  '#F59E0B',
  '#38BDF8',
  '#34D399',
  '#F472B6',
  '#A78BFA',
  '#FB7185',
  '#FACC15',
  '#2DD4BF',
  '#60A5FA',
  '#C084FC',
  '#F97316',
  '#4ADE80',
];

const RARITY_BREAKDOWN = [
  { key: 'common', label: 'Commons', color: '#94A3B8' },
  { key: 'uncommon', label: 'Uncommons', color: '#38BDF8' },
  { key: 'rare', label: 'Rares', color: '#D4AF37' },
  { key: 'mythic', label: 'Mythic Rares', color: '#F97316' },
] as const;

const formatDate = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

const shortDate = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const startOfBucket = (d: Date, group: GroupBy): Date => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (group === 'day') return x;
  if (group === 'week') {
    const day = (x.getDay() + 6) % 7; // Monday = 0
    x.setDate(x.getDate() - day);
    return x;
  }
  if (group === 'month') return new Date(d.getFullYear(), d.getMonth(), 1);
  return new Date(d.getFullYear(), 0, 1);
};

const addBucket = (d: Date, group: GroupBy): Date => {
  const x = new Date(d);
  if (group === 'day') x.setDate(x.getDate() + 1);
  else if (group === 'week') x.setDate(x.getDate() + 7);
  else if (group === 'month') x.setMonth(x.getMonth() + 1);
  else x.setFullYear(x.getFullYear() + 1);
  return x;
};

const bucketKey = (d: Date, group: GroupBy): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (group === 'day' || group === 'week') return `${y}-${m}-${day}`;
  if (group === 'month') return `${y}-${m}`;
  return `${y}`;
};

const bucketLabel = (d: Date, group: GroupBy): string => {
  if (group === 'day') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (group === 'week') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (group === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  return String(d.getFullYear());
};

const rangeStart = (range: TimeRange, now: Date): Date | null => {
  if (range === 'all') return null;
  const d = new Date(now);
  if (range === '7d') d.setDate(d.getDate() - 7);
  else if (range === '30d') d.setDate(d.getDate() - 30);
  else if (range === '90d') d.setDate(d.getDate() - 90);
  else if (range === '1y') d.setFullYear(d.getFullYear() - 1);
  return d;
};

const packCountOf = (o: PackOpening) => Math.max(1, o.pack_count || 1);
const cardsOpenedOf = (o: PackOpening) => {
  const count = o.cards_opened_count && o.cards_opened_count > 0 ? o.cards_opened_count : 0;
  // Every Arena booster always contains 8 cards. Memory captures only expose
  // newly-added cards, so never report fewer than 8 per pack.
  return Math.max(packCountOf(o) * 8, count, o.cards.length);
};
const duplicateCountOf = (o: PackOpening) => {
  const unknown = Math.max(0, cardsOpenedOf(o) - o.cards.length);
  return unknown + o.cards.filter((c) => !c.added_to_inventory).length;
};
/**
 * Count known cards plus infer the rarity slots of unlogged duplicates using
 * the standard 8-card Arena pack layout (5 common-slot incl. basic lands,
 * 2 uncommons, 1 rare/mythic). This keeps all pack rarity totals reconciled
 * with the 8-cards-per-pack total.
 */
const inferredRarityCounts = (o: PackOpening) => {
  const packs = packCountOf(o);
  let commons = 0;
  let uncommons = 0;
  let rares = 0;
  let mythics = 0;
  for (const c of o.cards) {
    const r = c.rarity || 0;
    if (r === 1 || r === 2) commons += 1;
    else if (r === 3) uncommons += 1;
    else if (r === 4) rares += 1;
    else if (r === 5) mythics += 1;
  }
  const expectedTotal = packs * 8;
  const missing = Math.max(0, expectedTotal - (commons + uncommons + rares + mythics));
  let addCommons = 0;
  let addUncommons = 0;
  let addRares = 0;
  if (missing > 0) {
    // Memory capture only records cards added to the collection; unlogged
    // duplicates converted to vault reveal their rarity via vault progress
    // (0.1% per duplicate common, 0.3% per duplicate uncommon).
    const vaultTenths = Math.round((o.vault_delta || 0) * 10);
    let solved = false;
    if (vaultTenths > 0 && (o.gems_awarded || 0) === 0) {
      for (let u = 0; u <= missing; u += 1) {
        const c = missing - u;
        if (c + u * 3 === vaultTenths && c >= 0) {
          addCommons = c;
          addUncommons = u;
          solved = true;
          break;
        }
      }
    }
    if (!solved) {
      // Fallback: standard 8-card layout (5 common-slot incl. basic land,
      // 2 uncommons, 1 rare/mythic).
      let remaining = missing;
      addCommons = Math.min(remaining, Math.max(0, packs * 5 - commons));
      remaining -= addCommons;
      addUncommons = Math.min(remaining, Math.max(0, packs * 2 - uncommons));
      remaining -= addUncommons;
      addRares = Math.min(remaining, Math.max(0, packs - rares - mythics));
      remaining -= addRares;
      addCommons += remaining;
    }
  }
  return {
    commons: commons + addCommons,
    uncommons: uncommons + addUncommons,
    rares: rares + addRares,
    mythics,
  };
};
const openingSetCode = (o: PackOpening): string =>
  (o.set_code || o.cards.find((c) => c.set_code || c.card_set_code)?.set_code || o.cards.find((c) => c.card_set_code)?.card_set_code || '').toUpperCase();

const WheelCard: React.FC<{
  title: string;
  subtitle: string;
  filled: number;
  color: string;
  pipsAway: number;
  rarity: 'uncommon' | 'rare' | 'mythic';
  nextLabel: string;
}> = ({ title, subtitle, filled, color, pipsAway, rarity, nextLabel }) => (
  <div className="border border-white/10 bg-neutral-950 p-3 flex items-center gap-3 min-w-0">
    <WildcardLotusCard rarity={rarity} size="md" />
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-sans font-bold uppercase tracking-wider" style={{ color }}>{title}</span>
        <span className="text-sm font-mono font-bold tabular-nums" style={{ color }}>{filled} / 6</span>
      </div>
      <div className="mt-1.5 flex items-center gap-1">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex-1 h-2.5 border"
            style={{
              backgroundColor: idx < filled ? color : 'rgba(255,255,255,0.04)',
              borderColor: idx < filled ? color : 'rgba(255,255,255,0.10)',
              boxShadow: idx < filled ? `0 0 6px ${color}55` : undefined,
            }}
          />
        ))}
      </div>
      <div className="mt-1 text-[9px] font-sans text-neutral-500 flex justify-between gap-2">
        <span className="truncate">{subtitle} · Next: {nextLabel}</span>
        <span className="shrink-0 font-mono" style={{ color }}>{pipsAway} away</span>
      </div>
    </div>
  </div>
);

const PackProgressCards: React.FC<{ economy: any }> = ({ economy }) => {
  const wcTrack = economy?.wc_track_pos ?? 0;
  const wheels = getWildcardWheelProgress(wcTrack);
  const vaultPct = economy?.vault_progress_pct ?? 0;
  const fullVaults = Math.floor(vaultPct / 100);
  const vaultBarPct = Math.min(100, vaultPct % 100);
  const golden = economy?.golden_pack_progress ?? 0;
  const goldenClamped = Math.max(0, Math.min(10, golden));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-2">
      <WheelCard
        title="Uncommon Wheel"
        subtitle="Uncommon Wildcard every 6 packs"
        filled={wheels.uncommonWheel}
        color="#38BDF8"
        pipsAway={wheels.packsToUncommon}
        rarity="uncommon"
        nextLabel="Uncommon WC"
      />
      <WheelCard
        title="Rare / Mythic Wheel"
        subtitle="Rare or Mythic Wildcard every 6 packs"
        filled={wheels.rareWheel}
        color="#F59E0B"
        pipsAway={wheels.packsToRare}
        rarity="rare"
        nextLabel="Rare/Mythic WC"
      />
      <div className="border border-purple-500/30 bg-neutral-950 p-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-purple-300">
            {vaultPct >= 100 ? <Unlock className="w-3.5 h-3.5 text-amber-300" /> : <Lock className="w-3.5 h-3.5 text-purple-400" />}
            Vault Progress
          </span>
          <span className="text-sm font-mono font-bold text-purple-200 tabular-nums">{vaultPct.toFixed(1)}%</span>
        </div>
        <div className="mt-2 h-4 relative overflow-hidden bg-neutral-900 border border-purple-900">
          <div
            className="h-full bg-gradient-to-r from-purple-800 via-fuchsia-600 to-amber-400 transition-all"
            style={{ width: `${vaultBarPct}%` }}
          />
          <div className="absolute inset-0 flex items-center justify-center text-[9px] font-mono text-white/80">
            {vaultBarPct.toFixed(1)}% to next vault
          </div>
        </div>
        <div className="mt-1.5 text-[9px] font-sans text-neutral-500 flex items-center justify-between gap-2">
          <span>Duplicate commons/uncommons feed the vault.</span>
          {fullVaults > 0 && (
            <span className="flex items-center gap-1 text-amber-300 font-bold shrink-0">
              <Award className="w-3 h-3" /> {fullVaults} {fullVaults === 1 ? 'tier' : 'tiers'}
            </span>
          )}
        </div>
      </div>
      <div className="border border-amber-500/30 bg-neutral-950 p-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-sans font-bold uppercase tracking-wider text-amber-300">
            <span className="ms ms-planeswalker text-xs leading-none" />
            Golden Pack
          </span>
          <span className="text-sm font-mono font-bold text-amber-200 tabular-nums">{goldenClamped} / 10</span>
        </div>
        <div className="mt-2 grid grid-cols-10 gap-1">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div
              key={idx}
              className={`h-4 border ${
                idx < goldenClamped
                  ? 'bg-gradient-to-b from-amber-300 to-amber-600 border-amber-200'
                  : 'bg-neutral-900 border-white/10'
              }`}
              title={`Golden pack progress ${idx + 1}/10`}
            />
          ))}
        </div>
        <div className="mt-1.5 text-[9px] font-sans text-neutral-500 flex justify-between">
          <span>6 Rares/Mythics every 10 packs</span>
          <span className="text-amber-400 font-medium">{Math.max(0, 10 - goldenClamped)} away</span>
        </div>
      </div>
    </div>
  );
};

export const PackOpeningsView: React.FC<PackOpeningsViewProps> = ({ palette, onShowCard }) => {
  const [openings, setOpenings] = useState<PackOpening[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'hits' | 'duplicates'>('all');
  const [speciesSet, setSpeciesSet] = useState<string>('all');
  const [selected, setSelected] = useState<PackOpening | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 10;
  const { economy } = usePlayerEconomy(60000);
  useModalEscape(!!selected, () => setSelected(null), 5);
  const hasLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!silent && !hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      const res = await invoke<PackOpening[]>('get_pack_openings', { limit: 500 });
      setOpenings(res || []);
      hasLoadedRef.current = true;
    } catch (e: any) {
      if (!hasLoadedRef.current) setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    lastRefreshRef.current = Date.now();
    const onChanged = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current < 700) return;
      lastRefreshRef.current = now;
      load(true);
    };
    window.addEventListener('focus', onChanged);
    window.addEventListener('rhystic-pack-openings-updated', onChanged);
    window.addEventListener('rhystic-economy-updated', onChanged);
    return () => {
      window.removeEventListener('focus', onChanged);
      window.removeEventListener('rhystic-pack-openings-updated', onChanged);
      window.removeEventListener('rhystic-economy-updated', onChanged);
    };
  }, [load]);

  const now = useMemo(() => new Date(), [openings]);
  const scopedOpenings = useMemo(() => {
    const cutoff = rangeStart(timeRange, now);
    return openings.filter((o) => {
      if (speciesSet !== 'all' && openingSetCode(o) !== speciesSet) return false;
      if (cutoff) {
        const d = new Date(o.timestamp);
        if (Number.isNaN(d.getTime()) || d < cutoff) return false;
      }
      return true;
    });
  }, [openings, timeRange, speciesSet, now]);

  const stats = useMemo(() => {
    let packs = 0;
    let cardsOpened = 0;
    let trackedCards = 0;
    let mythics = 0;
    let rares = 0;
    let commons = 0;
    let uncommons = 0;
    let vault = 0;
    let gold = 0;
    let gems = 0;
    let wildcards = 0;
    let wheelCount = 0;
    let duplicates = 0;
    let newCards = 0;
    const bySet = new Map<string, { packs: number; mythics: number; rares: number; cards: number }>();
    const topPulls: Array<{ card: PackCard; timestamp: string }> = [];
    for (const o of scopedOpenings) {
      const packCount = packCountOf(o);
      const openedCount = cardsOpenedOf(o);
      packs += packCount;
      cardsOpened += openedCount;
      trackedCards += o.cards.length;
      vault += o.vault_delta || 0;
      gold += o.gold_awarded || 0;
      gems += o.gems_awarded || 0;
      duplicates += duplicateCountOf(o);
      newCards += o.cards.filter((c) => c.added_to_inventory).length;
      wildcards += Object.values(o.wildcards || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      wheelCount += (o.wheel_rewards || []).reduce((a, r) => a + (Number(r.count) || 1), 0);
      const setKey = openingSetCode(o) || 'UNKNOWN';
      const bucket = bySet.get(setKey) || { packs: 0, mythics: 0, rares: 0, cards: 0 };
      bucket.packs += packCount;
      bucket.cards += openedCount;
      const rc = inferredRarityCounts(o);
      commons += rc.commons;
      uncommons += rc.uncommons;
      rares += rc.rares;
      mythics += rc.mythics;
      bucket.rares += rc.rares;
      bucket.mythics += rc.mythics;
      for (const c of o.cards) {
        // Highlight rare/mythic pulls plus any first-time card pull.
        if ((c.rarity || 0) >= 4 || c.is_first) {
          topPulls.push({ card: c, timestamp: o.timestamp });
        }
      }
      bySet.set(setKey, bucket);
    }
    topPulls.sort(
      (a, b) =>
        (b.card.rarity || 0) - (a.card.rarity || 0) ||
        Number(Boolean(b.card.is_first)) - Number(Boolean(a.card.is_first)) ||
        b.timestamp.localeCompare(a.timestamp)
    );
    const rarityTracked = commons + uncommons + rares + mythics;
    return {
      packs,
      cardsOpened,
      trackedCards,
      mythics,
      rares,
      commons,
      uncommons,
      rarePct: rarityTracked > 0 ? (rares / rarityTracked) * 100 : 0,
      mythicPct: rarityTracked > 0 ? (mythics / rarityTracked) * 100 : 0,
      rarityTracked,
      vault,
      gold,
      gems,
      wildcards,
      wheelCount,
      duplicates,
      newCards,
      duplicateRate: cardsOpened > 0 ? (duplicates / cardsOpened) * 100 : 0,
      mythicRate: packs > 0 ? (mythics / packs) * 100 : 0,
      bySet: Array.from(bySet.entries()).sort((a, b) => b[1].packs - a[1].packs),
      topPulls,
    };
  }, [scopedOpenings]);

  const chart = useMemo(() => {
    type ChartBucket = {
      key: string;
      label: string;
      packs: number;
      rares: number;
      mythics: number;
      commons: number;
      uncommons: number;
      cards: number;
      bySet: Record<string, number>;
    };
    const cutoff = rangeStart(timeRange, now);
    let startDate: Date;
    if (cutoff) {
      startDate = startOfBucket(cutoff, groupBy);
    } else if (scopedOpenings.length > 0) {
      const earliest = scopedOpenings.reduce((min, o) => {
        const t = new Date(o.timestamp).getTime();
        return t < min ? t : min;
      }, Number.MAX_SAFE_INTEGER);
      startDate = startOfBucket(new Date(earliest), groupBy);
    } else {
      startDate = startOfBucket(now, groupBy);
    }
    const endDate = startOfBucket(now, groupBy);
    const buckets: ChartBucket[] = [];
    const map = new Map<string, ChartBucket>();
    const makeBucket = (key: string, label: string): ChartBucket => ({
      key,
      label,
      packs: 0,
      rares: 0,
      mythics: 0,
      commons: 0,
      uncommons: 0,
      cards: 0,
      bySet: {},
    });
    let cursor = new Date(startDate);
    let guard = 0;
    while (cursor <= endDate && guard < 366) {
      const key = bucketKey(cursor, groupBy);
      const entry = makeBucket(key, bucketLabel(cursor, groupBy));
      map.set(key, entry);
      buckets.push(entry);
      cursor = addBucket(cursor, groupBy);
      guard += 1;
    }
    for (const o of scopedOpenings) {
      const d = new Date(o.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      const key = bucketKey(d, groupBy);
      let entry = map.get(key);
      if (!entry) {
        entry = makeBucket(key, bucketLabel(startOfBucket(d, groupBy), groupBy));
        map.set(key, entry);
        buckets.push(entry);
      }
      const packsForBucket = packCountOf(o);
      const setKey = openingSetCode(o) || 'UNKNOWN';
      entry.packs += packsForBucket;
      entry.cards += cardsOpenedOf(o);
      entry.bySet[setKey] = (entry.bySet[setKey] || 0) + packsForBucket;
      const rc = inferredRarityCounts(o);
      entry.commons += rc.commons;
      entry.uncommons += rc.uncommons;
      entry.rares += rc.rares;
      entry.mythics += rc.mythics;
    }
    buckets.sort((a, b) => a.key.localeCompare(b.key));
    const maxPacks = Math.max(1, ...buckets.map((b) => b.packs));
    return { buckets, maxPacks };
  }, [scopedOpenings, timeRange, groupBy, now]);

  const setColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    stats.bySet.forEach(([code], idx) => {
      map[code] = idx < SET_BAR_COLORS.length
        ? SET_BAR_COLORS[idx]
        : `hsl(${Math.round((idx * 137.508) % 360)} 68% 56%)`;
    });
    return map;
  }, [stats.bySet]);

  const rarityTotal = stats.commons + stats.uncommons + stats.rares + stats.mythics;
  const raritySegments = [
    { ...RARITY_BREAKDOWN[0], count: stats.commons },
    { ...RARITY_BREAKDOWN[1], count: stats.uncommons },
    { ...RARITY_BREAKDOWN[2], count: stats.rares },
    { ...RARITY_BREAKDOWN[3], count: stats.mythics },
  ];

  const sets = useMemo(() => {
    const s = new Set<string>();
    for (const o of openings) {
      const code = openingSetCode(o);
      if (code) s.add(code);
    }
    return Array.from(s).sort();
  }, [openings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cutoff = rangeStart(timeRange, now);
    return openings.filter((o) => {
      const code = openingSetCode(o);
      if (speciesSet !== 'all' && code !== speciesSet) return false;
      if (cutoff) {
        const d = new Date(o.timestamp);
        if (Number.isNaN(d.getTime()) || d < cutoff) return false;
      }
      if (filter === 'hits' && !o.cards.some((c) => (c.rarity || 0) >= 4)) return false;
      if (filter === 'duplicates' && duplicateCountOf(o) === 0) return false;
      if (!q) return true;
      return (
        (o.set_name || o.set_code || '').toLowerCase().includes(q) ||
        o.cards.some((c) => (c.name || '').toLowerCase().includes(q))
      );
    });
  }, [openings, search, filter, speciesSet, timeRange, now]);

  const totalHistoryPages = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const historyPageOpenings = useMemo(
    () => filtered.slice((safeHistoryPage - 1) * HISTORY_PAGE_SIZE, safeHistoryPage * HISTORY_PAGE_SIZE),
    [filtered, safeHistoryPage]
  );

  useEffect(() => {
    setHistoryPage(1);
  }, [search, filter, speciesSet, timeRange]);

  const boosters = economy?.boosters || [];
  const totalUnopened = boosters.reduce((sum, b) => sum + (b.count || 0), 0);
  const accent = palette?.accent || '#A855F7';

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 px-8 py-4 overflow-hidden select-none">
      <div className="flex items-center justify-between pb-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="ms ms-counter-gold text-2xl leading-none" style={{ color: accent }} />
          <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            PACKS
          </h1>
          <span className="text-xs text-neutral-400 font-sans ml-2">
            ({stats.packs.toLocaleString()} packs · {stats.cardsOpened.toLocaleString()} cards · {stats.mythics} mythics)
          </span>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider bg-transparent hover:bg-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
          title="Refresh pack openings"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-3">
        {/* Unopened packs */}
        <div className="border border-white/10 bg-neutral-950 p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="text-xs font-sans font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
              <Package className="w-4 h-4 text-amber-400" /> Unopened Packs
              <span className="text-neutral-500 font-mono font-normal">({totalUnopened})</span>
            </span>
            <span className="text-[10px] font-mono text-neutral-500 uppercase">Available in MTG Arena client</span>
          </div>
          {totalUnopened === 0 ? (
            <div className="py-8 border border-dashed border-white/10 flex flex-col items-center justify-center gap-2 text-neutral-500">
              <Package className="w-7 h-7 opacity-30" />
              <span className="text-xs font-sans">No unopened booster packs in inventory</span>
            </div>
          ) : (
            <div className="flex items-start gap-8 flex-wrap px-2 pt-2 pb-1">
              {boosters.map((b) => (
                <BoosterPackGroup key={`${b.set_code}_${b.collation_id}`} booster={b} large />
              ))}
            </div>
          )}
        </div>

        {/* Wheel / Vault / Golden progress visuals */}
        {economy && <PackProgressCards economy={economy} />}

        {loading ? (
          <div className="py-24 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
            Loading pack openings...
          </div>
        ) : error ? (
          <div className="py-16 text-center text-xs font-mono text-rose-400">{error}</div>
        ) : openings.length === 0 ? (
          <div className="py-16 text-center space-y-3 border border-white/10 bg-neutral-950">
            <div className="w-14 h-14 bg-white/[0.02] border border-white/10 flex items-center justify-center text-neutral-500 mx-auto">
              <Package className="w-6 h-6 opacity-50" />
            </div>
            <h3 className="text-lg font-display font-bold tracking-wide uppercase text-white">
              No Pack Openings Tracked Yet
            </h3>
            <p className="text-xs font-sans text-neutral-400 max-w-xl mx-auto leading-relaxed">
              Pack openings are captured automatically from live memory inventory updates on Linux (including
              wildcard wheel rewards and vault/gem deltas), and from MTGA's <span className="font-mono text-neutral-200">CrackBoostersV3</span> log
              when available. Open a pack while Rhystic is running and it will appear here.
            </p>
          </div>
        ) : (
          <>
            {/* Unified Pack Openings analytics block */}
            <div className="border border-white/10 bg-neutral-950">
              {/* Block header + shared range filter */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="ms ms-counter-gold text-lg leading-none" style={{ color: accent }} />
                  <span className="text-sm font-sans font-bold uppercase tracking-wider text-amber-300">Pack Openings</span>
                </div>
                <div className="flex items-center gap-0.5 bg-white/[0.03] p-0.5 border border-white/10">
                  {([
                    ['7d', '7D'],
                    ['30d', '30D'],
                    ['90d', '90D'],
                    ['1y', '1Y'],
                    ['all', 'All'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTimeRange(id)}
                      className={`px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer rounded-none transition-colors ${
                        timeRange === id ? 'bg-amber-500/15 text-amber-200' : 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Joined stat strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-white/10">
                {[
                  { label: 'Packs Opened', value: stats.packs.toLocaleString(), color: '#F59E0B' },
                  { label: 'Cards Opened', value: stats.cardsOpened.toLocaleString(), color: '#F3F4F6' },
                  { label: 'New Cards Added', value: stats.newCards.toLocaleString(), color: '#34D399' },
                  { label: 'Duplicate Cards', value: `${stats.duplicates} (${stats.duplicateRate.toFixed(1)}%)`, color: '#94A3B8' },
                  { label: 'Tracked / Opened', value: `${stats.trackedCards} / ${stats.cardsOpened}`, color: '#CBD5E1' },
                  { label: 'Commons', value: stats.commons.toLocaleString(), color: '#CBD5E1', title: 'Includes basic lands in common slots' },
                  { label: 'Uncommons', value: stats.uncommons.toLocaleString(), color: '#38BDF8' },
                  { label: 'Rares', value: stats.rares.toLocaleString(), color: '#FCD34D' },
                  { label: 'Mythics', value: stats.mythics.toLocaleString(), color: '#F97316' },
                  { label: 'Rare %', value: `${stats.rarePct.toFixed(1)}%`, color: '#FCD34D' },
                  { label: 'Mythic %', value: `${stats.mythicPct.toFixed(1)}%`, color: '#FB923C' },
                  { label: 'Mythic / Pack', value: `${stats.mythicRate.toFixed(1)}%`, color: '#FB923C' },
                  { label: 'Wildcards / Wheel', value: `${stats.wildcards}${stats.wheelCount > 0 ? ` (${stats.wheelCount} wheel)` : ''}`, color: '#38BDF8' },
                  { label: 'Gems Gained', value: stats.gems.toLocaleString(), color: '#C084FC' },
                  { label: 'Vault Gained', value: `+${stats.vault.toFixed(1)}%`, color: '#A78BFA' },
                ].map((s) => (
                  <div key={s.label} className="bg-neutral-950 px-4 py-3 min-w-0" title={(s as any).title}>
                    <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-500 truncate">{s.label}</div>
                    <div className="mt-1 text-xl font-mono font-bold tabular-nums truncate" style={{ color: s.color }}>{s.value}</div>
                  </div>
                ))}
              </div>

              {/* Stacked set chart + rarity bar + by-set/top-pulls sidebar */}
              <div className="grid grid-cols-1 xl:grid-cols-3 border-t border-white/10">
                <div className="xl:col-span-2 p-4 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                    <div>
                      <div className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">Packs Opened Over Time</div>
                      <div className="text-[10px] font-sans text-neutral-500">Each bar is segmented by set; hover for the set breakdown.</div>
                    </div>
                    <div className="flex items-center gap-0.5 bg-white/[0.03] p-0.5 border border-white/10">
                      {([
                        ['day', 'Day'],
                        ['week', 'Week'],
                        ['month', 'Month'],
                        ['year', 'Year'],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setGroupBy(id)}
                          className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider cursor-pointer rounded-none transition-colors ${
                            groupBy === id ? 'bg-amber-500/15 text-amber-200 font-bold' : 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {chart.buckets.length === 0 ? (
                    <div className="py-16 text-center text-xs font-sans text-neutral-500">No pack openings in this range.</div>
                  ) : (
                    <div className="relative h-56 flex items-end gap-2 border-b border-white/10 pb-6 pt-3 overflow-x-auto custom-scrollbar">
                      {chart.buckets.map((b, idx) => {
                        const heightPct = b.packs > 0 ? Math.max(4, Math.round((b.packs / chart.maxPacks) * 100)) : 0;
                        const showLabel = chart.buckets.length <= 14 || idx % Math.ceil(chart.buckets.length / 10) === 0;
                        const setEntries = Object.entries(b.bySet).sort((a, c) => c[1] - a[1]);
                        const breakdown = setEntries.map(([code, count]) => `${code}: ${count}`).join(' · ');
                        return (
                          <div key={b.key} className="flex-1 min-w-[20px] max-w-[64px] h-full flex flex-col items-center justify-end relative group">
                            {b.packs > 0 ? (
                              <div
                                className="w-full max-w-[44px] flex flex-col-reverse transition-all"
                                style={{ height: `${heightPct}%` }}
                                title={`${b.label}: ${b.packs} ${b.packs === 1 ? 'pack' : 'packs'}${breakdown ? ` · ${breakdown}` : ''} · ${b.rares} rares · ${b.mythics} mythics · ${b.cards} cards`}
                              >
                                {setEntries.map(([code, count]) => (
                                  <div
                                    key={code}
                                    className="w-full min-h-[2px] border-t border-black/25 first:border-t-0"
                                    style={{
                                      flexGrow: count,
                                      flexBasis: 0,
                                      backgroundColor: setColorMap[code] || '#F59E0B',
                                    }}
                                    title={`${code}: ${count} ${count === 1 ? 'pack' : 'packs'}`}
                                  />
                                ))}
                              </div>
                            ) : (
                              <div className="w-full max-w-[44px] h-[2px] bg-white/10" />
                            )}
                            <span className={`absolute -bottom-5 text-[8px] font-mono text-neutral-500 whitespace-nowrap ${showLabel ? '' : 'invisible'}`}>
                              {b.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {stats.bySet.length > 0 && (
                    <div className="mt-4 flex items-center gap-x-4 gap-y-2 flex-wrap">
                      {stats.bySet.map(([code, b]) => (
                        <span key={code} className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-300">
                          <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: setColorMap[code] || '#F59E0B' }} />
                          {code !== 'UNKNOWN' && <SetSymbol setCode={code} className="text-xs text-neutral-200" />}
                          <span>{code === 'UNKNOWN' ? 'Unknown' : code}</span>
                          <span className="text-neutral-500">({b.packs} {b.packs === 1 ? 'pack' : 'packs'})</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Rarity breakdown bar */}
                  <div className="mt-5 pt-4 border-t border-white/10">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">Card Rarity Breakdown</span>
                      <span className="text-[10px] font-mono text-neutral-500">{rarityTotal.toLocaleString()} cards accounted</span>
                    </div>
                    {rarityTotal > 0 ? (
                      <>
                        <div className="w-full h-6 flex border border-white/10 bg-neutral-900 overflow-hidden">
                          {raritySegments.filter((seg) => seg.count > 0).map((seg) => (
                            <div
                              key={seg.key}
                              className="h-full"
                              style={{
                                width: `${(seg.count / rarityTotal) * 100}%`,
                                backgroundColor: seg.color,
                              }}
                              title={`${seg.label}: ${seg.count} (${((seg.count / rarityTotal) * 100).toFixed(1)}%)`}
                            />
                          ))}
                        </div>
                        <div className="mt-2 flex items-center gap-x-4 gap-y-2 flex-wrap">
                          {raritySegments.map((seg) => (
                            <span key={seg.key} className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-300">
                              <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: seg.color }} />
                              {seg.label}
                              <span className="text-neutral-500">
                                {seg.count.toLocaleString()} ({rarityTotal > 0 ? ((seg.count / rarityTotal) * 100).toFixed(1) : '0.0'}%)
                              </span>
                            </span>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="text-xs font-sans text-neutral-500">No card rarity data in this range.</div>
                    )}
                  </div>
                </div>
                <div className="border-t xl:border-t-0 xl:border-l border-white/10 p-4 min-w-0 space-y-5">
                  <div>
                    <div className="flex items-center justify-between mb-2 pb-2 border-b border-white/10">
                      <span className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">By Set Breakdown</span>
                      <span className="text-[10px] font-mono text-neutral-500">
                        {stats.bySet.length} {stats.bySet.length === 1 ? 'set' : 'sets'}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {stats.bySet.map(([code, b]) => (
                        <div key={code} className="py-2 border-b border-white/[0.05] last:border-0">
                          <div className="flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2 text-xs sm:text-[13px] font-mono text-neutral-200 min-w-0">
                              <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: setColorMap[code] || '#F59E0B' }} />
                              {code !== 'UNKNOWN' && <SetSymbol setCode={code} className="text-neutral-300 text-base shrink-0" />}
                              <span className="truncate">{code === 'UNKNOWN' ? 'Unknown' : code}</span>
                            </span>
                            <span className="text-xs font-mono font-bold text-neutral-200 tabular-nums shrink-0">
                              {b.packs} {b.packs === 1 ? 'pack' : 'packs'}
                            </span>
                          </div>
                          <div className="mt-1 text-[10px] font-mono text-neutral-500 tabular-nums pl-[18px]">
                            {b.cards} cards · {b.rares} rares · {b.mythics} mythics
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-white/10 pt-4">
                    <div className="flex items-center justify-between mb-2 pb-2 border-b border-white/10">
                      <span className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">Top Pulls</span>
                      <span className="text-[10px] font-mono text-neutral-500">
                        {stats.topPulls.length} {stats.topPulls.length === 1 ? 'highlight' : 'highlights'}
                      </span>
                    </div>
                    {stats.topPulls.length === 0 ? (
                      <div className="py-6 text-center text-xs font-sans text-neutral-500">No rare, mythic or first pulls yet.</div>
                    ) : (
                      <div className="grid grid-cols-1 2xl:grid-cols-2 gap-2">
                        {stats.topPulls.slice(0, 12).map(({ card }, idx) => {
                          const r = RARITY[card.rarity || 0] || { color: '#9CA3AF', label: '—' };
                          const first = Boolean(card.is_first);
                          return (
                            <button
                              key={`${card.grp_id}-${idx}`}
                              type="button"
                              onClick={() =>
                                onShowCard?.({
                                  name: card.name || `Card #${card.grp_id}`,
                                  grp_id: card.grp_id,
                                })
                              }
                              title={`Open ${card.name || `Card #${card.grp_id}`} in Card Inspector`}
                              className={`flex items-center gap-2 min-w-0 border p-1.5 text-left cursor-pointer transition-colors rounded-none ${
                                first
                                  ? 'border-emerald-400/40 bg-emerald-500/[0.06] hover:bg-emerald-500/[0.12]'
                                  : 'border-white/5 bg-neutral-900 hover:bg-neutral-800 hover:border-white/20'
                              }`}
                            >
                              <div className="w-9 h-12 overflow-hidden shrink-0 border border-white/10">
                                <CardImage name={card.name || `Card #${card.grp_id}`} version="art_crop" alt={card.name || ''} className="w-full h-full object-cover" />
                              </div>
                              <div className="min-w-0">
                                <span className="block text-[11px] font-sans font-semibold truncate" style={{ color: r.color }} title={card.name || ''}>
                                  {card.name || `Card #${card.grp_id}`}
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="block text-[9px] font-mono text-neutral-500 uppercase">{r.label}</span>
                                  {first && (
                                    <span className="text-[8px] font-mono font-bold uppercase tracking-wider px-1 border border-emerald-400/50 bg-emerald-500/10 text-emerald-200">
                                      First
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

            </div>

            {/* Pack Opening History toolbar */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm font-sans font-bold uppercase tracking-wider text-amber-300 whitespace-nowrap mr-1">
                Pack Opening History
              </h2>
              <GlassSearchInput placeholder="Search sets or cards..." value={search} onChange={setSearch} />
              <div className="flex items-center gap-0.5 bg-white/[0.03] p-0.5">
                {([
                  ['all', 'All'],
                  ['hits', 'Rares / Mythics'],
                  ['duplicates', 'Duplicates'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider cursor-pointer rounded-none ${
                      filter === id ? 'bg-white/[0.12] text-white font-bold' : 'text-neutral-400 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {sets.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSpeciesSet('all')}
                    className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                      speciesSet === 'all' ? 'border-white/30 bg-white/[0.1] text-white' : 'border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    All Sets
                  </button>
                  {sets.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setSpeciesSet(code)}
                      className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                        speciesSet === code ? 'border-white/30 bg-white/[0.1] text-white' : 'border-white/10 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Pack Opening History list */}
            <div className="space-y-2">
              {filtered.length === 0 ? (
                <div className="py-12 text-center text-xs font-sans text-neutral-400 border border-white/10 bg-neutral-950">
                  No pack openings match the current filters.
                </div>
              ) : (
                historyPageOpenings.map((o) => {
                  const rareMythicCards = o.cards.filter((c) => (c.rarity || 0) >= 4);
                  const duplicateCards = o.cards.filter((c) => !c.added_to_inventory);
                  const top =
                    filter === 'hits'
                      ? rareMythicCards
                      : filter === 'duplicates'
                        ? duplicateCards
                        : o.cards;
                  const firstCount = o.cards.filter((c) => c.is_first).length;
                  const code = openingSetCode(o) || rareMythicCards.find((c) => c.set_code || c.card_set_code)?.set_code || rareMythicCards.find((c) => c.card_set_code)?.card_set_code || o.cards.find((c) => c.set_code || c.card_set_code)?.set_code || o.cards.find((c) => c.card_set_code)?.card_set_code || '';
                  const duplicateCount = duplicateCountOf(o);
                  const wildcards = Object.values(o.wildcards || {}).reduce((a, b) => a + (Number(b) || 0), 0);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setSelected(o)}
                      className="w-full text-left border border-white/10 bg-neutral-950 hover:bg-neutral-900 hover:border-white/25 p-3 transition-colors cursor-pointer rounded-none"
                    >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {code ? <SetSymbol setCode={code} className="text-amber-300 text-2xl shrink-0" /> : <Package className="w-5 h-5 text-amber-300" />}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                                {o.set_name || code || 'Booster Pack'}
                              </span>
                              {o.pack_count > 1 && (
                                <span className="text-[10px] font-mono font-bold text-amber-300">×{o.pack_count} packs</span>
                              )}
                              {o.pack_kind === 'golden' && (
                                <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-yellow-400/50 text-yellow-300">Golden</span>
                              )}
                              {duplicateCount > 0 && (
                                <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-white/15 text-neutral-400">
                                  {duplicateCount} {duplicateCount === 1 ? 'duplicate' : 'duplicates'}
                                </span>
                              )}
                              {cardsOpenedOf(o) > o.cards.length && (
                                <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-amber-400/30 text-amber-300/90">
                                  {o.cards.length}/{cardsOpenedOf(o)} cards logged
                                </span>
                              )}
                              {firstCount > 0 && (
                                <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-emerald-400/40 bg-emerald-500/10 text-emerald-200">
                                  {firstCount} First {firstCount === 1 ? 'pull' : 'pulls'}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-neutral-500">{formatDate(o.timestamp)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] font-mono text-neutral-400 flex-wrap">
                          {(o.wheel_rewards || []).map((w, idx) => (
                            <span
                              key={`${w.wheel}-${w.reward}-${idx}`}
                              className="px-1.5 py-0.5 border border-sky-400/35 bg-sky-500/10 text-sky-300"
                              title={`${w.wheel} wheel reward`}
                            >
                              Wheel: +{w.count || 1} {WHEEL_REWARD_LABELS[w.reward] || w.reward}
                            </span>
                          ))}
                          {o.vault_delta != null && o.vault_delta > 0 && (
                            <span className="text-purple-300">Vault +{o.vault_delta.toFixed(2)}%</span>
                          )}
                          {o.gems_awarded > 0 && <span className="text-fuchsia-300">+{o.gems_awarded} gems</span>}
                          {o.gold_awarded > 0 && <span className="text-amber-300">+{o.gold_awarded} gold</span>}
                          {wildcards > 0 && <span className="text-amber-200">{wildcards} wildcard{wildcards === 1 ? '' : 's'}</span>}
                        </div>
                      </div>
                      {top.length > 0 ? (
                        <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                          {top.map((c, idx) => {
                            const r = RARITY[c.rarity || 0] || { color: '#9CA3AF', label: '—' };
                            return (
                              <div
                                key={`${c.grp_id}-${idx}`}
                                className="flex items-center gap-1.5 border border-white/10 bg-neutral-900 pl-1 pr-2 py-1 shrink-0 max-w-[170px]"
                              >
                                <div className="w-8 h-11 overflow-hidden shrink-0 border border-white/10">
                                  <CardImage
                                    name={c.name || `Card #${c.grp_id}`}
                                    version="art_crop"
                                    alt={c.name || ''}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <span className="block text-[10px] font-sans font-semibold truncate" style={{ color: r.color }}>
                                    {c.name || `Card #${c.grp_id}`}
                                  </span>
                                  <div className="flex items-center gap-1 mt-0.5">
                                    <span className="block text-[9px] font-mono text-neutral-500 uppercase tracking-wider">
                                      {r.label}
                                    </span>
                                    {c.is_first && (
                                      <span className="text-[8px] font-mono font-bold uppercase tracking-wider px-1 border border-emerald-400/50 bg-emerald-500/10 text-emerald-200">
                                        First
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : filter === 'duplicates' && duplicateCount > 0 ? (
                        <div className="mt-2.5 text-[10px] font-sans text-neutral-500">
                          {duplicateCount} duplicate {duplicateCount === 1 ? 'card was' : 'cards were'} converted to vault/gems and not individually logged.
                        </div>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            {filtered.length > 0 && (
              <div className="flex items-center justify-between gap-3 border border-white/10 bg-neutral-950 px-3 py-2">
                <span className="text-[10px] font-mono text-neutral-400 tabular-nums">
                  {filtered.length} {filtered.length === 1 ? 'opening' : 'openings'}
                  {totalHistoryPages > 1 && (
                    <> · showing {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(filtered.length, safeHistoryPage * HISTORY_PAGE_SIZE)}</>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setHistoryPage((p) => Math.max(1, Math.min(totalHistoryPages, p) - 1))}
                    disabled={safeHistoryPage <= 1}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-white/10 text-neutral-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed rounded-none"
                  >
                    <ChevronLeft className="w-3 h-3" /> Prev
                  </button>
                  <span className="text-[10px] font-mono text-neutral-400 px-2">
                    Page <span className="text-white font-bold">{safeHistoryPage}</span> of {totalHistoryPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, Math.min(totalHistoryPages, p) + 1))}
                    disabled={safeHistoryPage >= totalHistoryPages}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-white/10 text-neutral-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed rounded-none"
                  >
                    Next <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

          </>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6" onClick={() => setSelected(null)}>
          <div
            className="bg-neutral-950 border border-white/20 shadow-2xl rounded-none w-full max-w-6xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/10 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  {selected.set_code && <SetSymbol setCode={selected.set_code} className="text-amber-300 text-2xl" />}
                  <span className="text-lg font-display font-bold uppercase tracking-wider text-white">
                    {selected.set_name || selected.set_code || 'Booster Pack'}
                  </span>
                  {selected.pack_count > 1 && (
                    <span className="text-[10px] font-mono font-bold text-amber-300">×{selected.pack_count} packs</span>
                  )}
                  {selected.pack_kind === 'golden' && (
                    <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-yellow-400/50 text-yellow-300">Golden</span>
                  )}
                </div>
                <p className="text-[10px] font-mono text-neutral-400 flex items-center gap-2 flex-wrap">
                  <span>{formatDate(selected.timestamp)}</span>
                  <span>{cardsOpenedOf(selected)} cards opened</span>
                  {selected.vault_delta != null && selected.vault_delta > 0 && <span className="text-purple-300">Vault +{selected.vault_delta.toFixed(2)}%</span>}
                  {selected.gems_awarded > 0 && <span className="text-fuchsia-300">+{selected.gems_awarded} gems</span>}
                  {selected.gold_awarded > 0 && <span className="text-amber-300">+{selected.gold_awarded} gold</span>}
                </p>
                {(selected.wheel_rewards || []).length > 0 && (
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    {(selected.wheel_rewards || []).map((w, idx) => (
                      <span key={idx} className="flex items-center gap-1.5 text-[10px] font-mono px-2 py-1 border border-sky-400/40 bg-sky-500/10 text-sky-200">
                        <ManaPip symbol={w.reward.startsWith('uncommon') ? 'U' : w.reward.startsWith('rare') ? 'R' : w.reward.startsWith('mythic') ? 'M' : 'C'} size={12} />
                        Wheel reward: +{w.count || 1} {WHEEL_REWARD_LABELS[w.reward] || w.reward}
                      </span>
                    ))}
                  </div>
                )}
                {cardsOpenedOf(selected) > selected.cards.length && (
                  <p className="mt-2 text-[10px] font-sans text-neutral-500">
                    {cardsOpenedOf(selected) - selected.cards.length} duplicate card{cardsOpenedOf(selected) - selected.cards.length === 1 ? '' : 's'} converted to vault/gems were not individually logged.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 border border-white/15 hover:bg-white/[0.08] text-neutral-300 hover:text-white cursor-pointer rounded-none"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4">
              {selected.cards.length === 0 ? (
                <div className="py-16 text-center text-xs font-sans text-neutral-400">
                  This opening has no per-card details recorded.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">
                  {selected.cards.map((c, idx) => {
                    const r = RARITY[c.rarity || 0] || { label: '—', color: '#9CA3AF' };
                    return (
                      <button
                        key={`${c.grp_id}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (c.name && onShowCard) onShowCard({ name: c.name, grp_id: c.grp_id });
                        }}
                        className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06] hover:bg-white/[0.05] text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-11 overflow-hidden shrink-0 border border-white/10 bg-neutral-900">
                            {c.grp_id > 0 && (
                              <CardImage name={c.name || `Card #${c.grp_id}`} version="art_crop" alt={c.name || ''} className="w-full h-full object-cover" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[12px] font-sans font-medium truncate" style={{ color: r.color }}>
                              {c.name || `Unknown Card #${c.grp_id}`}
                            </span>
                            <span className="block text-[9px] font-mono text-neutral-500 uppercase tracking-wider">{r.label}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono">
                          {c.is_first && (
                            <span className="text-[8px] font-mono font-bold uppercase tracking-wider px-1 py-0.5 border border-emerald-400/50 bg-emerald-500/10 text-emerald-200">
                              First
                            </span>
                          )}
                          {!c.added_to_inventory && (
                            <span className="text-neutral-400">
                              Dup{c.gems_awarded > 0 ? ` · +${c.gems_awarded} gems` : ''}{c.gold_awarded > 0 ? ` · +${c.gold_awarded} gold` : ''}{c.vault_progress ? ` · +${c.vault_progress.toFixed(2)}% vault` : ''}
                            </span>
                          )}
                          <span className="uppercase tracking-wider" style={{ color: r.color }}>{r.label}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PackOpeningsView;
