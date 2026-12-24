import { invoke } from "@tauri-apps/api/core";
import { KEYRUNE_CODES } from "../assets/keyrune/keyruneCodes";

export const KEYRUNE_CODE_ALIAS: Record<string, string> = {
  DAR: "dom",
  CONF: "con",
  ARENASUP: "spg",
  TLA: "tla",
  HOB: "hob",
  ZNR: "znr",
  THB: "thb",
  MSH: "msh",
  FRA: "fra",
};

export function resolveKeyruneCode(setCode: string): string {
  const upper = setCode.trim().toUpperCase();
  return (KEYRUNE_CODE_ALIAS[upper] || upper).toLowerCase();
}

export function hasKeyruneGlyph(setCode: string): boolean {
  const code = resolveKeyruneCode(setCode);
  return code.length > 0 && KEYRUNE_CODES.has(code);
}

// In-memory cache of `SET_CODE -> data:image/svg+xml;base64,...` (or null when unavailable)
const svgDataUrlCache = new Map<string, string | null>();
const inFlightRequests = new Map<string, Promise<string | null>>();

function encodeSvgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

export function getCachedSetIconDataUrl(setCode: string): string | null | undefined {
  const upper = setCode.trim().toUpperCase();
  if (!upper) return null;
  return svgDataUrlCache.get(upper);
}

/**
 * Resolve a set's SVG icon as a base64 data URI suitable for CSS `mask-image`.
 * Checks memory -> disk cache (`$APPCONFIG/seticons/<CODE>.svg`) -> Scryfall SVG CDN,
 * persisting downloaded SVGs to disk so future sessions are 100% offline.
 */
export function ensureSetIconDataUrl(
  setCode: string,
  explicitUri?: string | null
): Promise<string | null> {
  const upper = setCode.trim().toUpperCase();
  if (!upper || !/^[A-Z0-9]{2,10}$/.test(upper)) {
    return Promise.resolve(null);
  }
  if (svgDataUrlCache.has(upper)) {
    return Promise.resolve(svgDataUrlCache.get(upper) ?? null);
  }
  const existing = inFlightRequests.get(upper);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const cached = await invoke<{ svg?: string | null; icon_svg_uri?: string | null }>(
        "get_cached_set_icon",
        { setCode: upper }
      );
      if (cached?.svg) {
        const url = encodeSvgDataUrl(cached.svg);
        svgDataUrlCache.set(upper, url);
        return url;
      }

      const normalized = resolveKeyruneCode(upper);
      const fetchUrl =
        explicitUri ||
        cached?.icon_svg_uri ||
        `https://svgs.scryfall.io/sets/${normalized}.svg`;

      const resp = await fetch(fetchUrl);
      if (!resp.ok) {
        svgDataUrlCache.set(upper, null);
        return null;
      }
      const svgText = (await resp.text()).trim();
      if (!svgText || !svgText.toLowerCase().includes("<svg")) {
        svgDataUrlCache.set(upper, null);
        return null;
      }

      // Persist to local disk cache (best-effort)
      invoke("save_set_icon_svg", { setCode: upper, svg: svgText }).catch(() => {});

      const url = encodeSvgDataUrl(svgText);
      svgDataUrlCache.set(upper, url);
      return url;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(upper);
    }
  })();

  inFlightRequests.set(upper, task);
  return task;
}
