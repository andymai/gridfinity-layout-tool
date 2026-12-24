import { useEffect, useRef } from 'react';
import type { CutPlaneEquation } from '../cutView/cutPlacement';
import { sideOfCut } from '../cutView/cutPlacement';
import type { MeasureActions } from './measureControl';
import type { MeasurePoint } from './measure3d';

/** Picks on the face of a cut are off its plane by rounding alone. */
const ON_FACE_MM = 1e-3;

const isOnFace = (cut: CutPlaneEquation | null, point: MeasurePoint): boolean =>
  cut !== null && Math.abs(sideOfCut(cut, point)) < ON_FACE_MM;

/** A point on the face of a cut is on nothing once the cut is somewhere else. */
export function useEndCutMeasure(actions: MeasureActions, cut: CutPlaneEquation | null): void {
  const seenRef = useRef(cut);
  useEffect(() => {
    const before = seenRef.current;
    seenRef.current = cut;
    const { points } = actions.now();
    if (points.some((p) => isOnFace(before, p) && !isOnFace(cut, p))) actions.clear();
  }, [actions, cut]);
}
