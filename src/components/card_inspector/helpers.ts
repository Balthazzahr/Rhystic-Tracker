export const normalizeScryfallSetCode = (code?: string): string => {
  if (!code) return '';
  const s = String(code).trim().toLowerCase();
  if (s === 'conf') return 'con';
  return s;
};

export const cleanCollectorNumber = (cn?: string | number): string => {
  if (cn === undefined || cn === null) return '';
  const s = String(cn).replace(/['"]/g, '').trim();
  return s === '' || s === '0' ? '' : s;
};

export const printingKey = (p: any) =>
  `${normalizeScryfallSetCode(p.set_code)}|${cleanCollectorNumber(p.collector_number)}`;

export const cardRarityLabel = (r: number): string => {
  const labels: Record<number, string> = {
    1: 'Land',
    2: 'Common',
    3: 'Uncommon',
    4: 'Rare',
    5: 'Mythic',
  };
  return labels[r] ?? '—';
};

export const cardRarityColor = (r: number): string => {
  const colors: Record<number, string> = {
    1: '#9CA3AF',
    2: '#E5E7EB',
    3: '#CBD5E1',
    4: '#D4AF37',
    5: '#F97316',
  };
  return colors[r] ?? '#9CA3AF';
};

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'] as const;
const NUMERIC_TO_COLOR: Record<string, string> = {
  '1': 'W',
  '2': 'U',
  '3': 'B',
  '4': 'R',
  '5': 'G',
};

/** Parse cards_cache color strings: numeric comma list ("1,2") or WUBRG letters. */
export const parseCardColors = (colors?: string | null): string[] => {
  if (!colors) return [];
  const found = new Set<string>();
  for (const token of String(colors).split(/[,\s]+/)) {
    const t = token.trim().toUpperCase();
    if (!t) continue;
    const mapped = NUMERIC_TO_COLOR[t] || (COLOR_ORDER as readonly string[]).includes(t) ? NUMERIC_TO_COLOR[t] || t : '';
    if (mapped && COLOR_ORDER.includes(mapped as any)) found.add(mapped);
  }
  return COLOR_ORDER.filter((c) => found.has(c));
};

export const colorName = (colors: string[]): string => {
  if (colors.length === 0) return 'Colorless';
  if (colors.length > 1) return 'Multicolor';
  switch (colors[0]) {
    case 'W':
      return 'White';
    case 'U':
      return 'Blue';
    case 'B':
      return 'Black';
    case 'R':
      return 'Red';
    case 'G':
      return 'Green';
    default:
      return 'Colorless';
  }
};


/** Find the active Scryfall face matching the card/printing being shown. */
export const resolveScryfallFace = (
  scry: any,
  primaryCardName?: string | null,
  displayNameLower?: string | null
): any => {
  if (!scry) return null;
  const primaryLower = String(primaryCardName || '').trim().toLowerCase();
  const displayLower = String(displayNameLower || '').trim().toLowerCase();
  if (Array.isArray(scry.card_faces) && scry.card_faces.length > 0) {
    return (
      scry.card_faces.find((f: any) => {
        const fn = String(f?.name || '').trim().toLowerCase();
        if (!fn) return false;
        return (
          (primaryLower && fn === primaryLower) ||
          (displayLower && (fn === displayLower || fn.includes(displayLower) || displayLower.includes(fn)))
        );
      }) ||
      scry.card_faces[0] ||
      null
    );
  }
  return null;
};

/** Authentic mana-font type glyph for a card type line. */
export const cardTypeGlyph = (cardType?: string | null): string => {
  const t = String(cardType || '').toLowerCase();
  if (t.includes('planeswalker')) return 'ms-planeswalker';
  if (t.includes('creature')) return 'ms-creature';
  if (t.includes('instant')) return 'ms-instant';
  if (t.includes('sorcery')) return 'ms-sorcery';
  if (t.includes('enchantment')) return 'ms-enchantment';
  if (t.includes('artifact')) return 'ms-artifact';
  if (t.includes('battle')) return 'ms-battle';
  if (t.includes('land')) return 'ms-land';
  if (t.includes('token')) return 'ms-token';
  return 'ms-multicolor';
};


/** Semantic color for a win-rate percentage (0-100) per the Card Inspector palette. */
export const semanticWinRateColor = (value?: number | null, sampleCount?: number): string => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'var(--rt-subtext)';
  }
  if (sampleCount !== undefined && sampleCount < 5) return 'var(--rt-subtext)';
  const v = Number(value);
  if (v > 55) return '#34D399';
  if (v >= 50) return '#2DD4BF';
  if (v >= 45) return '#FBBF24';
  return '#F87171';
};

