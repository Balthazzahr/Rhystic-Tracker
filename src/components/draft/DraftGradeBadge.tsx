import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ManaPip } from '../ManaPip';
import { SetSymbol } from '../common/SetSymbol';
import { CardImage } from '../CardImage';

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
      className={`relative inline-flex items-center justify-center rounded-full border-[1.5px] ring-1 ring-black/85 font-display font-bold tracking-tight leading-none shrink-0 select-none ${dims} ${palette}`}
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
 * Uncommon bright silver, Common pure black with white outline).
 */
export function mtgRarityColor(rarity: number): string {
  switch (rarity) {
    case 5:
      return '#F97316'; // Mythic orange
    case 4:
      return '#FACC15'; // Rare gold
    case 3:
      return '#E2E8F0'; // Uncommon bright metallic silver
    default:
      return '#94A3B8'; // Common neutral slate for type icons (DraftRaritySymbol uses black + white outline)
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
 * icon via Keyrune/Scryfall SVG) tinted with authentic MTG metallic rarity styling:
 * - Mythic: burnt orange with dark edge
 * - Rare: metallic gold with dark edge
 * - Uncommon: bright metallic silver with dark edge
 * - Common: authentic MTG pure black fill with crisp white outline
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
  const isCommon = rarity <= 2;
  const color = isCommon ? '#09090b' : mtgRarityColor(rarity);
  const label = mtgRarityLabel(rarity);
  const resolvedSet = (setCode || 'TRK').trim().toUpperCase();

  return (
    <span
      title={`${label} (${resolvedSet})`}
      className={`inline-flex items-center justify-center leading-none ${sizeClass}`}
      style={{ color }}
    >
      <SetSymbol
        setCode={resolvedSet}
        outlineColor={isCommon ? '#F8FAFC' : undefined}
      />
    </span>
  );
};

export interface RareDraftCandidate {
  grp_id: number;
  name: string;
  rarity: number;
  mana_cost: string | null;
  set_code: string | null;
  letter_grade: string | null;
  gih_wr: number | null;
  extra_count: number;
  headline: string;
  cheeky_line: string;
}

/**
 * Finds the most tempting unowned Rare/Mythic (0/4 owned) in the current pack
 * and returns a cheeky purple "Rare-Draft" spotlight payload.
 */
export function findCheekyRareDraft<
  T extends {
    grp_id: number;
    name: string;
    rarity: number;
    owned_count: number;
    known: boolean;
    mana_cost: string | null;
    set_code: string | null;
  }
>(
  pack: T[],
  scoreByGrp: Map<number, { letter_grade: string | null; gih_wr: number | null; overall_score: number }>,
  bestDeckGrpId?: number | null
): RareDraftCandidate | null {
  const unowned = pack.filter((c) => c.known && c.rarity >= 4 && c.owned_count === 0);
  if (unowned.length === 0) return null;

  unowned.sort((a, b) => {
    if (b.rarity !== a.rarity) return b.rarity - a.rarity;
    const sa = scoreByGrp.get(a.grp_id)?.overall_score ?? -99;
    const sb = scoreByGrp.get(b.grp_id)?.overall_score ?? -99;
    return sb - sa;
  });

  const pick = unowned[0];
  const score = scoreByGrp.get(pick.grp_id);
  const rarityWord = pick.rarity >= 5 ? 'Mythic' : 'Rare';
  const extraPart =
    unowned.length > 1 ? ` (+${unowned.length - 1} more unowned in pack)` : '';

  const isAlreadyBestDeck = bestDeckGrpId === pick.grp_id;
  const gihWr = score?.gih_wr ?? null;
  const grade = score?.letter_grade ?? null;
  const isStrong =
    (gihWr !== null && gihWr >= 0.555) ||
    Boolean(grade && (grade.startsWith('A') || grade === 'B+' || grade === 'B'));

  let headline: string;
  let cheeky_line: string;
  if (isAlreadyBestDeck) {
    headline = 'Guilt-Free Rare-Draft';
    cheeky_line = `0/4 owned ${rarityWord} — shiny AND already the best pick for your deck!${extraPart}`;
  } else if (isStrong) {
    headline = 'Rare-Draft Temptation';
    cheeky_line = `0/4 owned ${rarityWord} — questionable for your colours, fantastic for your binder.${extraPart}`;
  } else {
    headline = 'Rare-Draft Greed';
    cheeky_line = `0/4 owned ${rarityWord} — terrible for your win rate, irresistible for your collection. We won't judge.${extraPart}`;
  }

  return {
    grp_id: pick.grp_id,
    name: pick.name,
    rarity: pick.rarity,
    mana_cost: pick.mana_cost,
    set_code: pick.set_code,
    letter_grade: grade,
    gih_wr: gihWr,
    extra_count: unowned.length - 1,
    headline,
    cheeky_line,
  };
}

export interface PackRowHighlightFlags {
  isBestOverall?: boolean;
  isBestDeck?: boolean;
  isRareDraft?: boolean;
  isPivot?: boolean;
  isSelected?: boolean;
}

