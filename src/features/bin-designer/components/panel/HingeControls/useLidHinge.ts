import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  LID_HINGE_FIT_MAX_MM,
  LID_HINGE_FIT_MIN_MM,
  LID_RAIL_SIDES,
  hingeOppositeSide,
  resolveLidHinge,
} from '@/features/bin-designer/types';
import type { LidGripSides, LidHingeCatch, LidRailSide } from '@/features/bin-designer/types';
import { hingePinLengths } from '@/shared/utils/hingeLidPlan';

/** Grip walls that lift only the free edge, the one opposite the hinge. */
export function thumbLiftSides(hingeSide: LidRailSide): LidGripSides {
  return {
    front: false,
    back: false,
    left: false,
    right: false,
    [hingeOppositeSide(hingeSide)]: true,
  };
}

export function useLidHinge() {
  const { params, updateLid } = useDesignerStore(
    useShallow((s) => ({ params: s.params, updateLid: s.updateLid }))
  );
  const { grip } = params.lid;
  const hinge = resolveLidHinge(params.lid);

  const setSide = useCallback(
    (side: LidRailSide) => {
      const lift = thumbLiftSides(hinge.side);
      const isThumbLift = LID_RAIL_SIDES.every((wall) => grip.sides[wall] === lift[wall]);
      updateLid({
        hinge: { ...hinge, side },
        ...(isThumbLift && { grip: { ...grip, sides: thumbLiftSides(side) } }),
      });
    },
    [grip, hinge, updateLid]
  );

  const setCatch = useCallback(
    (catchMode: LidHingeCatch) => {
      updateLid({ hinge: { ...hinge, catchMode } });
    },
    [hinge, updateLid]
  );

  const setFit = useCallback(
    (value: number) => {
      const clamped = Math.min(LID_HINGE_FIT_MAX_MM, Math.max(LID_HINGE_FIT_MIN_MM, value));
      // Not snapped to the step: the right fit depends on the printer and the
      // filament, so a 0.23 dialled in from a test print has to stay 0.23.
      updateLid({ hinge: { ...hinge, fitClearanceMm: Math.round(clamped * 100) / 100 } });
    },
    [hinge, updateLid]
  );

  return {
    hinge,
    magnet: params.lid.retentionMagnet,
    pinLengths: hingePinLengths(params),
    setSide,
    setCatch,
    setFit,
  };
}
