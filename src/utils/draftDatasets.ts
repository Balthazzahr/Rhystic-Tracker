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
 * Fetch compact preprocessed CC BY 4.0 17Lands datasets from the repository's
 * `datasets` branch (avoids Release-asset CORS issues and never hits 17Lands
 * directly from user clients).
 */
export async function refreshDraftRatingsFromDatasetsBranch(
  preferredSet?: string | null,
  baseUrl: string = DEFAULT_DATASETS_BASE_URL
): Promise<RefreshDatasetsResult> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const manifestResp = await fetch(`${cleanBase}/manifest.json`, { cache: 'no-store' });
  if (manifestResp.status === 404) {
    return {
      loaded: [],
      message: 'No preprocessed 17Lands datasets published on the datasets branch yet.',
    };
  }
  if (!manifestResp.ok) {
    throw new Error(`Failed to fetch datasets manifest (HTTP ${manifestResp.status})`);
  }

  const manifest: DatasetManifest = await manifestResp.json();
  const entries = manifest.datasets || [];
  if (entries.length === 0) {
    return {
      loaded: [],
      message: 'Datasets manifest is empty — no sets available yet.',
    };
  }

  const targetSet = preferredSet?.trim().toUpperCase();
  const selected = targetSet
    ? entries.filter((e) => e.expansion.toUpperCase() === targetSet)
    : entries.slice(0, 3);
  const toFetch = selected.length > 0 ? selected : entries.slice(0, 2);

  const loaded: DraftRatingsDatasetSummary[] = [];
  for (const entry of toFetch) {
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
    message: `Loaded ${loaded.length} dataset(s) from 17Lands CC BY 4.0 (${loaded
      .map((d) => `${d.expansion} ${d.format}`)
      .join(', ')}).`,
  };
}
