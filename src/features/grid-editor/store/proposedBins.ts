import { create } from 'zustand';
import type { BinCellMask, BinId, GridUnits } from '@/core/types';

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
  readonly cellMask?: BinCellMask;
  readonly halfTurned?: boolean;
}

export interface ProposedBins {
  readonly bins: readonly ProposedBin[];
  readonly leaving: readonly BinId[];
  /** The grid size after the change, when the change sets it or the drawer shape. */
  readonly grid?: { readonly width: GridUnits; readonly depth: GridUnits };
  /** The drawer shape that the change sets, in grid units from the front left. It comes with `grid`. Null for a rectangle. */
  readonly outline?: readonly { readonly x: number; readonly y: number }[] | null;
}

interface ProposedBinsState {
  readonly proposal: ProposedBins | null;
}

export const useProposedBins = create<ProposedBinsState>(() => ({ proposal: null }));

export function showProposedBins(proposal: ProposedBins): void {
  useProposedBins.setState({ proposal });
}

export function clearProposedBins(): void {
  if (useProposedBins.getState().proposal !== null) useProposedBins.setState({ proposal: null });
}
