import { noteStoredBase } from '@/features/bin-designer/storage/storedBase';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { isSameValue } from '@/shared/utils/isSameValue';

/** What this module last put in the designer, which is no edit of the person. */
let lastShown: BinParams | null = null;

/**
 * Shows a bin design that another page just stored in the designer that holds it,
 * open or closed, as one step of its undo history. A designer that opens takes its
 * copy as stored, so without this it would bring the old size back. `shownBefore` is
 * what the designer showed when the person made the change: an edit made since then
 * stays, and takes the size, or what `onto` puts on it. False when the designer holds
 * another design.
 */
export function showInDesigner(
  saved: SavedDesign,
  shownBefore: BinParams,
  onto?: (edited: BinParams) => BinParams
): boolean {
  const { currentDesignId, designName, itemKind, params, restoreVersion, setParams } =
    useDesignerStore.getState();
  if (currentDesignId !== saved.id || itemKind !== 'bin' || !saved.params) return false;
  noteStoredBase(saved);
  if (isSameValue(params, saved.params)) return true;
  if (params === shownBefore || params === lastShown) {
    restoreVersion({ name: saved.name, params: saved.params });
    lastShown = useDesignerStore.getState().params;
  } else if (onto) {
    restoreVersion({ name: designName, params: onto(params) });
  } else {
    const { width, depth, height } = saved.params;
    setParams({ width, depth, height });
  }
  return true;
}
