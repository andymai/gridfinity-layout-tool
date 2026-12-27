/**
 * Restore Command Handlers
 *
 * Centralizes layout restoration and related side effects (selection
 * snapshot/prune). Dispatched by useHistoryStore.undo/redo via the
 * command bus.
 */

import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import type { SelectionState } from '@/core/store/selection';
import { fallbackActiveLayerId, pruneSelection } from '@/core/store/selectionPrune';
import { ok } from '@/core/result';
import type { Layout } from '@/core/types';
import type { CommandResult } from '../types';
import type { DomainEvent } from '../events';
import type { RestoreLayoutCommand, SelectionSnapshot } from '../commands';
import { createEventMeta } from './shared';

/**
 * Apply a captured selection snapshot to the restored layout, reconciling
 * any IDs that no longer exist (same fallbacks as the prune path).
 *
 * Returns only the fields that differ from the current selection state, so
 * `restoreSelection` short-circuits when undo lands on a layout whose
 * selection already matches the snapshot.
 */
function applySnapshot(
  layout: Layout,
  snapshot: SelectionSnapshot,
  current: SelectionState
): Partial<SelectionState> {
  const binIds = new Set(layout.bins.map((b) => b.id));
  const layerIds = new Set(layout.layers.map((l) => l.id));
  const categoryIds = new Set(layout.categories.map((c) => c.id));

  const activeLayerId =
    layerIds.has(snapshot.activeLayerId) || layout.layers.length === 0
      ? snapshot.activeLayerId
      : fallbackActiveLayerId(layout);

  const activeCategoryId =
    categoryIds.has(snapshot.activeCategoryId) || layout.categories.length === 0
      ? snapshot.activeCategoryId
      : layout.categories[0].id;

  const selectedBinIds = snapshot.selectedBinIds.filter((id) => binIds.has(id));
  const focusedBinId =
    snapshot.focusedBinId && binIds.has(snapshot.focusedBinId) ? snapshot.focusedBinId : null;
  const quickLabelBinId =
    snapshot.quickLabelBinId && binIds.has(snapshot.quickLabelBinId)
      ? snapshot.quickLabelBinId
      : null;

  const updates: Partial<SelectionState> = {};
  if (activeLayerId !== current.activeLayerId) updates.activeLayerId = activeLayerId;
  if (activeCategoryId !== current.activeCategoryId) updates.activeCategoryId = activeCategoryId;
  if (!arraysEqual(selectedBinIds, current.selectedBinIds)) updates.selectedBinIds = selectedBinIds;
  if (focusedBinId !== current.focusedBinId) updates.focusedBinId = focusedBinId;
  if (quickLabelBinId !== current.quickLabelBinId) updates.quickLabelBinId = quickLabelBinId;
  return updates;
}

function arraysEqual<T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function handleRestoreLayout(
  command: RestoreLayoutCommand
): CommandResult<void, DomainEvent> {
  const { layout, direction, step, selection: snapshot, halfGridMode } = command.payload;

  useLayoutStore.getState().restoreLayout(layout);
  if (halfGridMode !== undefined) useHalfGridModeStore.getState().setHalfGridMode(halfGridMode);

  const selection = useSelectionStore.getState();
  const updates = snapshot
    ? applySnapshot(layout, snapshot, selection)
    : pruneSelection(layout, selection);

  if (Object.keys(updates).length > 0) {
    selection.restoreSelection(updates);
  }

  return ok({
    value: undefined,
    events: [
      {
        type: 'layout.restored' as const,
        payload: { direction, ...(step === undefined ? {} : { step }) },
        meta: createEventMeta(command.meta, 'layout.restored'),
      },
    ],
  });
}

export const restoreHandlers = {
  'layout.restore': handleRestoreLayout,
} as const;
