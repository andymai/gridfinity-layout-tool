import { useCallback, useState } from 'react';
import type { CutPlacement } from './cutPlacement';
import type { CutViewState } from './cutViewState';
import { NO_CUT, pressCutButton, toggleCut as toggled } from './cutViewState';

interface CutViewStateArgs {
  readonly initial?: CutViewState;
  /** Counts a use of the tool. */
  readonly onUse: () => void;
  /** The cut has a new face, which the camera may not see. */
  readonly onNewFace: (placement: CutPlacement) => void;
}

/** A preview's cut: whether it is on, where it is, and whether its panel is open. */
export function useCutViewState({ initial = NO_CUT, onUse, onNewFace }: CutViewStateArgs) {
  const [cutView, setCutView] = useState(initial);

  const change = useCallback(
    (next: (view: CutViewState) => CutViewState) => {
      setCutView(next);
      const { on, placement } = next(cutView);
      const { axis, flipped } = cutView.placement;
      const sameFace = placement.axis === axis && placement.flipped === flipped;
      if (on && !(cutView.on && sameFace)) onNewFace(placement);
    },
    [cutView, onNewFace]
  );
  const toggleCut = useCallback(() => {
    onUse();
    change(toggled);
  }, [change, onUse]);
  const pressCut = useCallback(() => {
    onUse();
    change(pressCutButton);
  }, [change, onUse]);
  const placeCut = useCallback(
    (placement: CutPlacement) => change((view) => ({ ...view, placement })),
    [change]
  );
  const moveCut = useCallback(
    (offsetMm: number) =>
      setCutView((view) => ({ ...view, placement: { ...view.placement, offsetMm } })),
    []
  );
  const turnCutOff = useCallback(
    () => setCutView((view) => ({ ...view, on: false, panelOpen: false })),
    []
  );
  const closeCutPanel = useCallback(
    () => setCutView((view) => ({ ...view, panelOpen: false })),
    []
  );

  return {
    cutView,
    setCutView,
    toggleCut,
    pressCut,
    placeCut,
    moveCut,
    turnCutOff,
    closeCutPanel,
  };
}
