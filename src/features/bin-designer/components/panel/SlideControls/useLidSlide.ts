import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  LID_SLIDE_CLEARANCE_MAX_MM,
  LID_SLIDE_CLEARANCE_MIN_MM,
  resolveLidSlide,
} from '@/features/bin-designer/types';
import type { LidRailSide, LidSlidePlacement, LidSlidePull } from '@/features/bin-designer/types';
import { slideSagSafeThicknessMm } from '@/shared/utils/slideLidPlan';
import { slideLidPlanForParams } from '@/shared/utils/slideLidPlanForParams';

export function useLidSlide() {
  const { params, updateLid } = useDesignerStore(
    useShallow((s) => ({ params: s.params, updateLid: s.updateLid }))
  );
  const slide = resolveLidSlide(params.lid);
  const freeSpanMm = slideLidPlanForParams(params).geometry?.freeSpanMm ?? null;

  const setPlacement = useCallback(
    (placement: LidSlidePlacement) => {
      updateLid({ slide: { ...slide, placement } });
    },
    [slide, updateLid]
  );

  const setEntrySide = useCallback(
    (entrySide: LidRailSide) => {
      updateLid({ slide: { ...slide, entrySide } });
    },
    [slide, updateLid]
  );

  const setPull = useCallback(
    (pull: LidSlidePull) => {
      updateLid({ slide: { ...slide, pull } });
    },
    [slide, updateLid]
  );

  const toggleDetent = useCallback(() => {
    updateLid({ slide: { ...slide, detent: !slide.detent } });
  }, [slide, updateLid]);

  const setClearance = useCallback(
    (value: number) => {
      const clamped = Math.min(
        LID_SLIDE_CLEARANCE_MAX_MM,
        Math.max(LID_SLIDE_CLEARANCE_MIN_MM, value)
      );
      // Not snapped to the step: the right fit depends on the printer, so a
      // 0.23 dialled in from a test print has to stay 0.23.
      updateLid({ slide: { ...slide, clearanceMm: Math.round(clamped * 100) / 100 } });
    },
    [slide, updateLid]
  );

  return {
    slide,
    freeSpanMm,
    /** The plate thickness that carries the span without sagging. */
    sagThicknessMm: freeSpanMm === null ? null : slideSagSafeThicknessMm(freeSpanMm),
    setPlacement,
    setEntrySide,
    setPull,
    toggleDetent,
    setClearance,
  };
}