/**
 * High-contrast, zero-filter pack row styling supporting 1, 2, or 3 simultaneous
 * pick highlights:
 * - Best Overall = Yellow (#FACC15)
 * - Best For Your Deck = Blue (#38BDF8)
 * - Rare-Draft Greed = Purple (#C084FC)
 * - Worth Switching For = Orange (#FB923C, only when not already Yellow)
 *
 * When 2 or 3 categories overlap on the same card, renders bold, unmistakable
 * diagonal background stripes + crisp alternating multi-colour dashed borders
 * via CSS `border-image` (works cleanly on sharp `rounded-none` corners with
 * zero WebKitGTK filter lag).
 */
export function buildPackRowHighlightStyle(
  flags: PackRowHighlightFlags,
  fallbackBg?: string,
  fallbackLeftBorder: string = 'rgba(255,255,255,0.06)'
): React.CSSProperties {
  if (flags.isSelected) {
    return {
      backgroundColor: 'rgba(20, 184, 166, 0.22)',
      border: '2px solid #2DD4BF',
    };
  }

  const active: { solid: string; bg: string }[] = [];
  if (flags.isBestOverall) {
    active.push({ solid: '#FACC15', bg: 'rgba(250, 204, 21, 0.22)' });
  }
  if (flags.isBestDeck) {
    active.push({ solid: '#38BDF8', bg: 'rgba(56, 189, 248, 0.24)' });
  }
  if (flags.isRareDraft) {
    active.push({ solid: '#C084FC', bg: 'rgba(192, 132, 252, 0.25)' });
  }
  if (flags.isPivot && !flags.isBestOverall) {
    active.push({ solid: '#FB923C', bg: 'rgba(251, 146, 60, 0.22)' });
  }

  if (active.length === 0) {
    return {
      backgroundColor: fallbackBg,
      borderLeft: `3px solid ${fallbackLeftBorder}`,
    };
  }

  if (active.length === 1) {
    return {
      backgroundColor: active[0].bg,
      border: `2px solid ${active[0].solid}`,
    };
  }

  if (active.length === 2) {
    const [a, b] = active;
    return {
      backgroundImage: `repeating-linear-gradient(-45deg, ${a.bg} 0px, ${a.bg} 18px, ${b.bg} 18px, ${b.bg} 36px)`,
      border: '2px solid transparent',
      borderImage: `repeating-linear-gradient(-45deg, ${a.solid} 0px, ${a.solid} 14px, ${b.solid} 14px, ${b.solid} 28px) 1`,
    };
  }

  // 3 simultaneous categories (Yellow + Blue + Purple!)
  const [a, b, c] = active;
  return {
    backgroundImage: `repeating-linear-gradient(-45deg, ${a.bg} 0px, ${a.bg} 15px, ${b.bg} 15px, ${b.bg} 30px, ${c.bg} 30px, ${c.bg} 45px)`,
    border: '2px solid transparent',
    borderImage: `repeating-linear-gradient(-45deg, ${a.solid} 0px, ${a.solid} 11px, ${b.solid} 11px, ${b.solid} 22px, ${c.solid} 22px, ${c.solid} 33px) 1`,
  };
}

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

export interface HoveredCardPreviewData {
  name: string;
  set_code?: string | null;
  x: number;
  y: number;
}

interface DraftCardHoverPreviewProps {
  card: HoveredCardPreviewData | null;
  /** Preview width in px (default 308 for main window, 248 for overlay). */
  width?: number;
}

/**
 * Zero-rerender floating card art preview.
 * Positions itself directly via a DOM ref on `window` mousemove so hovering
 * across card rows never triggers React re-renders of the parent Draft view
 * (critical for smooth performance under Linux WebKitGTK).
 */
export const DraftCardHoverPreview: React.FC<DraftCardHoverPreviewProps> = ({
  card,
  width = 308,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);

  const computePos = (clientX: number, clientY: number) => {
    const clampedW = Math.min(width, Math.max(180, window.innerWidth - 16));
    const approxH = Math.round(clampedW * 1.4);
    const pad = 12;
    const gap = 16;
    const nearRight = clientX + gap + clampedW > window.innerWidth - pad;
    const left = nearRight
      ? Math.max(pad, clientX - clampedW - gap)
      : Math.min(clientX + gap, Math.max(pad, window.innerWidth - clampedW - pad));
    const top = Math.min(
      Math.max(pad, clientY - 40),
      Math.max(pad, window.innerHeight - approxH - pad)
    );
    return { left, top, clampedW };
  };

  useEffect(() => {
    if (!card) return;
    const onMove = (e: MouseEvent) => {
      const el = boxRef.current;
      if (!el) return;
      const { left, top } = computePos(e.clientX, e.clientY);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [card, width]);

  if (!card) return null;

  const { left, top, clampedW } = computePos(card.x, card.y);

  return createPortal(
    <div
      ref={boxRef}
      style={{ left: `${left}px`, top: `${top}px`, width: `${clampedW}px` }}
      className="fixed z-[9999] pointer-events-none bg-neutral-950 border border-white/25 p-1.5 rounded-none"
    >
      <CardImage
        name={card.name}
        printing={card.set_code ? { setCode: card.set_code } : undefined}
        version="normal"
        className="w-full h-auto block"
      />
    </div>,
    document.body
  );
};
