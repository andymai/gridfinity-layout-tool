/**
 * Persistence for the user's custom "default for new bins".
 *
 * Stores a single style-only `Partial<BinParams>` in localStorage so that
 * `newDesign()` / `resetToDefaults()` can start fresh bins from the user's
 * preferred style instead of the hardcoded factory baseline.
 *
 * Per-design geometry (compartments, cutouts, custom shape, etc.) is stripped
 * before saving and after reading — see `extractStyleDefaults`. On load the
 * partial is re-completed via `migrateParams()`, which backfills the
 * stripped keys from `DEFAULT_BIN_PARAMS`, so the stored value survives schema
 * evolution the same way saved designs do.
 *
 * Built on the canonical localStorage backend (mirrors `customBinRegistry`).
 */

import { isErr, ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import {
  saveToLocalStorage,
  loadFromLocalStorage,
  deleteFromLocalStorage,
  existsInLocalStorage,
} from '@/core/storage/backends/localStorage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { DEFAULT_PARAMS_STORAGE_KEY } from '@/core/storage/storageKeys';
import type { BinParams } from '@/features/bin-designer/types';
import {
  DEFAULT_BIN_PARAMS,
  WALL_THICKNESS_OPTIONS,
  extractStyleDefaults,
  migrateParams,
} from '@/features/bin-designer/constants';
import { withNewFootWall, withStoredFootWall } from '@/features/bin-designer/utils/footWall';
import { isValidThickness } from '@/features/bin-designer/utils/validation';

/**
 * Persist the user's current params as the default for new bins, after
 * stripping per-design geometry. Returns a Result so callers can surface a
 * storage failure (e.g. quota exceeded) to the user.
 */
export function saveDefaultParams(params: BinParams): Result<void, StorageError> {
  if (isAppDataCleared()) return ok(undefined);
  const style = extractStyleDefaults({ ...params, base: withStoredFootWall(params.base) });
  return saveToLocalStorage(DEFAULT_PARAMS_STORAGE_KEY, style);
}

/**
 * Load the user's custom default, re-completed into a full `BinParams`.
 *
 * Returns `null` when no custom default is stored, the stored value is
 * corrupt, or it fails to parse — callers fall back to `DEFAULT_BIN_PARAMS`.
 */
export function loadDefaultParams(): BinParams | null {
  const result = loadFromLocalStorage<Partial<BinParams>>(DEFAULT_PARAMS_STORAGE_KEY);
  if (isErr(result) || result.value === null) return null;

  // A stored default can hold what an older version still saved in it.
  const stored = migrateParams(extractStyleDefaults(result.value));
  const params = { ...stored, base: withNewFootWall(stored.base) };
  return isValidThickness(params.wallThickness, WALL_THICKNESS_OPTIONS)
    ? params
    : { ...params, wallThickness: DEFAULT_BIN_PARAMS.wallThickness };
}

/** Remove the user's custom default, reverting new bins to factory defaults. */
export function clearDefaultParams(): void {
  deleteFromLocalStorage(DEFAULT_PARAMS_STORAGE_KEY);
}

/** Whether a custom default is currently stored. */
export function hasCustomDefault(): boolean {
  return existsInLocalStorage(DEFAULT_PARAMS_STORAGE_KEY);
}
