import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { RefreshCw, X, CheckCircle2, Hammer } from 'lucide-react';
import { GlassSearchInput } from './common';
import { SetSymbol } from './common/SetSymbol';
import { CardImage } from './CardImage';
import { ManaPip } from './ManaPip';
import { useModalEscape } from '../utils/modalStack';
import { SharpSelect } from './common/SharpSelect';

type CompletionMode = 'unique' | 'playset';

interface RarityStats {
  total: number;
  owned: number;
  missing: number;
  playset_copies: number;
  playset_total: number;
  playset_missing: number;
}
interface RarityMap {
  common: RarityStats;
  uncommon: RarityStats;
  rare: RarityStats;
  mythic: RarityStats;
}
interface ColorStats {
  total: number;
  owned: number;
  playset_copies: number;
  playset_total: number;
}
interface MissingWildcards {
  common: number;
  uncommon: number;
  rare: number;
  mythic: number;
  total: number;
}
interface FeaturedCard {
  grp_id: number;
  name: string;
  rarity: number;
}
interface SetCompletion {
  set_code: string;
  set_name: string;
  released_at: string | null;
  icon_svg_uri: string | null;
  set_type: string | null;
  total_cards: number;
  owned_cards: number;
  missing_cards: number;
  completion_pct: number;
  playset_copies: number;
  playset_total: number;
  playset_missing_copies: number;
  playset_pct: number;
  rarities: RarityMap;
  missing_wildcards: MissingWildcards;
  playset_missing_wildcards: MissingWildcards;
  colors: Record<string, ColorStats>;
  can_craft_missing: boolean;
  can_craft_playset: boolean;
  featured_card: FeaturedCard | null;
}
interface CompletionResponse {
  summary: {
    total_cards: number;
    owned_cards: number;
    missing_cards: number;
    completion_pct: number;
    playset_copies: number;
    playset_total: number;
    playset_missing_copies: number;
    playset_pct: number;
    rarities: RarityMap;
    missing_wildcards: MissingWildcards;
    playset_missing_wildcards: MissingWildcards;
    wildcards: { common: number; uncommon: number; rare: number; mythic: number };
    sets_tracked: number;
    sets_completed: number;
    playset_sets_completed: number;
    craftable_sets: number;
    craftable_playset_sets: number;
  };
  sets: SetCompletion[];
}
interface SetCard {
  grp_id: number;
  name: string | null;
  mana_cost: string | null;
  cmc: number;
  card_type: string | null;
  rarity: number;
  colors: string | null;
  color_identity: string | null;
  collector_number: string | null;
  owned_count: number;
  missing: boolean;
  missing_copies: number;
  playset_complete: boolean;
}
interface SetDetail {
  set_code: string;
  set_name: string | null;
  released_at: string | null;
  icon_svg_uri: string | null;
  set_type: string | null;
  total_cards: number;
  owned_cards: number;
  missing_cards: number;
  completion_pct: number;
  playset_copies: number;
  playset_total: number;
  playset_missing_copies: number;
  playset_pct: number;
  cards: SetCard[];
}

const RARITY_META: Record<number, { label: string; key: keyof RarityMap; color: string }> = {
  2: { label: 'Common', key: 'common', color: '#D4D4D8' },
  3: { label: 'Uncommon', key: 'uncommon', color: '#93C5FD' },
  4: { label: 'Rare', key: 'rare', color: '#FCD34D' },
  5: { label: 'Mythic', key: 'mythic', color: '#FB923C' },
};

const COLOR_KEYS = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
const GOLD = '#D4AF37';
const EMERALD = '#34D399';
const PLAY = '#38BDF8';
const TYPE_OPTIONS: Array<{ value: string; label: string; icon?: string }> = [
  { value: 'all', label: 'All Card Types' },
  { value: 'creature', label: 'Creature', icon: 'ms-creature' },
  { value: 'planeswalker', label: 'Planeswalker', icon: 'ms-planeswalker' },
  { value: 'instant', label: 'Instant', icon: 'ms-instant' },
  { value: 'sorcery', label: 'Sorcery', icon: 'ms-sorcery' },
  { value: 'enchantment', label: 'Enchantment', icon: 'ms-enchantment' },
  { value: 'artifact', label: 'Artifact', icon: 'ms-artifact' },
  { value: 'battle', label: 'Battle', icon: 'ms-battle' },
  { value: 'land', label: 'Land', icon: 'ms-land' },
  { value: 'other', label: 'Other' },
];

