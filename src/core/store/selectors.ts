/**
 * Extracted selectors for commonly used store state derivations.
 *
 * Guidelines (for selector functions, e.g. `select*`):
 * - Only extract selectors used 3+ times OR that compute derived data
 * - Simple property access (s => s.layout) doesn't need extraction
 * - Selector functions are plain functions, not hooks — use them inside useStore() calls
 * - For cross-store or more complex derived computations, export custom hooks instead
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Bin } from '@/core/types';
import { useLayoutStore } from './layout';
import { useSelectionStore } from './selection';

// Layout Selectors (pure functions for use with useStore)

/** Select just the bins array from layout state. */
export const selectBins = (state: { layout: { bins: Bin[] } }): Bin[] => state.layout.bins;

// Computed Hooks (cross-store or derived data)

/**
 * Get the selected bins as full Bin objects (not just IDs).
 * Combines layout store (bins) with selection store (selectedBinIds).
 *
 * @returns Memoized array of selected Bin objects
 */
export function useSelectedBins(): Bin[] {
  const bins = useLayoutStore(selectBins);
  const selectedBinIds = useSelectionStore(useShallow((s) => s.selectedBinIds));

  return useMemo(() => {
    if (selectedBinIds.length === 0) return [];
    const idSet = new Set(selectedBinIds);
    return bins.filter((b) => idSet.has(b.id));
  }, [bins, selectedBinIds]);
}
