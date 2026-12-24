import { useMemo, useState } from 'react';
import type { CutBox, CutPlacement, CutPlaneEquation, CutRange, CutStart } from './cutPlacement';
import { cutCenter, cutOffset, cutPlane, cutRange } from './cutPlacement';

export interface ResolvedCut {
  readonly placement: CutPlacement;
  readonly range: CutRange;
  /** Where the cut is now, in the terms of `CutPlacement.offsetMm`. */
  readonly offsetMm: number;
  readonly centerMm: number;
  readonly plane: CutPlaneEquation;
}

/**
 * Resolves a cut against the body it is measured from. `setModelBox` takes the
 * box of everything on screen, since a lid or a rest reaches past the body.
 */
export function useCut(
  placement: CutPlacement | null,
  body: CutBox,
  start?: CutStart
): { readonly cut: ResolvedCut | null; readonly setModelBox: (box: CutBox) => void } {
  const [modelBox, setModelBox] = useState<CutBox | null>(null);
  const cut = useMemo((): ResolvedCut | null => {
    if (!placement) return null;
    const range = cutRange(placement.axis, body, modelBox ?? body);
    const offsetMm = cutOffset(placement, body, range, start);
    return {
      placement,
      range,
      offsetMm,
      centerMm: cutCenter(placement.axis, body),
      plane: cutPlane(placement, body, offsetMm),
    };
  }, [placement, body, modelBox, start]);
  return { cut, setModelBox };
}
