import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ManaFontPip } from '../ManaFontPip';
import { semanticDeltaColor, semanticWinRateColor } from './helpers';

export interface CardDraftRating {
  expansion: string;
  format: string;
  dataset_date: string;
  is_test_fixture: boolean;
  letter_grade: string | null;
  gih_wr: number | null;
  gih_games: number;
  oh_wr: number | null;
  alsa: number | null;
  ata: number | null;
  iwd: number | null;
  rank_method: string;
}

interface DraftPanelProps {
  ratings: CardDraftRating[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  loading?: boolean;
  inspectorStats?: any;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

/** Verified from 17Lands TRK PickTwoDraft data: raw pick_number is 0..6 (1..7). */
const PICK_TWO_MAX = 7;
const DEFAULT_PICK_MAX = 14;

const GRADE_SEGMENTS = [
  { letter: 'F', color: '#EF4444' },
  { letter: 'D', color: '#F97316' },
  { letter: 'C', color: '#F59E0B' },
  { letter: 'B', color: '#3B82F6' },
  { letter: 'A', color: '#10B981' },
] as const;

const formatLabel = (format: string): string => {
  switch (format) {
    case 'PremierDraftCombined':
    case 'PremierDraft':
      return 'Premier';
    case 'PickTwoDraft':
      return 'Pick Two';
    case 'QuickDraft':
      return 'Quick';
    case 'TradDraft':
      return 'Traditional';
    case 'TestFixture':
      return 'Test Fixture';
    default:
      return format;
  }
};

const formatPopularityRank = (format: string): number => {
  switch (format) {
    case 'PremierDraftCombined':
      return 0;
    case 'PremierDraft':
      return 1;
    case 'PickTwoDraft':
      return 2;
    case 'TradDraft':
      return 3;
    case 'QuickDraft':
      return 4;
    default:
      return 5;
  }
};

const pickTrackMax = (format: string): number =>
  /picktwo/i.test(format) ? PICK_TWO_MAX : DEFAULT_PICK_MAX;

const ordinal = (n: number): string => {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
};

const pickTrackPercent = (value: number, max: number): number => {
  if (!Number.isFinite(value) || max <= 1) return 0;
  const clamped = Math.min(max, Math.max(1, value));
  return ((clamped - 1) / (max - 1)) * 100;
};

const getPickBand = (format: string, ata: number | null | undefined) => {
  if (ata === null || ata === undefined || !Number.isFinite(Number(ata))) return null;
  const value = Number(ata);
  const max = pickTrackMax(format);
  const isPickTwo = /picktwo/i.test(format);
  const earlyLimit = isPickTwo ? 2.0 : 2.5;
  const lateLimit = max * 0.65;
  if (value <= earlyLimit) {
    return {
      key: 'early',
      label: 'Early Pick',
      color: '#93C5FD',
      backgroundColor: 'rgba(59, 130, 246, 0.16)',
      borderColor: 'rgba(96, 165, 250, 0.55)',
    };
  }
  if (value >= lateLimit) {
    return {
      key: 'late',
      label: 'Late / Wheel',
      color: '#CBD5E1',
      backgroundColor: 'rgba(148, 163, 184, 0.12)',
      borderColor: 'rgba(148, 163, 184, 0.35)',
    };
  }
  return {
    key: 'mid',
    label: 'Mid Pack',
    color: '#FBBF24',
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    borderColor: 'rgba(251, 191, 36, 0.4)',
  };
};

const parseDraftGrade = (grade?: string | null) => {
  if (!grade) return null;
  const raw = String(grade).trim().toUpperCase();
  const base = raw[0];
  const index = GRADE_SEGMENTS.findIndex((s) => s.letter === base);
  if (index < 0) return null;
  const modifier = raw.includes('-') ? '-' : raw.includes('+') ? '+' : '';
  return {
    base,
    modifier,
    label: `${base}${modifier}`,
    index,
    color: GRADE_SEGMENTS[index].color,
  };
};

export const DraftPanel: React.FC<DraftPanelProps> = ({
  ratings,
  selectedIndex,
  onSelectIndex,
  loading = false,
  inspectorStats,
  expanded = true,
  onToggleExpanded,
}) => {
  const safeIndex =
    ratings.length > 0 ? Math.min(Math.max(selectedIndex, 0), ratings.length - 1) : 0;
  const isCollapsed = Boolean(onToggleExpanded) && !expanded;
  const [moreFormatsOpen, setMoreFormatsOpen] = useState(false);
  const formatMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreFormatsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setMoreFormatsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreFormatsOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreFormatsOpen]);
  const selected = ratings[safeIndex] || null;
  const uniqueExpansions = new Set(
    ratings.map((r) => (r.expansion || '').toUpperCase()).filter(Boolean)
  );
  const includeExpansion = uniqueExpansions.size > 1;
  // Deduplicate format toggles that share a display label (e.g. PremierDraft vs
  // PremierDraftCombined). Prefer non-fixture data, then newest date, then larger sample.
  let formatOptions: Array<{ index: number; rating: CardDraftRating; label: string }> = [];
  {
    const byKey = new Map<
      string,
      { index: number; rating: CardDraftRating; label: string }
    >();
    ratings.forEach((r, index) => {
      const label = includeExpansion
        ? `${r.expansion} · ${formatLabel(r.format)}`
        : formatLabel(r.format);
      const key = `${String(r.expansion || '').toUpperCase()}|${label}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { index, rating: r, label });
        return;
      }
      const ex = existing.rating;
      const existingTest = ex.is_test_fixture ? 1 : 0;
      const nextTest = r.is_test_fixture ? 1 : 0;
      let preferNext = false;
      if (existingTest !== nextTest) {
        preferNext = nextTest < existingTest;
      } else {
        const exDate = String(ex.dataset_date || '');
        const nextDate = String(r.dataset_date || '');
        if (nextDate !== exDate) {
          preferNext = nextDate > exDate;
        } else if ((r.gih_games || 0) !== (ex.gih_games || 0)) {
          preferNext = (r.gih_games || 0) > (ex.gih_games || 0);
        } else if (r.format !== ex.format) {
          preferNext =
            r.format === 'PremierDraftCombined' && ex.format === 'PremierDraft';
        }
      }
      if (preferNext) byKey.set(key, { index, rating: r, label });
    });
    formatOptions = Array.from(byKey.values()).sort((a, b) => {
      const dateA = String(a.rating.dataset_date || '');
      const dateB = String(b.rating.dataset_date || '');
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const popA = formatPopularityRank(a.rating.format);
      const popB = formatPopularityRank(b.rating.format);
      if (popA !== popB) return popA - popB;
      const expA = String(a.rating.expansion || '').toUpperCase();
      const expB = String(b.rating.expansion || '').toUpperCase();
      if (expA !== expB) return expA.localeCompare(expB);
      return a.index - b.index;
    });
  }
  const selectedFormatLabel = selected
    ? includeExpansion
      ? `${selected.expansion} · ${formatLabel(selected.format)}`
      : formatLabel(selected.format)
    : null;


  const contexts: any[] = Array.isArray(inspectorStats?.draft_contexts)
    ? inspectorStats.draft_contexts
    : [];
  const context = selected
    ? contexts.find(
        (c) =>
          String(c.expansion || '').toUpperCase() === String(selected.expansion || '').toUpperCase() &&
          c.format === selected.format &&
          Boolean(c.is_test_fixture) === Boolean(selected.is_test_fixture)
      ) ||
      contexts.find(
        (c) =>
          String(c.expansion || '').toUpperCase() === String(selected.expansion || '').toUpperCase() &&
          c.format === selected.format
      ) ||
      null
    : null;
  const colorPairs: any[] =
    context && Array.isArray(context.color_pairs)
      ? [...context.color_pairs].sort(
          (a, b) => (Number(b?.gih_wr) || 0) - (Number(a?.gih_wr) || 0)
        )
      : [];
  const topColorPairs = colorPairs.slice(0, 4);
  const pairCount = topColorPairs.length;
  const pairSizing =
    pairCount <= 1
      ? { guild: 'text-[18px]', stats: 'text-[15px]', pip: 20, gap: 'gap-y-3' }
      : pairCount === 2
      ? { guild: 'text-[15px]', stats: 'text-[13px]', pip: 18, gap: 'gap-y-2.5' }
      : pairCount === 3
      ? { guild: 'text-[12px]', stats: 'text-[11px]', pip: 15, gap: 'gap-y-2' }
      : { guild: 'text-[10px]', stats: 'text-[10px]', pip: 13, gap: 'gap-y-1.5' };
  const picks = inspectorStats?.draft_picks;
  const meanGihWr = context?.mean_gih_wr;
  const hasMean = meanGihWr !== null && meanGihWr !== undefined;
  const cardGihWr = selected?.gih_wr ?? null;
  const deltaVsSetPts =
    hasMean && cardGihWr !== null ? (cardGihWr - Number(meanGihWr)) * 100 : null;

  const summaryGrade = selected?.letter_grade || '—';
  const summaryGih =
    selected?.gih_wr !== null && selected?.gih_wr !== undefined
      ? `${(selected.gih_wr * 100).toFixed(1)}%`
      : '—';
  const summaryIwd =
    selected?.iwd !== null && selected?.iwd !== undefined
      ? `${selected.iwd >= 0 ? '+' : '-'}${Math.abs(selected.iwd * 100).toFixed(1)}%`
      : '—';
  const summaryRank =
    context && context.rank !== null && context.rank !== undefined
      ? `#${context.rank}`
      : '—';

  const parsedGrade = parseDraftGrade(selected?.letter_grade);
  const indicatorPct = parsedGrade
    ? ((parsedGrade.index +
        0.5 +
        (parsedGrade.modifier === '-' ? -1 / 3 : parsedGrade.modifier === '+' ? 1 / 3 : 0)) /
        5) *
      100
    : null;

  const gradeAdvice = parsedGrade
    ? {
        A: {
          label: 'MAX PRIORITY',
          color: '#F97316',
          backgroundColor: 'rgba(249, 115, 22, 0.16)',
          borderColor: 'rgba(249, 115, 22, 0.75)',
        },
        B: {
          label: 'PICK EARLY',
          color: '#3B82F6',
          backgroundColor: 'rgba(59, 130, 246, 0.16)',
          borderColor: 'rgba(59, 130, 246, 0.75)',
        },
        C: {
          label: 'MID-PACK',
          color: '#D6C6A8',
          backgroundColor: 'rgba(214, 198, 168, 0.14)',
          borderColor: 'rgba(214, 198, 168, 0.65)',
        },
        D: {
          label: 'LATE PICK',
          color: '#A3B18A',
          backgroundColor: 'rgba(163, 177, 138, 0.14)',
          borderColor: 'rgba(163, 177, 138, 0.65)',
        },
        F: {
          label: "DON'T TOUCH",
          color: '#EF4444',
          backgroundColor: 'rgba(239, 68, 68, 0.15)',
          borderColor: 'rgba(239, 68, 68, 0.75)',
        },
      }[parsedGrade.base as 'A' | 'B' | 'C' | 'D' | 'F']
    : null;

  const gihPct = selected?.gih_wr !== null && selected?.gih_wr !== undefined
    ? selected.gih_wr * 100
    : null;
  const gihColor = semanticWinRateColor(gihPct, selected?.gih_games);
  const iwdPct = selected?.iwd !== null && selected?.iwd !== undefined
    ? selected.iwd * 100
    : null;
  const iwdColor = semanticDeltaColor(iwdPct);
  const meanPct = hasMean ? Number(meanGihWr) * 100 : null;
  const meanColor = semanticWinRateColor(meanPct);

  const primaryFormatOptions = formatOptions.slice(0, 2);
  const extraFormatOptions = formatOptions.slice(2);
  const activeExtraFormat = extraFormatOptions.find(
    (option) => option.label === selectedFormatLabel
  );
  const formatButtonClass = (active: boolean) =>
    `px-1.5 py-0.5 border text-[9px] font-mono uppercase tracking-wider cursor-pointer rounded-none transition-colors ${
      active
        ? 'text-[var(--rt-text)]'
        : 'text-[var(--rt-subtext)] hover:text-[var(--rt-text)]'
    }`;

  const formatToggle = ratings.length > 0 ? (
    <div ref={formatMenuRef} className="flex items-center gap-1 flex-wrap">
      {primaryFormatOptions.map(({ index, rating, label }) => {
        const active = label === selectedFormatLabel;
        return (
          <button
            key={`${rating.expansion}-${rating.format}-${index}`}
            type="button"
            onClick={() => onSelectIndex(index)}
            className={formatButtonClass(active)}
            style={{
              borderColor: active ? 'var(--rt-accent)' : 'var(--rt-border)',
              backgroundColor: 'var(--rt-surface)',
            }}
          >
            {label}
          </button>
        );
      })}
      {extraFormatOptions.length > 0 && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setMoreFormatsOpen((v) => !v)}
            aria-expanded={moreFormatsOpen}
            className={`${formatButtonClass(Boolean(activeExtraFormat) || moreFormatsOpen)} flex items-center gap-1 max-w-[150px]`}
            style={{
              borderColor:
                activeExtraFormat || moreFormatsOpen
                  ? 'var(--rt-accent)'
                  : 'var(--rt-border)',
              backgroundColor: 'var(--rt-surface)',
            }}
            title={
              extraFormatOptions.length
                ? `${extraFormatOptions.length} more draft format${extraFormatOptions.length === 1 ? '' : 's'}`
                : undefined
            }
          >
            <span className="truncate">
              {activeExtraFormat ? activeExtraFormat.label : 'More'}
            </span>
            <ChevronDown
              className={`w-2.5 h-2.5 shrink-0 transition-transform ${
                moreFormatsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
          {moreFormatsOpen && (
            <div className="absolute left-0 top-full mt-1 z-30 min-w-[180px] max-h-[280px] overflow-y-auto custom-scrollbar border border-[var(--rt-border)] bg-[var(--rt-mantle)] shadow-2xl py-1">
              {extraFormatOptions.map(({ index, rating, label }) => {
                const active = label === selectedFormatLabel;
                return (
                  <button
                    key={`${rating.expansion}-${rating.format}-${index}`}
                    type="button"
                    onClick={() => {
                      onSelectIndex(index);
                      setMoreFormatsOpen(false);
                    }}
                    className={`w-full text-left px-2 py-1.5 text-[9px] font-mono uppercase tracking-wider cursor-pointer rounded-none flex items-center justify-between gap-2 ${
                      active
                        ? 'text-[var(--rt-text)] bg-white/[0.06]'
                        : 'text-[var(--rt-subtext)] hover:text-[var(--rt-text)] hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    {active && (
                      <span className="text-[var(--rt-accent)] shrink-0">●</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  ) : null;

  const headerTitleContent = (
    <>
      {onToggleExpanded && (
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform ${
            expanded ? '' : '-rotate-90'
          }`}
          style={{ color: 'var(--rt-subtext)' }}
        />
      )}
      <span
        className="ms ms-ability-scry text-sm leading-none shrink-0"
        style={{ color: 'var(--rt-accent)' }}
      />
      <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--rt-text)] whitespace-nowrap">
        Draft Analytics
      </h3>
      <span
        className="text-[10px] font-mono text-[var(--rt-subtext)] whitespace-nowrap"
        title="17Lands Public Data (CC BY 4.0)"
      >
        (17Lands)
      </span>
    </>
  );

  const headerSummary = (
    <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-[10px] font-mono text-[var(--rt-subtext)] ml-auto max-w-full">
      <span>
        Grade: <span className="text-[var(--rt-text)]">{summaryGrade}</span>
      </span>
      <span>·</span>
      <span>
        GIH WR: <span className="text-[var(--rt-text)] tabular-nums">{summaryGih}</span>
      </span>
      <span>·</span>
      <span>
        IWD: <span className="text-[var(--rt-text)] tabular-nums">{summaryIwd}</span>
      </span>
      <span>·</span>
      <span>
        Rank: <span className="text-[var(--rt-text)] tabular-nums">{summaryRank}</span>
      </span>
    </div>
  );

  return (
    <section
      className={`border border-[var(--rt-border)] bg-[var(--rt-surface)] transition-colors ${
        isCollapsed ? 'hover:border-[var(--rt-accent)]' : ''
      }`}
    >
      <div className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {onToggleExpanded ? (
            <button
              type="button"
              onClick={onToggleExpanded}
              aria-expanded={expanded}
              className="rt-collapse-header flex items-center gap-1.5 min-w-0 text-left cursor-pointer rounded-none"
            >
              {headerTitleContent}
            </button>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">{headerTitleContent}</div>
          )}
          {formatToggle}
        </div>
        {headerSummary}
      </div>

      {isCollapsed && selected && !loading && (
        <button
          type="button"
          onClick={onToggleExpanded}
          className="w-full text-left border-t border-[var(--rt-border)] p-2.5 cursor-pointer rounded-none bg-transparent"
          aria-label="Expand Draft Analytics"
        >
          <div className="grid grid-cols-4 gap-2">
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 min-h-[92px] flex flex-col items-center text-center min-w-0">
              <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Draft Grade
              </p>
              <p
                className="text-[21px] font-mono font-bold leading-none mt-1.5"
                style={{ color: parsedGrade ? parsedGrade.color : 'var(--rt-subtext)' }}
              >
                {parsedGrade ? parsedGrade.label : '—'}
              </p>
              <p className="text-[10px] font-mono text-[var(--rt-subtext)] leading-tight mt-1">
                {selected.letter_grade
                  ? selected.rank_method === 'all_decks_gih_wr'
                    ? 'All-decks GIH'
                    : 'Color GIH'
                  : 'No grade'}
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${indicatorPct !== null ? Math.max(0, Math.min(100, indicatorPct)) : 0}%`,
                      backgroundColor: parsedGrade ? parsedGrade.color : 'var(--rt-subtext)',
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 min-h-[92px] flex flex-col items-center text-center min-w-0">
              <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Pick Advice
              </p>
              <p
                className="text-[14px] font-mono font-bold uppercase leading-tight mt-1.5"
                style={{ color: gradeAdvice ? gradeAdvice.color : 'var(--rt-subtext)' }}
              >
                {gradeAdvice ? gradeAdvice.label : 'NO GRADE'}
              </p>
              <p className="text-[10px] font-mono text-[var(--rt-subtext)] leading-tight mt-1">
                {formatLabel(selected.format)}
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: gradeAdvice ? '100%' : '0%',
                      backgroundColor: gradeAdvice ? gradeAdvice.color : 'var(--rt-subtext)',
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 min-h-[92px] flex flex-col items-center text-center min-w-0">
              <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Rank (Same Color &amp; Rarity)
              </p>
              <p className="text-[21px] font-mono font-bold tabular-nums leading-none mt-1.5 text-[var(--rt-text)]">
                {context && context.rank !== null && context.rank !== undefined
                  ? `#${context.rank}`
                  : '—'}
              </p>
              <p className="text-[10px] font-mono text-[var(--rt-subtext)] leading-tight mt-1">
                {context &&
                context.rank !== null &&
                context.rank !== undefined &&
                context.ranked_total > 0
                  ? `of ${context.ranked_total}${[context.color_label, context.rarity_label].filter(Boolean).length ? ` · ${[context.color_label, context.rarity_label].filter(Boolean).join(' · ')}` : ''}`
                  : 'Not ranked'}
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width:
                        context &&
                        context.rank !== null &&
                        context.rank !== undefined &&
                        context.ranked_total > 0
                          ? `${Math.max(0, Math.min(100, ((context.ranked_total - context.rank + 1) / context.ranked_total) * 100))}%`
                          : '0%',
                      backgroundColor: 'var(--rt-accent)',
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-2 py-2.5 min-h-[92px] flex flex-col items-center text-center min-w-0">
              <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-none">
                Game-in-Hand WR
              </p>
              <p
                className="text-[21px] font-mono font-bold tabular-nums leading-none mt-1.5"
                style={{ color: gihColor }}
              >
                {selected.gih_wr !== null ? `${(selected.gih_wr * 100).toFixed(1)}%` : '—'}
              </p>
              <p className="text-[10px] font-mono text-[var(--rt-subtext)] tabular-nums leading-tight mt-1">
                {selected.gih_games.toLocaleString()} games
              </p>
              <div className="w-full mt-auto pt-2.5">
                <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${gihPct !== null ? Math.max(0, Math.min(100, gihPct)) : 0}%`,
                      backgroundColor: gihColor,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </button>
      )}

      {expanded && (
        <div className="border-t border-[var(--rt-border)] p-3 space-y-3">
          {loading ? (
            <div className="py-6 text-center text-xs font-mono text-[var(--rt-subtext)] animate-pulse">
              Loading draft ratings…
            </div>
          ) : !selected ? (
            <div className="border border-[var(--rt-border)] px-3 py-5 text-center text-xs font-sans text-[var(--rt-subtext)]">
              No 17Lands draft data cached for this card.
            </div>
          ) : (
            <>
              {/* Draft grade badge + F-to-A scale */}
              <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] p-3">
                <div className="flex items-center gap-3">
                  <div
                    className="w-[66px] h-[66px] shrink-0 flex flex-col items-center justify-center border rounded-none"
                    style={{
                      borderColor: parsedGrade ? `${parsedGrade.color}AA` : 'var(--rt-border)',
                      backgroundColor: parsedGrade ? `${parsedGrade.color}1A` : 'var(--rt-surface)',
                    }}
                  >
                    <span
                      className="text-[29px] font-mono font-bold leading-none"
                      style={{ color: parsedGrade ? parsedGrade.color : 'var(--rt-subtext)' }}
                    >
                      {parsedGrade ? parsedGrade.label : '—'}
                    </span>
                    <span className="text-[8px] font-mono uppercase tracking-[0.18em] text-[var(--rt-subtext)] mt-1 leading-none">
                      Grade
                    </span>
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                        Draft Grade
                      </p>
                      <p className="text-[10px] font-sans text-[var(--rt-subtext)] truncate">
                        {selected.letter_grade
                          ? selected.rank_method === 'all_decks_gih_wr'
                            ? 'All-decks GIH WR grade'
                            : 'Color GIH WR grade'
                          : selected.rank_method === 'ata'
                          ? `Low sample (${selected.gih_games.toLocaleString()} games) — ATA fallback`
                          : `Low sample (${selected.gih_games.toLocaleString()} games)`}
                      </p>
                    </div>
                    <div className="relative py-3">
                      {parsedGrade && indicatorPct !== null && (
                        <div
                          className="absolute top-0 bottom-0 z-10 -translate-x-1/2 flex flex-col items-center pointer-events-none"
                          style={{ left: `${indicatorPct}%` }}
                          title={`Grade ${parsedGrade.label}`}
                        >
                          <div
                            style={{
                              width: 0,
                              height: 0,
                              borderLeft: '6px solid transparent',
                              borderRight: '6px solid transparent',
                              borderTop: '7px solid var(--rt-text)',
                            }}
                          />
                          <div
                            className="-mt-px w-[5px] flex-1"
                            style={{ backgroundColor: 'var(--rt-text)' }}
                          />
                        </div>
                      )}
                      {parsedGrade && indicatorPct !== null && (
                        <div
                          className="absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 w-[23px] h-[23px] rounded-full flex items-center justify-center"
                          style={{
                            left: `${indicatorPct}%`,
                            backgroundColor: '#FFFFFF',
                            color: 'var(--rt-mantle)',
                            boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
                          }}
                          title={`Grade ${parsedGrade.label}`}
                        >
                          <span className="text-[11px] font-mono font-bold leading-none">
                            {parsedGrade.label}
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-5 gap-1 h-4">
                        {GRADE_SEGMENTS.map((seg) => (
                          <div
                            key={seg.letter}
                            style={{ backgroundColor: seg.color }}
                            title={`Grade ${seg.letter}`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-5 gap-1 text-center text-[12px] font-mono font-bold">
                      {GRADE_SEGMENTS.map((seg) => {
                        const active = parsedGrade?.base === seg.letter;
                        return (
                          <span
                            key={seg.letter}
                            style={{
                              color: seg.color,
                              opacity: active ? 1 : parsedGrade ? 0.5 : 0.35,
                            }}
                          >
                            {seg.letter}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  <div
                    className="w-[66px] h-[66px] shrink-0 flex flex-col items-center justify-center gap-0.5 border rounded-none px-1 text-center"
                    style={{
                      borderColor: gradeAdvice ? gradeAdvice.borderColor : 'var(--rt-border)',
                      backgroundColor: gradeAdvice
                        ? gradeAdvice.backgroundColor
                        : 'var(--rt-surface)',
                      color: gradeAdvice ? gradeAdvice.color : 'var(--rt-subtext)',
                    }}
                    title={
                      gradeAdvice && parsedGrade
                        ? `${parsedGrade.label}: ${gradeAdvice.label}`
                        : 'No grade advice'
                    }
                  >
                    {gradeAdvice ? (
                      gradeAdvice.label.split(' ').map((line) => (
                        <span
                          key={line}
                          className="text-[11px] font-mono font-bold uppercase leading-[1.1] tracking-normal"
                        >
                          {line}
                        </span>
                      ))
                    ) : (
                      <>
                        <span className="text-[11px] font-mono font-bold uppercase leading-[1.1]">
                          NO
                        </span>
                        <span className="text-[11px] font-mono font-bold uppercase leading-[1.1]">
                          GRADE
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 1: GIH WR | Better when drawn */}
              <div className="grid grid-cols-2 gap-2">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[78px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    Game-in-Hand WR
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p
                      className="text-[26px] font-mono font-bold tabular-nums leading-none"
                      style={{ color: gihColor }}
                    >
                      {selected.gih_wr !== null
                        ? `${(selected.gih_wr * 100).toFixed(1)}%`
                        : 'Low Sample'}
                    </p>
                    <div className="flex flex-col items-end gap-1 text-[11px] font-mono tabular-nums leading-tight text-right shrink-0">
                      <span>
                        <span className="text-[var(--rt-subtext)]">OH </span>
                        <span
                          style={{
                            color:
                              selected.oh_wr !== null
                                ? semanticWinRateColor(selected.oh_wr * 100)
                                : 'var(--rt-subtext)',
                          }}
                        >
                          {selected.oh_wr !== null
                            ? `${(selected.oh_wr * 100).toFixed(1)}%`
                            : '—'}
                        </span>
                      </span>
                      <span className="text-[var(--rt-subtext)]">
                        {selected.gih_games.toLocaleString()} games
                      </span>
                    </div>
                  </div>
                  <div className="h-[3px] w-full mt-2 bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${selected.gih_wr !== null ? Math.max(0, Math.min(100, selected.gih_wr * 100)) : 0}%`,
                        backgroundColor: gihColor,
                      }}
                    />
                  </div>
                </div>

                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[78px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    Better When Drawn
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    <p
                      className="text-[26px] font-mono font-bold tabular-nums leading-none"
                      style={{ color: iwdColor }}
                    >
                      {selected.iwd !== null
                        ? `${selected.iwd >= 0 ? '▲ +' : '▼ '}${(selected.iwd * 100).toFixed(1)}%`
                        : '—'}
                    </p>
                    <span className="text-[11px] font-mono text-[var(--rt-subtext)] leading-tight text-right shrink-0">
                      IWD
                    </span>
                  </div>
                  <div className="relative h-[3px] w-full mt-2 bg-white/[0.08] overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 left-1/2 w-px"
                      style={{ backgroundColor: 'rgba(255,255,255,0.16)' }}
                    />
                    {selected.iwd !== null && (
                      <div
                        className="absolute top-0 bottom-0"
                        style={{
                          left:
                            selected.iwd >= 0
                              ? '50%'
                              : `${50 - Math.min(50, Math.abs(selected.iwd) * 250)}%`,
                          width: `${Math.min(50, Math.abs(selected.iwd) * 250)}%`,
                          backgroundColor: iwdColor,
                        }}
                      />
                    )}
                  </div>
                  <p className="text-[9px] font-sans text-[var(--rt-subtext)] mt-1 leading-snug">
                    Win rate change when you draw it (IWD)
                  </p>
                </div>
              </div>

              {/* Row 2: Set average | Rank */}
              <div className="grid grid-cols-2 gap-2">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[78px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    Set Average GIH WR
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    {hasMean ? (
                      <>
                        <p
                          className="text-[26px] font-mono font-bold tabular-nums leading-none"
                          style={{ color: meanColor }}
                        >
                          {(Number(meanGihWr) * 100).toFixed(1)}%
                        </p>
                        <div className="flex flex-col items-end gap-1 text-[11px] font-mono tabular-nums leading-tight text-right shrink-0">
                          {cardGihWr !== null && deltaVsSetPts !== null ? (
                            <>
                              <span>
                                <span className="text-[var(--rt-subtext)]">Card </span>
                                <span style={{ color: semanticWinRateColor(cardGihWr * 100) }}>
                                  {(cardGihWr * 100).toFixed(1)}%
                                </span>
                              </span>
                              <span style={{ color: semanticDeltaColor(deltaVsSetPts) }}>
                                {Math.abs(deltaVsSetPts) < 0.05
                                  ? '— same as set'
                                  : `${deltaVsSetPts > 0 ? '▲ +' : '▼ '}${Math.abs(deltaVsSetPts).toFixed(1)} pts`}
                              </span>
                            </>
                          ) : (
                            <span className="text-[var(--rt-subtext)] max-w-[120px]">
                              Card GIH WR unavailable
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-[26px] font-mono font-bold text-[var(--rt-subtext)] leading-none">
                          —
                        </p>
                        <span className="text-[11px] font-mono text-[var(--rt-subtext)]">
                          No set average
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[78px] flex flex-col">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] leading-tight text-center">
                    Rank (Same Color &amp; Rarity)
                  </p>
                  <div className="flex-1 flex items-center justify-between gap-2 pt-1">
                    {context &&
                    context.rank !== null &&
                    context.rank !== undefined &&
                    context.ranked_total > 0 ? (
                      <>
                        <p className="text-[26px] font-mono font-bold tabular-nums leading-none text-[var(--rt-text)]">
                          #{context.rank}
                        </p>
                        <div className="flex flex-col items-end gap-1 text-[11px] font-mono tabular-nums leading-tight text-right shrink-0">
                          <span className="text-[var(--rt-subtext)]">
                            of {context.ranked_total}
                          </span>
                          <span className="text-[var(--rt-subtext)]">
                            {[context.color_label, context.rarity_label].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-[26px] font-mono font-bold text-[var(--rt-subtext)] leading-none">
                          —
                        </p>
                        <span className="text-[11px] font-mono text-[var(--rt-subtext)]">
                          Not enough rated cards
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 3: Best color pairs | Last seen vs taken */}
              <div className="grid grid-cols-2 gap-2">
                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[128px] flex flex-col">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)] shrink-0">
                    Best Color Pairs
                  </p>
                  {topColorPairs.length > 0 ? (
                    <div className={`flex-1 flex flex-col justify-center ${pairSizing.gap}`}>
                      {topColorPairs.map((pair) => {
                        const pairGames = Number(pair.gih_games) || 0;
                        const pairWr = Number(pair.gih_wr) * 100;
                        return (
                          <div
                            key={pair.pair}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`${pairSizing.guild} font-mono uppercase tracking-wider text-[var(--rt-text)] truncate`}
                              >
                                {pair.guild}
                              </span>
                              <span className="flex items-center gap-0.5 shrink-0">
                                {String(pair.pair || '')
                                  .split('')
                                  .map((ch) => (
                                    <ManaFontPip key={ch} symbol={ch} size={pairSizing.pip} />
                                  ))}
                              </span>
                            </span>
                            <span
                              className={`flex items-center gap-1.5 shrink-0 ${pairSizing.stats} font-mono tabular-nums`}
                            >
                              <span
                                className="font-bold"
                                style={{
                                  color: semanticWinRateColor(
                                    Number.isFinite(pairWr) ? pairWr : null,
                                    pairGames
                                  ),
                                }}
                              >
                                {Number.isFinite(pairWr) ? `${pairWr.toFixed(1)}%` : '—'}
                              </span>
                              <span className="text-[var(--rt-subtext)]">
                                {pairGames.toLocaleString()}g
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10px] font-mono text-[var(--rt-subtext)] mt-1">
                      No color-pair data cached
                    </p>
                  )}
                </div>

                <div className="border border-[var(--rt-border)] bg-[var(--rt-mantle)] px-4 py-2.5 min-h-[128px] flex flex-col justify-between">
                  {(() => {
                    const max = pickTrackMax(selected.format);
                    const seen = selected.alsa;
                    const taken = selected.ata;
                    const seenVal =
                      seen !== null && seen !== undefined && Number.isFinite(Number(seen))
                        ? Number(seen)
                        : null;
                    const takenVal =
                      taken !== null && taken !== undefined && Number.isFinite(Number(taken))
                        ? Number(taken)
                        : null;
                    const seenPct = seenVal !== null ? pickTrackPercent(seenVal, max) : null;
                    const takenPct = takenVal !== null ? pickTrackPercent(takenVal, max) : null;
                    const closeTogether =
                      seenPct !== null && takenPct !== null && Math.abs(seenPct - takenPct) < 7;
                    const seenShift = closeTogether ? -5 : 0;
                    const takenShift = closeTogether ? 5 : 0;
                    const band = getPickBand(selected.format, takenVal);
                    const caption =
                      band === null
                        ? 'No pick data available'
                        : band.key === 'early'
                        ? 'Drafted immediately · rarely passed'
                        : band.key === 'late'
                        ? 'Often wheels · available late'
                        : 'Solid mid-pack pick';
                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                            Last Seen vs Taken
                          </p>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-mono text-[var(--rt-subtext)] whitespace-nowrap">
                              {formatLabel(selected.format)} · 1-{max}
                            </span>
                            {band && (
                              <span
                                className="px-1.5 py-0.5 border text-[8px] font-mono font-bold uppercase tracking-wider whitespace-nowrap rounded-none leading-none"
                                style={{
                                  color: band.color,
                                  backgroundColor: band.backgroundColor,
                                  borderColor: band.borderColor,
                                }}
                              >
                                {band.label}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums mt-1.5">
                          <span className="text-[var(--rt-subtext)]">
                            Seen{' '}
                            <span className="font-bold text-[var(--rt-text)]">
                              {seenVal !== null ? seenVal.toFixed(1) : '—'}
                            </span>
                          </span>
                          <span className="text-[var(--rt-subtext)]">
                            Taken{' '}
                            <span className="font-bold text-[var(--rt-text)]">
                              {takenVal !== null ? takenVal.toFixed(1) : '—'}
                            </span>
                          </span>
                        </div>
                        <div className="relative h-[30px] mt-1.5">
                          <div
                            className="absolute left-0 right-0 top-[9px] h-px"
                            style={{ backgroundColor: 'var(--rt-border)' }}
                          />
                          {[0, 1, 2, 3, 4, 5, 6].map((tick) => (
                            <div
                              key={tick}
                              className="absolute top-[6px] w-px h-[7px]"
                              style={{
                                left: `${(tick / 6) * 100}%`,
                                backgroundColor: 'rgba(255,255,255,0.14)',
                              }}
                            />
                          ))}
                          {seenPct !== null && takenPct !== null && (
                            <div
                              className="absolute top-[8px] h-[2px] -translate-y-1/2"
                              style={{
                                left: `${Math.min(seenPct, takenPct)}%`,
                                width: `${Math.abs(seenPct - takenPct)}%`,
                                backgroundColor: 'var(--rt-accent)',
                                opacity: 0.55,
                              }}
                            />
                          )}
                          {seenPct !== null && (
                            <div
                              className="absolute top-[9px]"
                              style={{
                                left: `${seenPct}%`,
                                transform: `translate(calc(-50% + ${seenShift}px), -50%)`,
                                zIndex: closeTogether ? 12 : 11,
                              }}
                              title={`Seen ${seenVal?.toFixed(1)}`}
                            >
                              <div
                                className="w-[11px] h-[11px] rounded-full border-2"
                                style={{
                                  borderColor: '#FFFFFF',
                                  backgroundColor: 'var(--rt-mantle)',
                                }}
                              />
                            </div>
                          )}
                          {takenPct !== null && (
                            <div
                              className="absolute top-[9px]"
                              style={{
                                left: `${takenPct}%`,
                                transform: `translate(calc(-50% + ${takenShift}px), -50%)`,
                                zIndex: closeTogether ? 11 : 10,
                              }}
                              title={`Taken ${takenVal?.toFixed(1)}`}
                            >
                              <div
                                className="w-[9px] h-[9px] rounded-full"
                                style={{
                                  backgroundColor: 'var(--rt-accent)',
                                  boxShadow: '0 0 0 1px rgba(255,255,255,0.28)',
                                }}
                              />
                            </div>
                          )}
                          <div className="absolute left-0 right-0 top-[17px] grid grid-cols-3 text-[9px] font-mono text-[var(--rt-subtext)] leading-none">
                            <span>1st</span>
                            <span className="text-center">Mid</span>
                            <span className="text-right">{ordinal(max)}</span>
                          </div>
                        </div>
                        <p className="text-[11px] font-sans text-[var(--rt-subtext)] leading-snug mt-1">
                          {caption}
                        </p>
                      </>
                    );
                  })()}
                </div>
              </div>
            </>
          )}

          {!loading && (
            <div className="flex items-center justify-between gap-2 flex-wrap border-t border-[var(--rt-border)] pt-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--rt-subtext)]">
                Your Draft Picks
              </span>
              <span className="text-[10px] font-mono tabular-nums text-[var(--rt-text)]">
                {picks && Number(picks.count) > 0
                  ? `${picks.count} · ${
                      picks.average_pick !== null && picks.average_pick !== undefined
                        ? `avg pick ${Number(picks.average_pick).toFixed(1)}`
                        : 'avg pick —'
                    }`
                  : 'None recorded'}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
