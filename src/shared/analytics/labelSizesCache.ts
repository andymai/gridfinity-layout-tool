/**
 * The sizes that each label (by hash) had across layouts, for ML telemetry.
 *
 * Startup reads and clears these, so this file must not import the label
 * vocabulary, which is not part of the startup JS.
 */
import { saveMlData, loadMlData } from '@/core/storage/backends/indexedDB';

const ML_LABEL_SIZES_KEY = 'label-sizes';

/**
 * Maximum entries to store (prevents unbounded storage growth).
 */
const MAX_LABEL_ENTRIES = 500;

// Module-level cache — loaded from IDB at startup
let labelSizesCache: Record<string, string[]> | null = null;
let cacheLoaded = false;

/**
 * Initialize the label sizes cache from IndexedDB.
 * Called once at app startup.
 */
export async function initLabelSizesCache(): Promise<void> {
  if (cacheLoaded) return;
  try {
    const stored = await loadMlData<Record<string, string[]>>(ML_LABEL_SIZES_KEY);
    labelSizesCache = stored ?? {};
  } catch {
    labelSizesCache = {};
  }
  cacheLoaded = true;
}

/** False until {@link initLabelSizesCache} has read the stored sizes. */
export function hasLabelSizes(): boolean {
  return cacheLoaded;
}

/**
 * Load stored label sizes (sync read from cache).
 */
export function loadLabelSizes(): Record<string, string[]> {
  return labelSizesCache ?? {};
}

/**
 * Save label sizes (sync cache update + async write-behind to IDB).
 */
export function saveLabelSizes(data: Record<string, string[]>): void {
  const entries = Object.entries(data);
  labelSizesCache =
    entries.length > MAX_LABEL_ENTRIES
      ? Object.fromEntries(entries.slice(-MAX_LABEL_ENTRIES))
      : data;

  saveMlData(ML_LABEL_SIZES_KEY, labelSizesCache).catch(() => {
    // Silent — storage may be unavailable
  });
}

/**
 * Clear the label sizes cache.
 * Used by the "clear all data" feature.
 */
export function clearLabelSizesCache(): void {
  labelSizesCache = null;
  cacheLoaded = false;
}
