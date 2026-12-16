/**
 * Linkage queries - pure query functions for finding linked entities.
 *
 * No side effects. These functions filter and aggregate data.
 */

import type { Bin } from '@/core/types';
import type { DesignId, SyncableDimensions } from '../types';
import type { CustomBinRef } from '@/features/bin-designer';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';
import { dimensionsFitAllowingRotation } from './linkingRules';

/**
 * Get all bins linked to a specific design.
 */
export function getBinsLinkedToDesign(bins: Bin[], designId: DesignId): Bin[] {
  return bins.filter((bin) => bin.linkedDesignId === designId);
}

/**
 * Get all unique design IDs that bins are linked to.
 */
export function getLinkedDesignIds(bins: Bin[]): DesignId[] {
  const ids = new Set<DesignId>();
  for (const bin of bins) {
    if (bin.linkedDesignId) {
      ids.add(bin.linkedDesignId);
    }
  }
  return Array.from(ids);
}

/**
 * Get all linked bins (bins that have a linkedDesignId).
 */
export function getLinkedBins(bins: Bin[]): Bin[] {
  return bins.filter((bin) => bin.linkedDesignId !== undefined);
}

// Dimension Mismatch Queries

/**
 * Check if a bin's dimensions match its linked design, allowing a 90° placement
 * — the preview renders a transposed design rotated, so it fits.
 */
export function binMatchesDesign(bin: Bin, designDimensions: SyncableDimensions): boolean {
  return dimensionsFitAllowingRotation(
    { width: bin.width, depth: bin.depth, height: bin.height },
    designDimensions
  );
}

/**
 * Whether a linked bin stands at a size other than its design's. Its export
 * prints the design's size, so the grid then reserves the wrong cells.
 */
export function differsFromDesign(bin: Bin, designDimensions: SyncableDimensions): boolean {
  return sizedByLinkedDesign(bin) && !binMatchesDesign(bin, designDimensions);
}

/**
 * Resolve a linked design from the registry.
 * Returns the design ref if found, null if not found (design may have been deleted).
 */
export function resolveLinkedDesign(
  linkedDesignId: DesignId | undefined,
  registry: CustomBinRef[]
): CustomBinRef | null {
  if (!linkedDesignId) return null;
  return registry.find((ref) => ref.id === linkedDesignId) ?? null;
}

/**
 * Check if a linked design still exists in the registry.
 */
export function linkedDesignExists(
  linkedDesignId: DesignId | undefined,
  registry: CustomBinRef[]
): boolean {
  if (!linkedDesignId) return false;
  return registry.some((ref) => ref.id === linkedDesignId);
}
