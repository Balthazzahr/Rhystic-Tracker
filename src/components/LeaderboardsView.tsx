import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { RefreshCw } from 'lucide-react';
import { GlassSearchInput } from './common';
import {
  LeaderboardCategory,
  LeaderboardChangesPayload,
  LeaderboardSection,
  LeaderboardPodiumCard,
  LeaderboardDetailModal,
} from './leaderboards';

function isTokenCard(card: any): boolean {
  if (!card) return false;
  const name = (card.card_name || card.name || '').toLowerCase();
  const type = (card.card_type || '').toLowerCase();
  const rarity = (card.rarity || '').toLowerCase();
  if (type.includes('token') || rarity === 'token' || name.includes('token')) return true;
  if (type.includes('creature') && (!card.mana_cost || card.mana_cost.trim() === '')) return true;
  return false;
}

interface LeaderboardsViewProps {
  palette: any;
  onShowCard?: (
    card: { name: string; grp_id?: number },
    isCommander?: boolean,
    list?: any[]
  ) => void;
}

export const LeaderboardsView: React.FC<LeaderboardsViewProps> = ({ palette, onShowCard }) => {
  const [loading, setLoading] = useState(true);
  const [leaderboards, setLeaderboards] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [computedAt, setComputedAt] = useState<string | null>(null);
  const [changes, setChanges] = useState<LeaderboardChangesPayload | null>(null);
  const [changeSeq, setChangeSeq] = useState(0);
  const [updateSummary, setUpdateSummary] = useState<{ up: number; down: number } | null>(null);
  const [refreshError, setRefreshError] = useState(false);

  const mountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);

  const applyRefreshResult = useCallback((res: any, animate: boolean) => {
    if (!res) return;
    if (res.snapshot) setLeaderboards(res.snapshot);
    if (res.computed_at) setComputedAt(res.computed_at);
    setRefreshError(false);

    if (animate && res.changed && res.changes?.changed) {
      const categories = res.changes.categories || {};
      let hasMoves = false;
      let up = 0;
      let down = 0;
      Object.values(categories).forEach((cat: any) => {
        const moves = Array.isArray(cat?.moves) ? cat.moves : [];
        if (moves.length > 0) hasMoves = true;
        moves.forEach((m: any) => {
          if (m?.dropped) return;
          const toRank = typeof m.to_rank === 'number' ? m.to_rank : 9999;
          if (toRank > 25) return;
          if (m.is_new) up += 1;
          else if (typeof m.rank_delta === 'number' && m.rank_delta > 0) up += 1;
          else if (typeof m.rank_delta === 'number' && m.rank_delta < 0) down += 1;
        });
      });

      if (hasMoves) {
        // Movement arrows + row highlights intentionally persist until the
        // Leaderboards page is left and re-opened (state lives in this mount).
        setChanges(res.changes);
        setChangeSeq((seq) => seq + 1);
        setUpdateSummary({ up, down });
      }
    }
  }, []);

  const refreshLeaderboards = useCallback(async (force: boolean, animate: boolean) => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (mountedRef.current) setRefreshing(true);
    try {
      const res: any = await invoke('refresh_leaderboards_page', { force });
      if (!mountedRef.current || !res) return;
      applyRefreshResult(res, animate);
    } catch (err) {
      console.error('Failed to refresh leaderboards:', err);
      if (mountedRef.current) {
        setRefreshError(true);
        setLoading(false);
      }
    } finally {
      refreshInFlightRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  }, [applyRefreshResult]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    (async () => {
      // 1. Paint the cached page snapshot instantly when available.
      let hadSnapshot = false;
      try {
        const cached: any = await invoke('get_leaderboards_page_snapshot');
        if (cancelled) return;
        if (cached?.snapshot) {
          setLeaderboards(cached.snapshot);
          setComputedAt(cached.computed_at || null);
          setLoading(false);
          hadSnapshot = true;
        }
      } catch (err) {
        console.error('Failed to read leaderboard snapshot:', err);
      }
      if (cancelled) return;
      // 2. Review the database in the background; animate only real page changes.
      await refreshLeaderboards(false, hadSnapshot);
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, [refreshLeaderboards]);

  const sections: LeaderboardSection[] = useMemo(
    () => [
      {
        domainId: 'combat',
        domainTitle: 'Combat Damage',
        domainSubtitle: 'Attacking power & battle strikes across combat phases',
        domainIconClass: 'ms ms-ability-menace',
        domainColor: '#D97706',
        categories: [
          {
            id: 'combat_single_hit',
            title: 'Highest Single-Hit Strike',
            subtitle: 'Haymakers — Most combat damage in a single swing',
            iconClass: 'ms ms-ability-trample',
            color: '#D97706',
            data: ((leaderboards?.combat_single_hit || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'combat_match_damage',
            title: 'Match Combat Record',
            subtitle: 'Juggernauts — Most combat damage in a single game',
            iconClass: 'ms ms-ability-double-strike',
            color: '#D97706',
            data: ((leaderboards?.combat_match_damage || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'combat_lifetime_damage',
            title: 'Lifetime Combat Dominance',
            subtitle: 'Pure Muscle — Total cumulative combat damage',
            iconClass: 'ms ms-ability-ferocious',
            color: '#D97706',
            data: ((leaderboards?.combat_lifetime_damage || []) as any[]).filter((c) => !isTokenCard(c)),
          },
        ],
      },
      {
        domainId: 'spells',
        domainTitle: 'Non-Combat (Spells & Abilities) Damage',
        domainSubtitle: 'Direct burns, triggered abilities, and multi-target board wipes',
        domainIconClass: 'ms ms-instant',
        domainColor: '#8B70CD',
        categories: [
          {
            id: 'spell_single_hit',
            title: 'Highest Single Cast / Hit',
            subtitle: 'Annihilators — Most damage in 1 cast (AoE summed)',
            iconClass: 'ms ms-ability-annihilator',
            color: '#8B70CD',
            data: ((leaderboards?.spell_single_hit || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'spell_match_damage',
            title: 'Match Spell Record',
            subtitle: 'Arcane Nukes — Most spell damage in a single game',
            iconClass: 'ms ms-instant',
            color: '#8B70CD',
            data: ((leaderboards?.spell_match_damage || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'spell_lifetime_damage',
            title: 'Lifetime Spell Dominance',
            subtitle: 'Spell Slingers — Total cumulative non-combat damage',
            iconClass: 'ms ms-planeswalker',
            color: '#8B70CD',
            data: ((leaderboards?.spell_lifetime_damage || []) as any[]).filter((c) => !isTokenCard(c)),
          },
        ],
      },
      {
        domainId: 'honors',
        domainTitle: 'Honors, Engine & Utility Dominance',
        domainSubtitle: 'Card advantage, cast frequencies, and match awards',
        domainIconClass: 'ms ms-ability-duels-renowned',
        domainColor: '#10B981',
        categories: [
          {
            id: 'most_decorated',
            title: 'Most Decorated Cards',
            subtitle: 'Honors — Most lifetime achievements won',
            iconClass: 'ms ms-ability-duels-renowned',
            color: '#10B981',
            data: ((leaderboards?.most_decorated || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'card_draw_engines',
            title: 'Card Draw Engines',
            subtitle: 'Gas In The Tank — Most total cards drawn',
            iconClass: 'ms ms-ability-cycling',
            color: '#10B981',
            data: ((leaderboards?.card_draw_engines || []) as any[]).filter((c) => !isTokenCard(c)),
          },
          {
            id: 'battlefield_stalwarts',
            title: 'Battlefield Stalwarts',
            subtitle: 'Trusty Steeds — Most times cast or played',
            iconClass: 'ms ms-ability-convoke',
            color: '#10B981',
            data: ((leaderboards?.battlefield_stalwarts || []) as any[]).filter((c) => !isTokenCard(c)),
          },
        ],
      },
    ],
    [leaderboards]
  );

  const isSearchActive = searchQuery.trim().length > 0;
  const cleanQuery = searchQuery.toLowerCase().trim();
  const accentColor = palette?.accent || '#A855F7';

  const expandedCategory = useMemo(() => {
    if (!expandedCategoryId) return null;
    for (const sec of sections) {
      const match = sec.categories.find((cat) => cat.id === expandedCategoryId);
      if (match) return match;
    }
    return null;
  }, [sections, expandedCategoryId]);

  const snapshotTimeLabel = useMemo(() => {
    if (!computedAt) return '';
    const date = new Date(computedAt);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [computedAt]);

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 px-8 py-4 overflow-hidden select-none">
      {/* 1. HEADER */}
      <div className="flex items-center justify-between pb-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="ms ms-ability-kicker text-2xl" style={{ color: accentColor }} />
          <h1 className="text-[26px] font-display font-bold tracking-[0.12em] uppercase text-white leading-none">
            LEADERBOARDS
          </h1>
          <span className="text-xs text-neutral-400 font-sans ml-2">
            (Top performers & all-time records across 9 combat & arcane domains)
          </span>
        </div>
      </div>

      {/* 2. TOP FILTER / SEARCH TOOLBAR */}
      <div className="shrink-0 flex items-center justify-between gap-2.5 pb-1 flex-wrap">
        <GlassSearchInput
          placeholder="Search for card..."
          value={searchQuery}
          onChange={setSearchQuery}
        />
        <div className="flex items-center gap-2 ml-auto">
          {!loading && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 border border-white/10 rt-panel-inset text-[10px] font-mono uppercase tracking-wider text-neutral-400 whitespace-nowrap">
              {refreshing ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin text-neutral-400" />
                  <span>Checking for changes…</span>
                </>
              ) : refreshError ? (
                <span className="text-rose-300">Refresh failed · showing snapshot</span>
              ) : updateSummary ? (
                <>
                  <span className="text-neutral-200">Updated</span>
                  {updateSummary.up > 0 && (
                    <span className="text-emerald-400 font-bold">▲{updateSummary.up}</span>
                  )}
                  {updateSummary.down > 0 && (
                    <span className="text-rose-400 font-bold">▼{updateSummary.down}</span>
                  )}
                </>
              ) : snapshotTimeLabel ? (
                <span>Snapshot · {snapshotTimeLabel}</span>
              ) : (
                <span>Up to date</span>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={() => refreshLeaderboards(true, true)}
            disabled={refreshing || loading}
            title="Refresh leaderboards"
            className="flex items-center justify-center p-1.5 border border-white/10 rt-panel hover:border-white/25 text-neutral-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer rounded-none"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 3. MAIN SCROLLABLE CONTENT */}
      <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3 pr-1 min-h-0">
        {loading ? (
          <div className="py-24 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
            Calculating Hall of Fame records...
          </div>
        ) : (
          sections.map((sec) => (
            <div key={sec.domainId} className="space-y-0">
              {/* 3 Columns Grid with Responsive Cascading (1 col on small/medium, 2 cols on desktop/lg, 3 cols on xl+) */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {sec.categories.map((cat) => (
                  <LeaderboardPodiumCard
                    key={cat.id}
                    category={cat}
                    isSearchActive={isSearchActive}
                    cleanQuery={cleanQuery}
                    onExpand={(c) => setExpandedCategoryId(c.id)}
                    onShowCard={onShowCard}
                    categoryChanges={changes?.categories?.[cat.id] || null}
                    changeSeq={changeSeq}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* 4. EXPANDED MODAL (TOP 25 / SEARCH ALL CARDS) */}
      <LeaderboardDetailModal
        category={expandedCategory}
        onClose={() => setExpandedCategoryId(null)}
        onShowCard={onShowCard}
        categoryChanges={
          expandedCategory ? changes?.categories?.[expandedCategory.id] || null : null
        }
        changeSeq={changeSeq}
      />
    </div>
  );
};

export default LeaderboardsView;
