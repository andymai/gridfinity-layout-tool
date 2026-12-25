/** The clearance a person last set on a magnet hole. A new design starts from it. */

import { MAGNET_CLEARANCE_MAX_MM } from '@/core/baseplateDefaults';
import { isErr } from '@/core/result';
import { loadFromLocalStorage, saveToLocalStorage } from '@/core/storage/backends/localStorage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { MAGNET_CLEARANCE_STORAGE_KEY } from '@/core/storage/storageKeys';
import { joinMagnetFit, splitMagnetHole, withClearance } from './magnetFit';
import type { HoleLimits, MagnetHole } from './magnetFit';

export function saveMagnetClearance(clearance: number): void {
  if (isAppDataCleared()) return;
  // Best effort: without it, the next design starts from the default.
  void saveToLocalStorage(MAGNET_CLEARANCE_STORAGE_KEY, clearance);
}

export function loadMagnetClearance(): number | null {
  const stored = loadFromLocalStorage<unknown>(MAGNET_CLEARANCE_STORAGE_KEY);
  if (isErr(stored)) return null;
  const { value } = stored;
  return typeof value === 'number' && value >= 0 && value <= MAGNET_CLEARANCE_MAX_MM ? value : null;
}

/** The same magnet with the remembered clearance, or null when that changes nothing. */
export function holeWithRememberedClearance(
  hole: number,
  clearance: number | undefined,
  limits: HoleLimits
): MagnetHole | null {
  const remembered = loadMagnetClearance();
  const fit = splitMagnetHole(hole, clearance);
  if (remembered === null || remembered === fit.clearance) return null;
  return joinMagnetFit(withClearance(fit, remembered, limits));
}
