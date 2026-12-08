/**
 * A change that waits for the reader, drawn over the grid: the bins it adds or
 * changes as they would end up, and the bins that would leave their place.
 *
 * View state apart from the layout, like the selection: to show or clear it
 * never touches the bins, the undo history or the save.
 */

import { create } from 'zustand';
import type { BinId, GridUnits } from '@/core/types';

export interface ProposedBin {
  readonly id: string;
  /** A layer of the layout, or the id of a layer that the change adds. */
  readonly layerId: string;
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
  readonly label: string;
  /** The colour of the category that the bin ends up in. */
  readonly color: string;
}

export interface ProposedBins {
  readonly bins: readonly ProposedBin[];
  readonly leaving: readonly BinId[];
}

interface ProposedBinsState {
  readonly proposal: ProposedBins | null;
}

export const useProposedBins = create<ProposedBinsState>(() => ({ proposal: null }));

/** Draws `proposal` over the grid, in place of any shown before. */
export function showProposedBins(proposal: ProposedBins): void {
  useProposedBins.setState({ proposal });
}

export function clearProposedBins(): void {
  if (useProposedBins.getState().proposal !== null) useProposedBins.setState({ proposal: null });
}