/** Semantic color for a percentage-point delta/lift. */
export const semanticDeltaColor = (value?: number | null): string => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'var(--rt-subtext)';
  }
  const v = Number(value);
  if (v > 0) return '#34D399';
  if (v < 0) return '#F87171';
  return 'var(--rt-subtext)';
};

export const formatCardDate = (value?: string | null): string => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

export const parseCardColorsInOrder = (colors?: string | null): string[] => {
  if (!colors) return [];
  const out: string[] = [];
  const add = (ch: string) => {
    if (COLOR_ORDER.includes(ch as any) && !out.includes(ch)) out.push(ch);
  };
  for (const token of String(colors).split(/[,\s]+/)) {
    const t = token.trim().toUpperCase();
    if (!t) continue;
    if (NUMERIC_TO_COLOR[t]) {
      add(NUMERIC_TO_COLOR[t]);
    } else {
      for (const ch of t) add(ch);
    }
  }
  return out;
};

const stripHex = (color: string): string => {
  switch (color) {
    case 'W':
      return '#EDE7D3';
    case 'U':
      return '#3B82F6';
    case 'B':
      return '#3A3042';
    case 'R':
      return '#D9534F';
    case 'G':
      return '#3FA66C';
    default:
      return '#6B7280';
  }
};

const manaCostColorOrder = (manaCost?: string | null): string[] => {
  if (!manaCost) return [];
  const out: string[] = [];
  for (const ch of String(manaCost).toUpperCase()) {
    if ((ch === 'W' || ch === 'U' || ch === 'B' || ch === 'R' || ch === 'G') && !out.includes(ch)) {
      out.push(ch);
    }
  }
  return out;
};

/** 3px top strip background: single color for mono, card-order gradient for multicolor. */
export const cardStripBackground = (
  colors?: string | null,
  manaCost?: string | null
): string => {
  let order = manaCostColorOrder(manaCost);
  if (order.length === 0) order = parseCardColorsInOrder(colors);
  if (order.length === 0) return '#6B7280';
  if (order.length === 1) return stripHex(order[0]);
  if (order.length === 2) {
    // Two colors: hold the first color solid for the first 40%, then blend to the second.
    const first = stripHex(order[0]);
    const second = stripHex(order[1]);
    return `linear-gradient(90deg, ${first} 0%, ${first} 40%, ${second} 100%)`;
  }
  // Three or more colors: give each color an equal share with smooth transitions.
  const n = order.length;
  const widthPct = 100 / n;
  const transitionPct = Math.min(12, widthPct * 0.45);
  const stops: string[] = [];
  for (let i = 0; i < n; i++) {
    const hex = stripHex(order[i]);
    if (i === 0) {
      stops.push(`${hex} 0%`, `${hex} ${(widthPct - transitionPct / 2).toFixed(2)}%`);
    } else if (i === n - 1) {
      stops.push(
        `${hex} ${(i * widthPct + transitionPct / 2).toFixed(2)}%`,
        `${hex} 100%`
      );
    } else {
      stops.push(
        `${hex} ${(i * widthPct + transitionPct / 2).toFixed(2)}%`,
        `${hex} ${((i + 1) * widthPct - transitionPct / 2).toFixed(2)}%`
      );
    }
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
};

/**
 * 3px top strip color for the inspector window: white, blue, black, red,
 * green; gold for multicolor; grey for colorless.
 */
export const cardStripColor = (colors?: string | null): string => {
  const parsed = parseCardColors(colors);
  if (parsed.length === 0) return '#6B7280';
  if (parsed.length > 1) return '#D4AF37';
  switch (parsed[0]) {
    case 'W':
      return '#EDE7D3';
    case 'U':
      return '#3B82F6';
    case 'B':
      return '#3A3042';
    case 'R':
      return '#D9534F';
    case 'G':
      return '#3FA66C';
    default:
      return '#6B7280';
  }
};
