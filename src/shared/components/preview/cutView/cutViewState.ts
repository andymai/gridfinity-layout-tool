import type { CutPlacement } from './cutPlacement';
import { DEFAULT_CUT } from './cutPlacement';

export interface CutViewState {
  readonly on: boolean;
  readonly panelOpen: boolean;
  /** Kept while the cut is off, so turning it on again shows the same cut. */
  readonly placement: CutPlacement;
}

export const NO_CUT: CutViewState = { on: false, panelOpen: false, placement: DEFAULT_CUT };

/** The key turns the cut on and off. */
export function toggleCut(state: CutViewState): CutViewState {
  return { ...state, on: !state.on, panelOpen: !state.on };
}

/** The toolbar button opens the settings, and turns the cut on when it is off. */
export function pressCutButton(state: CutViewState): CutViewState {
  return { ...state, on: true, panelOpen: !state.on || !state.panelOpen };
}
