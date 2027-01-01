import { invoke } from '@tauri-apps/api/core';

const DEFAULT_DATASETS_BASE_URL =
  'https://raw.githubusercontent.com/Balthazzahr/Rhystic-Tracker/datasets';

export interface DatasetManifestEntry {
  expansion: string;
  format: string;
  dataset_date: string;
  total_games: number;
  card_count: number;
  file: string;
  sha256: string;
}

export interface DatasetManifest {
  schema_version: number;
  license: string;
  attribution: string;
  updated_at?: string;
  datasets: DatasetManifestEntry[];
}

export interface DraftRatingsDatasetSummary {
  expansion: string;
  format: string;
  dataset_date: string;
  fetched_at: string;
  card_count: number;
  is_test_fixture: boolean;
  fallback_label: string | null;
}

export interface RefreshDatasetsResult {
  loaded: DraftRatingsDatasetSummary[];
  message: string;
}

/**
 * Fetch the published 17Lands dataset manifest from the `datasets` branch.
 * Returns null when the branch/manifest has not been published yet.
 */
export async function fetchDraftDatasetsManifest(
  baseUrl: string = DEFAULT_DATASETS_BASE_URL
): Promise<DatasetManifest | null> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const manifestResp = await fetch(`${cleanBase}/manifest.json`, { cache: 'no-store' });
  if (manifestResp.status === 404) return null;
  if (!manifestResp.ok) {
    throw new Error(`Failed to fetch datasets manifest (HTTP ${manifestResp.status})`);
  }
  return (await manifestResp.json()) as DatasetManifest;
}

/**
 * Download specific manifest entries and cache them locally via the backend.
 */
export async function downloadDraftDatasetsFromManifest(
  entries: DatasetManifestEntry[],
  baseUrl: string = DEFAULT_DATASETS_BASE_URL
): Promise<RefreshDatasetsResult> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const loaded: DraftRatingsDatasetSummary[] = [];
  for (const entry of entries) {
    const resp = await fetch(`${cleanBase}/${entry.file}`, { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`Failed to fetch ${entry.file} (HTTP ${resp.status})`);
    }
    const jsonPayload = await resp.text();
    const summary = await invoke<DraftRatingsDatasetSummary>('save_draft_ratings_dataset', {
      jsonPayload,
      sourceSha256: entry.sha256,
    });
    loaded.push(summary);
  }

  return {
    loaded,
    message:
      loaded.length > 0
        ? `Loaded ${loaded.length} dataset(s) from 17Lands CC BY 4.0 (${loaded
            .map((d) => `${d.expansion} ${d.format}`)
            .join(', ')}).`
        : 'No datasets selected.',
  };
}

/**
 * Fetch compact preprocessed CC BY 4.0 17Lands datasets from the repository's
 * `datasets` branch (avoids Release-asset CORS issues and never hits 17Lands
 * directly from user clients).
 */
export async function refreshDraftRatingsFromDatasetsBranch(
  preferredSet?: string | null,
  baseUrl: string = DEFAULT_DATASETS_BASE_URL
): Promise<RefreshDatasetsResult> {
  const manifest = await fetchDraftDatasetsManifest(baseUrl);
  if (!manifest) {
    return {
      loaded: [],
      message: 'No preprocessed 17Lands datasets published on the datasets branch yet.',
    };
  }

  const entries = manifest.datasets || [];
  if (entries.length === 0) {
    return {
      loaded: [],
      message: 'Datasets manifest is empty — no sets available yet.',
    };
  }

  const targetSet = preferredSet?.trim().toUpperCase();
  const newestFirst = [...entries].sort((a, b) =>
    (b.dataset_date || '').localeCompare(a.dataset_date || '') ||
    a.expansion.localeCompare(b.expansion)
  );
  let selected: DatasetManifestEntry[];
  if (targetSet) {
    selected = newestFirst.filter((e) => e.expansion.toUpperCase() === targetSet);
    if (selected.length === 0) {
      return {
        loaded: [],
        message: `No published 17Lands dataset for ${targetSet} yet. Open Browse Datasets to see what is available.`,
      };
    }
  } else {
    selected = newestFirst.slice(0, 3);
  }

  return downloadDraftDatasetsFromManifest(selected, baseUrl);
}

const AUTO_CHECK_COOLDOWN_MS = 15 * 60 * 1000; // 15 min per-set session cooldown
const STALE_TTL_MS = 24 * 60 * 60 * 1000; // 24h stale-while-revalidate TTL
const lastAutoCheckByKey = new Map<string, number>();
const inFlightAutoFetch = new Map<string, Promise<RefreshDatasetsResult | null>>();

/**
 * Automatic stale-while-revalidate ratings check.
 * Silently fetches & caches 17Lands CC BY 4.0 datasets from the `datasets`
 * branch when the requested set (or any set on first launch) is missing or
 * older than 24 hours — so users never have to click Refresh Ratings manually.
 */
export async function ensureFreshDraftRatings(
  preferredSet?: string | null,
  baseUrl: string = DEFAULT_DATASETS_BASE_URL
): Promise<RefreshDatasetsResult | null> {
  const key = (preferredSet || '__DEFAULT__').trim().toUpperCase();
  const now = Date.now();
  const lastCheck = lastAutoCheckByKey.get(key) || 0;
  if (now - lastCheck < AUTO_CHECK_COOLDOWN_MS) {
    return null;
  }
  const existing = inFlightAutoFetch.get(key);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<RefreshDatasetsResult | null> => {
    try {
      const cached = await invoke<DraftRatingsDatasetSummary[]>('get_draft_datasets_status');
      const realCached = (cached || []).filter((d) => !d.is_test_fixture);
      const targetSet = preferredSet?.trim().toUpperCase() || null;

      const matching = targetSet
        ? realCached.filter((d) => d.expansion.toUpperCase() === targetSet)
        : realCached;

      const hasFresh = matching.some((d) => {
        const ts = Date.parse(d.fetched_at);
        return Number.isFinite(ts) && now - ts < STALE_TTL_MS;
      });

      lastAutoCheckByKey.set(key, Date.now());
      if (hasFresh) {
        return null;
      }

      return await refreshDraftRatingsFromDatasetsBranch(targetSet, baseUrl);
    } catch (err) {
      // Non-fatal background check; retry allowed after cooldown
      lastAutoCheckByKey.set(key, Date.now());
      console.warn('Background draft ratings auto-fetch skipped:', err);
      return null;
    } finally {
      inFlightAutoFetch.delete(key);
    }
  })();

  inFlightAutoFetch.set(key, task);
  return task;
}
