import { useEffect, useMemo, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { normalizeScryfallSetCode } from "./cardImageCache";

export interface SetTheme {
  setCode: string;
  /** Primary muted set accent hex (e.g. "#5AA9D6") */
  accent: string;
  /** Higher-luminance text/highlight variant (e.g. "#8CC8EA") */
  accentBright: string;
  /** Comma-separated RGB triplet for `rgba(accentRgb, alpha)` */
  accentRgb: string;
  /** Deeper secondary hue RGB triplet for ambient wash gradients */
  washRgb: string;
  /** Local cached file URL or Scryfall art_crop URL for flagship backdrop */
  backdropUrl: string | null;
  backdropCardName: string | null;
  source: "scryfall" | "fallback";
}

const STORAGE_PREFIX = "rhystic_set_theme_v1_";
const DEFAULT_FALLBACK_HUE = 202; // Calm steel-cyan (avoids orangey gold)

const memoryCache = new Map<string, SetTheme>();
const inFlight = new Map<string, Promise<SetTheme>>();

function hslToRgb(h: number, sPct: number, lPct: number): [number, number, number] {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
      .join("")
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  return [h, s * 100, l * 100];
}

/**
 * Build a dark-UI-safe, muted MTG theme palette from a dominant hue angle (0-360).
 * Clamps saturation and luminance so no set ever produces harsh neon or muddy colors.
 */
function themeFromHue(
  setCode: string,
  hue: number,
  backdropUrl: string | null,
  backdropCardName: string | null,
  source: "scryfall" | "fallback"
): SetTheme {
  const h = ((hue % 360) + 360) % 360;
  // Slightly soften yellow/orange hues so they stay refined and never harsh amber
  const sat = h >= 28 && h <= 65 ? 46 : 52;
  const [ar, ag, ab] = hslToRgb(h, sat, 57);
  const [br, bg, bb] = hslToRgb(h, Math.min(62, sat + 6), 73);
  const washHue = (h + 342) % 360;
  const [wr, wg, wb] = hslToRgb(washHue, 44, 24);

  return {
    setCode,
    accent: rgbToHex(ar, ag, ab),
    accentBright: rgbToHex(br, bg, bb),
    accentRgb: `${ar}, ${ag}, ${ab}`,
    washRgb: `${wr}, ${wg}, ${wb}`,
    backdropUrl,
    backdropCardName,
    source,
  };
}

export function getDefaultSetTheme(setCode: string): SetTheme {
  return themeFromHue(setCode.trim().toUpperCase(), DEFAULT_FALLBACK_HUE, null, null, "fallback");
}

function loadStoredTheme(upper: string): SetTheme | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${upper}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SetTheme;
    if (parsed && parsed.accent && parsed.accentBright && parsed.accentRgb && parsed.washRgb) {
      return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

function saveStoredTheme(upper: string, theme: SetTheme): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${upper}`, JSON.stringify(theme));
  } catch {
    // ignore storage quota errors
  }
}

interface SampledImageResult {
  bins: Float64Array;
  dominantHue: number;
  totalWeight: number;
}

/**
 * Sample a Scryfall `art_crop` image on a 16x16 offscreen canvas and bucket
 * pixel hues into 30 twelve-degree bins, ignoring near-black, near-white, and
 * desaturated neutral pixels.
 */
function sampleImageHue(url: string): Promise<SampledImageResult | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timeout = setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 16, 16);
        const { data } = ctx.getImageData(0, 0, 16, 16);
        const bins = new Float64Array(30); // 12 degrees per bin
        let totalWeight = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);
          // Skip near-blacks, near-whites, and grays
          if (l < 14 || l > 84 || s < 18) continue;
          // Prefer rich mid-tone atmospheric hues over tiny bright highlights
          const lumWeight = 1 - Math.abs(l - 48) / 50;
          const satWeight = Math.min(1, s / 65);
          const weight = Math.max(0.05, lumWeight * satWeight);
          const bin = Math.floor(h / 12) % 30;
          bins[bin] += weight;
          totalWeight += weight;
        }

        if (totalWeight === 0) {
          resolve(null);
          return;
        }

        let bestBin = 0;
        for (let i = 1; i < bins.length; i++) {
          if (bins[i] > bins[bestBin]) bestBin = i;
        }
        resolve({ bins, dominantHue: bestBin * 12 + 6, totalWeight });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
    img.src = url;
  });
}

function circularHueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

async function cacheBackdropArt(upper: string, artUrl: string): Promise<string> {
  const cacheName = `set_backdrop_${upper}`;
  try {
    const existing = await invoke<string | null>("has_card_image", {
      name: cacheName,
      version: "art_crop",
    });
    if (existing) {
      return convertFileSrc(existing);
    }
    const resp = await fetch(artUrl);
    if (resp.ok) {
      const buf = await resp.arrayBuffer();
      const saved = await invoke<string>("save_card_image", {
        name: cacheName,
        version: "art_crop",
        data: Array.from(new Uint8Array(buf)),
      });
      return convertFileSrc(saved);
    }
  } catch {
    // Fall back to direct URL if disk caching fails
  }
  return artUrl;
}

async function fetchFlagshipCandidates(
  scryfallCode: string
): Promise<{ name: string; artUrl: string }[]> {
  const queries = [
    `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(scryfallCode)}+is%3Abooster+rarity%3Amythic&order=edhrec`,
    `https://api.scryfall.com/cards/search?q=set%3A${encodeURIComponent(scryfallCode)}&order=released`,
  ];

  for (const url of queries) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const json = await resp.json();
      const cards: any[] = json?.data || [];
      const out: { name: string; artUrl: string }[] = [];
      for (const c of cards) {
        const artUrl =
          c?.image_uris?.art_crop || c?.card_faces?.[0]?.image_uris?.art_crop || null;
        if (artUrl) {
          out.push({ name: String(c.name || ""), artUrl });
        }
        if (out.length >= 5) break;
      }
      if (out.length > 0) return out;
    } catch {
      // try next query
    }
  }
  return [];
}

