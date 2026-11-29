import type { BinId, CategoryId, Layout, LayerId } from '@/core/types';
import type { SelectionState } from './selection';

/**
 * Fallback active-layer id when the restored layout no longer contains the
 * snapshotted/current id: use the last layer in data order (= top layer in
 * the UI, since the UI reverses via getDisplayLayers()). New bins typically
 * land on the top layer, so this is the least-surprising fallback.
 */
export function fallbackActiveLayerId(restoredLayout: Layout): LayerId {
  return restoredLayout.layers[restoredLayout.layers.length - 1].id;
}

/**
 * Prune stale selection IDs against a layout that replaced the one they
 * pointed into: an undo without a selection snapshot, or a copy of the layout
 * that another tab saved.
 */
export function pruneSelection(layout: Layout, current: SelectionState): Partial<SelectionState> {
  const binIds = new Set<BinId>(layout.bins.map((b) => b.id));
  const layerIds = new Set<LayerId>(layout.layers.map((l) => l.id));
  const categoryIds = new Set<CategoryId>(layout.categories.map((c) => c.id));

  const pruned: Partial<SelectionState> = {};

  const validBins = current.selectedBinIds.filter((id) => binIds.has(id));
  if (validBins.length !== current.selectedBinIds.length) {
    pruned.selectedBinIds = validBins;
  }

  if (current.focusedBinId && !binIds.has(current.focusedBinId)) {
    pruned.focusedBinId = null;
  }

  if (current.quickLabelBinId && !binIds.has(current.quickLabelBinId)) {
    pruned.quickLabelBinId = null;
  }

  if (!layerIds.has(current.activeLayerId) && layout.layers.length > 0) {
    pruned.activeLayerId = fallbackActiveLayerId(layout);
  }

  if (!categoryIds.has(current.activeCategoryId) && layout.categories.length > 0) {
    pruned.activeCategoryId = layout.categories[0].id;
  }

  return pruned;
}
