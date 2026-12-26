import React from 'react';
import { ManaPip } from '../ManaPip';
import { SetSymbol } from '../common/SetSymbol';

interface DraftGradeBadgeProps {
  grade: string | null;
  lowSample?: boolean;
  /** Compact 'sm' (22px) for table/deck rows; 'md' (26px) for spotlight headers. */
  size?: 'sm' | 'md';
  title?: string;
}

/**
 * Pure-CSS circular grade stamp (zero SVG/image delay) using the Beleren display
 * font and a full Red -> Orange -> Yellow -> Green -> Blue -> Purple spectrum
 * (F lowest red -> A+ highest royal purple), with opaque dark-tinted backdrops
 * so badges remain crisp even when overlaid over bright card artwork.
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
        className={`inline-flex items-center justify-center rounded-full border border-dashed border-amber-400/80 bg-neutral-950/95 text-amber-300 font-mono font-bold leading-none shrink-0 select-none ${dims}`}
      >
        <span className="text-[8px] uppercase tracking-tighter">Low</span>
      </span>
    );
  }

  // Spectrum: F (Red) -> D-/D/D+ (Red-Orange / Orange) -> C-/C (Yellow) -> C+/B- (Green) -> B/B+ (Blue) -> A-/A/A+ (Purple)
  let palette = 'border-yellow-400 bg-yellow-950/95 text-yellow-200';
  switch (grade) {
    case 'A+':
      palette = 'border-purple-400 bg-purple-950/95 text-purple-200';
      break;
    case 'A':
      palette = 'border-violet-400 bg-violet-950/95 text-violet-200';
      break;
    case 'A-':
      palette = 'border-indigo-400 bg-indigo-950/95 text-indigo-200';
      break;
    case 'B+':
      palette = 'border-sky-400 bg-sky-950/95 text-sky-200';
      break;
    case 'B':
      palette = 'border-blue-400 bg-blue-950/95 text-blue-200';
      break;
    case 'B-':
      palette = 'border-emerald-400 bg-emerald-950/95 text-emerald-200';
      break;
    case 'C+':
      palette = 'border-green-400 bg-green-950/95 text-green-200';
      break;
    case 'C':
      palette = 'border-yellow-400 bg-yellow-950/95 text-yellow-200';
      break;
    case 'C-':
      palette = 'border-amber-400 bg-amber-950/95 text-amber-200';
      break;
    case 'D+':
      palette = 'border-orange-400 bg-orange-950/95 text-orange-200';
      break;
    case 'D':
      palette = 'border-orange-500 bg-orange-950/95 text-orange-300';
      break;
    case 'D-':
      palette = 'border-red-500 bg-red-950/95 text-red-200';
      break;
    case 'F':
      palette = 'border-rose-500 bg-rose-950/95 text-rose-200';
      break;
    default:
      if (grade.startsWith('A')) {
        palette = 'border-purple-400 bg-purple-950/95 text-purple-200';
      } else if (grade.startsWith('B')) {
        palette = 'border-blue-400 bg-blue-950/95 text-blue-200';
      } else if (grade.startsWith('C')) {
        palette = 'border-yellow-400 bg-yellow-950/95 text-yellow-200';
      } else if (grade.startsWith('D')) {
        palette = 'border-orange-500 bg-orange-950/95 text-orange-200';
      } else {
        palette = 'border-rose-500 bg-rose-950/95 text-rose-200';
      }
      break;
  }

  return (
    <span
      title={title}
      className={`relative inline-flex items-center justify-center rounded-full border-[1.5px] font-display font-bold tracking-tight leading-none shrink-0 select-none shadow-[0_1px_4px_rgba(0,0,0,0.85)] ${dims} ${palette}`}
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

/**
 * ALSA (Average Last Seen At) colour gradient — no greys!
 * Low numbers = green (taken early, unlikely to wheel);
 * Mid = yellow; High numbers = orange/red (taken late, likely to wheel).
 */
export function alsaToneClass(alsa: number): string {
  if (alsa <= 3.0) return 'text-emerald-400 font-semibold';
  if (alsa <= 5.0) return 'text-green-400';
  if (alsa <= 7.0) return 'text-yellow-300';
  if (alsa <= 9.0) return 'text-orange-400';
  return 'text-rose-400';
}

/**
 * Authentic MTG metallic rarity colours (Mythic burnt-orange, Rare gold,
 * Uncommon silver, Common muted slate-iron).
 */
export function mtgRarityColor(rarity: number): string {
  switch (rarity) {
    case 5:
      return '#F97316'; // Mythic orange
    case 4:
      return '#FACC15'; // Rare gold
    case 3:
      return '#CBD5E1'; // Uncommon silver
    default:
      return '#6B7280'; // Common iron-slate
  }
}

export function mtgRarityLabel(rarity: number): string {
  switch (rarity) {
    case 5:
      return 'Mythic Rare';
    case 4:
      return 'Rare';
    case 3:
      return 'Uncommon';
    case 2:
      return 'Common';
    default:
      return 'Unknown';
  }
}

interface DraftRaritySymbolProps {
  setCode?: string | null;
  rarity: number;
  known?: boolean;
  sizeClass?: string;
}

/**
 * Renders the card's actual set symbol (e.g. TRK Star Trek Delta or any MTG set
 * icon via Keyrune/Scryfall SVG) tinted with authentic MTG metallic rarity colour.
 */
export const DraftRaritySymbol: React.FC<DraftRaritySymbolProps> = ({
  setCode,
  rarity,
  known = true,
  sizeClass = 'text-[16px]',
}) => {
  if (!known) {
    return (
      <span
        title="Unknown card"
        className="font-mono text-xs font-bold text-rose-400 leading-none"
      >
        ?
      </span>
    );
  }
  const color = mtgRarityColor(rarity);
  const label = mtgRarityLabel(rarity);
  const resolvedSet = (setCode || 'TRK').trim().toUpperCase();
  const isHighRarity = rarity >= 4;

  return (
    <span
      title={`${label} (${resolvedSet})`}
      className={`inline-flex items-center justify-center leading-none ${sizeClass}`}
      style={{
        color,
        filter: isHighRarity ? 'drop-shadow(0 0 2px rgba(0,0,0,0.9))' : undefined,
      }}
    >
      <SetSymbol setCode={resolvedSet} />
    </span>
  );
};

const GUILD_PAIR_RE = /\b(WU|UB|BR|RG|GW|WB|UR|BG|RW|GU)\b/g;

function capitalizeFirst(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Strip redundant leading `"B+ (59.1% GIH WR) — "` or `"B- — "` prefixes when
 * the grade & WR are already displayed in the card header, and capitalize the
 * opening word so advice always reads like clean English.
 */
function cleanReasonPrefix(reason: string): string {
  const stripped = reason
    .replace(/^(?:[ABCDF][+-]?|Low Sample)\s*(?:\([^)]*\))?\s*[—–-]\s*/i, '')
    .trim();
  return capitalizeFirst(stripped);
}

interface DraftReasonTextProps {
  text: string;
  stripLeadingGrade?: boolean;
  pipSize?: number;
  className?: string;
}

/**
 * Renders draft pick advice text while capitalizing the opening sentence and
 * replacing standalone MTG guild pair codes (e.g. `UR`, `RG`, `BG`) inline
 * with authentic ManaPip symbols.
 */
export const DraftReasonText: React.FC<DraftReasonTextProps> = ({
  text,
  stripLeadingGrade = false,
  pipSize = 12,
  className = '',
}) => {
  const display = stripLeadingGrade ? cleanReasonPrefix(text) : capitalizeFirst(text.trim());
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