/**
 * Automatically derive and cache a set's dark-UI theme palette and flagship
 * ambient backdrop art from Scryfall. Runs once per set, then serves instantly
 * and offline from cache on all subsequent launches.
 */
export function ensureSetTheme(setCode: string): Promise<SetTheme> {
  const upper = setCode.trim().toUpperCase();
  if (!upper) return Promise.resolve(getDefaultSetTheme(""));

  const mem = memoryCache.get(upper);
  if (mem) return Promise.resolve(mem);

  const stored = loadStoredTheme(upper);
  if (stored) {
    memoryCache.set(upper, stored);
    return Promise.resolve(stored);
  }

  const running = inFlight.get(upper);
  if (running) return running;

  const task = (async (): Promise<SetTheme> => {
    try {
      const scryfallCode = normalizeScryfallSetCode(upper);
      const candidates = await fetchFlagshipCandidates(scryfallCode);
      if (candidates.length === 0) {
        return getDefaultSetTheme(upper);
      }

      const sampled = await Promise.all(
        candidates.map(async (c) => ({
          ...c,
          sample: await sampleImageHue(c.artUrl),
        }))
      );

      const combined = new Float64Array(30);
      let anyValid = false;
      for (const item of sampled) {
        if (!item.sample) continue;
        anyValid = true;
        for (let i = 0; i < 30; i++) {
          combined[i] += item.sample.bins[i];
        }
      }

      let winningHue = DEFAULT_FALLBACK_HUE;
      if (anyValid) {
        // Smooth adjacent bins (3-bin moving sum) so broad cohesive color
        // families win over isolated single-bin spikes.
        let bestIdx = 0;
        let bestScore = -1;
        for (let i = 0; i < 30; i++) {
          const prev = combined[(i + 29) % 30];
          const curr = combined[i];
          const next = combined[(i + 1) % 30];
          const score = prev * 0.35 + curr + next * 0.35;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        winningHue = bestIdx * 12 + 6;
      }

      // Pick the candidate card whose own hue aligns closest to the set's theme
      let bestCard = candidates[0];
      let bestDist = Infinity;
      for (const item of sampled) {
        if (!item.sample) continue;
        const dist = circularHueDistance(item.sample.dominantHue, winningHue);
        if (dist < bestDist) {
          bestDist = dist;
          bestCard = { name: item.name, artUrl: item.artUrl };
        }
      }

      const backdropUrl = await cacheBackdropArt(upper, bestCard.artUrl);
      const theme = themeFromHue(upper, winningHue, backdropUrl, bestCard.name, "scryfall");
      memoryCache.set(upper, theme);
      saveStoredTheme(upper, theme);
      return theme;
    } catch {
      return getDefaultSetTheme(upper);
    } finally {
      inFlight.delete(upper);
    }
  })();

  inFlight.set(upper, task);
  return task;
}

export function useSetTheme(setCode: string): SetTheme {
  const upper = setCode.trim().toUpperCase();
  const [theme, setTheme] = useState<SetTheme>(() => {
    if (!upper) return getDefaultSetTheme("");
    return memoryCache.get(upper) || loadStoredTheme(upper) || getDefaultSetTheme(upper);
  });

  useEffect(() => {
    if (!upper) return;
    const immediate = memoryCache.get(upper) || loadStoredTheme(upper);
    if (immediate) {
      setTheme(immediate);
      return;
    }
    let cancelled = false;
    ensureSetTheme(upper).then((resolved) => {
      if (!cancelled) {
        setTheme(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [upper]);

  return theme;
}

/** Synchronously read a set theme from the in-memory/localStorage cache, if any. */
export function peekSetTheme(setCode: string): SetTheme | null {
  const upper = setCode.trim().toUpperCase();
  if (!upper) return null;
  return memoryCache.get(upper) || loadStoredTheme(upper);
}

/**
 * Resolve cached/sampled themes for multiple sets at once (e.g. the Packs &
 * Rewards chart). Returns a map keyed by uppercased set code; any uncached
 * sets start with the fallback theme and update once sampling completes.
 */
export function useSetThemes(setCodes: string[]): Record<string, SetTheme> {
  const codesKey = setCodes
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean)
    .sort()
    .join(",");
  const codes = useMemo(() => (codesKey ? codesKey.split(",") : []), [codesKey]);
  const [themes, setThemes] = useState<Record<string, SetTheme>>(() => {
    const map: Record<string, SetTheme> = {};
    for (const code of codes) {
      map[code] = peekSetTheme(code) || getDefaultSetTheme(code);
    }
    return map;
  });

  useEffect(() => {
    if (!codesKey) return;
    let cancelled = false;
    const codeList = codesKey.split(",");

    // Fill any newly added codes synchronously first.
    setThemes((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const code of codeList) {
        if (!next[code]) {
          next[code] = peekSetTheme(code) || getDefaultSetTheme(code);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    for (const code of codeList) {
      const cached = peekSetTheme(code);
      if (cached) {
        setThemes((prev) =>
          prev[code] && prev[code].accent === cached.accent && prev[code].accentBright === cached.accentBright
            ? prev
            : { ...prev, [code]: cached }
        );
        continue;
      }
      ensureSetTheme(code).then((resolved) => {
        if (cancelled) return;
        setThemes((prev) =>
          prev[code] && prev[code].accent === resolved.accent && prev[code].accentBright === resolved.accentBright
            ? prev
            : { ...prev, [code]: resolved }
        );
      });
    }

    return () => {
      cancelled = true;
    };
  }, [codesKey]);

  return themes;
}