const CARD_TYPE_KEYS = ['creature', 'planeswalker', 'instant', 'sorcery', 'enchantment', 'artifact', 'battle', 'land'];

function parseCardColors(raw: string | null | undefined): string[] {
  const s = (raw || '').trim();
  if (!s) return ['C'];
  const out: string[] = [];
  for (const ch of s) {
    const c =
      ch === '1' || ch === 'W'
        ? 'W'
        : ch === '2' || ch === 'U'
          ? 'U'
          : ch === '3' || ch === 'B'
            ? 'B'
            : ch === '4' || ch === 'R'
              ? 'R'
              : ch === '5' || ch === 'G'
                ? 'G'
                : '';
    if (c && !out.includes(c)) out.push(c);
  }
  return out.length ? out : ['C'];
}

function cardTypeKey(cardType: string | null | undefined): string {
  const t = (cardType || '').toLowerCase();
  for (const key of CARD_TYPE_KEYS) {
    if (t.includes(key)) return key;
  }
  return 'other';
}

function humanizeSetType(raw: string | null | undefined): string {
  if (!raw) return 'Uncategorized';
  const spaced = raw.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function pctForSet(s: SetCompletion, mode: CompletionMode): number {
  return mode === 'unique' ? s.completion_pct : s.playset_pct;
}
function missingForSet(s: SetCompletion, mode: CompletionMode): number {
  return mode === 'unique' ? s.missing_cards : s.playset_missing_copies;
}
function completeForSet(s: SetCompletion, mode: CompletionMode): boolean {
  return missingForSet(s, mode) === 0;
}
function craftableForSet(s: SetCompletion, mode: CompletionMode): boolean {
  return mode === 'unique' ? s.can_craft_missing : s.can_craft_playset;
}
function missingWcForSet(s: SetCompletion, mode: CompletionMode): MissingWildcards {
  return mode === 'unique' ? s.missing_wildcards : s.playset_missing_wildcards;
}
function rarityMissingForSet(s: SetCompletion, rarityKey: keyof RarityMap, mode: CompletionMode): number {
  return mode === 'unique' ? s.rarities[rarityKey].missing : s.rarities[rarityKey].playset_missing;
}

function ProgressRing({
  pct,
  size = 104,
  stroke = 6,
  color = '#A855F7',
  children,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.10)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={circ * (1 - clamped / 100)}
          strokeLinecap="butt"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

export const CollectionCompletionPanel: React.FC<{
  palette: any;
  onShowCard?: (card: { name: string; grp_id?: number }) => void;
}> = ({ palette, onShowCard }) => {
  const [data, setData] = useState<CompletionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<CompletionMode>('unique');
  const [sortBy, setSortBy] = useState('recent');
  const [statusFilter, setStatusFilter] = useState('all');
  const [setTypeFilter, setSetTypeFilter] = useState('all');
  const [hideSmallSets, setHideSmallSets] = useState(false);
  const [selectedSet, setSelectedSet] = useState<SetCompletion | null>(null);
  const [detail, setDetail] = useState<SetDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSearch, setDetailSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(true);
  const [rarityFilter, setRarityFilter] = useState<Set<number>>(new Set());
  const [colorFilter, setColorFilter] = useState<Set<string>>(new Set());
  const [cardTypeFilter, setCardTypeFilter] = useState('all');
  const scryfallMetaTried = useRef(false);
  const hasLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    if (!silent && !hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      let res = await invoke<CompletionResponse>('get_collection_completion');
      // Populate missing Scryfall set types once so the set-type filter works
      // without requiring a Settings refresh.
      if (!scryfallMetaTried.current && res.sets.some((s) => !s.set_type)) {
        scryfallMetaTried.current = true;
        try {
          const resp = await fetch('https://api.scryfall.com/sets');
          if (resp.ok) {
            const payload = await resp.json();
            const sets = (payload.data || []).map((s: any) => ({
              code: s.code,
              name: s.name,
              released_at: s.released_at || null,
              icon_svg_uri: s.icon_svg_uri || null,
              set_type: s.set_type || null,
            }));
            if (sets.length > 0) {
              await invoke('refresh_set_metadata', { sets });
              res = await invoke<CompletionResponse>('get_collection_completion');
            }
          }
        } catch (e) {
          console.debug('Set metadata enrichment skipped:', e);
        }
      }
      setData(res);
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
    window.addEventListener('rhystic-collection-updated', onChanged);
    window.addEventListener('rhystic-economy-updated', onChanged);
    return () => {
      window.removeEventListener('focus', onChanged);
      window.removeEventListener('rhystic-collection-updated', onChanged);
      window.removeEventListener('rhystic-economy-updated', onChanged);
    };
  }, [load]);

  useModalEscape(!!selectedSet, () => setSelectedSet(null), 5);

  const setTypeOptions = useMemo(() => {
    if (!data) return [];
    const counts = new Map<string, number>();
    for (const s of data.sets) {
      const key = s.set_type || 'uncategorized';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [data]);

  const sets = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    let list = data.sets.filter((s) => {
      if (q && !s.set_code.toLowerCase().includes(q) && !s.set_name.toLowerCase().includes(q)) return false;
      if (setTypeFilter !== 'all') {
        const typeKey = s.set_type || 'uncategorized';
        if (typeKey !== setTypeFilter) return false;
      }
      if (hideSmallSets && s.total_cards < 10) return false;
      const complete = completeForSet(s, mode);
      if (statusFilter === 'complete' && !complete) return false;
      if (statusFilter === 'incomplete' && complete) return false;
      if (statusFilter === 'craftable' && !craftableForSet(s, mode)) return false;
      return true;
    });
    const num = (s: SetCompletion) => pctForSet(s, mode);
    const miss = (s: SetCompletion) => missingForSet(s, mode);
    switch (sortBy) {
      case 'oldest':
        list = [...list].sort((a, b) => (a.released_at || '9999').localeCompare(b.released_at || '9999') || a.set_name.localeCompare(b.set_name));
        break;
      case 'name':
        list = [...list].sort((a, b) => a.set_name.localeCompare(b.set_name));
        break;
      case 'completion_desc':
        list = [...list].sort((a, b) => num(b) - num(a) || a.set_name.localeCompare(b.set_name));
        break;
      case 'completion_asc':
        list = [...list].sort((a, b) => num(a) - num(b) || b.set_name.localeCompare(a.set_name));
        break;
      case 'missing_asc':
        list = [...list].sort((a, b) => miss(a) - miss(b) || a.set_name.localeCompare(b.set_name));
        break;
      case 'missing_desc':
        list = [...list].sort((a, b) => miss(b) - miss(a) || a.set_name.localeCompare(b.set_name));
        break;
      case 'size_desc':
        list = [...list].sort((a, b) => b.total_cards - a.total_cards || a.set_name.localeCompare(b.set_name));
        break;
      case 'recent':
      default:
        list = [...list].sort((a, b) => (b.released_at || '').localeCompare(a.released_at || '') || a.set_code.localeCompare(b.set_code));
        break;
    }
    return list;
  }, [data, search, mode, sortBy, statusFilter, setTypeFilter, hideSmallSets]);

  const openSet = async (s: SetCompletion) => {
    setSelectedSet(s);
    setDetail(null);
    setDetailSearch('');
    setMissingOnly(true);
    setRarityFilter(new Set());
    setColorFilter(new Set());
    setCardTypeFilter('all');
    setDetailLoading(true);
    try {
      const res = await invoke<SetDetail>('get_set_completion_detail', { setCode: s.set_code });
      setDetail(res);
    } catch (e) {
      console.error('Failed to load set completion detail:', e);
    } finally {
      setDetailLoading(false);
    }
  };

  const detailCards = useMemo(() => {
    if (!detail) return [];
    const q = detailSearch.trim().toLowerCase();
    return detail.cards.filter((c) => {
      const isMissing = mode === 'unique' ? c.owned_count < 1 : c.owned_count < 4;
      if (missingOnly && !isMissing) return false;
      if (rarityFilter.size > 0 && !rarityFilter.has(c.rarity)) return false;
      if (colorFilter.size > 0) {
        const cols = parseCardColors(c.color_identity || c.colors);
        if (!cols.some((col) => colorFilter.has(col))) return false;
      }
      if (cardTypeFilter !== 'all' && cardTypeKey(c.card_type) !== cardTypeFilter) return false;
      if (q) {
        const hay = `${c.name || ''} ${c.card_type || ''} #${c.collector_number || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [detail, detailSearch, missingOnly, rarityFilter, colorFilter, cardTypeFilter, mode]);

  const accent = palette?.accent || '#A855F7';
  const summary = data?.summary;

  const toggleRarity = (rarity: number) => {
    setRarityFilter((prev) => {
      const next = new Set(prev);
      if (next.has(rarity)) next.delete(rarity);
      else next.add(rarity);
      return next;
    });
  };

  const toggleColor = (color: string) => {
    setColorFilter((prev) => {
      const next = new Set(prev);
      if (next.has(color)) next.delete(color);
      else next.add(color);
      return next;
    });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 flex items-center gap-2 flex-wrap bg-neutral-950 border border-white/10 px-3 py-2">
        <GlassSearchInput placeholder="Search sets..." value={search} onChange={setSearch} />
        <div className="flex items-center gap-1">
          <span className="text-[9px] font-sans uppercase tracking-wider text-neutral-500 mr-1">Mode</span>
          <button
            type="button"
            onClick={() => setMode('unique')}
            className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
              mode === 'unique'
                ? 'border-white/40 bg-white/[0.12] text-white font-bold'
                : 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Completion of at least one copy of each card"
          >
            1+ Copy
          </button>
          <button
            type="button"
            onClick={() => setMode('playset')}
            className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
              mode === 'playset'
                ? 'border-white/40 bg-white/[0.12] text-white font-bold'
                : 'border-white/10 text-neutral-400 hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Full playset completion — four copies of every card"
          >
            Full Playset (4×)
          </button>
        </div>
        <SharpSelect
          value={sortBy}
          onChange={setSortBy}
          title="Sort sets"
          className="w-48"
          options={[
            { value: 'recent', label: 'Newest to Oldest' },
            { value: 'oldest', label: 'Oldest to Newest' },
            { value: 'name', label: 'Name A–Z' },
            { value: 'completion_desc', label: 'Completion High → Low' },
            { value: 'completion_asc', label: 'Completion Low → High' },
            { value: 'missing_asc', label: 'Fewest Missing' },
            { value: 'missing_desc', label: 'Most Missing' },
            { value: 'size_desc', label: 'Set Size Large → Small' },
          ]}
        />
        <SharpSelect
          value={setTypeFilter}
          onChange={setSetTypeFilter}
          title="Filter by set type"
          className="w-48"
          options={[
            { value: 'all', label: 'All Set Types' },
            ...setTypeOptions.map(([key, count]) => ({
              value: key,
              label: `${humanizeSetType(key === 'uncategorized' ? null : key)} (${count})`,
            })),
          ]}
        />
        <SharpSelect
          value={statusFilter}
          onChange={setStatusFilter}
          title="Filter by completion state"
          className="w-40"
          options={[
            { value: 'all', label: 'All Sets' },
            { value: 'complete', label: 'Complete' },
            { value: 'incomplete', label: 'Incomplete' },
            { value: 'craftable', label: 'Craftable Now' },
          ]}
        />
        <label className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={hideSmallSets}
            onChange={(e) => setHideSmallSets(e.target.checked)}
            className="w-3.5 h-3.5 cursor-pointer"
            style={{ accentColor: GOLD }}
          />
          Hide small sets (&lt;10)
        </label>
        <div className="flex-1" />
        <span className="text-[10px] font-mono text-neutral-500">
          {sets.length} / {summary?.sets_tracked ?? 0} sets
        </span>
        <button
          type="button"
          onClick={() => load(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider bg-transparent hover:bg-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
          title="Refresh collection completion"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="py-24 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
          Calculating collection completion...
        </div>
      ) : error ? (
        <div className="py-16 text-center text-xs font-mono text-rose-400">{error}</div>
      ) : !summary || summary.total_cards === 0 ? (
        <div className="py-20 text-center text-xs font-sans text-neutral-400">
          No collectible card metadata available yet. Sync the card database in Settings first.
        </div>
      ) : (
        <>
          {/* Opaque summary strip */}
          <div className="shrink-0 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            <div className="border border-white/10 bg-neutral-950 px-3 py-2">
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">Overall Completion</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-mono font-bold text-white tabular-nums">
                  {(mode === 'unique' ? summary.completion_pct : summary.playset_pct).toFixed(1)}%
                </span>
                <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
                  {mode === 'unique' ? 'Unique 1+' : 'Full Playset 4×'}
                </span>
              </div>
              <div className="text-[10px] font-mono text-neutral-500">
                {mode === 'unique'
                  ? `${summary.owned_cards.toLocaleString()} / ${summary.total_cards.toLocaleString()} cards · ${summary.missing_cards.toLocaleString()} missing`
                  : `${summary.playset_copies.toLocaleString()} / ${summary.playset_total.toLocaleString()} copies · ${summary.playset_missing_copies.toLocaleString()} copies missing`}
              </div>
              <div className="text-[9px] font-mono text-neutral-600 mt-0.5">
                Unique {summary.completion_pct.toFixed(1)}% · Playset {summary.playset_pct.toFixed(1)}%
              </div>
            </div>
            <div className="border border-white/10 bg-neutral-950 px-3 py-2">
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">Sets</div>
              <div className="mt-1 text-2xl font-mono font-bold text-white tabular-nums">
                {mode === 'unique' ? summary.sets_completed : summary.playset_sets_completed} / {summary.sets_tracked}
              </div>
              <div className="text-[10px] font-mono text-neutral-500">
                {mode === 'unique' ? 'sets 1+ complete' : 'full playsets complete'} ·{' '}
                {mode === 'unique' ? summary.craftable_sets : summary.craftable_playset_sets} craftable
              </div>
              <div className="text-[9px] font-mono text-neutral-600 mt-0.5">
                Unique sets {summary.sets_completed} · Playset sets {summary.playset_sets_completed}
              </div>
            </div>
            <div className="border border-white/10 bg-neutral-950 px-3 py-2">
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">Wildcard Inventory</div>
              <div className="mt-1 flex items-center gap-2.5 text-sm font-mono font-bold text-white tabular-nums">
                {(
                  [
                    ['common', 'C'],
                    ['uncommon', 'U'],
                    ['rare', 'R'],
                    ['mythic', 'M'],
                  ] as const
                ).map(([k, label]) => (
                  <span key={k} title={`${k} wildcards`}>
                    <span className="text-neutral-400">{label}:</span> {summary.wildcards[k]}
                  </span>
                ))}
              </div>
              <div className="text-[10px] font-mono text-neutral-500">
                Need:{' '}
                {(() => {
                  const wc = mode === 'unique' ? summary.missing_wildcards : summary.playset_missing_wildcards;
                  return `C ${wc.common} · U ${wc.uncommon} · R ${wc.rare} · M ${wc.mythic}`;
                })()}
              </div>
            </div>
            <div className="border border-white/10 bg-neutral-950 px-3 py-2">
              <div className="text-[10px] font-sans uppercase tracking-wider text-neutral-400">
                {mode === 'unique' ? 'Missing Cards by Rarity' : 'Missing Copies by Rarity'}
              </div>
              <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] font-mono">
                {([2, 3, 4, 5] as const).map((r) => {
                  const info = RARITY_META[r];
                  const val = mode === 'unique' ? summary.rarities[info.key].missing : summary.rarities[info.key].playset_missing;
                  return (
                    <span key={r} className="flex justify-between gap-2">
                      <span style={{ color: info.color }}>{info.label}</span>
                      <span className="text-neutral-300 tabular-nums">{val.toLocaleString()}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Set gallery */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1">
            {sets.length === 0 ? (
              <div className="py-16 text-center text-xs font-sans text-neutral-400">
                No sets match the current filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
                {sets.map((s) => {
                  const primaryPct = pctForSet(s, mode);
                  const complete = completeForSet(s, mode);
                  const craftable = craftableForSet(s, mode);
                  const wc = missingWcForSet(s, mode);
                  const featured = s.featured_card;
                  const uniqueComplete = s.missing_cards === 0;
                  const fullPlaysetComplete = s.playset_missing_copies === 0;
                  const ringColor = complete ? EMERALD : mode === 'playset' ? PLAY : GOLD;
                  const iconColor = fullPlaysetComplete ? EMERALD : uniqueComplete ? '#FCD34D' : '#E5E7EB';
                  return (
                    <button
                      key={s.set_code}
                      type="button"
                      onClick={() => openSet(s)}
                      className="text-left border border-white/10 bg-neutral-950 hover:bg-neutral-900 hover:border-amber-400/35 p-3 transition-colors cursor-pointer rounded-none min-w-0 flex items-center gap-3.5"
                    >
                      <ProgressRing pct={primaryPct} size={108} stroke={6} color={ringColor}>
                        <SetSymbol setCode={s.set_code} className="leading-none" style={{ fontSize: 52, color: iconColor }} />
                      </ProgressRing>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-sans font-bold text-white truncate">{s.set_name}</div>
                            <div className="text-[10px] font-mono text-neutral-500 uppercase truncate">
                              {s.set_code} · {s.released_at || 'unknown date'}
                              {s.set_type ? ` · ${humanizeSetType(s.set_type)}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-base font-mono font-bold text-white tabular-nums">{primaryPct.toFixed(1)}%</div>
                            <div className="text-[10px] font-mono text-neutral-500">
                              {mode === 'unique' ? `${s.owned_cards} / ${s.total_cards}` : `${s.playset_copies} / ${s.playset_total}`}
                            </div>
                          </div>
                        </div>
                        {/* Dual completion bars */}
                        <div className="mt-2 space-y-1.5">
                          <div>
                            <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-neutral-500">
                              <span>1+ Copy</span>
                              <span className={mode === 'unique' ? 'text-neutral-300' : ''}>
                                {s.completion_pct.toFixed(1)}% · {s.owned_cards}/{s.total_cards}
                              </span>
                            </div>
                            <div className="mt-0.5 h-1 w-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.max(0, Math.min(100, s.completion_pct))}%`,
                                  backgroundColor: uniqueComplete ? EMERALD : GOLD,
                                  opacity: mode === 'unique' ? 1 : 0.55,
                                }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-neutral-500">
                              <span>Full Playset</span>
                              <span className={mode === 'playset' ? 'text-neutral-300' : ''}>
                                {s.playset_pct.toFixed(1)}% · {s.playset_copies}/{s.playset_total}
                              </span>
                            </div>
                            <div className="mt-0.5 h-1 w-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.max(0, Math.min(100, s.playset_pct))}%`,
                                  backgroundColor: fullPlaysetComplete ? EMERALD : PLAY,
                                  opacity: mode === 'playset' ? 1 : 0.55,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-[10px] font-mono text-neutral-400">
                          <span>
                            C {rarityMissingForSet(s, 'common', mode)} · U {rarityMissingForSet(s, 'uncommon', mode)} · R{' '}
                            {rarityMissingForSet(s, 'rare', mode)} · M {rarityMissingForSet(s, 'mythic', mode)}{' '}
                            {mode === 'unique' ? 'missing' : 'copies missing'}
                            {featured ? ` · Featured: ${featured.name}` : ''}
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="text-neutral-500">
                              WC: C{wc.common} U{wc.uncommon} R{wc.rare} M{wc.mythic}
                            </span>
                            {complete && (
                              <span className="flex items-center gap-1 text-emerald-300">
                                <CheckCircle2 className="w-3 h-3" /> Complete
                              </span>
                            )}
                            {craftable && !complete && (
                              <span className="flex items-center gap-1 text-emerald-300">
                                <Hammer className="w-3 h-3" /> Craftable
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {selectedSet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setSelectedSet(null)}
        >
          <div
            className="bg-neutral-950 border border-white/20 shadow-2xl rounded-none w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Set header */}
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/10 shrink-0 bg-neutral-950">
              <div className="flex items-start gap-3 min-w-0">
                <SetSymbol
                  setCode={selectedSet.set_code}
                  className="leading-none shrink-0"
                  style={{
                    fontSize: 56,
                    color: selectedSet.playset_missing_copies === 0 ? EMERALD : selectedSet.missing_cards === 0 ? '#FCD34D' : '#E5E7EB',
                  }}
                />
                {selectedSet.featured_card && (
                  <div className="w-24 h-16 border border-white/15 shrink-0 overflow-hidden bg-neutral-900">
                    <CardImage
                      name={selectedSet.featured_card.name}
                      version="art_crop"
                      printing={{ setCode: selectedSet.set_code }}
                      alt={selectedSet.featured_card.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="text-xl font-display font-bold uppercase tracking-wider text-white truncate">
                    {selectedSet.set_name}
                  </h2>
                  <div className="text-[10px] font-mono text-neutral-400 flex items-center gap-2 flex-wrap mt-0.5">
                    <span className="uppercase">{selectedSet.set_code}</span>
                    {selectedSet.released_at && <span>{selectedSet.released_at}</span>}
                    {selectedSet.set_type && <span>{humanizeSetType(selectedSet.set_type)}</span>}
                  </div>
                  <div className="text-[10px] font-mono text-neutral-300 flex items-center gap-3 flex-wrap mt-1">
                    <span>
                      <span className="text-neutral-500 uppercase">Unique</span>{' '}
                      <span className="text-white font-bold">{selectedSet.completion_pct.toFixed(1)}%</span> ({selectedSet.owned_cards}/
                      {selectedSet.total_cards})
                    </span>
                    <span>
                      <span className="text-neutral-500 uppercase">Playset</span>{' '}
                      <span className="text-white font-bold">{selectedSet.playset_pct.toFixed(1)}%</span> ({selectedSet.playset_copies}/
                      {selectedSet.playset_total})
                    </span>
                    <span>
                      <span className="text-neutral-500 uppercase">Missing WC</span> C
                      {missingWcForSet(selectedSet, mode).common} U{missingWcForSet(selectedSet, mode).uncommon} R
                      {missingWcForSet(selectedSet, mode).rare} M{missingWcForSet(selectedSet, mode).mythic}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMode('unique')}
                    className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                      mode === 'unique' ? 'border-white/40 bg-white/[0.12] text-white font-bold' : 'border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    1+ Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('playset')}
                    className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                      mode === 'playset' ? 'border-white/40 bg-white/[0.12] text-white font-bold' : 'border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    4× Playset
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSet(null)}
                  className="p-1.5 border border-white/15 hover:bg-white/[0.08] text-neutral-300 hover:text-white cursor-pointer rounded-none"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal filters */}
            <div className="shrink-0 border-b border-white/10 bg-neutral-950 px-5 py-3 space-y-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <GlassSearchInput placeholder="Search cards in set..." value={detailSearch} onChange={setDetailSearch} />
                <label className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={missingOnly}
                    onChange={(e) => setMissingOnly(e.target.checked)}
                    className="w-4 h-4 cursor-pointer"
                    style={{ accentColor: GOLD }}
                  />
                  Missing only
                </label>
                <SharpSelect
                  value={cardTypeFilter}
                  onChange={setCardTypeFilter}
                  title="Filter by card type"
                  className="w-44"
                  options={TYPE_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
                />
                <div className="flex-1" />
                <span className="text-[10px] font-mono text-neutral-500">{detailCards.length} cards</span>
              </div>
              <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[9px] font-sans uppercase tracking-wider text-neutral-500 mr-1">Rarity</span>
                  <button
                    type="button"
                    onClick={() => setRarityFilter(new Set())}
                    className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                      rarityFilter.size === 0 ? 'border-white/40 bg-white/[0.12] text-white font-bold' : 'border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    All
                  </button>
                  {([2, 3, 4, 5] as const).map((r) => {
                    const info = RARITY_META[r];
                    const active = rarityFilter.has(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => toggleRarity(r)}
                        className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none flex items-center gap-1 ${
                          active ? 'border-white/40 bg-white/[0.12] font-bold' : 'border-white/10 hover:bg-white/[0.05]'
                        }`}
                        style={{ color: active ? info.color : undefined }}
                      >
                        <span className="w-2 h-2 shrink-0" style={{ backgroundColor: info.color }} />
                        {info.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[9px] font-sans uppercase tracking-wider text-neutral-500 mr-1">Color</span>
                  <button
                    type="button"
                    onClick={() => setColorFilter(new Set())}
                    className={`px-2 py-1 text-[10px] font-mono uppercase tracking-wider border cursor-pointer rounded-none ${
                      colorFilter.size === 0 ? 'border-white/40 bg-white/[0.12] text-white font-bold' : 'border-white/10 text-neutral-400 hover:text-white'
                    }`}
                  >
                    All
                  </button>
                  {COLOR_KEYS.map((c) => {
                    const active = colorFilter.has(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => toggleColor(c)}
                        title={c === 'C' ? 'Colorless' : `Only {${c}}`}
                        className={`px-1.5 py-1 border cursor-pointer rounded-none flex items-center ${
                          active ? 'border-white/50 bg-white/[0.14]' : 'border-white/10 hover:bg-white/[0.06] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <ManaPip symbol={c} size={14} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Card list */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-3 bg-neutral-950">
              {detailLoading ? (
                <div className="py-16 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">Loading set cards...</div>
              ) : detailCards.length === 0 ? (
                <div className="py-16 text-center text-xs font-sans text-neutral-400">
                  {detail && detail.missing_cards === 0 && mode === 'unique' && missingOnly
                    ? 'This set is complete!'
                    : 'No cards match the current filters.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-0.5">
                  {detailCards.map((c) => {
                    const r = RARITY_META[c.rarity] || { label: '—', color: '#9CA3AF' };
                    const isMissing = mode === 'unique' ? c.owned_count < 1 : c.owned_count < 4;
                    const need = mode === 'unique' ? Math.max(0, 1 - c.owned_count) : c.missing_copies;
                    return (
                      <button
                        key={c.grp_id}
                        type="button"
                        onClick={() => {
                          if (c.name && onShowCard) onShowCard({ name: c.name, grp_id: c.grp_id });
                        }}
                        className="flex items-center justify-between gap-2 py-1.5 px-1 border-b border-white/[0.06] hover:bg-white/[0.05] text-left cursor-pointer min-w-0"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-3.5 h-3.5 border shrink-0" style={{ borderColor: r.color }}>
                            {!isMissing && <span className="block w-full h-full" style={{ backgroundColor: r.color }} />}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12px] font-sans font-medium truncate" style={{ color: isMissing ? '#D4D4D8' : r.color }}>
                              {c.name || `Card #${c.grp_id}`}
                              {c.collector_number ? (
                                <span className="text-[10px] font-mono text-neutral-500 ml-1.5">#{c.collector_number}</span>
                              ) : null}
                            </div>
                            <div className="text-[9px] font-sans text-neutral-500 truncate">
                              {c.card_type || '—'} · {r.label}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono">
                          {isMissing ? (
                            <span className="text-neutral-400">
                              Need {need} {mode === 'unique' ? r.label : need === 1 ? 'copy' : 'copies'}
                            </span>
                          ) : (
                            <span className="text-emerald-300">
                              Owned ×{c.owned_count}
                              {mode === 'playset' ? '/4' : ''}
                            </span>
                          )}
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

export default CollectionCompletionPanel;
