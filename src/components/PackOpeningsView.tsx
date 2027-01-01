import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Package, RefreshCw, Sparkles, X, Coins, Gem, Award, Layers, Lock, Unlock, ChevronLeft, ChevronRight, Palette, User, PawPrint, MessageSquare, Tag } from 'lucide-react';
import { GlassSearchInput } from './common';
import { CardImage } from './CardImage';
import { SetSymbol } from './common/SetSymbol';
import { BoosterPackGlyph, RewardHistoryGlyph } from './common/SectionGlyphs';
import { usePlayerEconomy, getWildcardWheelProgress } from './dashboard/widgets/economyCommon';
import { BoosterPackGroup } from './dashboard/widgets/CurrenciesVaultWidget';
import { WildcardLotusCard, WildcardRarity } from './dashboard/widgets/WildcardLotusCard';
import { ManaPip } from './ManaPip';
import { useModalEscape } from '../utils/modalStack';
import { useSetThemes } from '../utils/setThemeEngine';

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
  gih_wr?: number | null;
}

interface CosmeticReward {
  kind: string;
  item_id: string;
  name?: string | null;
  art_id?: number | null;
  variant?: string | null;
}

interface CosmeticLookupItem {
  kind: string;
  item_id: string;
  art_id?: number | null;
  variant?: string | null;
  display_name?: string | null;
  subtitle?: string | null;
}

interface CosmeticRewardFocusTarget {
  kind: string;
  item_id: string;
  name?: string | null;
  art_id?: number | null;
  variant?: string | null;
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
  cosmetic_rewards?: CosmeticReward[];
}

interface PackOpeningsViewProps {
  palette: any;
  onShowCard?: (
    card: { name: string; grp_id?: number },
    isCommander?: boolean,
    list?: any[]
  ) => void;
  onOpenCosmetic?: (target: CosmeticRewardFocusTarget) => void;
}

type HistoryEntry =
  | { kind: 'pack'; key: string; timestamp: string; opening: PackOpening }
  | {
      kind: 'reward-day';
      key: string;
      dayKey: string;
      dateLabel: string;
      timestamp: string;
      rewards: PackOpening[];
    };

type TimeRange = '7d' | '30d' | '90d' | '1y' | 'all';
type GroupBy = 'day' | 'week' | 'month' | 'year';

const RARITY: Record<number, { label: string; color: string }> = {
  1: { label: 'Land', color: '#9CA3AF' },
  2: { label: 'Common', color: '#E5E7EB' },
  3: { label: 'Uncommon', color: '#CBD5E1' },
  4: { label: 'Rare', color: '#D4AF37' },
  5: { label: 'Mythic', color: '#F97316' },
};

// Subtle rarity borders for history card tiles; commons/lands keep the default.
const rarityCardBorderClass = (rarity?: number): string => {
  if (rarity === 5) return 'border-orange-500/35';
  if (rarity === 4) return 'border-amber-400/35';
  if (rarity === 3) return 'border-sky-400/35';
  return 'border-white/10';
};

// History card strips read left-to-right: mythics, rares, uncommons, then commons.
const sortCardsByRarity = (cards: PackCard[]): PackCard[] =>
  [...cards].sort((a, b) => (b.rarity || 0) - (a.rarity || 0));

const WHEEL_REWARD_LABELS: Record<string, string> = {
  uncommon_wildcard: 'Uncommon Wildcard',
  rare_wildcard: 'Rare Wildcard',
  mythic_wildcard: 'Mythic Wildcard',
  rare_or_mythic_wildcard: 'Rare/Mythic Wildcard',
  common_wildcard: 'Common Wildcard',
};

const REWARD_PURPLE = '#A855F7';
const PACK_PURPLE_HUE_MIN = 245;
const PACK_PURPLE_HUE_MAX = 330;

const hexToHsl = (hex: string): [number, number, number] | null => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return null;
  const r = parseInt(m[1], 16) / 255;
  const g = parseInt(m[2], 16) / 255;
  const b = parseInt(m[3], 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  return [h, s * 100, l * 100];
};

const hslToHex = (h: number, sPct: number, lPct: number): string => {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0'))
      .join('')
  );
};

/**
 * Set themes come from the same engine as the Mastery Pass widgets. Purple is
 * reserved for In-Game Rewards in the Packs & Rewards chart, so nudge any
 * purple-range set accent just outside the reserved band.
 */
const reserveRewardPurple = (hex: string): string => {
  const hsl = hexToHsl(hex);
  if (!hsl) return hex;
  const [h, s, l] = hsl;
  if (s < 18 || h < PACK_PURPLE_HUE_MIN || h > PACK_PURPLE_HUE_MAX) return hex;
  const mid = (PACK_PURPLE_HUE_MIN + PACK_PURPLE_HUE_MAX) / 2;
  const targetHue =
    h < mid ? PACK_PURPLE_HUE_MIN - 15 : PACK_PURPLE_HUE_MAX + 15;
  return hslToHex((targetHue + 360) % 360, s, l);
};

const formatPackUnits = (units: number): string => {
  if (!Number.isFinite(units) || units <= 0) return '0';
  const rounded = Math.round(units * 1000) / 1000;
  return rounded % 1 === 0 ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
};

const COSMETIC_KIND_LABELS: Record<string, string> = {
  style: 'Card Style',
  pet: 'Companion',
  sleeve: 'Card Sleeve',
  avatar: 'Avatar',
  title: 'Title',
  emote: 'Sticker / Emote',
};

const cosmeticKindLabel = (kind: string): string =>
  COSMETIC_KIND_LABELS[kind] || kind.replace(/[_.]/g, ' ');

