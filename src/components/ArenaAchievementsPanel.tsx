import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Award, CheckCircle2, Clock, RefreshCw, Sparkles, Star, ChevronRight, ChevronDown } from 'lucide-react';
import { GlassSearchInput } from './common';
import { SetSymbol } from './common/SetSymbol';
import { ManaPip } from './ManaPip';

export interface ArenaAchievementRow {
  graph_id: string;
  node_id: string;
  status: number | null;
  status_label: string;
  progress_kind: string | null;
  current_progress: number | null;
  max_progress: number | null;
  threshold_progress: number | null;
  completed_at: string | null;
  is_close_to_complete: boolean;
  is_recently_progressed: boolean;
  is_one_shot: boolean;
  is_claimable: boolean;
  is_favorite: boolean;
  source: string;
  updated_at: string;
  display_name?: string | null;
  description?: string | null;
  category?: string | null;
  sub_category?: string | null;
  color_key?: string | null;
  hidden?: boolean;
}

interface ArenaAchievementsPanelProps {
  palette: any;
  onSummary?: (summary: { total: number; completed: number }) => void;
}

const CATEGORY_ORDER = [
  'Core Achievements',
  'Color Masteries',
  'Wizards Play Network Achievements',
  'Star Trek™ Achievements',
  'Reality Fracture Achievements',
];

const CORE_SUB_ORDER = [
  'Welcome to MTG Arena!',
  'MTG Arena Milestones',
  'MTG Arena Formats',
  'Advanced Achievements',
];
const COLOR_SUB_ORDER = [
  'Color Mastery: White',
  'Color Mastery: Blue',
  'Color Mastery: Black',
  'Color Mastery: Red',
  'Color Mastery: Green',
];

const SUB_DESCRIPTIONS: Record<string, string> = {
  'Welcome to MTG Arena!': 'Get to know Magic: The Gathering Arena!',
  'MTG Arena Milestones': 'Celebrate your play and collection milestones.',
  'MTG Arena Formats': 'Explore the major formats in Magic: The Gathering Arena.',
  'Advanced Achievements': 'Try your hand at completing these expert-level challenges!',
  'Color Mastery: White': 'Practice honor and virtue through achievements that embody the color White.',
  'Color Mastery: Blue': 'Perfect your logic and strategy through achievements that embody the color Blue.',
  'Color Mastery: Black': 'All will know of your power and ambition through achievements that embody the color Black.',
  'Color Mastery: Red': 'Express your passion and rage through achievements that embody the color Red.',
  'Color Mastery: Green': 'Follow your instincts and prove your might through achievements that embody the color Green.',
};

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  'Core Achievements': 'The core Magic: The Gathering Arena achievement collection.',
  'Color Masteries': 'Prove your mastery of each color of Magic.',
  'Wizards Play Network Achievements': 'Organized play achievements from Wizards Play Network events.',
  'Star Trek™ Achievements': 'Limited-time Star Trek™ set achievements.',
  'Reality Fracture Achievements': 'Reality Fracture set achievements and hidden challenges.',
};

const ACHIEVEMENT_LS_COLLAPSED_CATEGORIES = 'rhystic_arena_achievement_collapsed_categories_v1';
const ACHIEVEMENT_LS_EXPANDED_GROUPS = 'rhystic_arena_achievement_expanded_groups_v1';
const CORE_GOLD = '#D4AF37';

function loadStringSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveStringSet(key: string, value: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(value)));
  } catch {
    // ignore storage errors
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return `rgba(212,175,55,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function categoryFillColor(category: string): string {
  switch (category) {
    case 'Core Achievements':
      return CORE_GOLD;
    case 'Color Masteries':
      return '#E5E7EB';
    case 'Wizards Play Network Achievements':
      return '#F59E0B';
    case 'Star Trek™ Achievements':
      return '#38BDF8';
    case 'Reality Fracture Achievements':
      return '#E879F9';
    default:
      return CORE_GOLD;
  }
}

function subFillColor(category: string, sub: string): string {
  if (category === 'Color Masteries') {
    if (sub.includes('White')) return '#E8E2CC';
    if (sub.includes('Blue')) return '#60A5FA';
    if (sub.includes('Black')) return '#8B7BB5';
    if (sub.includes('Red')) return '#D06B52';
    if (sub.includes('Green')) return '#5FA777';
  }
  return categoryFillColor(category);
}

function graphLabel(graphId: string): string {
  return graphId.replace(/^Achievements_/, '');
}

function statusDisplay(row: ArenaAchievementRow): { label: string; color: string; border: string; bg: string } {
  if (row.is_claimable) {
    return { label: 'Claimable', color: 'text-amber-300', border: 'border-amber-400/50', bg: 'bg-amber-500/15' };
  }
  switch (row.status_label) {
    case 'completed':
      return { label: 'Completed', color: 'text-emerald-300', border: 'border-emerald-400/40', bg: 'bg-emerald-500/12' };
    case 'in_progress':
    case 'available':
      return { label: 'In Progress', color: 'text-sky-300', border: 'border-sky-400/40', bg: 'bg-sky-500/12' };
    case 'locked':
      return { label: 'Locked', color: 'text-neutral-400', border: 'border-white/15', bg: 'bg-white/[0.03]' };
    default:
      return { label: 'Tracked', color: 'text-neutral-300', border: 'border-white/15', bg: 'bg-white/[0.03]' };
  }
}

function progressRatio(row: ArenaAchievementRow): number | null {
  if (row.progress_kind === 'threshold' && row.threshold_progress != null) {
    const raw = row.threshold_progress <= 1 ? row.threshold_progress : row.threshold_progress / 100;
    return Math.max(0, Math.min(1, raw));
  }
  if (row.current_progress != null && row.max_progress != null && row.max_progress > 0) {
    return Math.max(0, Math.min(1, row.current_progress / row.max_progress));
  }
  return null;
}

function progressText(row: ArenaAchievementRow): string | null {
  if (row.progress_kind === 'threshold' && row.threshold_progress != null) {
    const pct = row.threshold_progress <= 1 ? row.threshold_progress * 100 : row.threshold_progress;
    return `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
  }
  if (row.current_progress != null && row.max_progress != null && row.max_progress > 0) {
    return `${row.current_progress.toLocaleString()} / ${row.max_progress.toLocaleString()}`;
  }
  if (row.current_progress != null) {
    return `${row.current_progress.toLocaleString()}`;
  }
  if (row.threshold_progress != null) {
    const pct = row.threshold_progress <= 1 ? row.threshold_progress * 100 : row.threshold_progress;
    return `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
  }
  return null;
}

const formatDate = (iso: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

function categorySortIndex(cat: string): number {
  const idx = CATEGORY_ORDER.indexOf(cat);
  return idx >= 0 ? idx : CATEGORY_ORDER.length;
}

function subSortIndex(cat: string, sub: string): number {
  if (cat === 'Core Achievements') {
    const idx = CORE_SUB_ORDER.indexOf(sub);
    return idx >= 0 ? idx : CORE_SUB_ORDER.length;
  }
  if (cat === 'Color Masteries') {
    const idx = COLOR_SUB_ORDER.indexOf(sub);
    return idx >= 0 ? idx : COLOR_SUB_ORDER.length;
  }
  return 0;
}

const CategoryIcon: React.FC<{ category: string; color: string; size?: number }> = ({ category, color, size = 34 }) => {
  const style: React.CSSProperties = { color };
  if (category === 'Core Achievements') {
    return <span className="ms ms-ability-duels-renowned leading-none shrink-0" style={{ ...style, fontSize: size }} />;
  }
  if (category === 'Color Masteries') {
    return <span className="ms ms-multicolor leading-none shrink-0" style={{ ...style, fontSize: size }} />;
  }
  if (category === 'Star Trek™ Achievements') {
    return <SetSymbol setCode="TRK" className="leading-none shrink-0" style={{ ...style, fontSize: size }} />;
  }
  if (category === 'Reality Fracture Achievements') {
    return <SetSymbol setCode="FRA" className="leading-none shrink-0" style={{ ...style, fontSize: size }} />;
  }
  if (category === 'Wizards Play Network Achievements') {
    return <span className="ms ms-ability-party leading-none shrink-0" style={{ ...style, fontSize: size }} />;
  }
  return <Award style={{ color, width: size, height: size }} className="shrink-0" />;
};

const SubIcon: React.FC<{ category: string; sub: string; color: string; size?: number }> = ({ category, sub, color, size = 26 }) => {
  if (category === 'Color Masteries') {
    const letter = sub.includes('White') ? 'W' : sub.includes('Blue') ? 'U' : sub.includes('Black') ? 'B' : sub.includes('Red') ? 'R' : 'G';
    return <ManaPip symbol={letter} size={size} />;
  }
  if (category === 'Core Achievements') {
    const cls = 'leading-none shrink-0';
    const st = { color, fontSize: size };
    if (sub === 'Welcome to MTG Arena!') return <span className={`ms ms-planeswalker ${cls}`} style={st} />;
    if (sub === 'MTG Arena Formats') return <span className={`ms ms-instant ${cls}`} style={st} />;
    if (sub === 'Advanced Achievements') return <span className={`ms ms-battle ${cls}`} style={st} />;
    return <span className={`ms ms-creature ${cls}`} style={st} />;
  }
  if (category === 'Star Trek™ Achievements') {
    return <SetSymbol setCode="TRK" className="leading-none shrink-0" style={{ color, fontSize: size }} />;
  }
  if (category === 'Reality Fracture Achievements') {
    return <SetSymbol setCode="FRA" className="leading-none shrink-0" style={{ color, fontSize: size }} />;
  }
  return <Award className="shrink-0" style={{ color, width: size, height: size }} />;
};

export const ArenaAchievementsPanel: React.FC<ArenaAchievementsPanelProps> = ({ palette, onSummary }) => {
  const [rows, setRows] = useState<ArenaAchievementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'in_progress' | 'close' | 'recent' | 'claimable'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  // Default view: category sections expanded to subgroup headings, individual
  // achievement groups collapsed. Both states persist across tabs/app restarts.
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(() =>
    loadStringSet(ACHIEVEMENT_LS_COLLAPSED_CATEGORIES)
  );
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() =>
    loadStringSet(ACHIEVEMENT_LS_EXPANDED_GROUPS)
  );
  const hasLoadedRef = useRef(false);
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    saveStringSet(ACHIEVEMENT_LS_COLLAPSED_CATEGORIES, collapsedCategories);
  }, [collapsedCategories]);

  useEffect(() => {
    saveStringSet(ACHIEVEMENT_LS_EXPANDED_GROUPS, expandedGroups);
  }, [expandedGroups]);

  const load = useCallback(async (silent = false) => {
    if (!silent && !hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      const res = await invoke<ArenaAchievementRow[]>('get_arena_achievements');
      setRows((res || []).filter((r) => !r.hidden));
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
    const onFocus = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current < 700) return;
      lastRefreshRef.current = now;
      load(true);
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('rhystic-arena-achievements-updated', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('rhystic-arena-achievements-updated', onFocus);
    };
  }, [load]);

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, { total: number; completed: number }>();
    for (const r of rows) {
      const cat = r.category || 'Other Achievements';
      const cur = counts.get(cat) || { total: 0, completed: 0 };
      cur.total += 1;
      if (r.status_label === 'completed') cur.completed += 1;
      counts.set(cat, cur);
    }
    return Array.from(counts.entries()).sort(
      (a, b) => categorySortIndex(a[0]) - categorySortIndex(b[0]) || a[0].localeCompare(b[0])
    );
  }, [rows]);

  const summary = useMemo(() => {
    let completed = 0;
    let inProgress = 0;
    let close = 0;
    let recent = 0;
    let claimable = 0;
    for (const r of rows) {
      if (r.status_label === 'completed') completed += 1;
      if (r.status_label === 'in_progress' || r.status_label === 'available') inProgress += 1;
      if (r.is_close_to_complete) close += 1;
      if (r.is_recently_progressed) recent += 1;
      if (r.is_claimable) claimable += 1;
    }
    return { total: rows.length, completed, inProgress, close, recent, claimable };
  }, [rows]);

  useEffect(() => {
    onSummary?.({ total: summary.total, completed: summary.completed });
  }, [summary.total, summary.completed, onSummary]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const cat = r.category || 'Other Achievements';
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      switch (statusFilter) {
        case 'completed':
          if (r.status_label !== 'completed') return false;
          break;
        case 'in_progress':
          if (r.status_label !== 'in_progress' && r.status_label !== 'available') return false;
          break;
        case 'close':
          if (!r.is_close_to_complete) return false;
          break;
        case 'recent':
          if (!r.is_recently_progressed) return false;
          break;
        case 'claimable':
          if (!r.is_claimable) return false;
          break;
        default:
          break;
      }
      if (!q) return true;
      const hay = `${r.display_name || ''} ${r.description || ''} ${r.sub_category || ''} ${cat} ${r.node_id} ${graphLabel(r.graph_id)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search, statusFilter, categoryFilter]);

  const grouped = useMemo(() => {
    const cats = new Map<string, Map<string, ArenaAchievementRow[]>>();
    for (const r of filtered) {
      const cat = r.category || 'Other Achievements';
      const sub = r.sub_category || 'General';
      let subs = cats.get(cat);
      if (!subs) {
        subs = new Map();
        cats.set(cat, subs);
      }
      const list = subs.get(sub);
      if (list) list.push(r);
      else subs.set(sub, [r]);
    }
    const result: Array<{
      category: string;
      subs: Array<{ sub: string; rows: ArenaAchievementRow[]; completed: number }>;
      total: number;
      completed: number;
    }> = [];
    const sortedCats = Array.from(cats.entries()).sort(
      (a, b) => categorySortIndex(a[0]) - categorySortIndex(b[0]) || a[0].localeCompare(b[0])
    );
    for (const [cat, subs] of sortedCats) {
      const subList: Array<{ sub: string; rows: ArenaAchievementRow[]; completed: number }> = [];
      let total = 0;
      let completed = 0;
      const sortedSubs = Array.from(subs.entries()).sort(
        (a, b) => subSortIndex(cat, a[0]) - subSortIndex(cat, b[0]) || a[0].localeCompare(b[0])
      );
      for (const [sub, list] of sortedSubs) {
        const done = list.filter((r) => r.status_label === 'completed').length;
        list.sort((a, b) => {
          const rank = (r: ArenaAchievementRow) =>
            r.is_claimable ? 0 : r.status_label === 'in_progress' || r.status_label === 'available' ? 1 : r.status_label === 'completed' ? 3 : 2;
          return (
            rank(a) - rank(b) ||
            (a.display_name || a.node_id).localeCompare(b.display_name || b.node_id)
          );
        });
        subList.push({ sub, rows: list, completed: done });
        total += list.length;
        completed += done;
      }
      result.push({ category: cat, subs: subList, total, completed });
    }
    return result;
  }, [filtered]);

  const accent = palette?.accent || '#A855F7';
  const forceExpand = search.trim().length > 0 || statusFilter !== 'all';
  const toggleCategory = (cat: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };
  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 flex items-center gap-2.5 flex-wrap rt-panel border border-white/10 px-3 py-2">
        <GlassSearchInput placeholder="Search Arena achievements..." value={search} onChange={setSearch} />
        <div className="flex items-center gap-0.5 rt-panel-inset border border-white/10 p-0.5">
          {([
            ['all', 'All'],
            ['in_progress', 'In Progress'],
            ['completed', 'Completed'],
            ['close', 'Close'],
            ['recent', 'Recent'],
            ['claimable', 'Claimable'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`px-2.5 py-1 border rounded-none text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                statusFilter === id ? 'rt-tab-selected' : 'rt-tab-unselected'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => load(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider bg-transparent hover:bg-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
          title="Refresh Arena achievements"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Summary cards */}
      <div className="shrink-0 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {[
          { label: 'Tracked', value: summary.total, icon: <Award className="w-3.5 h-3.5" />, color: accent },
          { label: 'Completed', value: summary.completed, icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: '#34D399' },
          { label: 'In Progress', value: summary.inProgress, icon: <Clock className="w-3.5 h-3.5" />, color: '#38BDF8' },
          { label: 'Close To Complete', value: summary.close, icon: <Sparkles className="w-3.5 h-3.5" />, color: '#FBBF24' },
          { label: 'Recently Progressed', value: summary.recent, icon: <Star className="w-3.5 h-3.5" />, color: '#C084FC' },
          { label: 'Claimable', value: summary.claimable, icon: <Award className="w-3.5 h-3.5" />, color: '#F59E0B' },
        ].map((stat) => (
          <div key={stat.label} className="border border-white/10 rt-panel px-3 py-2 min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-sans uppercase tracking-wider text-neutral-400">
              <span style={{ color: stat.color }}>{stat.icon}</span>
              <span className="truncate">{stat.label}</span>
            </div>
            <div className="mt-1 text-lg font-mono font-bold text-white tabular-nums">{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Category navigation */}
      <div className="shrink-0 flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`flex items-center gap-1.5 px-3 py-1.5 border cursor-pointer rounded-none text-[10px] font-mono uppercase tracking-wider ${
            categoryFilter === 'all'
              ? 'border-white/35 rt-tab-selected shadow-sm'
              : 'border-white/10 rt-panel text-neutral-400 hover:text-white hover:border-white/25'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          All Achievements ({summary.completed}/{summary.total})
        </button>
        {categoryOptions.map(([cat, counts]) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            title={CATEGORY_DESCRIPTIONS[cat]}
            className={`flex items-center gap-1.5 px-3 py-1.5 border cursor-pointer rounded-none text-[10px] font-mono uppercase tracking-wider ${
              categoryFilter === cat
                ? 'border-white/35 rt-tab-selected shadow-sm'
                : 'border-white/10 rt-panel text-neutral-400 hover:text-white hover:border-white/25'
            }`}
          >
            <CategoryIcon category={cat} color={categoryFillColor(cat)} size={16} />
            {cat} ({counts.completed}/{counts.total})
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-4">
        {loading ? (
          <div className="py-24 text-center text-xs font-mono uppercase tracking-wider text-neutral-500">
            Loading Arena achievements...
          </div>
        ) : error ? (
          <div className="py-16 text-center text-xs font-mono text-rose-400">{error}</div>
        ) : grouped.length === 0 ? (
          <div className="py-20 text-center space-y-3">
            <div className="w-14 h-14 rt-panel border border-white/10 flex items-center justify-center text-neutral-500 mx-auto">
              <Award className="w-6 h-6 opacity-50" />
            </div>
            <h3 className="text-lg font-display font-bold tracking-wide uppercase text-white">
              {rows.length === 0 ? 'No Arena Achievements Captured Yet' : 'No Achievements Match'}
            </h3>
            <p className="text-xs font-sans text-neutral-400 max-w-lg mx-auto leading-relaxed">
              {rows.length === 0
                ? 'Arena achievement graphs are captured from the client StartHook log and, on Linux, from the live HomePageAchievements memory provider. Log in and return to the Arena home screen, then refresh or run a Live Library Sync.'
                : 'Try clearing the search or switching the status/category filter.'}
            </p>
          </div>
        ) : (
          grouped.map((group) => {
            const categoryExpanded =
              !collapsedCategories.has(group.category) || categoryFilter === group.category || forceExpand;
            const categoryPct = group.total > 0 ? group.completed / group.total : 0;
            const categoryComplete = group.total > 0 && group.completed === group.total;
            const categoryColor = categoryFillColor(group.category);
            return (
              <section key={group.category} className="space-y-2">
                {/* Category header with left-to-right completion fill */}
                <button
                  type="button"
                  onClick={() => toggleCategory(group.category)}
                  title={`${group.category}: ${group.completed} of ${group.total} completed`}
                  className="relative w-full overflow-hidden flex items-center justify-between gap-4 border border-white/10 rt-panel rt-panel-hover px-4 py-4 min-h-[78px] text-left cursor-pointer rounded-none"
                >
                  <div
                    className="absolute inset-y-0 left-0 pointer-events-none transition-[width] duration-500 ease-out"
                    style={{
                      width: `${Math.max(0, Math.min(100, categoryPct * 100))}%`,
                      backgroundColor: hexToRgba(categoryColor, categoryComplete ? 0.50 : 0.15),
                      boxShadow: categoryPct > 0
                        ? `inset -1px 0 0 ${hexToRgba(categoryColor, categoryComplete ? 0.85 : 0.4)}`
                        : undefined,
                    }}
                  />
                  <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                    <span className={`shrink-0 ${categoryComplete ? 'text-amber-200' : 'text-neutral-400'}`}>
                      {categoryExpanded ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                    </span>
                    <CategoryIcon category={group.category} color={categoryColor} size={36} />
                    <div className="min-w-0">
                      <h2 className="text-base sm:text-lg font-display font-bold uppercase tracking-wider text-white truncate">
                        {group.category}
                      </h2>
                      {CATEGORY_DESCRIPTIONS[group.category] && (
                        <p className="text-[11px] font-sans text-neutral-400 truncate mt-0.5">
                          {CATEGORY_DESCRIPTIONS[group.category]}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`relative z-10 text-xs font-mono font-bold tabular-nums shrink-0 px-2.5 py-1 border ${
                      categoryComplete
                        ? 'text-neutral-950 border-transparent'
                        : 'text-neutral-200 border-white/15 rt-panel-inset'
                    }`}
                    style={categoryComplete ? { backgroundColor: categoryColor } : undefined}
                  >
                    {group.completed} / {group.total}
                  </span>
                </button>

                {categoryExpanded && (
                  <div className="space-y-2 pl-4 border-l border-white/10 ml-2">
                    {group.subs.map(({ sub, rows: subRows, completed }) => {
                      const groupKey = `${group.category}::${sub}`;
                      const groupExpanded = expandedGroups.has(groupKey) || forceExpand;
                      const subPct = subRows.length > 0 ? completed / subRows.length : 0;
                      const subComplete = subRows.length > 0 && completed === subRows.length;
                      const subColor = subFillColor(group.category, sub);
                      return (
                        <div key={groupKey} className="space-y-2">
                          <button
                            type="button"
                            onClick={() => toggleGroup(groupKey)}
                            title={`${sub}: ${completed} of ${subRows.length} completed`}
                            className="relative w-full overflow-hidden flex items-center justify-between gap-3 rt-panel rt-panel-hover border border-white/10 px-4 py-3.5 min-h-[68px] text-left cursor-pointer rounded-none"
                          >
                            <div
                              className="absolute inset-y-0 left-0 pointer-events-none transition-[width] duration-500 ease-out"
                              style={{
                                width: `${Math.max(0, Math.min(100, subPct * 100))}%`,
                                backgroundColor: hexToRgba(subColor, subComplete ? 0.50 : 0.14),
                                boxShadow: subPct > 0
                                  ? `inset -1px 0 0 ${hexToRgba(subColor, subComplete ? 0.85 : 0.38)}`
                                  : undefined,
                              }}
                            />
                            <div className="relative z-10 flex items-center gap-3 min-w-0">
                              <span className={`shrink-0 ${subComplete ? 'text-amber-200' : 'text-neutral-400'}`}>
                                {groupExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                              </span>
                              <SubIcon category={group.category} sub={sub} color={subColor} size={28} />
                              <div className="min-w-0">
                                <h3 className="text-[13px] sm:text-sm font-sans font-bold uppercase tracking-wider text-neutral-50 truncate">
                                  {sub}
                                </h3>
                                {SUB_DESCRIPTIONS[sub] && (
                                  <p className="text-[10px] font-sans text-neutral-400 truncate mt-0.5">{SUB_DESCRIPTIONS[sub]}</p>
                                )}
                              </div>
                            </div>
                            <span
                              className={`relative z-10 text-[11px] font-mono font-bold tabular-nums shrink-0 px-2 py-0.5 border ${
                                subComplete
                                  ? 'text-neutral-950 border-transparent'
                                  : 'text-neutral-300 border-white/15 rt-panel-inset'
                              }`}
                              style={subComplete ? { backgroundColor: subColor } : undefined}
                            >
                              {completed}/{subRows.length}
                            </span>
                          </button>

                          {groupExpanded && (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 pt-1 pl-4 border-l border-white/10 ml-2">
                              {subRows.map((row) => {
                                const st = statusDisplay(row);
                                const pct = progressText(row);
                                const ratio = progressRatio(row);
                                const isCompleted = row.status_label === 'completed';
                                const desc = row.description;
                                return (
                                  <div
                                    key={`${row.graph_id}:${row.node_id}`}
                                    className={`border p-3 min-w-0 flex flex-col transition-colors rounded-none rt-panel ${
                                      isCompleted
                                        ? 'border-emerald-400/45 hover:border-emerald-300/65'
                                        : 'border-white/10 rt-panel-hover hover:border-white/25'
                                    }`}
                                    style={isCompleted ? { backgroundImage: 'linear-gradient(rgba(16,185,129,0.08), rgba(16,185,129,0.08))' } : undefined}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <h4
                                          className={`text-sm font-sans font-bold leading-snug flex items-start gap-1.5 ${
                                            isCompleted ? 'text-emerald-50' : 'text-white'
                                          }`}
                                          title={`${row.display_name || row.node_id} (${row.node_id})`}
                                        >
                                          {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />}
                                          <span className="min-w-0">{row.display_name || row.node_id}</span>
                                        </h4>
                                        {desc ? (
                                          <p className={`text-[11px] font-sans leading-snug mt-1 ${isCompleted ? 'text-emerald-100/65' : 'text-neutral-400'}`}>{desc}</p>
                                        ) : (
                                          <p className="text-[10px] font-sans text-neutral-600 italic mt-1">
                                            No description available.
                                          </p>
                                        )}
                                      </div>
                                      <span className={`text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 border shrink-0 ${st.bg} ${st.border} ${st.color}`}>
                                        {st.label}
                                      </span>
                                    </div>

                                    <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1.5">
                                      {ratio != null && (
                                        <div className="h-1.5 w-full rt-panel-inset overflow-hidden">
                                          <div
                                            className={`h-full ${isCompleted ? 'bg-emerald-400' : 'bg-sky-400/80'}`}
                                            style={{ width: `${Math.round(ratio * 100)}%` }}
                                          />
                                        </div>
                                      )}
                                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-neutral-400">
                                        <span className="tabular-nums">
                                          {pct
                                            ? pct.includes('/') || pct.includes('%')
                                              ? pct
                                              : `Progress: ${pct}`
                                            : isCompleted
                                              ? 'Completed'
                                              : row.is_one_shot
                                                ? 'One-shot challenge'
                                                : 'In progress'}
                                        </span>
                                        <span className="flex items-center gap-1.5 shrink-0">
                                          {row.is_one_shot && (
                                            <span className="text-[9px] uppercase tracking-wider px-1 border border-purple-400/40 text-purple-300">
                                              One-shot
                                            </span>
                                          )}
                                          {row.is_close_to_complete && (
                                            <span className="text-[9px] uppercase tracking-wider px-1 border border-amber-400/40 text-amber-300">
                                              Close
                                            </span>
                                          )}
                                          {row.is_recently_progressed && (
                                            <span className="text-[9px] uppercase tracking-wider px-1 border border-fuchsia-400/40 text-fuchsia-300">
                                              Recent
                                            </span>
                                          )}
                                          <span className="text-neutral-500">{formatDate(row.completed_at)}</span>
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ArenaAchievementsPanel;
