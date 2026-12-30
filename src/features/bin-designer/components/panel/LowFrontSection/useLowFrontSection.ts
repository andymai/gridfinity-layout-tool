import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import {
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MIN_HEIGHT_MM,
} from '@/features/bin-designer/types/lowFront';
import type { LowFrontConfig, LowFrontSide } from '@/features/bin-designer/types/lowFront';
import { lowFrontUnavailable } from '@/features/bin-designer/utils/controlLocks';
import { lowFrontHeightRange, resolveLowFront } from '@/shared/utils/lowFrontPlan';

const TALLEST_START_MM = 13;
const DEFAULT_ANGLE_DEG = 45;

/** At most half the height the wall can keep, or a low bin starts with a front that hides the slope. */
const startHeightMm = (maxHeightMm: number): number =>
  Math.max(LOW_FRONT_MIN_HEIGHT_MM, Math.min(TALLEST_START_MM, Math.round(maxHeightMm / 2)));

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function useLowFrontSection() {
  const { params, setParams } = useDesignerStore(
    useShallow((s) => ({ params: s.params, setParams: s.setParams }))
  );
  const t = useTranslation();
  const { lowFront } = params;
  const plan = resolveLowFront(params);
  const range = lowFrontHeightRange(params);
  const minHeightMm = range?.min ?? LOW_FRONT_MIN_HEIGHT_MM;
  const maxHeightMm = Math.max(minHeightMm, Math.floor(range?.max ?? minHeightMm));

  const write = useCallback(
    (change: Partial<LowFrontConfig>) => {
      if (lowFront) setParams({ lowFront: { ...lowFront, ...change } });
    },
    [lowFront, setParams]
  );

  const toggle = useCallback(() => {
    setParams({
      lowFront: lowFront
        ? undefined
        : {
            side: 'front',
            heightMm: startHeightMm(maxHeightMm),
            angleDeg: DEFAULT_ANGLE_DEG,
          },
    });
  }, [lowFront, maxHeightMm, setParams]);

  const setSide = useCallback((side: LowFrontSide) => write({ side }), [write]);

  const setHeight = useCallback(
    (mm: number) => {
      if (Number.isFinite(mm)) write({ heightMm: clamp(mm, minHeightMm, maxHeightMm) });
    },
    [maxHeightMm, minHeightMm, write]
  );

  const setAngle = useCallback(
    (deg: number) => {
      if (Number.isFinite(deg)) {
        write({ angleDeg: clamp(deg, LOW_FRONT_MIN_ANGLE_DEG, LOW_FRONT_MAX_ANGLE_DEG) });
      }
    },
    [write]
  );

  const unavailable = useMemo(() => lowFrontUnavailable(params, t), [params, t]);

  return {
    state: {
      enabled: lowFront !== undefined,
      side: lowFront?.side ?? 'front',
      // A bin made shorter keeps the height it stored, and builds this one.
      heightMm: clamp(lowFront?.heightMm ?? startHeightMm(maxHeightMm), minHeightMm, maxHeightMm),
      angleDeg: lowFront?.angleDeg ?? DEFAULT_ANGLE_DEG,
      /** Set when the bin is too shallow for the slope that the slider asks for. */
      builtAngleDeg: plan?.steepened ? Math.round(plan.angleDeg) : null,
      opensLip: plan !== null && params.base.stackingLip,
    },
    meta: { unavailable, minHeightMm, maxHeightMm },
    handlers: { toggle, setSide, setHeight, setAngle },
    t,
  };
}
