import classicWhite from '../assets/backgrounds/classic_frame_white.webp';
import classicBlue from '../assets/backgrounds/classic_frame_blue.webp';
import classicBlack from '../assets/backgrounds/classic_frame_black.webp';
import classicRed from '../assets/backgrounds/classic_frame_red.webp';
import classicGreen from '../assets/backgrounds/classic_frame_green.webp';
import classicFallback from '../assets/backgrounds/classic_frame_fallback.webp';
import modernWhite from '../assets/backgrounds/modern_frame_white.webp';
import modernBlue from '../assets/backgrounds/modern_frame_blue.webp';
import modernBlack from '../assets/backgrounds/modern_frame_black.webp';
import modernRed from '../assets/backgrounds/modern_frame_red.webp';
import modernGreen from '../assets/backgrounds/modern_frame_green.webp';
import modernFallback from '../assets/backgrounds/modern_frame_fallback.webp';

export type FrameStyle = 'classic' | 'modern';
export type FrameTheme = 'white' | 'blue' | 'black' | 'red' | 'green' | 'fallback';
export type FrameDarkness = 0 | 25 | 50 | 75;
export const FRAME_DARKNESS_STEPS: FrameDarkness[] = [0, 25, 50, 75];
export const DEFAULT_FRAME_DARKNESS: FrameDarkness = 50;

export interface FrameBackgroundConfig {
  image: string;
  tileSize: number;
  darknessOpacity: number;
  vignetteOpacity: number;
  fallbackColor: string;
}

// Seamless 2048px high-resolution textures inspired by the classic 1993
// Alpha/Beta (ABU) and Modern M15 (2015) frames from Full-Magic-Pack.
// Each texture is normalized to consistent perceived brightness before the
// dedicated Frame Darkness overlay is applied.
const FRAME_TEXTURES: Record<FrameStyle, Record<FrameTheme, string>> = {
  classic: {
    white: classicWhite,
    blue: classicBlue,
    black: classicBlack,
    red: classicRed,
    green: classicGreen,
    fallback: classicFallback,
  },
  modern: {
    white: modernWhite,
    blue: modernBlue,
    black: modernBlack,
    red: modernRed,
    green: modernGreen,
    fallback: modernFallback,
  },
};

const FALLBACK_COLOR = '#141917';

export function resolveFrameTheme(themeId?: string | null): FrameTheme {
  const id = (themeId || '').trim().toLowerCase();
  if (id === 'white' || id === 'blue' || id === 'black' || id === 'red' || id === 'green') {
    return id;
  }
  return 'fallback';
}

export function normalizeFrameDarkness(raw: unknown): FrameDarkness {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (n === 0 || n === 25 || n === 50 || n === 75) return n;
  return DEFAULT_FRAME_DARKNESS;
}

export function getFrameBackground(
  style: FrameStyle,
  themeId?: string | null,
  darkness?: number | string | null
): FrameBackgroundConfig {
  const theme = resolveFrameTheme(themeId);
  const pct = normalizeFrameDarkness(darkness ?? DEFAULT_FRAME_DARKNESS);
  return {
    image: FRAME_TEXTURES[style][theme],
    tileSize: 2048,
    darknessOpacity: pct / 100,
    vignetteOpacity: 0.42,
    fallbackColor: FALLBACK_COLOR,
  };
}
