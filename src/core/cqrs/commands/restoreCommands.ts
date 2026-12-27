/**
 * Restore Commands
 *
 * Commands for undo/redo layout restoration via the CQRS pipeline.
 */

import type { BaseCommand } from '../types';
import type { BinId, CategoryId, LayerId, Layout } from '@/core/types';

/**
 * Subset of the selection store captured alongside the layout snapshot.
 * Reverting these on undo restores the user's active layer/category/focus
 * rather than silently resetting them to `layers[0]` via pruning.
 */
export interface SelectionSnapshot {
  readonly activeLayerId: LayerId;
  readonly activeCategoryId: CategoryId;
  readonly selectedBinIds: ReadonlyArray<BinId>;
  readonly focusedBinId: BinId | null;
  readonly quickLabelBinId: BinId | null;
}

/**
 * `selection` carries the user's selection state at the moment the
 * snapshot was captured. When present, the handler restores the exact
 * selection (active layer/category + selected/focused bins). When absent,
 * the handler falls back to pruning stale references against the
 * restored layout. `halfGridMode`, when present, is set with the layout.
 */
export type RestoreLayoutCommand = BaseCommand<
  'layout.restore',
  {
    readonly layout: Layout;
    readonly direction: 'undo' | 'redo';
    readonly step?: number;
    readonly selection?: SelectionSnapshot;
    readonly halfGridMode?: boolean;
  }
>;

export type RestoreCommand = RestoreLayoutCommand;
