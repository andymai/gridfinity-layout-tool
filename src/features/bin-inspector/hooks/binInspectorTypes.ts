/**
 * Public types and small helpers shared across the bin-inspector hook
 * surface (`useBinInspector`, `useBinInspectorMultiActions`).
 *
 * Splitting these out keeps the main hook file under the line cap and
 * lets the multi-action hook import only what it needs.
 */

import type { BedCapacity } from '@/core/constants';
import type { Bin, BinItem, Category, Layer, Layout } from '@/core/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { sizedByLinkedDesign } from '@/shared/utils/binPairs';

export type BinField =
  | 'width'
  | 'depth'
  | 'height'
  | 'clearanceHeight'
  | 'category'
  | 'label'
  | 'notes';

export type MaxHeightReason = 'remaining_space' | 'drawer_height';

export interface BinConstraints {
  minHeight: number;
  maxHeight: number;
  maxClearance: number;
  maxGridUnits: BedCapacity;
  /** How far the body reaches past the footprint across each axis, in mm. */
  overhangMm: { width: number; depth: number };
  needsSplit: boolean;
  heightRange: string;
  /** Why the maximum height is what it is */
  maxHeightReason: MaxHeightReason;
}

export interface ConfirmDeleteState {
  title: string;
  message: string;
}

export interface UseBinInspectorReturn {
  selectedBins: Bin[];
  isMultiSelect: boolean;
  bin: Bin | null;
  category: Category | null;
  layer: Layer | null;

  // Constraints (derived)
  constraints: BinConstraints;

  updateField: (field: BinField, value: string | number) => void;
  updateCustomProperties: (properties: Record<string, string>) => void;
  updateItems: (items: BinItem[]) => void;
  updateMultiCustomProperty: (key: string, value: string) => void;
  updateMultiCategory: (categoryId: string) => void;
  updateMultiHeight: (delta: number) => void;
  setMultiHeightTo: (target: 'shortest' | 'tallest') => void;
  updateMultiClearance: (delta: number) => void;

  moveToLayer: (targetLayerId: string) => void;
  updateMultiLayer: (targetLayerId: string) => void;

  requestDelete: () => void;
  confirmDelete: () => void;
  cancelDelete: () => void;
  moveToStaging: () => void;
  clearSelection: () => void;
  rotateBin: () => boolean;
  applySuggestedSize: (size: { width: number; depth: number; height: number }) => boolean;
  canApplySuggestedSize: (size: { width: number; depth: number; height: number }) => boolean;
  /** Freeze or release the selected bin's dimensions (single selection). */
  toggleLock: () => void;
  /** Apply one lock state to the whole selection (multi-selection). */
  setMultiLock: (locked: boolean) => void;
  togglePrinted: () => void;
  setMultiPrinted: (printed: boolean) => void;

  deleteConfirmState: ConfirmDeleteState | null;

  layout: Layout;
  categories: Category[];
  /** All unique custom property keys used across all bins in the layout */
  existingPropertyKeys: string[];
}

/** Emit a bin-resized sync event if the bin is linked and dimensions changed. */
export function emitLinkedBinResize(
  bin: Bin,
  newDimensions: { width: number; depth: number; height: number }
): void {
  if (!sizedByLinkedDesign(bin)) return;
  if (
    newDimensions.width === bin.width &&
    newDimensions.depth === bin.depth &&
    newDimensions.height === bin.height
  ) {
    return;
  }
  emitSyncEvent({
    type: 'bin-resized',
    binId: bin.id,
    linkedDesignId: bin.linkedDesignId,
    newDimensions,
    previousDimensions: { width: bin.width, depth: bin.depth, height: bin.height },
  });
}
