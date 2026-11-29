/**
 * Proposed pockets drawn over the cutout board: what a change would add, move
 * and remove, shown until it is applied or dropped.
 *
 * View state apart from the design, like the selection: showing or clearing
 * ghosts never touches the params, the undo history or the save, so a
 * proposal can come and go without the design knowing.
 */

import { create } from 'zustand';
import type { Cutout, CutoutTarget } from '@/features/bin-designer/types';

export interface GhostPockets {
  /** The board the change is for; the other board shows nothing. */
  readonly target: CutoutTarget;
  /** Pockets the change adds, where they would land. */
  readonly added: readonly Cutout[];
  /** Pockets the change moves, turns or reshapes, each as it would end up, under its own id. */
  readonly moved: readonly Cutout[];
  /** Ids of the pockets the change removes. */
  readonly removed: readonly string[];
}

interface GhostPocketState {
  readonly ghosts: GhostPockets | null;
}

export const useGhostPockets = create<GhostPocketState>(() => ({ ghosts: null }));

/** Draw `ghosts` over the board, in place of any shown before. */
export function showGhostPockets(ghosts: GhostPockets): void {
  useGhostPockets.setState({ ghosts });
}

/** Take the ghosts off the board. */
export function clearGhostPockets(): void {
  useGhostPockets.setState({ ghosts: null });
}
