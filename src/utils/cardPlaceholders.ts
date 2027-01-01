import whiteFrame from '../assets/card-placeholders/modern_white.webp';
import blueFrame from '../assets/card-placeholders/modern_blue.webp';
import blackFrame from '../assets/card-placeholders/modern_black.webp';
import redFrame from '../assets/card-placeholders/modern_red.webp';
import greenFrame from '../assets/card-placeholders/modern_green.webp';
import goldFrame from '../assets/card-placeholders/modern_gold.webp';
import landFrame from '../assets/card-placeholders/modern_land.webp';
import artifactFrame from '../assets/card-placeholders/modern_artifact.webp';

export type PlaceholderFrameKey =
  | 'white'
  | 'blue'
  | 'black'
  | 'red'
  | 'green'
  | 'gold'
  | 'land'
  | 'artifact';

export interface CardPlaceholderMeta {
  colors?: string | null;
  color_identity?: string | null;
  card_type?: string | null;
  type_line?: string | null;
  cardType?: string | null;
  rarity?: number | null;
}

export interface CardPlaceholderInfo {
  frameKey: PlaceholderFrameKey;
  frameImage: string;
  artTint: string;
  artTintBorder: string;
}

/** Modern frame art window percentages (2010x2814 CardConjurer source geometry). */
export const PLACEHOLDER_ART_WINDOW = {
  left: '7.71%',
  top: '11.3%',
  width: '84.53%',
  height: '44.17%',
};

const FRAME_IMAGES: Record<PlaceholderFrameKey, string> = {
  white: whiteFrame,
  blue: blueFrame,
  black: blackFrame,
  red: redFrame,
  green: greenFrame,
  gold: goldFrame,
  land: landFrame,
  artifact: artifactFrame,
};

const ART_TINTS: Record<PlaceholderFrameKey, { bg: string; border: string }> = {
  white: { bg: '#242320', border: 'rgba(237, 231, 211, 0.22)' },
  blue: { bg: '#111c2a', border: 'rgba(96, 165, 250, 0.28)' },
  black: { bg: '#1b1622', border: 'rgba(167, 139, 250, 0.25)' },
  red: { bg: '#2b1615', border: 'rgba(248, 113, 113, 0.26)' },
  green: { bg: '#10231a', border: 'rgba(74, 222, 128, 0.24)' },
  gold: { bg: '#292215', border: 'rgba(250, 204, 21, 0.25)' },
  land: { bg: '#231e18', border: 'rgba(180, 160, 130, 0.24)' },
  artifact: { bg: '#171d24', border: 'rgba(148, 163, 184, 0.24)' },
};

const NUMERIC_COLORS: Record<string, string> = {
  '1': 'W',
  '2': 'U',
  '3': 'B',
  '4': 'R',
  '5': 'G',
};

export const parsePlaceholderColors = (raw?: string | null): string[] => {
  if (!raw) return [];
  const found = new Set<string>();
  for (const token of String(raw).split(/[,\s]+/)) {
    const t = token.trim().toUpperCase();
    if (!t) continue;
    if (NUMERIC_COLORS[t]) {
      found.add(NUMERIC_COLORS[t]);
    } else {
      for (const ch of t) {
        if (ch === 'W' || ch === 'U' || ch === 'B' || ch === 'R' || ch === 'G') {
          found.add(ch);
        }
      }
    }
  }
  return ['W', 'U', 'B', 'R', 'G'].filter((c) => found.has(c));
};

export const resolvePlaceholderFrame = (
  meta?: CardPlaceholderMeta | null
): PlaceholderFrameKey => {
  if (!meta) return 'artifact';
  const type = String(meta.card_type || meta.type_line || meta.cardType || '').toLowerCase();
  if (type.includes('land')) return 'land';

  const colors =
    meta.colors !== undefined && meta.colors !== null
      ? parsePlaceholderColors(meta.colors)
      : parsePlaceholderColors(meta.color_identity);

  if (colors.length > 1) return 'gold';
  if (colors.length === 1) {
    switch (colors[0]) {
      case 'W':
        return 'white';
      case 'U':
        return 'blue';
      case 'B':
        return 'black';
      case 'R':
        return 'red';
      case 'G':
        return 'green';
      default:
        break;
    }
  }
  return 'artifact';
};

export const getCardPlaceholder = (
  meta?: CardPlaceholderMeta | null
): CardPlaceholderInfo => {
  const frameKey = resolvePlaceholderFrame(meta);
  return {
    frameKey,
    frameImage: FRAME_IMAGES[frameKey],
    artTint: ART_TINTS[frameKey].bg,
    artTintBorder: ART_TINTS[frameKey].border,
  };
};
