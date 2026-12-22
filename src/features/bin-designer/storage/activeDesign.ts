import type { DesignId } from '@/core/types';
import { designId } from '@/core/types';
import { isAppDataCleared } from '@/core/storage/dataCleared';

/** localStorage key for tracking the active design ID across sessions */
const ACTIVE_DESIGN_KEY = 'gridfinity-designer-active-v1';

/**
 * Get the active design ID from localStorage.
 * Returns null if no active design is set.
 */
export function getActiveDesignId(): DesignId | null {
  try {
    const raw = localStorage.getItem(ACTIVE_DESIGN_KEY);
    return raw !== null ? designId(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Save the active design ID to localStorage.
 * Pass null to clear the active design.
 */
export function setActiveDesignId(id: DesignId | null): void {
  if (id !== null && isAppDataCleared()) return;
  try {
    if (id === null) {
      localStorage.removeItem(ACTIVE_DESIGN_KEY);
    } else {
      localStorage.setItem(ACTIVE_DESIGN_KEY, id);
    }
  } catch {
    // Storage unavailable - silently fail
  }
}
