import React from 'react';
import { ManaPip } from '../ManaPip';

interface DraftGradeBadgeProps {
  grade: string | null;
  lowSample?: boolean;
  /** Compact 'sm' (22px) for table/deck rows; 'md' (26px) for spotlight headers. */
  size?: 'sm' | 'md';
  title?: string;
}

/**
 * Lightweight pure-CSS circular grade stamp (zero SVG/image render delay)
 * using the Beleren display font and tier-tinted backgrounds so A+..F grades
 * pop cleanly at a glance.
 */
export const DraftGradeBadge: React.FC<DraftGradeBadgeProps> = ({
  grade,
  lowSample = false,
  size = 'sm',
  title,
}) => {
  const dims =
    size === 'md'
      ? 'w-[26px] h-[26px] text-[11px]'
      : 'w-[22px] h-[22px] text-[10px]';

  if (!grade) {
    return (
      <span
        title={title || 'Low sample — ranked by average pick (ATA)'}
        className={`inline-flex items-center justify-center rounded-full border border-dashed border-amber-400/65 bg-amber-500/12 text-amber-300 font-mono font-bold leading-none shrink-0 select-none ${dims}`}
      >
        <span className="text-[8px] uppercase tracking-tighter">Low</span>
      </span>
    );
  }

  let palette = 'border-slate-400/55 bg-slate-500/20 text-neutral-100';
  if (grade.startsWith('A')) {
    palette = 'border-emerald-400/85 bg-emerald-500/25 text-emerald-200';
  } else if (grade.startsWith('B')) {
    palette = 'border-teal-400/80 bg-teal-500/22 text-teal-200';
  } else if (grade.startsWith('C')) {
    palette = 'border-slate-400/55 bg-slate-500/22 text-neutral-100';
  } else if (grade.startsWith('D')) {
    palette = 'border-amber-400/75 bg-amber-500/22 text-amber-200';
  } else if (grade.startsWith('F')) {
    palette = 'border-rose-400/80 bg-rose-500/25 text-rose-200';
  }

  return (
    <span
      title={title}
      className={`relative inline-flex items-center justify-center rounded-full border-[1.5px] font-display font-bold tracking-tight leading-none shrink-0 select-none ${dims} ${palette}`}
    >
      <span>{grade}</span>
      {lowSample && (
        <span
          className="absolute -top-1 -right-1 text-[9px] font-mono text-amber-300 leading-none"
          title="Pair low sample — fell back to All Decks GIH WR"
        >
          *
        </span>
      )}
    </span>
  );
};

const GUILD_PAIR_RE = /\b(WU|UB|BR|RG|GW|WB|UR|BG|RW|GU)\b/g;

/**
 * Strip redundant leading `"B+ (59.1% GIH WR) — "` or `"B- — "` prefixes when
 * the grade & WR are already displayed in the card header, keeping the actual
 * pick advice front-and-center.
 */
function cleanReasonPrefix(reason: string): string {
  return reason
    .replace(/^(?:[ABCDF][+-]?|Low Sample)\s*(?:\([^)]*\))?\s*[—–-]\s*/i, '')
    .trim();
}

interface DraftReasonTextProps {
  text: string;
  stripLeadingGrade?: boolean;
  pipSize?: number;
  className?: string;
}

/**
 * Renders draft pick advice text while replacing standalone MTG guild pair
 * codes (e.g. `UR`, `RG`, `BG`) inline with authentic ManaPip symbols.
 */
export const DraftReasonText: React.FC<DraftReasonTextProps> = ({
  text,
  stripLeadingGrade = false,
  pipSize = 12,
  className = '',
}) => {
  const display = stripLeadingGrade ? cleanReasonPrefix(text) : text;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(GUILD_PAIR_RE.source, 'g');

  while ((match = re.exec(display)) !== null) {
    if (match.index > lastIndex) {
      parts.push(display.slice(lastIndex, match.index));
    }
    const pair = match[1];
    parts.push(
      <span
        key={`${match.index}-${pair}`}
        title={pair}
        className="inline-flex items-center gap-[2px] align-middle mx-0.5 -mt-[1px]"
      >
        <ManaPip symbol={pair[0]} size={pipSize} />
        <ManaPip symbol={pair[1]} size={pipSize} />
      </span>
    );
    lastIndex = match.index + pair.length;
  }
  if (lastIndex < display.length) {
    parts.push(display.slice(lastIndex));
  }

  return <span className={className}>{parts}</span>;
};
