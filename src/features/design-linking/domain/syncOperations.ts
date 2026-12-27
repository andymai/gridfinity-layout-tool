/**
 * Sync operations - pure transformation functions for dimension sync.
 *
 * No side effects, no external dependencies (except types).
 * These functions transform data but don't perform the actual updates.
 */

import type { Bin } from '@/core/types';
import { gridUnits, heightUnits } from '@/core/types';
import { isBinLocked } from '@/shared/utils/binLocation';
import { hasDesignFootprint, isTurnedPlacement } from '@/shared/utils/placementTurn';
import type { BinParams } from '@/features/bin-designer';
import type { SyncableDimensions } from '../types';

// Dimension Extraction

/**
 * Extract syncable dimensions from a layout bin.
 */
export function extractBinDimensions(bin: Bin): SyncableDimensions {
  return {
    width: bin.width,
    depth: bin.depth,
    height: bin.height,
  };
}

/**
 * Extract syncable dimensions from bin designer params.
 */
export function extractDesignDimensions(params: BinParams): SyncableDimensions {
  return {
    width: params.width,
    depth: params.depth,
    height: params.height,
  };
}

export type Footprint = { readonly width: number; readonly depth: number };

/** The footprints that a design has or had, the newest first. */
export type Footprints = readonly Footprint[];

export function turnedSize(size: SyncableDimensions): SyncableDimensions {
  return { ...size, width: size.depth, depth: size.width };
}

/** Whether a bin stands turned on the newest of a design's footprints that it stands on. */
export function standsTurned(placed: Footprint, design: Footprints): boolean {
  const standsOn = design.find((footprint) => hasDesignFootprint(placed, footprint));
  return standsOn !== undefined && isTurnedPlacement(placed, standsOn);
}

/** Whether a bin that stood `turned` with the size `then` stands so now, if it only turned since. */
export function turnedSince(turned: boolean, then: Footprint, now: Footprint): boolean {
  return isTurnedPlacement(now, then) ? !turned : turned;
}

/** `size` across the axes when `placed` stands a quarter turn from its design. */
export function acrossTurn(
  size: SyncableDimensions,
  placed: Footprint,
  design: Footprints
): SyncableDimensions {
  return standsTurned(placed, design) ? turnedSize(size) : size;
}

/**
 * The size of a design that another resize brought to `now` while the one that
 * takes a bin `from` a size `to` another waited: a side that this one leaves
 * alone keeps what the other gave it. All three stand as the design does.
 */
export function onTopOf(
  now: SyncableDimensions,
  from: SyncableDimensions,
  to: SyncableDimensions
): SyncableDimensions {
  return {
    width: to.width === from.width ? now.width : to.width,
    depth: to.depth === from.depth ? now.depth : to.depth,
    height: to.height === from.height ? now.height : to.height,
  };
}

/**
 * Split sync candidates into the bins a dimension change may rewrite and the
 * ones whose size the user froze.
 *
 * A size-locked bin is left out of the auto-sync *and* out of the confirmation
 * dialog: the lock already answers the question the dialog would ask, and
 * `bin.update` would reject the write anyway.
 */
export function partitionSyncableByLock(bins: Bin[]): { syncable: Bin[]; locked: Bin[] } {
  const syncable: Bin[] = [];
  const locked: Bin[] = [];
  for (const bin of bins) {
    (isBinLocked(bin) ? locked : syncable).push(bin);
  }
  return { syncable, locked };
}

// Update Object Creation

/**
 * Create a bin update object for syncing dimensions from a design.
 * Returns only the fields that should be updated.
 */
export function createBinSyncUpdate(dimensions: SyncableDimensions): Partial<Bin> {
  return {
    width: gridUnits(dimensions.width),
    depth: gridUnits(dimensions.depth),
    height: heightUnits(dimensions.height),
  };
}

// Dimension Formatting

/**
 * Format a single dimension value, showing decimals only if fractional.
 */
export function formatDimension(value: number): string {
  return value % 1 === 0 ? value.toString() : value.toFixed(1);
}

/**
 * Format dimensions as a display string.
 * Example: "2×3×4" or "2.5×3×4"
 */
export function formatDimensions(dims: SyncableDimensions): string {
  return `${formatDimension(dims.width)}×${formatDimension(dims.depth)}×${formatDimension(dims.height)}`;
}