const humanizeCosmeticId = (itemId: string): string => {
  const cleaned = itemId
    .replace(/^catalog:[a-z]+:/i, '')
    .replace(/^Avatar_(Basic_|Portrait_|Standard_)?/i, '')
    .replace(/^Card[Bb]ack_/, '')
    .replace(/^Phrase_Basic_/, '')
    .replace(/^Phrase_/, '')
    .replace(/^(Sticker_|Achievements_|Title_)/, '')
    .replace(/[_.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return cleaned || itemId;
};

const renderCosmeticKindIcon = (kind: string) => {
  if (kind === 'style') return <Palette className="w-4 h-4" />;
  if (kind === 'pet') return <PawPrint className="w-4 h-4" />;
  if (kind === 'sleeve') return <Layers className="w-4 h-4" />;
  if (kind === 'avatar') return <User className="w-4 h-4" />;
  if (kind === 'title') return <Tag className="w-4 h-4" />;
  if (kind === 'emote') return <MessageSquare className="w-4 h-4" />;
  return <Sparkles className="w-4 h-4" />;
};

const RARITY_BREAKDOWN = [
  { key: 'common', label: 'Commons', color: '#94A3B8' },
  { key: 'uncommon', label: 'Uncommons', color: '#38BDF8' },
  { key: 'rare', label: 'Rares', color: '#D4AF37' },
  { key: 'mythic', label: 'Mythic Rares', color: '#F97316' },
  { key: 'wildcard', label: 'Wildcards', color: '#C084FC' },
] as const;

const WILDCARD_ORDER: WildcardRarity[] = ['mythic', 'rare', 'uncommon', 'common'];
const WILDCARD_LABELS: Record<WildcardRarity, string> = {
  common: 'Common WC',
  uncommon: 'Uncommon WC',
  rare: 'Rare WC',
  mythic: 'Mythic WC',
};
const WILDCARD_COLORS: Record<WildcardRarity, string> = {
  common: '#CBD5E1',
  uncommon: '#38BDF8',
  rare: '#F59E0B',
  mythic: '#F97316',
};

const isRewardOpening = (o: PackOpening) => o.pack_kind === 'reward';

const normalizeWildcards = (wc?: Record<string, number> | null): Record<WildcardRarity, number> => {
  const out: Record<WildcardRarity, number> = { common: 0, uncommon: 0, rare: 0, mythic: 0 };
  if (!wc) return out;
  for (const [k, raw] of Object.entries(wc)) {
    const n = Number(raw) || 0;
    if (n <= 0) continue;
    const low = k.toLowerCase();
    if (low.includes('mythic')) out.mythic += n;
    else if (low.includes('rare')) out.rare += n;
    else if (low.includes('uncommon')) out.uncommon += n;
    else if (low.includes('common')) out.common += n;
  }
  return out;
};

const sumWildcards = (wc: Record<WildcardRarity, number>) =>
  wc.common + wc.uncommon + wc.rare + wc.mythic;

/**
 * Separate in-pack wildcards (which occupy one of the 8 booster slots) from
 * wildcard wheel rewards (bonus wildcards outside the 8 slots). For In-Game
 * Rewards (`pack_kind === 'reward'`), all wildcards are direct reward grants.
 */
const inPackWildcardsOf = (o: PackOpening): Record<WildcardRarity, number> => {
  const total = normalizeWildcards(o.wildcards);
  if (isRewardOpening(o)) return total;
  const wheel: Record<WildcardRarity, number> = { common: 0, uncommon: 0, rare: 0, mythic: 0 };
  for (const w of o.wheel_rewards || []) {
    const c = Number(w.count) || 1;
    const r = (w.reward || '').toLowerCase();
    if (r.startsWith('mythic')) wheel.mythic += c;
    else if (r.startsWith('rare')) wheel.rare += c;
    else if (r.startsWith('uncommon')) wheel.uncommon += c;
    else if (r.startsWith('common')) wheel.common += c;
  }
  return {
    common: Math.max(0, total.common - wheel.common),
    uncommon: Math.max(0, total.uncommon - wheel.uncommon),
    rare: Math.max(0, total.rare - wheel.rare),
    mythic: Math.max(0, total.mythic - wheel.mythic),
  };
};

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

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const localDayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const formatHistoryDay = (d: Date): string =>
  `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const ordinalDay = (day: number): string => {
  const rem100 = day % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1: return `${day}st`;
    case 2: return `${day}nd`;
    case 3: return `${day}rd`;
    default: return `${day}th`;
  }
};
const formatHistoryDayHeading = (d: Date): string =>
  `${WEEKDAYS[d.getDay()]}, ${ordinalDay(d.getDate())} ${MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`;

const bucketLabel = (d: Date, group: GroupBy): string => {
  if (group === 'day') return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
  if (group === 'week') {
    const mon = startOfBucket(d, 'week');
    const sun = new Date(mon);
    sun.setDate(sun.getDate() + 6);
    if (mon.getMonth() === sun.getMonth()) {
      return `${mon.getDate()}–${sun.getDate()} ${SHORT_MONTHS[sun.getMonth()]}`;
    }
    return `${mon.getDate()}–${sun.getDate()} ${SHORT_MONTHS[sun.getMonth()]}`;
  }
  if (group === 'month') return `${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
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

const packCountOf = (o: PackOpening) => (isRewardOpening(o) ? 0 : Math.max(1, o.pack_count || 1));
const cardsOpenedOf = (o: PackOpening) => {
  const inPackWc = sumWildcards(inPackWildcardsOf(o));
  const count = o.cards_opened_count && o.cards_opened_count > 0 ? o.cards_opened_count : 0;
  if (isRewardOpening(o)) {
    return Math.max(count, o.cards.length + inPackWc);
  }
  // Every Arena booster always contains 8 cards/slots. Memory captures only
  // expose newly-added cards + wildcards, so never report fewer than 8 per pack.
  return Math.max(packCountOf(o) * 8, count, o.cards.length + inPackWc);
};
/** Number of reward items (cards, in-pack wildcards, and cosmetics) in a reward row. */
const rewardItemsOf = (o: PackOpening) =>
  isRewardOpening(o) ? cardsOpenedOf(o) + (o.cosmetic_rewards?.length || 0) : 0;
const duplicateCountOf = (o: PackOpening) => {
  if (isRewardOpening(o)) {
    return o.cards.filter((c) => !c.added_to_inventory).length;
  }
  const inPackWc = sumWildcards(inPackWildcardsOf(o));
  const unknown = Math.max(0, cardsOpenedOf(o) - (o.cards.length + inPackWc));
  return unknown + o.cards.filter((c) => !c.added_to_inventory).length;
};
/**
 * Count known cards + in-pack/reward wildcards, then infer the rarity slots of
 * unlogged duplicates for booster packs using the standard 8-card Arena pack
 * layout (5 common-slot incl. basic lands, 2 uncommons, 1 rare/mythic).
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
  const wildcards = sumWildcards(inPackWildcardsOf(o));
  if (isRewardOpening(o)) {
    return { commons, uncommons, rares, mythics, wildcards };
  }
  const expectedTotal = packs * 8;
  const missing = Math.max(0, expectedTotal - (commons + uncommons + rares + mythics + wildcards));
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
    wildcards,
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
  <div className="border border-white/10 rt-panel p-4 min-h-[112px] flex items-center gap-4 min-w-0">
    <WildcardLotusCard rarity={rarity} size="xl" />
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-sans font-bold uppercase tracking-wider" style={{ color }}>{title}</span>
        <span className="text-base font-mono font-bold tabular-nums" style={{ color }}>{filled} / 6</span>
      </div>
      <div className="mt-2.5 flex items-center gap-1.5">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex-1 h-3.5 border"
            style={{
              backgroundColor: idx < filled ? color : 'rgba(255,255,255,0.04)',
              borderColor: idx < filled ? color : 'rgba(255,255,255,0.12)',
            }}
          />
        ))}
      </div>
      <div className="mt-2 text-[10px] font-sans text-neutral-400 flex justify-between gap-2">
        <span className="truncate">{subtitle} · Next: {nextLabel}</span>
        <span className="shrink-0 font-mono font-semibold" style={{ color }}>{pipsAway} away</span>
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
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-2.5">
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
      <div className="border border-purple-500/30 rt-panel p-4 min-h-[112px] flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-sans font-bold uppercase tracking-wider text-purple-300">
            {vaultPct >= 100 ? <Unlock className="w-5 h-5 text-amber-300" /> : <Lock className="w-5 h-5 text-purple-400" />}
            Vault Progress
          </span>
          <span className="text-base font-mono font-bold text-purple-200 tabular-nums">{vaultPct.toFixed(1)}%</span>
        </div>
        <div className="mt-2 h-5 relative overflow-hidden rt-panel-inset border border-purple-900">
          <div
            className="h-full bg-gradient-to-r from-purple-800 via-fuchsia-600 to-amber-400 transition-all"
            style={{ width: `${vaultBarPct}%` }}
          />
          <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-white/85">
            {vaultBarPct.toFixed(1)}% to next vault
          </div>
        </div>
        <div className="mt-2 text-[10px] font-sans text-neutral-400 flex items-center justify-between gap-2">
          <span>Duplicate commons/uncommons feed the vault.</span>
          {fullVaults > 0 && (
            <span className="flex items-center gap-1 text-amber-300 font-bold shrink-0">
              <Award className="w-3.5 h-3.5" /> {fullVaults} {fullVaults === 1 ? 'tier' : 'tiers'}
            </span>
          )}
        </div>
      </div>
      <div className="border border-amber-500/30 rt-panel p-4 min-h-[112px] flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-sans font-bold uppercase tracking-wider text-amber-300">
            <span className="ms ms-planeswalker text-lg leading-none" />
            Golden Pack
          </span>
          <span className="text-base font-mono font-bold text-amber-200 tabular-nums">{goldenClamped} / 10</span>
        </div>
        <div className="mt-2 grid grid-cols-10 gap-1">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div
              key={idx}
              className={`h-5 border ${
                idx < goldenClamped
                  ? 'bg-gradient-to-b from-amber-300 to-amber-600 border-amber-200'
                  : 'rt-panel-inset border-white/10'
              }`}
              title={`Golden pack progress ${idx + 1}/10`}
            />
          ))}
        </div>
        <div className="mt-2 text-[10px] font-sans text-neutral-400 flex justify-between">
          <span>6 Rares/Mythics every 10 packs</span>
          <span className="text-amber-400 font-mono font-semibold">{Math.max(0, 10 - goldenClamped)} away</span>
        </div>
      </div>
    </div>
  );
};

export const PackOpeningsView: React.FC<PackOpeningsViewProps> = ({ palette, onShowCard, onOpenCosmetic }) => {
  const [openings, setOpenings] = useState<PackOpening[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'packs' | 'rewards' | 'hits' | 'wildcards' | 'duplicates'>('all');
  const [speciesSet, setSpeciesSet] = useState<string>('all');
  const [selected, setSelected] = useState<PackOpening | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [rarityChartMode, setRarityChartMode] = useState<'bars' | 'line'>('bars');
  const [showWildcardDrilldown, setShowWildcardDrilldown] = useState(false);
  const [pullBreakdownMode, setPullBreakdownMode] = useState<'color' | 'type'>('color');
  const [showMultiColorDrilldown, setShowMultiColorDrilldown] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 5;
  const { economy } = usePlayerEconomy(60000);
  useModalEscape(!!selected, () => setSelected(null), 5);
  const hasLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);
  const [cosmeticLookup, setCosmeticLookup] = useState<Record<string, CosmeticLookupItem>>({});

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

  const cosmeticRewardCount = useMemo(
    () => openings.reduce((sum, o) => sum + (o.cosmetic_rewards?.length || 0), 0),
    [openings]
  );
  useEffect(() => {
    if (cosmeticRewardCount === 0) return;
    let cancelled = false;
    invoke<{ items?: CosmeticLookupItem[] }>('get_cosmetics_inventory')
      .then((res) => {
        if (cancelled || !res?.items) return;
        const map: Record<string, CosmeticLookupItem> = {};
        for (const it of res.items) {
          map[`${it.kind}:${it.item_id}`] = it;
          if (it.kind === 'style' && it.art_id != null) {
            map[`style:${it.art_id}:${it.variant || ''}`] = it;
          }
        }
        setCosmeticLookup(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cosmeticRewardCount]);

  const resolveCosmeticRewardInfo = useCallback(
    (reward: CosmeticReward) => {
      const item =
        cosmeticLookup[`${reward.kind}:${reward.item_id}`] ||
        (reward.kind === 'style' && reward.art_id != null
          ? cosmeticLookup[`style:${reward.art_id}:${reward.variant || ''}`]
          : undefined);
      const name = item?.display_name || reward.name || humanizeCosmeticId(reward.item_id);
      const subtitle = item?.subtitle || cosmeticKindLabel(reward.kind);
      return { item, name, subtitle };
    },
    [cosmeticLookup]
  );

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
    let rewardEvents = 0;
    let rewardItems = 0;
    let cardsOpened = 0;
    let trackedCards = 0;
    let mythics = 0;
    let rares = 0;
    let commons = 0;
    let uncommons = 0;
    let inPackWildcards = 0;
    const wcBreakdown: Record<WildcardRarity, number> = { common: 0, uncommon: 0, rare: 0, mythic: 0 };
    const totalWcBreakdown: Record<WildcardRarity, number> = { common: 0, uncommon: 0, rare: 0, mythic: 0 };
    let vault = 0;
    let gold = 0;
    let gems = 0;
    let wildcards = 0;
    let wheelCount = 0;
    let duplicates = 0;
    let newCards = 0;
    const bySet = new Map<string, { packs: number; mythics: number; rares: number; cards: number }>();
    const colorCounts = { W: 0, U: 0, B: 0, R: 0, G: 0, M: 0, C: 0 };
    const multiColorCounts = new Map<string, number>();
    const typeCounts = { creature: 0, instant: 0, sorcery: 0, artifact: 0, enchantment: 0, planeswalker: 0, land: 0 };
    const rareMythicPulls: Array<{ card: PackCard; timestamp: string }> = [];
    const uncommonPulls: Array<{ card: PackCard; timestamp: string }> = [];
    for (const o of scopedOpenings) {
      const packCount = packCountOf(o);
      const openedCount = cardsOpenedOf(o);
      const isReward = isRewardOpening(o);
      if (isReward) {
        rewardEvents += 1;
        rewardItems += rewardItemsOf(o);
      }
      packs += packCount;
      cardsOpened += openedCount;
      trackedCards += o.cards.length + sumWildcards(inPackWildcardsOf(o));
      vault += o.vault_delta || 0;
      gold += o.gold_awarded || 0;
      gems += o.gems_awarded || 0;
      duplicates += duplicateCountOf(o);
      newCards += o.cards.filter((c) => c.added_to_inventory).length;
      const allWc = normalizeWildcards(o.wildcards);
      wildcards += sumWildcards(allWc);
      totalWcBreakdown.common += allWc.common;
      totalWcBreakdown.uncommon += allWc.uncommon;
      totalWcBreakdown.rare += allWc.rare;
      totalWcBreakdown.mythic += allWc.mythic;
      const inWc = inPackWildcardsOf(o);
      wcBreakdown.common += inWc.common;
      wcBreakdown.uncommon += inWc.uncommon;
      wcBreakdown.rare += inWc.rare;
      wcBreakdown.mythic += inWc.mythic;
      wheelCount += (o.wheel_rewards || []).reduce((a, r) => a + (Number(r.count) || 1), 0);
      const rc = inferredRarityCounts(o);
      commons += rc.commons;
      uncommons += rc.uncommons;
      rares += rc.rares;
      mythics += rc.mythics;
      inPackWildcards += rc.wildcards;
      if (!isReward) {
        const setKey = openingSetCode(o) || 'UNKNOWN';
        const bucket = bySet.get(setKey) || { packs: 0, mythics: 0, rares: 0, cards: 0 };
        bucket.packs += packCount;
        bucket.cards += openedCount;
        bucket.rares += rc.rares;
        bucket.mythics += rc.mythics;
        bySet.set(setKey, bucket);
      }
      for (const c of o.cards) {
        const rawColors = (c.color_identity || c.colors || '').toUpperCase();
        const found = new Set<'W' | 'U' | 'B' | 'R' | 'G'>();
        if (rawColors.includes('W') || rawColors.includes('1')) found.add('W');
        if (rawColors.includes('U') || rawColors.includes('2')) found.add('U');
        if (rawColors.includes('B') || rawColors.includes('3')) found.add('B');
        if (rawColors.includes('R') || rawColors.includes('4')) found.add('R');
        if (rawColors.includes('G') || rawColors.includes('5')) found.add('G');
        if (found.size === 0) colorCounts.C += 1;
        else if (found.size > 1) {
          colorCounts.M += 1;
          const comboKey = (['W', 'U', 'B', 'R', 'G'] as const).filter((ch) => found.has(ch)).join('');
          multiColorCounts.set(comboKey, (multiColorCounts.get(comboKey) || 0) + 1);
        } else {
          const only = Array.from(found)[0];
          colorCounts[only] += 1;
        }

        const tl = (c.card_type || '').toLowerCase();
        if (tl.includes('creature')) typeCounts.creature += 1;
        else if (tl.includes('instant')) typeCounts.instant += 1;
        else if (tl.includes('sorcery')) typeCounts.sorcery += 1;
        else if (tl.includes('planeswalker')) typeCounts.planeswalker += 1;
        else if (tl.includes('enchantment')) typeCounts.enchantment += 1;
        else if (tl.includes('artifact')) typeCounts.artifact += 1;
        else if (tl.includes('land')) typeCounts.land += 1;

        const r = c.rarity || 0;
        if (r >= 4) {
          rareMythicPulls.push({ card: c, timestamp: o.timestamp });
        } else if (r === 3) {
          uncommonPulls.push({ card: c, timestamp: o.timestamp });
        }
      }
    }
    // Weight Top Pulls using 17Lands GIH WR:
    // - Mythics >= 50% (or unrated) lead; Mythics < 50% drop below strong Rares.
    // - Within tiers, higher 17Lands GIH WR always ranks first.
    const pullScore = (c: PackCard): number => {
      const r = c.rarity || 0;
      const wr = typeof c.gih_wr === 'number' && Number.isFinite(c.gih_wr) ? c.gih_wr : null;
      const wrPct = wr != null ? (wr <= 1 ? wr * 100 : wr) : null;
      if (r === 5) {
        if (wrPct != null && wrPct < 50) return 400 + wrPct; // Weak mythic (<50%) yields to strong rares
        return 500 + (wrPct ?? 55);
      }
      if (r === 4) {
        return 400 + (wrPct ?? 52);
      }
      return 300 + (wrPct ?? 50);
    };
    const sortPulls = (a: { card: PackCard; timestamp: string }, b: { card: PackCard; timestamp: string }) =>
      pullScore(b.card) - pullScore(a.card) ||
      Number(Boolean(b.card.is_first)) - Number(Boolean(a.card.is_first)) ||
      b.timestamp.localeCompare(a.timestamp);
    rareMythicPulls.sort(sortPulls);
    uncommonPulls.sort(sortPulls);
    // Never show Commons; only backfill with Uncommons if Rares + Mythics don't fill 12 slots.
    const topPulls =
      rareMythicPulls.length >= 12
        ? rareMythicPulls
        : [...rareMythicPulls, ...uncommonPulls.slice(0, 12 - rareMythicPulls.length)];
    const rarityTracked = commons + uncommons + rares + mythics + inPackWildcards;
    return {
      packs,
      rewardEvents,
      rewardItems,
      cardsOpened,
      trackedCards,
      mythics,
      rares,
      commons,
      uncommons,
      inPackWildcards,
      wcBreakdown,
      totalWcBreakdown,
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
      colorCounts,
      multiColorCombos: Array.from(multiColorCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      typeCounts,
      topPulls,
    };
  }, [scopedOpenings]);

  const chart = useMemo(() => {
    type ChartBucket = {
      key: string;
      label: string;
      packs: number;
      rewardCards: number;
      rares: number;
      mythics: number;
      commons: number;
      uncommons: number;
      wildcards: number;
      cards: number;
      bySet: Record<string, number>;
    };
    const cutoff = rangeStart(timeRange, now);
    const earliestInScope = scopedOpenings.length > 0
      ? new Date(
          scopedOpenings.reduce((min, o) => {
            const t = new Date(o.timestamp).getTime();
            return Number.isFinite(t) && t < min ? t : min;
          }, Number.MAX_SAFE_INTEGER)
        )
      : null;
    let startDate: Date;
    if (earliestInScope && cutoff) {
      // Never pad empty leading buckets before the first real opening in scope.
      const effectiveStart = earliestInScope > cutoff ? earliestInScope : cutoff;
      startDate = startOfBucket(effectiveStart, groupBy);
    } else if (earliestInScope) {
      startDate = startOfBucket(earliestInScope, groupBy);
    } else if (cutoff) {
      startDate = startOfBucket(cutoff, groupBy);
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
      rewardCards: 0,
      rares: 0,
      mythics: 0,
      commons: 0,
      uncommons: 0,
      wildcards: 0,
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
      const bucketStart = startOfBucket(d, groupBy);
      const key = bucketKey(bucketStart, groupBy);
      let entry = map.get(key);
      if (!entry) {
        entry = makeBucket(key, bucketLabel(bucketStart, groupBy));
        map.set(key, entry);
        buckets.push(entry);
      }
      const isReward = isRewardOpening(o);
      entry.cards += cardsOpenedOf(o);
      if (isReward) {
        // In-Game Rewards fill 1/8 of a pack per card/item received.
        entry.rewardCards += rewardItemsOf(o);
      } else {
        const packsForBucket = packCountOf(o);
        const setKey = openingSetCode(o) || 'UNKNOWN';
        entry.packs += packsForBucket;
        entry.bySet[setKey] = (entry.bySet[setKey] || 0) + packsForBucket;
      }
      const rc = inferredRarityCounts(o);
      entry.commons += rc.commons;
      entry.uncommons += rc.uncommons;
      entry.rares += rc.rares;
      entry.mythics += rc.mythics;
      entry.wildcards += rc.wildcards;
    }
    buckets.sort((a, b) => a.key.localeCompare(b.key));
    const maxUnits = Math.max(1, ...buckets.map((b) => b.packs + b.rewardCards / 8));
    return { buckets, maxUnits };
  }, [scopedOpenings, timeRange, groupBy, now]);

  const chartSetCodes = useMemo(() => stats.bySet.map(([code]) => code), [stats.bySet]);
  const setThemes = useSetThemes(chartSetCodes.filter((code) => code !== 'UNKNOWN'));
  const setColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const code of chartSetCodes) {
      if (code === 'UNKNOWN') {
        map[code] = '#64748B';
        continue;
      }
      const theme = setThemes[code];
      map[code] = theme ? reserveRewardPurple(theme.accent) : '#64748B';
    }
    return map;
  }, [chartSetCodes, setThemes]);

  const rarityTotal = stats.commons + stats.uncommons + stats.rares + stats.mythics + stats.inPackWildcards;
  const wcDetailText = WILDCARD_ORDER
    .filter((r) => stats.wcBreakdown[r] > 0)
    .map((r) => `${stats.wcBreakdown[r]} ${WILDCARD_LABELS[r]}`)
    .join(' · ');
  const raritySegments = [
    { ...RARITY_BREAKDOWN[0], count: stats.commons, detail: '' },
    { ...RARITY_BREAKDOWN[1], count: stats.uncommons, detail: '' },
    { ...RARITY_BREAKDOWN[2], count: stats.rares, detail: '' },
    { ...RARITY_BREAKDOWN[3], count: stats.mythics, detail: '' },
    { ...RARITY_BREAKDOWN[4], count: stats.inPackWildcards, detail: wcDetailText },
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
      if (filter === 'packs' && isRewardOpening(o)) return false;
      if (filter === 'rewards' && !isRewardOpening(o)) return false;
      if (filter === 'hits' && !o.cards.some((c) => (c.rarity || 0) >= 4)) return false;
      if (filter === 'wildcards' && sumWildcards(normalizeWildcards(o.wildcards)) === 0) return false;
      if (filter === 'duplicates' && duplicateCountOf(o) === 0) return false;
      if (!q) return true;
      return (
        (o.set_name || o.set_code || '').toLowerCase().includes(q) ||
        (o.pack_id || '').toLowerCase().includes(q) ||
        o.cards.some((c) => (c.name || '').toLowerCase().includes(q)) ||
        (o.cosmetic_rewards || []).some((c) => {
          const info = resolveCosmeticRewardInfo(c);
          return `${info.name} ${c.item_id} ${cosmeticKindLabel(c.kind)}`
            .toLowerCase()
            .includes(q);
        })
      );
    });
  }, [openings, search, filter, speciesSet, timeRange, now, resolveCosmeticRewardInfo]);

  const historyEntries = useMemo<HistoryEntry[]>(() => {
    const entries: HistoryEntry[] = [];
    const rewardGroups = new Map<
      string,
      { dayKey: string; dateLabel: string; timestamp: number; rewards: PackOpening[] }
    >();
    for (const o of filtered) {
      if (isRewardOpening(o)) {
        const d = new Date(o.timestamp);
        const valid = !Number.isNaN(d.getTime());
        const dayDate = valid ? d : new Date(0);
        const dayKey = localDayKey(dayDate);
        let group = rewardGroups.get(dayKey);
        if (!group) {
          group = {
            dayKey,
            dateLabel: formatHistoryDay(dayDate),
            timestamp: valid ? d.getTime() : 0,
            rewards: [],
          };
          rewardGroups.set(dayKey, group);
        }
        group.rewards.push(o);
        if (valid && d.getTime() > group.timestamp) group.timestamp = d.getTime();
      } else {
        entries.push({ kind: 'pack', key: `pack-${o.id}`, timestamp: o.timestamp, opening: o });
      }
    }
    for (const group of rewardGroups.values()) {
      const rewards = [...group.rewards].sort(
        (a, b) => (b.timestamp || '').localeCompare(a.timestamp || '') || b.id - a.id
      );
      entries.push({
        kind: 'reward-day',
        key: `reward-${group.dayKey}`,
        dayKey: group.dayKey,
        dateLabel: group.dateLabel,
        timestamp: new Date(group.timestamp || 0).toISOString(),
        rewards,
      });
    }
    entries.sort((a, b) => {
      const ta = Date.parse(a.timestamp);
      const tb = Date.parse(b.timestamp);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return entries;
  }, [filtered]);

  const totalHistoryPages = Math.max(1, Math.ceil(historyEntries.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const historyPageEntries = useMemo(
    () => historyEntries.slice((safeHistoryPage - 1) * HISTORY_PAGE_SIZE, safeHistoryPage * HISTORY_PAGE_SIZE),
    [historyEntries, safeHistoryPage]
  );

  useEffect(() => {
    setHistoryPage(1);
  }, [search, filter, speciesSet, timeRange]);

  const boosters = economy?.boosters || [];
  const totalUnopened = boosters.reduce((sum, b) => sum + (b.count || 0), 0);
  const accent = palette?.accent || '#A855F7';

  const renderViewTabs = () => (
    <div className="rt-panel-inset flex items-center gap-1 border border-white/10 p-0.5 flex-wrap">
      <button
        type="button"
        onClick={() => setShowHistory(false)}
        className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider border rounded-none transition-colors cursor-pointer ${
          !showHistory
            ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 shadow-sm'
            : 'rt-tab-unselected border'
        }`}
      >
        <BoosterPackGlyph className="w-4 h-4" />
        <span>Pack Openings</span>
      </button>
      <button
        type="button"
        onClick={() => setShowHistory(true)}
        className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-sans font-bold uppercase tracking-wider border rounded-none transition-colors cursor-pointer ${
          showHistory
            ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 shadow-sm'
            : 'rt-tab-unselected border'
        }`}
        title="View full Pack Opening & Card Reward History"
      >
        <RewardHistoryGlyph className="w-4 h-4" />
        <span>Pack &amp; Card Reward History</span>
        <span className={`font-mono text-[11px] tabular-nums ${showHistory ? 'text-amber-300/90' : 'text-neutral-500'}`}>
          ({openings.length})
        </span>
      </button>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 px-8 py-4 overflow-hidden select-none">
      <div className="flex items-center justify-between pb-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <BoosterPackGlyph className="w-6 h-6" style={{ color: accent }} />
          <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            PACKS &amp; REWARDS
          </h1>
          <span className="text-xs text-neutral-400 font-sans ml-2">
            ({stats.packs.toLocaleString()} packs · {stats.rewardItems.toLocaleString()} rewards · {stats.cardsOpened.toLocaleString()} cards · {stats.mythics} mythics)
          </span>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider bg-transparent hover:bg-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
          title="Refresh packs & rewards"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 flex flex-col gap-3">
        {/* Unopened packs */}
        <div className="border border-white/10 rt-panel p-3.5 shrink-0">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <span className="text-xs font-sans font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
              <Package className="w-4 h-4 text-amber-400" /> Unopened Packs
              <span className="text-neutral-500 font-mono font-normal">({totalUnopened})</span>
            </span>
            <span className="text-[10px] font-mono text-neutral-500 uppercase">Available in MTG Arena client</span>
          </div>
          {totalUnopened === 0 ? (
            <div className="py-3 border border-dashed border-white/10 flex items-center justify-center gap-2 text-neutral-500">
              <Package className="w-4 h-4 opacity-40" />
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
          <div className="py-16 text-center space-y-3 border border-white/10 rt-panel">
            <div className="w-14 h-14 rt-panel-elevated border border-white/10 flex items-center justify-center text-neutral-500 mx-auto">
              <Package className="w-6 h-6 opacity-50" />
            </div>
            <h3 className="text-lg font-display font-bold tracking-wide uppercase text-white">
              No Packs or Rewards Tracked Yet
            </h3>
            <p className="text-xs font-sans text-neutral-400 max-w-xl mx-auto leading-relaxed">
              Booster openings and in-game card rewards (Mastery Track, daily wins, and events) are captured
              automatically from live memory inventory updates on Linux, and booster openings from MTGA's{' '}
              <span className="font-mono text-neutral-200">CrackBoostersV3</span> log when available. Open a pack or
              claim a reward while Rhystic is running and it will appear here.
            </p>
          </div>
        ) : !showHistory ? (
          <>
            {/* Unified Pack Openings analytics block (fills remaining viewport height) */}
            <div className="border border-white/10 rt-panel flex-1 flex flex-col min-h-0">
              {/* Tab selector + shared range filter */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 flex-wrap">
                {renderViewTabs()}
                <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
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
                      onClick={() => {
                        setTimeRange(id);
                        if (id === '90d') setGroupBy('week');
                        else if (id === '1y') setGroupBy('month');
                        else if (id === '7d' || id === '30d') setGroupBy('day');
                      }}
                      className={`px-2.5 py-1 border rounded-none text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                        timeRange === id ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 font-bold' : 'rt-tab-unselected'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {/* 4 Visual Telemetry Cards (replaces 15-cell plain text grid) */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-px bg-white/10">
                {/* 1. Packs & Cards + New/Dup/WC Ratio Bar */}
                {(() => {
                  const total = Math.max(1, stats.cardsOpened);
                  const newPct = (stats.newCards / total) * 100;
                  const dupPct = (stats.duplicates / total) * 100;
                  const wcPct = (stats.inPackWildcards / total) * 100;
                  return (
                    <div className="rt-panel-elevated p-4 flex flex-col justify-between gap-3 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-amber-400" /> Packs &amp; Cards
                          </div>
                          <div className="mt-1 flex items-baseline gap-2.5 flex-wrap">
                            <span className="text-2xl font-mono font-bold text-amber-400 tabular-nums leading-none">
                              {stats.packs.toLocaleString()}
                            </span>
                            <span className="text-[11px] font-mono text-neutral-400">
                              {stats.packs === 1 ? 'pack' : 'packs'} · <strong className="text-neutral-200">{stats.cardsOpened.toLocaleString()}</strong> cards
                            </span>
                          </div>
                        </div>
                        {stats.rewardEvents > 0 && (
                          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 border border-emerald-400/40 bg-emerald-500/10 text-emerald-200 shrink-0">
                            +{stats.rewardEvents} IGR
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="h-2.5 w-full flex rt-panel-inset border border-white/10 overflow-hidden">
                          {newPct > 0 && <div className="h-full bg-emerald-400" style={{ width: `${newPct}%` }} title={`New Cards: ${stats.newCards} (${newPct.toFixed(1)}%)`} />}
                          {wcPct > 0 && <div className="h-full bg-purple-400" style={{ width: `${wcPct}%` }} title={`In-Pack Wildcards: ${stats.inPackWildcards} (${wcPct.toFixed(1)}%)`} />}
                          {dupPct > 0 && <div className="h-full bg-slate-500" style={{ width: `${dupPct}%` }} title={`Duplicates: ${stats.duplicates} (${dupPct.toFixed(1)}%)`} />}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                          <span className="text-emerald-300">{stats.newCards} new</span>
                          <span className="text-slate-400">{stats.duplicates} dup ({stats.duplicateRate.toFixed(0)}%)</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* 2. Rare & Mythic Hit Rate */}
                {(() => {
                  const expectedMythicPerPack = 14.3; // ~1 in 7 Arena packs
                  const mythicGaugePct = Math.min(100, (stats.mythicRate / 30) * 100);
                  const expectedMarkerPct = Math.min(100, (expectedMythicPerPack / 30) * 100);
                  return (
                    <div className="rt-panel-elevated p-4 flex flex-col justify-between gap-3 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-amber-300/90 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-orange-400" /> Rare &amp; Mythic Luck
                          </div>
                          <div className="mt-1 flex items-baseline gap-3 flex-wrap">
                            <span className="text-2xl font-mono font-bold text-amber-300 tabular-nums leading-none">
                              {stats.rares}
                              <span className="text-[11px] font-normal text-amber-300/70 ml-1">R ({stats.rarePct.toFixed(1)}%)</span>
                            </span>
                            <span className="text-2xl font-mono font-bold text-orange-400 tabular-nums leading-none">
                              {stats.mythics}
                              <span className="text-[11px] font-normal text-orange-400/70 ml-1">M ({stats.mythicPct.toFixed(1)}%)</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="relative h-2.5 w-full rt-panel-inset border border-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-amber-400 to-orange-500"
                            style={{ width: `${mythicGaugePct}%` }}
                            title={`Mythic / Pack: ${stats.mythicRate.toFixed(1)}%`}
                          />
                          <div
                            className="absolute top-0 bottom-0 w-[2px] bg-white/70"
                            style={{ left: `${expectedMarkerPct}%` }}
                            title="Expected Arena Mythic rate (~14.3% / pack)"
                          />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                          <span className="text-orange-300">Mythic/Pack: {stats.mythicRate.toFixed(1)}%</span>
                          <span className="text-neutral-500">Avg ~14.3%</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* 3. Wildcards Pulled (4 Mini Lotus Icons + Counts) */}
                <div className="rt-panel-elevated p-4 flex flex-col justify-between gap-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-400" /> Wildcards Earned
                    </div>
                    <span className="text-xs font-mono font-bold text-purple-200 tabular-nums">
                      {stats.wildcards} total{stats.wheelCount > 0 ? ` (${stats.wheelCount} wheel)` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['common', 'uncommon', 'rare', 'mythic'] as WildcardRarity[]).map((r) => (
                      <div key={r} className="flex flex-col items-center justify-center rt-panel-inset border border-white/10 py-1.5 px-1">
                        <WildcardLotusCard rarity={r} size="sm" />
                        <span
                          className="mt-1 text-xs font-mono font-bold tabular-nums leading-none"
                          style={{ color: WILDCARD_COLORS[r] }}
                        >
                          {stats.totalWcBreakdown[r]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4. Vault, Gems & Logged Coverage */}
                {(() => {
                  const coveragePct = stats.cardsOpened > 0 ? Math.min(100, (stats.trackedCards / stats.cardsOpened) * 100) : 0;
                  return (
                    <div className="rt-panel-elevated p-4 flex flex-col justify-between gap-3 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-fuchsia-300 flex items-center gap-1.5">
                            <Gem className="w-3.5 h-3.5 text-fuchsia-400" /> Vault &amp; Economy
                          </div>
                          <div className="mt-1 flex items-baseline gap-3 flex-wrap">
                            <span className="text-2xl font-mono font-bold text-purple-300 tabular-nums leading-none">
                              +{stats.vault.toFixed(1)}%
                              <span className="text-[10px] font-normal text-neutral-500 ml-1">vault</span>
                            </span>
                            <span className="text-lg font-mono font-bold text-fuchsia-300 tabular-nums leading-none">
                              {stats.gems.toLocaleString()}
                              <span className="text-[10px] font-normal text-neutral-500 ml-1">gems</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="h-2.5 w-full rt-panel-inset border border-white/10 overflow-hidden">
                          <div className="h-full bg-sky-400/80" style={{ width: `${coveragePct}%` }} />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                          <span className="text-sky-300">Logged: {stats.trackedCards} / {stats.cardsOpened}</span>
                          <span className="text-neutral-500">{coveragePct.toFixed(0)}%</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Stacked set chart + rarity bar + by-set/top-pulls sidebar */}
              <div className="grid grid-cols-1 xl:grid-cols-3 border-t border-white/10 flex-1 min-h-0">
                <div className="xl:col-span-2 p-4 min-w-0 flex flex-col gap-4 min-h-0">
                  <div className="flex-1 flex flex-col min-h-[250px]">
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-2 shrink-0">
                    <div>
                      <div className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">Packs &amp; Rewards Over Time</div>
                      <div className="text-[10px] font-sans text-neutral-500">Each bar is segmented by set; in-game rewards fill 1/8 pack per card in purple.</div>
                    </div>
                    <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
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
                          className={`px-2.5 py-1 border rounded-none text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors ${
                            groupBy === id ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 font-bold' : 'rt-tab-unselected'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {chart.buckets.length === 0 ? (
                    <div className="py-16 text-center text-xs font-sans text-neutral-500">No pack openings or rewards in this range.</div>
                  ) : (
                    <div className="relative flex-1 min-h-[190px] flex items-end gap-3 border-b border-white/10 pb-6 pt-5 overflow-x-auto custom-scrollbar">
                      {chart.buckets.map((b, idx) => {
                        const rewardUnits = b.rewardCards / 8;
                        const totalUnits = b.packs + rewardUnits;
                        const heightPct = totalUnits > 0 ? Math.max(2, (totalUnits / chart.maxUnits) * 100) : 0;
                        const showLabel = chart.buckets.length <= 14 || idx % Math.ceil(chart.buckets.length / 10) === 0;
                        const setEntries = Object.entries(b.bySet)
                          .filter(([, count]) => count > 0)
                          .sort((a, c) => c[1] - a[1]);
                        const breakdown = setEntries.map(([code, count]) => `${code}: ${count}`).join(' · ');
                        const rewardBreakdown =
                          b.rewardCards > 0
                            ? ` + ${b.rewardCards} reward ${b.rewardCards === 1 ? 'item' : 'items'}`
                            : '';
                        return (
                          <div key={b.key} className="flex-1 min-w-[40px] max-w-[90px] h-full flex flex-col items-center justify-end relative group">
                            {totalUnits > 0 && (
                              <span className="mb-1 w-full flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 px-0.5 text-[10px] font-mono font-bold text-neutral-300 tabular-nums leading-none">
                                {b.packs > 0 && (
                                  <span className="inline-flex items-center gap-0.5 whitespace-nowrap" title={`${b.packs} ${b.packs === 1 ? 'pack' : 'packs'}`}>
                                    {b.packs}
                                    <BoosterPackGlyph className="w-2.5 h-2.5 text-neutral-300" />
                                  </span>
                                )}
                                {b.rewardCards > 0 && (
                                  <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-purple-200" title={`${b.rewardCards} ${b.rewardCards === 1 ? 'reward' : 'rewards'}`}>
                                    {b.rewardCards}
                                    <span className="ms ms-ability-constellation text-[10px] leading-none text-purple-300" />
                                  </span>
                                )}
                              </span>
                            )}
                            {totalUnits > 0 ? (
                              <div
                                className="w-full max-w-[56px] flex flex-col-reverse transition-all"
                                style={{ height: `${heightPct}%` }}
                                title={`${b.label}: ${b.packs} ${b.packs === 1 ? 'pack' : 'packs'}${rewardBreakdown}${breakdown ? ` · ${breakdown}` : ''} · ${b.rares} rares · ${b.mythics} mythics · ${b.cards} cards`}
                              >
                                {setEntries.map(([code, count]) => (
                                  <div
                                    key={code}
                                    className="w-full min-h-[2px] border-t border-black/25 first:border-t-0"
                                    style={{
                                      flexGrow: count,
                                      flexBasis: 0,
                                      backgroundColor: setColorMap[code] || '#64748B',
                                    }}
                                    title={`${code}: ${count} ${count === 1 ? 'pack' : 'packs'}`}
                                  />
                                ))}
                                {b.rewardCards > 0 && (
                                  <div
                                    className="w-full min-h-[2px] border-t border-black/25"
                                    style={{
                                      flexGrow: rewardUnits,
                                      flexBasis: 0,
                                      backgroundColor: REWARD_PURPLE,
                                    }}
                                    title={`In-Game Rewards: ${b.rewardCards} ${b.rewardCards === 1 ? 'item' : 'items'} (${formatPackUnits(rewardUnits)} pack)`}
                                  />
                                )}
                              </div>
                            ) : (
                              <div className="w-full max-w-[56px] h-[2px] bg-white/10" />
                            )}
                            <span className={`absolute -bottom-5 text-[9px] font-mono text-neutral-400 whitespace-nowrap ${showLabel ? '' : 'invisible'}`}>
                              {b.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {(stats.bySet.length > 0 || stats.rewardEvents > 0) && (
                    <div className="mt-2 flex items-center gap-x-4 gap-y-1 flex-wrap shrink-0">
                      {stats.bySet.map(([code, b]) => (
                        <span key={code} className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-300">
                          <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: setColorMap[code] || '#64748B' }} />
                          {code !== 'UNKNOWN' && <SetSymbol setCode={code} className="text-xs text-neutral-200" />}
                          <span>{code === 'UNKNOWN' ? 'Unknown' : code}</span>
                          <span className="inline-flex items-center gap-1 text-neutral-400 tabular-nums" title={`${b.packs} ${b.packs === 1 ? 'pack' : 'packs'}`}>
                            {b.packs}
                            <BoosterPackGlyph className="w-3 h-3 text-neutral-300" />
                          </span>
                        </span>
                      ))}
                      {stats.rewardEvents > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-purple-200">
                          <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: REWARD_PURPLE }} />
                          <span>In-Game Rewards</span>
                          <span className="inline-flex items-center gap-1 text-purple-200/90 tabular-nums" title={`${stats.rewardItems} ${stats.rewardItems === 1 ? 'reward' : 'rewards'}`}>
                            {stats.rewardItems}
                            <span className="ms ms-ability-constellation text-[11px] leading-none text-purple-300" />
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                  </div>

                  {/* Visual Card Rarity Breakdown (Vertical Bar Chart / Wildcard Drilldown / Over Time Line Graph) */}
                  <div className="pt-4 border-t border-white/10 shrink-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {showWildcardDrilldown && rarityChartMode === 'bars' && (
                          <button
                            type="button"
                            onClick={() => setShowWildcardDrilldown(false)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider border border-purple-400/50 bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 cursor-pointer rounded-none transition-colors"
                          >
                            <ChevronLeft className="w-3 h-3" />
                            <span>Back to Card Rarity Breakdown</span>
                          </button>
                        )}
                        <div>
                          <div className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">
                            {showWildcardDrilldown && rarityChartMode === 'bars' ? 'Wildcard Breakdown' : 'Card Rarity Breakdown'}
                          </div>
                          <div className="text-[10px] font-sans text-neutral-500">
                            {showWildcardDrilldown && rarityChartMode === 'bars'
                              ? `${stats.inPackWildcards} in-pack & reward wildcards`
                              : `${rarityTotal.toLocaleString()} cards & in-pack wildcards accounted · Click Wildcards to inspect`}
                          </div>
                        </div>
                      </div>
                      <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
                        {([
                          ['bars', 'By Rarity'],
                          ['line', 'Over Time'],
                        ] as const).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              setRarityChartMode(id);
                              if (id === 'line') setShowWildcardDrilldown(false);
                            }}
                            className={`px-2.5 py-1 border rounded-none text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors ${
                              rarityChartMode === id ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 font-bold' : 'rt-tab-unselected'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {rarityTotal === 0 ? (
                      <div className="py-12 text-center text-xs font-sans text-neutral-500">No card rarity data in this range.</div>
                    ) : rarityChartMode === 'bars' && showWildcardDrilldown ? (
                      (() => {
                        const wcTotal = Math.max(1, stats.inPackWildcards);
                        const wcBars: Array<{ key: WildcardRarity; label: string; color: string; count: number }> = [
                          { key: 'common', label: 'Common WC', color: WILDCARD_COLORS.common, count: stats.wcBreakdown.common },
                          { key: 'uncommon', label: 'Uncommon WC', color: WILDCARD_COLORS.uncommon, count: stats.wcBreakdown.uncommon },
                          { key: 'rare', label: 'Rare WC', color: WILDCARD_COLORS.rare, count: stats.wcBreakdown.rare },
                          { key: 'mythic', label: 'Mythic WC', color: WILDCARD_COLORS.mythic, count: stats.wcBreakdown.mythic },
                        ];
                        const maxWc = Math.max(1, ...wcBars.map((w) => w.count));
                        return (
                          <div className="h-44 grid grid-cols-4 gap-3 items-end border-b border-white/10 pb-2 pt-2 px-1">
                            {wcBars.map((w) => {
                              const pct = stats.inPackWildcards > 0 ? (w.count / wcTotal) * 100 : 0;
                              const barHeightPct = w.count > 0 ? Math.max(30, Math.round((w.count / maxWc) * 100)) : 0;
                              return (
                                <div
                                  key={w.key}
                                  className="h-full flex flex-col items-center justify-end min-w-0"
                                  title={`${w.label}: ${w.count} (${pct.toFixed(1)}%)`}
                                >
                                  <div className="w-full max-w-[140px] flex-1 flex items-end justify-center relative">
                                    {w.count > 0 ? (
                                      <div
                                        className="w-full min-h-[38px] border border-white/20 flex flex-col items-center justify-center gap-0.5 overflow-hidden"
                                        style={{
                                          height: `${barHeightPct}%`,
                                          backgroundColor: w.color,
                                        }}
                                      >
                                        <span className="ms ms-planeswalker text-base leading-none text-neutral-950/90" />
                                        <span className="text-xs font-mono font-bold tabular-nums leading-none text-neutral-950/90">
                                          {w.count.toLocaleString()}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="w-full h-[2px] bg-white/10" />
                                    )}
                                  </div>
                                  <div className="mt-2 text-[10px] font-mono uppercase tracking-wider text-neutral-300 truncate max-w-full flex items-center gap-1.5">
                                    <span>{w.label}</span>
                                    <span className="text-neutral-500 tabular-nums">{pct.toFixed(1)}%</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()
                    ) : rarityChartMode === 'bars' ? (
                      (() => {
                        const maxCount = Math.max(1, ...raritySegments.map((s) => s.count));
                        return (
                          <div className="h-44 grid grid-cols-5 gap-3 items-end border-b border-white/10 pb-2 pt-2 px-1">
                            {raritySegments.map((seg) => {
                              const pct = rarityTotal > 0 ? (seg.count / rarityTotal) * 100 : 0;
                              const barHeightPct = seg.count > 0 ? Math.max(30, Math.round((seg.count / maxCount) * 100)) : 0;
                              const isWc = seg.key === 'wildcard';
                              const inner = (
                                <>
                                  <div className="w-full max-w-[140px] flex-1 flex items-end justify-center relative">
                                    {seg.count > 0 ? (
                                      <div
                                        className={`w-full min-h-[38px] border flex flex-col items-center justify-center gap-0.5 overflow-hidden ${
                                          isWc ? 'border-purple-300/60 group-hover:brightness-110 transition-all' : 'border-white/20'
                                        }`}
                                        style={{
                                          height: `${barHeightPct}%`,
                                          backgroundColor: seg.color,
                                        }}
                                      >
                                        <span className="ms ms-planeswalker text-base leading-none text-neutral-950/90" />
                                        <span className="text-xs font-mono font-bold tabular-nums leading-none text-neutral-950/90">
                                          {seg.count.toLocaleString()}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="w-full h-[2px] bg-white/10" />
                                    )}
                                  </div>
                                  <div className={`mt-2 text-[10px] font-mono uppercase tracking-wider truncate max-w-full flex items-center gap-1.5 ${isWc ? 'text-purple-200 underline decoration-purple-400/50 underline-offset-2' : 'text-neutral-300'}`}>
                                    <span>{seg.label}</span>
                                    <span className="text-neutral-500 tabular-nums no-underline">{pct.toFixed(1)}%</span>
                                  </div>
                                </>
                              );
                              return isWc ? (
                                <button
                                  key={seg.key}
                                  type="button"
                                  onClick={() => setShowWildcardDrilldown(true)}
                                  className="h-full flex flex-col items-center justify-end min-w-0 cursor-pointer group rounded-none"
                                  title={`${seg.label}: ${seg.count} (${pct.toFixed(1)}%)${seg.detail ? ` — ${seg.detail}` : ''} · Click to inspect Wildcard Breakdown`}
                                >
                                  {inner}
                                </button>
                              ) : (
                                <div
                                  key={seg.key}
                                  className="h-full flex flex-col items-center justify-end min-w-0"
                                  title={`${seg.label}: ${seg.count} (${pct.toFixed(1)}%)`}
                                >
                                  {inner}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()
                    ) : (
                      (() => {
                        const buckets = chart.buckets;
                        const maxVal = Math.max(
                          1,
                          ...buckets.flatMap((b) => [b.commons, b.uncommons, b.rares, b.mythics, b.wildcards])
                        );
                        const W = 640;
                        const H = 180;
                        const padX = 28;
                        const padY = 18;
                        const xFor = (i: number) =>
                          buckets.length <= 1
                            ? W / 2
                            : padX + (i / (buckets.length - 1)) * (W - padX * 2);
                        const yFor = (v: number) => H - padY - (v / maxVal) * (H - padY * 2);
                        const series = [
                          { key: 'commons', label: 'Commons', color: '#94A3B8' },
                          { key: 'uncommons', label: 'Uncommons', color: '#38BDF8' },
                          { key: 'rares', label: 'Rares', color: '#D4AF37' },
                          { key: 'mythics', label: 'Mythics', color: '#F97316' },
                          { key: 'wildcards', label: 'Wildcards', color: '#C084FC' },
                        ] as const;
                        return (
                          <div>
                            <div className="w-full h-44 border border-white/10 rt-panel-inset p-2">
                              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
                                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                                  const y = H - padY - t * (H - padY * 2);
                                  return (
                                    <line
                                      key={t}
                                      x1={padX}
                                      y1={y}
                                      x2={W - padX}
                                      y2={y}
                                      stroke="rgba(255,255,255,0.06)"
                                      strokeWidth="1"
                                    />
                                  );
                                })}
                                {series.map((s) => {
                                  const pts = buckets.map((b, i) => `${xFor(i)},${yFor(b[s.key])}`).join(' ');
                                  return (
                                    <g key={s.key}>
                                      {buckets.length > 1 && (
                                        <polyline
                                          fill="none"
                                          stroke={s.color}
                                          strokeWidth="2.2"
                                          points={pts}
                                        />
                                      )}
                                      {buckets.map((b, i) => (
                                        <circle
                                          key={`${s.key}-${b.key}`}
                                          cx={xFor(i)}
                                          cy={yFor(b[s.key])}
                                          r="3.5"
                                          fill={s.color}
                                        >
                                          <title>{`${b.label} · ${s.label}: ${b[s.key]}`}</title>
                                        </circle>
                                      ))}
                                    </g>
                                  );
                                })}
                              </svg>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-x-4 gap-y-1 flex-wrap">
                                {series.map((s) => (
                                  <span key={s.key} className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-300">
                                    <span className="w-3 h-0.5 shrink-0" style={{ backgroundColor: s.color }} />
                                    {s.label}
                                  </span>
                                ))}
                              </div>
                              <div className="flex items-center gap-3 text-[9px] font-mono text-neutral-500">
                                {buckets.length > 0 && <span>{buckets[0].label}</span>}
                                {buckets.length > 1 && <span>→ {buckets[buckets.length - 1].label}</span>}
                              </div>
                            </div>
                          </div>
                        );
                      })()
                    )}
                  </div>

                  {/* 3rd Visual Section: Pulls by Color Identity / Multicolor Drilldown / Card Type */}
                  <div className="pt-4 border-t border-white/10 shrink-0">
                    {(() => {
                      const MANA_HEX: Record<string, string> = {
                        W: '#E2D7B5',
                        U: '#4A7FA3',
                        B: '#8a719d',
                        R: '#B8503A',
                        G: '#4A7856',
                      };
                      const MANA_GLYPH: Record<string, string> = {
                        W: 'ms-w',
                        U: 'ms-u',
                        B: 'ms-b',
                        R: 'ms-r',
                        G: 'ms-g',
                        C: 'ms-c',
                      };
                      const VINTAGE_GOLD_FOIL =
                        'linear-gradient(135deg, #8F6B24 0%, #C59B38 26%, #F6E39C 48%, #D4AF37 64%, #9A7428 84%, #C9A23F 100%)';
                      const gradientForCombo = (combo: string) => {
                        const cols = combo.split('').map((ch) => MANA_HEX[ch] || '#C5A059');
                        return `linear-gradient(90deg, ${cols.join(', ')})`;
                      };
                      const colorBuckets = [
                        { key: 'W', label: 'White', icon: 'ms-w', color: '#E2D7B5', count: stats.colorCounts.W, isMulti: false },
                        { key: 'U', label: 'Blue', icon: 'ms-u', color: '#4A7FA3', count: stats.colorCounts.U, isMulti: false },
                        { key: 'B', label: 'Black', icon: 'ms-b', color: '#8a719d', count: stats.colorCounts.B, isMulti: false },
                        { key: 'R', label: 'Red', icon: 'ms-r', color: '#B8503A', count: stats.colorCounts.R, isMulti: false },
                        { key: 'G', label: 'Green', icon: 'ms-g', color: '#4A7856', count: stats.colorCounts.G, isMulti: false },
                        { key: 'M', label: 'Multicolor', icon: 'ms-multicolor', color: '#C5A059', count: stats.colorCounts.M, isMulti: true },
                        { key: 'C', label: 'Colorless', icon: 'ms-c', color: '#94A3B8', count: stats.colorCounts.C, isMulti: false },
                      ];
                      const typeBuckets = [
                        { key: 'Creature', label: 'Creatures', icon: 'ms-creature', color: '#4A7856', count: stats.typeCounts.creature },
                        { key: 'Instant', label: 'Instants', icon: 'ms-instant', color: '#38BDF8', count: stats.typeCounts.instant },
                        { key: 'Sorcery', label: 'Sorceries', icon: 'ms-sorcery', color: '#B8503A', count: stats.typeCounts.sorcery },
                        { key: 'Artifact', label: 'Artifacts', icon: 'ms-artifact', color: '#94A3B8', count: stats.typeCounts.artifact },
                        { key: 'Enchantment', label: 'Enchantments', icon: 'ms-enchantment', color: '#C5A059', count: stats.typeCounts.enchantment },
                        { key: 'Planeswalker', label: 'Planeswalkers', icon: 'ms-planeswalker', color: '#F97316', count: stats.typeCounts.planeswalker },
                        { key: 'Land', label: 'Lands', icon: 'ms-land', color: '#A78BFA', count: stats.typeCounts.land },
                      ];
                      const inMulti = pullBreakdownMode === 'color' && showMultiColorDrilldown;
                      const totalItems = inMulti
                        ? stats.multiColorCombos.reduce((s, [, c]) => s + c, 0)
                        : (pullBreakdownMode === 'color' ? colorBuckets : typeBuckets).reduce((s, b) => s + b.count, 0);
                      return (
                        <>
                          <div className="flex items-center justify-between gap-2 flex-wrap mb-2.5">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              {inMulti && (
                                <button
                                  type="button"
                                  onClick={() => setShowMultiColorDrilldown(false)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 cursor-pointer rounded-none transition-colors"
                                >
                                  <ChevronLeft className="w-3 h-3" />
                                  <span>Back to Pulls by Color Identity</span>
                                </button>
                              )}
                              <div>
                                <div className="text-sm font-sans font-bold uppercase tracking-wider text-neutral-100">
                                  {inMulti
                                    ? 'Pulls by Multicolor Identity'
                                    : pullBreakdownMode === 'color'
                                      ? 'Pulls by Color Identity'
                                      : 'Pulls by Card Type'}
                                </div>
                                <div className="text-[10px] font-mono text-neutral-500 tabular-nums">
                                  {totalItems} logged {totalItems === 1 ? 'card' : 'cards'}
                                  {pullBreakdownMode === 'color' && !inMulti ? ' · Click Multicolor to inspect pairs' : ''}
                                </div>
                              </div>
                            </div>
                            <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
                              {([
                                ['color', 'Color Identity'],
                                ['type', 'Card Type'],
                              ] as const).map(([id, label]) => (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => {
                                    setPullBreakdownMode(id);
                                    if (id === 'type') setShowMultiColorDrilldown(false);
                                  }}
                                  className={`px-2.5 py-1 border rounded-none text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors ${
                                    pullBreakdownMode === id ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 font-bold' : 'rt-tab-unselected'
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                          {totalItems === 0 ? (
                            <div className="py-6 text-center text-xs font-sans text-neutral-500">
                              {inMulti ? 'No multicolor cards pulled in this range.' : 'No card data in this range.'}
                            </div>
                          ) : inMulti ? (
                            (() => {
                              const maxCombo = Math.max(1, ...stats.multiColorCombos.map(([, c]) => c));
                              return (
                                <div className="h-36 flex items-end gap-2.5 border-b border-white/10 pb-2 pt-2 px-1 overflow-x-auto custom-scrollbar">
                                  {stats.multiColorCombos.map(([combo, count]) => {
                                    const pct = (count / totalItems) * 100;
                                    const hPct = Math.max(32, Math.round((count / maxCombo) * 100));
                                    return (
                                      <div
                                        key={combo}
                                        className="flex-1 min-w-[74px] max-w-[130px] h-full flex flex-col items-center justify-end"
                                        title={`${combo}: ${count} (${pct.toFixed(1)}%)`}
                                      >
                                        <div className="w-full flex-1 flex items-end justify-center">
                                          <div
                                            className="w-full min-h-[40px] border border-white/25 flex flex-col items-center justify-center gap-0.5 px-1 overflow-hidden"
                                            style={{
                                              height: `${hPct}%`,
                                              backgroundImage: gradientForCombo(combo),
                                            }}
                                          >
                                            <div className="flex items-center justify-center gap-0.5">
                                              {combo.split('').map((ch) => (
                                                <span
                                                  key={ch}
                                                  className={`ms ${MANA_GLYPH[ch]} text-sm leading-none text-neutral-950/90`}
                                                />
                                              ))}
                                            </div>
                                            <span className="text-xs font-mono font-bold tabular-nums leading-none text-neutral-950/90">
                                              {count}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()
                          ) : pullBreakdownMode === 'color' ? (
                            (() => {
                              const maxItem = Math.max(1, ...colorBuckets.map((b) => b.count));
                              return (
                                <div className="h-36 grid grid-cols-7 gap-2 items-end border-b border-white/10 pb-2 pt-2 px-1">
                                  {colorBuckets.map((b) => {
                                    const pct = (b.count / totalItems) * 100;
                                    const hPct = b.count > 0 ? Math.max(32, Math.round((b.count / maxItem) * 100)) : 0;
                                    const barNode = (
                                      <div className="w-full max-w-[100px] flex-1 flex items-end justify-center relative">
                                        {b.count > 0 ? (
                                          <div
                                            className={`w-full min-h-[40px] border flex flex-col items-center justify-center gap-0.5 overflow-hidden ${
                                              b.isMulti
                                                ? 'border-amber-200/75 group-hover:brightness-110 transition-all'
                                                : 'border-white/20'
                                            }`}
                                            style={{
                                              height: `${hPct}%`,
                                              backgroundColor: b.isMulti ? undefined : b.color,
                                              backgroundImage: b.isMulti ? VINTAGE_GOLD_FOIL : undefined,
                                            }}
                                          >
                                            <span className={`ms ${b.icon} text-base leading-none text-neutral-950/90`} />
                                            <span className="text-xs font-mono font-bold tabular-nums leading-none text-neutral-950/90">
                                              {b.count}
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="w-full h-full flex flex-col items-center justify-end">
                                            <div className="flex-1 flex flex-col items-center justify-center gap-0.5">
                                              <span
                                                className={`ms ${b.icon} text-base leading-none opacity-70`}
                                                style={{ color: b.color }}
                                              />
                                              <span className="text-[10px] font-mono font-bold tabular-nums leading-none text-neutral-500">
                                                0
                                              </span>
                                            </div>
                                            <div className="w-full h-[2px] bg-white/10" />
                                          </div>
                                        )}
                                      </div>
                                    );
                                    return b.isMulti ? (
                                      <button
                                        key={b.key}
                                        type="button"
                                        onClick={() => setShowMultiColorDrilldown(true)}
                                        className="h-full flex flex-col items-center justify-end min-w-0 cursor-pointer group rounded-none"
                                        title={`${b.label}: ${b.count} (${pct.toFixed(1)}%) · Click to inspect multicolor combinations`}
                                      >
                                        {barNode}
                                      </button>
                                    ) : (
                                      <div
                                        key={b.key}
                                        className="h-full flex flex-col items-center justify-end min-w-0"
                                        title={`${b.label}: ${b.count} (${pct.toFixed(1)}%)`}
                                      >
                                        {barNode}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()
                          ) : (
                            (() => {
                              const maxItem = Math.max(1, ...typeBuckets.map((b) => b.count));
                              return (
                                <div className="h-36 grid grid-cols-7 gap-2 items-end border-b border-white/10 pb-2 pt-2 px-1">
                                  {typeBuckets.map((b) => {
                                    const pct = (b.count / totalItems) * 100;
                                    const hPct = b.count > 0 ? Math.max(32, Math.round((b.count / maxItem) * 100)) : 0;
                                    return (
                                      <div
                                        key={b.key}
                                        className="h-full flex flex-col items-center justify-end min-w-0"
                                        title={`${b.label}: ${b.count} (${pct.toFixed(1)}%)`}
                                      >
                                        <div className="w-full max-w-[100px] flex-1 flex items-end justify-center">
                                          {b.count > 0 ? (
                                            <div
                                              className="w-full min-h-[38px] border border-white/20 flex flex-col items-center justify-center gap-0.5 overflow-hidden"
                                              style={{
                                                height: `${hPct}%`,
                                                backgroundColor: b.color,
                                              }}
                                            >
                                              <span className={`ms ${b.icon} text-base leading-none text-neutral-950/90`} />
                                              <span className="text-xs font-mono font-bold tabular-nums leading-none text-neutral-950/90">
                                                {b.count}
                                              </span>
                                            </div>
                                          ) : (
                                            <div className="w-full h-[2px] bg-white/10" />
                                          )}
                                        </div>
                                        <span className="mt-1.5 text-[9px] font-mono uppercase text-neutral-400 truncate max-w-full">
                                          {b.key}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()
                          )}
                        </>
                      );
                    })()}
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
                              <span className="w-2.5 h-2.5 border border-white/20 shrink-0" style={{ backgroundColor: setColorMap[code] || '#64748B' }} />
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
                          const wrRaw = typeof card.gih_wr === 'number' && Number.isFinite(card.gih_wr) ? card.gih_wr : null;
                          const wrPct = wrRaw != null ? (wrRaw <= 1 ? wrRaw * 100 : wrRaw) : null;
                          const rarityBoxClass =
                            card.rarity === 5
                              ? 'border-orange-500/60 bg-orange-500/[0.07] hover:bg-orange-500/[0.14]'
                              : card.rarity === 4
                                ? 'border-amber-400/55 bg-amber-500/[0.06] hover:bg-amber-500/[0.13]'
                                : card.rarity === 3
                                  ? 'border-sky-400/45 bg-sky-500/[0.05] hover:bg-sky-500/[0.12]'
                                  : 'border-white/20 rt-panel-elevated rt-panel-hover';
                          return (
                            <button
                              key={`${card.grp_id}-${idx}`}
                              type="button"
                              onClick={() =>
                                onShowCard?.(
                                  {
                                    name: card.name || `Card #${card.grp_id}`,
                                    grp_id: card.grp_id,
                                  },
                                  false,
                                  stats.topPulls.slice(0, 12).map(({ card: tc }: any) => ({
                                    name: tc.name || `Card #${tc.grp_id}`,
                                    grp_id: tc.grp_id,
                                  }))
                                )
                              }
                              title={`Open ${card.name || `Card #${card.grp_id}`} in Card Inspector${wrPct != null ? ` · 17Lands GIH WR: ${wrPct.toFixed(1)}%` : ''}`}
                              className={`flex items-center gap-2 min-w-0 border p-1.5 text-left cursor-pointer transition-colors rounded-none ${rarityBoxClass}`}
                            >
                              <div className="w-9 h-12 overflow-hidden shrink-0 border border-white/15">
                                <CardImage name={card.name || `Card #${card.grp_id}`} version="art_crop" placeholder={card} alt={card.name || ''} className="w-full h-full object-cover" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="block text-[11px] font-sans font-semibold truncate" style={{ color: r.color }} title={card.name || ''}>
                                  {card.name || `Card #${card.grp_id}`}
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span className="block text-[9px] font-mono text-neutral-400 uppercase">{r.label}</span>
                                  {wrPct != null && (
                                    <span
                                      className={`text-[8px] font-mono font-bold tabular-nums px-1 border ${
                                        wrPct >= 55
                                          ? 'border-emerald-400/40 text-emerald-300 bg-emerald-500/10'
                                          : wrPct >= 50
                                            ? 'border-white/15 text-neutral-300 bg-white/[0.04]'
                                            : 'border-rose-400/40 text-rose-300 bg-rose-500/10'
                                      }`}
                                      title="17Lands Games-in-Hand Win Rate"
                                    >
                                      {wrPct.toFixed(1)}%
                                    </span>
                                  )}
                                  {first && (
                                    <span className="text-[8px] font-mono font-bold uppercase tracking-wider px-1 border border-emerald-400/40 bg-emerald-500/10 text-emerald-300">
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
          </>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            {/* Pack & Card Reward History header with shared tabs + range filter */}
            <div className="shrink-0 border border-white/10 rt-panel px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              {renderViewTabs()}
              <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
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
                    onClick={() => {
                      setTimeRange(id);
                      if (id === '90d') setGroupBy('week');
                      else if (id === '1y') setGroupBy('month');
                      else if (id === '7d' || id === '30d') setGroupBy('day');
                    }}
                    className={`px-2.5 py-1 border rounded-none text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                      timeRange === id ? 'border-amber-400/50 bg-amber-500/20 text-amber-100 font-bold' : 'rt-tab-unselected'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Pack & Card Reward History toolbar */}
            <div className="shrink-0 flex items-center gap-2.5 flex-wrap">
              <GlassSearchInput placeholder="Search sets, rewards, or cards..." value={search} onChange={setSearch} />
              <div className="rt-panel-inset flex items-center gap-0.5 p-0.5 border border-white/10">
                {([
                  ['all', 'All'],
                  ['packs', 'Packs Only'],
                  ['rewards', 'Rewards'],
                  ['hits', 'Rares / Mythics'],
                  ['wildcards', 'Wildcards'],
                  ['duplicates', 'Duplicates'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`px-2.5 py-1 border rounded-none text-[10px] font-mono uppercase tracking-wider cursor-pointer ${
                      filter === id ? 'rt-tab-selected' : 'rt-tab-unselected'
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
                      speciesSet === 'all' ? 'rt-tab-selected shadow-sm' : 'rt-tab-unselected'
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
                        speciesSet === code ? 'rt-tab-selected shadow-sm' : 'rt-tab-unselected'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* History list: individual pack openings + daily rolled-up reward sections */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-2">
              {historyEntries.length === 0 ? (
                <div className="py-12 text-center text-xs font-sans text-neutral-400 border border-white/10 rt-panel">
                  No packs or rewards match the current filters.
                </div>
              ) : (
                historyPageEntries.map((entry, pageIdx) => {
                  const entryDate = new Date(entry.timestamp);
                  const entryDayKey = localDayKey(entryDate);
                  const prevDayKey =
                    pageIdx > 0
                      ? localDayKey(new Date(historyPageEntries[pageIdx - 1].timestamp))
                      : null;
                  const daySeparator =
                    pageIdx === 0 || entryDayKey !== prevDayKey ? (
                      <div className="flex items-center gap-3 pt-2 pb-0.5 select-none">
                        <span className="text-xs font-sans font-semibold tracking-wide text-neutral-200 whitespace-nowrap">
                          {formatHistoryDayHeading(entryDate)}
                        </span>
                        <span className="flex-1 min-w-[24px] border-t border-dotted border-white/20" aria-hidden="true" />
                      </div>
                    ) : null;
                  if (entry.kind === 'pack') {
                    const o = entry.opening;
                    const sortedCards = sortCardsByRarity(o.cards);
                    const rareMythicCards = sortedCards.filter((c) => (c.rarity || 0) >= 4);
                    const duplicateCards = sortedCards.filter((c) => !c.added_to_inventory);
                    const top =
                      filter === 'hits'
                        ? rareMythicCards
                        : filter === 'duplicates'
                          ? duplicateCards
                          : sortedCards;
                    const firstCount = o.cards.filter((c) => c.is_first).length;
                    const code = openingSetCode(o) || rareMythicCards.find((c) => c.set_code || c.card_set_code)?.set_code || rareMythicCards.find((c) => c.card_set_code)?.card_set_code || o.cards.find((c) => c.set_code || c.card_set_code)?.set_code || o.cards.find((c) => c.card_set_code)?.card_set_code || '';
                    const duplicateCount = duplicateCountOf(o);
                    const allWc = normalizeWildcards(o.wildcards);
                    const wildcards = sumWildcards(allWc);
                    const inPackWcCount = sumWildcards(inPackWildcardsOf(o));
                    const loggedSlotCount = o.cards.length + inPackWcCount;
                    const wcEntries = WILDCARD_ORDER.filter((r) => allWc[r] > 0).map((r) => ({ rarity: r, count: allWc[r] }));
                    return (
                      <React.Fragment key={entry.key}>
                        {daySeparator}
                        <button
                          type="button"
                          onClick={() => setSelected(o)}
                        style={{ contain: 'layout style paint' }}
                        className="w-full text-left border rt-panel rt-panel-hover p-3 transition-colors cursor-pointer rounded-none border-white/10 hover:border-white/25"
                      >
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {code ? (
                              <SetSymbol setCode={code} className="text-amber-300 text-2xl shrink-0" />
                            ) : (
                              <Package className="w-5 h-5 text-amber-300" />
                            )}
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
                                {cardsOpenedOf(o) > loggedSlotCount && (
                                  <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-amber-400/30 text-amber-300/90">
                                    {loggedSlotCount}/{cardsOpenedOf(o)} logged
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
                            {wildcards > 0 && <span className="text-purple-200">{wildcards} wildcard{wildcards === 1 ? '' : 's'}</span>}
                          </div>
                        </div>
                        {(top.length > 0 || (wcEntries.length > 0 && filter !== 'duplicates' && filter !== 'hits')) ? (
                          <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                            {wcEntries.length > 0 && filter !== 'duplicates' && filter !== 'hits' && wcEntries.map(({ rarity: wcRarity, count: wcCount }) => (
                              <div
                                key={`wc-${wcRarity}`}
                                className="flex flex-col items-center justify-center border border-purple-400/35 rt-panel-elevated px-2.5 py-1.5 shrink-0 min-w-[58px]"
                                title={`${wcCount}× ${WILDCARD_LABELS[wcRarity]}`}
                              >
                                <WildcardLotusCard rarity={wcRarity} size="md" />
                                <span
                                  className="mt-1 text-[10px] font-mono font-bold tabular-nums leading-none"
                                  style={{ color: WILDCARD_COLORS[wcRarity] }}
                                >
                                  ×{wcCount}
                                </span>
                              </div>
                            ))}
                            {top.map((c, idx) => {
                              const r = RARITY[c.rarity || 0] || { color: '#9CA3AF', label: '—' };
                              return (
                                <div
                                  key={`${c.grp_id}-${idx}`}
                                  className={`flex items-center gap-1.5 border ${rarityCardBorderClass(c.rarity)} rt-panel-elevated pl-1 pr-2 py-1 shrink-0 max-w-[170px]`}
                                >
                                  <div className="w-8 h-11 overflow-hidden shrink-0 border border-white/10">
                                    <CardImage
                                      name={c.name || `Card #${c.grp_id}`}
                                      version="art_crop"
                                      placeholder={c}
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
                      </React.Fragment>
                    );
                  }

                  // Daily Wins & In-Game Rewards rolled up per local calendar day.
                  const rewards = entry.rewards;
                  const totalCards = rewards.reduce((sum, r) => sum + r.cards.length, 0);
                  const totalWildcards = rewards.reduce(
                    (sum, r) => sum + sumWildcards(normalizeWildcards(r.wildcards)),
                    0
                  );
                  const totalCosmetics = rewards.reduce(
                    (sum, r) => sum + (r.cosmetic_rewards?.length || 0),
                    0
                  );
                  return (
                    <React.Fragment key={entry.key}>
                      {daySeparator}
                      <div
                        style={{ contain: 'layout style paint' }}
                        className="w-full border border-purple-400/30 rt-panel p-3 rounded-none"
                      >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 border border-purple-400/45 bg-purple-500/10 flex items-center justify-center shrink-0">
                            <Award className="w-4 h-4 text-purple-300" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono font-bold uppercase tracking-wider text-white">
                                Daily Wins and In-Game Rewards
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-neutral-500">
                              {rewards.length} {rewards.length === 1 ? 'reward' : 'rewards'} · {totalCards}{' '}
                              {totalCards === 1 ? 'card' : 'cards'}
                              {totalWildcards > 0
                                ? ` · ${totalWildcards} wildcard${totalWildcards === 1 ? '' : 's'}`
                                : ''}
                              {totalCosmetics > 0
                                ? ` · ${totalCosmetics} cosmetic${totalCosmetics === 1 ? '' : 's'}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                        {rewards.map((r) => {
                          const sourceLabel = r.pack_id || 'In-Game Reward';
                          const sortedCards = sortCardsByRarity(r.cards);
                          const rareMythicCards = sortedCards.filter((c) => (c.rarity || 0) >= 4);
                          const duplicateCards = sortedCards.filter((c) => !c.added_to_inventory);
                          const top =
                            filter === 'hits'
                              ? rareMythicCards
                              : filter === 'duplicates'
                                ? duplicateCards
                                : sortedCards;
                          const allWc = normalizeWildcards(r.wildcards);
                          const wcEntries = WILDCARD_ORDER.filter((rr) => allWc[rr] > 0).map((rr) => ({
                            rarity: rr,
                            count: allWc[rr],
                          }));
                          const showWc = wcEntries.length > 0 && filter !== 'duplicates' && filter !== 'hits';
                          const cosmeticRewards = r.cosmetic_rewards || [];
                          if (top.length === 0 && !showWc && cosmeticRewards.length === 0) return null;
                          return (
                            <React.Fragment key={r.id}>
                              {showWc && wcEntries.map(({ rarity: wcRarity, count: wcCount }) => (
                                <div
                                  key={`wc-${r.id}-${wcRarity}`}
                                  className="flex flex-col items-center justify-center border border-purple-400/35 rt-panel-elevated px-2.5 py-1.5 shrink-0 min-w-[58px]"
                                  title={`${wcCount}× ${WILDCARD_LABELS[wcRarity]} · ${sourceLabel}`}
                                >
                                  <WildcardLotusCard rarity={wcRarity} size="md" />
                                  <span
                                    className="mt-1 text-[10px] font-mono font-bold tabular-nums leading-none"
                                    style={{ color: WILDCARD_COLORS[wcRarity] }}
                                  >
                                    ×{wcCount}
                                  </span>
                                  <span
                                    className="mt-0.5 text-[8px] font-mono uppercase tracking-wider text-neutral-500 max-w-[86px] truncate"
                                    title={sourceLabel}
                                  >
                                    {sourceLabel}
                                  </span>
                                </div>
                              ))}
                              {top.map((c, idx) => {
                                const rarity = RARITY[c.rarity || 0] || { color: '#9CA3AF', label: '—' };
                                const rarityBorder = rarityCardBorderClass(c.rarity);
                                const cardContent = (
                                  <>
                                    <div className="w-8 h-11 overflow-hidden shrink-0 border border-white/10">
                                      <CardImage
                                        name={c.name || `Card #${c.grp_id}`}
                                        version="art_crop"
                                        placeholder={c}
                                        alt={c.name || ''}
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <span className="block text-[10px] font-sans font-semibold truncate" style={{ color: rarity.color }}>
                                        {c.name || `Card #${c.grp_id}`}
                                      </span>
                                      <div className="flex items-center gap-1 mt-0.5 min-w-0">
                                        <span
                                          className="block text-[9px] font-mono text-neutral-500 uppercase tracking-wider truncate"
                                          title={`${rarity.label} · ${sourceLabel}`}
                                        >
                                          {rarity.label} · {sourceLabel}
                                        </span>
                                        {c.is_first && (
                                          <span className="text-[8px] font-mono font-bold uppercase tracking-wider px-1 border border-emerald-400/50 bg-emerald-500/10 text-emerald-200 shrink-0">
                                            First
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </>
                                );
                                return onShowCard ? (
                                  <button
                                    key={`${r.id}-${c.grp_id}-${idx}`}
                                    type="button"
                                    onClick={() =>
                                      onShowCard(
                                        { name: c.name || `Card #${c.grp_id}`, grp_id: c.grp_id },
                                        false,
                                        top.map((tc: any) => ({
                                          name: tc.name || `Card #${tc.grp_id}`,
                                          grp_id: tc.grp_id,
                                        }))
                                      )
                                    }
                                    className={`flex items-center gap-1.5 border ${rarityBorder} hover:border-purple-400/50 rt-panel-elevated pl-1 pr-2 py-1 shrink-0 max-w-[220px] text-left cursor-pointer rounded-none transition-colors`}
                                  >
                                    {cardContent}
                                  </button>
                                ) : (
                                  <div
                                    key={`${r.id}-${c.grp_id}-${idx}`}
                                    className={`flex items-center gap-1.5 border ${rarityBorder} rt-panel-elevated pl-1 pr-2 py-1 shrink-0 max-w-[220px]`}
                                  >
                                    {cardContent}
                                  </div>
                                );
                              })}
                              {cosmeticRewards.map((cos, idx) => {
                                const info = resolveCosmeticRewardInfo(cos);
                                const tileContent = (
                                  <>
                                    <div className="w-9 h-9 border border-fuchsia-400/30 bg-fuchsia-500/10 flex items-center justify-center shrink-0 text-fuchsia-200">
                                      {renderCosmeticKindIcon(cos.kind)}
                                    </div>
                                    <div className="min-w-0">
                                      <span className="block text-[10px] font-sans font-semibold truncate text-fuchsia-100">
                                        {info.name}
                                      </span>
                                      <span
                                        className="block text-[9px] font-mono text-neutral-500 uppercase tracking-wider truncate"
                                        title={`${info.subtitle} · ${sourceLabel} · Click to open in Cosmetics`}
                                      >
                                        {info.subtitle} · {sourceLabel}
                                      </span>
                                    </div>
                                  </>
                                );
                                const tileKey = `cos-${r.id}-${cos.kind}-${cos.item_id}-${idx}`;
                                return onOpenCosmetic ? (
                                  <button
                                    key={tileKey}
                                    type="button"
                                    onClick={() =>
                                      onOpenCosmetic({
                                        kind: cos.kind,
                                        item_id: cos.item_id,
                                        name: info.name,
                                        art_id: info.item?.art_id ?? cos.art_id ?? null,
                                        variant: info.item?.variant ?? cos.variant ?? null,
                                      })
                                    }
                                    className="flex items-center gap-1.5 border border-fuchsia-400/35 hover:border-fuchsia-400/70 rt-panel-elevated pl-1 pr-2 py-1 shrink-0 max-w-[230px] text-left cursor-pointer rounded-none transition-colors"
                                    title={`Open ${info.name} in Cosmetics`}
                                  >
                                    {tileContent}
                                  </button>
                                ) : (
                                  <div
                                    key={tileKey}
                                    className="flex items-center gap-1.5 border border-fuchsia-400/25 rt-panel-elevated pl-1 pr-2 py-1 shrink-0 max-w-[230px]"
                                  >
                                    {tileContent}
                                  </div>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            <div className="shrink-0 flex items-center gap-3 border border-white/10 rt-panel px-3 py-2">
              <span className="flex-1 min-w-0 text-[10px] font-mono text-neutral-400 tabular-nums truncate">
                {historyEntries.length} {historyEntries.length === 1 ? 'entry' : 'entries'}
                {totalHistoryPages > 1 && (
                  <> · showing {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(historyEntries.length, safeHistoryPage * HISTORY_PAGE_SIZE)}</>
                )}
              </span>
              <div className="flex items-center justify-center gap-1 shrink-0">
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
              <span className="flex-1 min-w-0 text-right text-[10px] font-mono text-neutral-500 tabular-nums truncate">
                {HISTORY_PAGE_SIZE} entries / page
              </span>
            </div>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6" onClick={() => setSelected(null)}>
          <div
            className="rt-panel-solid border border-white/20 shadow-2xl rounded-none w-full max-w-6xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/10 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  {isRewardOpening(selected) ? (
                    <Award className="w-5 h-5 text-emerald-300" />
                  ) : selected.set_code ? (
                    <SetSymbol setCode={selected.set_code} className="text-amber-300 text-2xl" />
                  ) : null}
                  <span className="text-lg font-display font-bold uppercase tracking-wider text-white">
                    {isRewardOpening(selected) ? (selected.pack_id || 'In-Game Reward') : (selected.set_name || selected.set_code || 'Booster Pack')}
                  </span>
                  {isRewardOpening(selected) && (
                    <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-emerald-400/50 bg-emerald-500/10 text-emerald-200">
                      In-Game Reward
                    </span>
                  )}
                  {!isRewardOpening(selected) && selected.pack_count > 1 && (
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
                {!isRewardOpening(selected) && cardsOpenedOf(selected) > (selected.cards.length + sumWildcards(inPackWildcardsOf(selected))) && (
                  <p className="mt-2 text-[10px] font-sans text-neutral-500">
                    {cardsOpenedOf(selected) - (selected.cards.length + sumWildcards(inPackWildcardsOf(selected)))} duplicate card{cardsOpenedOf(selected) - (selected.cards.length + sumWildcards(inPackWildcardsOf(selected))) === 1 ? '' : 's'} converted to vault/gems were not individually logged.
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
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
              {(() => {
                const modalWc = normalizeWildcards(selected.wildcards);
                const modalWcEntries = WILDCARD_ORDER.filter((r) => modalWc[r] > 0).map((r) => ({ rarity: r, count: modalWc[r] }));
                if (modalWcEntries.length === 0) return null;
                return (
                  <div className="border border-purple-400/30 rt-panel-elevated p-3">
                    <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-purple-200 mb-2">
                      Wildcards Awarded
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      {modalWcEntries.map(({ rarity: wcRarity, count: wcCount }) => (
                        <div
                          key={`modal-wc-${wcRarity}`}
                          className="flex flex-col items-center justify-center border border-white/10 rt-panel-elevated px-3 py-2 min-w-[78px]"
                        >
                          <WildcardLotusCard rarity={wcRarity} size="lg" />
                          <span
                            className="mt-1.5 text-xs font-mono font-bold tabular-nums"
                            style={{ color: WILDCARD_COLORS[wcRarity] }}
                          >
                            ×{wcCount}
                          </span>
                          <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-400">
                            {WILDCARD_LABELS[wcRarity]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {selected.cards.length === 0 ? (
                <div className="py-16 text-center text-xs font-sans text-neutral-400">
                  This opening has no per-card details recorded.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">
                  {sortCardsByRarity(selected.cards).map((c, idx) => {
                    const r = RARITY[c.rarity || 0] || { label: '—', color: '#9CA3AF' };
                    return (
                      <button
                        key={`${c.grp_id}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (c.name && onShowCard) {
                            onShowCard(
                              { name: c.name, grp_id: c.grp_id },
                              false,
                              sortCardsByRarity(selected.cards).map((sc: any) => ({
                                name: sc.name || `Card #${sc.grp_id}`,
                                grp_id: sc.grp_id,
                              }))
                            );
                          }
                        }}
                        className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.06] hover:bg-white/[0.05] text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-11 overflow-hidden shrink-0 border border-white/10 rt-panel-inset">
                            {c.grp_id > 0 && (
                              <CardImage name={c.name || `Card #${c.grp_id}`} version="art_crop" placeholder={c} alt={c.name || ''} className="w-full h-full object-cover" />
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
