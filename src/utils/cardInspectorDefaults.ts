export type InspectorAccordionMode = 'expanded' | 'collapsed' | 'smart';

export const INSPECTOR_DRAFT_MODE_KEY = 'rhystic_inspector_draft_mode';
export const INSPECTOR_STATS_MODE_KEY = 'rhystic_inspector_stats_mode';

const LEGACY_DRAFT_KEY = 'rhystic_inspector_draft_expanded';
const LEGACY_STATS_KEY = 'rhystic_inspector_stats_expanded';

export function isInspectorAccordionMode(value: unknown): value is InspectorAccordionMode {
  return value === 'expanded' || value === 'collapsed' || value === 'smart';
}

/** Read the saved default mode for Draft Analytics / Combat & Play Stats.
 * Fresh installs default to Smart. Legacy boolean preferences migrate to
 * Expanded/Collapsed so existing users keep their prior choice. */
export function readInspectorAccordionMode(kind: 'draft' | 'stats'): InspectorAccordionMode {
  try {
    const key = kind === 'draft' ? INSPECTOR_DRAFT_MODE_KEY : INSPECTOR_STATS_MODE_KEY;
    const saved = localStorage.getItem(key);
    if (isInspectorAccordionMode(saved)) return saved;

    const legacyKey = kind === 'draft' ? LEGACY_DRAFT_KEY : LEGACY_STATS_KEY;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy === 'true') return 'expanded';
    if (legacy === 'false') return 'collapsed';
  } catch {
    // ignore storage errors
  }
  return 'smart';
}

export function writeInspectorAccordionMode(
  kind: 'draft' | 'stats',
  mode: InspectorAccordionMode
): void {
  try {
    const key = kind === 'draft' ? INSPECTOR_DRAFT_MODE_KEY : INSPECTOR_STATS_MODE_KEY;
    localStorage.setItem(key, mode);
  } catch {
    // ignore storage errors
  }
}
