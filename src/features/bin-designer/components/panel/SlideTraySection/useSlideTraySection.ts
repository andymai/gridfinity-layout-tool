import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { slideTrayLockFrom, slideTrayProbe } from '@/features/bin-designer/utils/controlLocks';
import type { SlideRailMount } from '@/features/bin-designer/types';
import { binDimensions } from '@/features/bin-designer/utils/binDimensions';
import { SLIDE_CONSTRAINTS } from '@/features/bin-designer/types/slide';
import type { SectionMeta } from '../types';

/**
 * Every rejection except `disabled` maps to copy explaining why nothing
 * appeared. Exhaustive by construction: a new reason added to the resolver
 * fails the switch's type check rather than silently rendering nothing, which
 * is the whole reason the reasons are typed.
 */
export function useSlideTraySection() {
  const { slide, updateSlide, params } = useDesignerStore(
    useShallow((s) => ({
      slide: s.params.slide,
      updateSlide: s.updateSlide,
      params: s.params,
    }))
  );
  const t = useTranslation();

  // Resolved from the SAME function the worker builds from, so the panel can
  // never explain a rejection the generator did not actually make. The designer's
  // `binDimensions` deliberately mirrors the worker's `deriveDimensions`.
  const geometry = useMemo(() => slideTrayProbe(params), [params]);

  const blockedReason = slideTrayLockFrom(geometry, t);

  const setMount = useCallback(
    (railMount: SlideRailMount) => updateSlide({ railMount }),
    [updateSlide]
  );
  const setTrayWidthUnits = useCallback(
    (trayWidthUnits: number) => updateSlide({ trayWidthUnits }),
    [updateSlide]
  );
  const setTrayDepthMm = useCallback(
    (trayDepthMm: number) => updateSlide({ trayDepthMm }),
    [updateSlide]
  );
  const setRailDropMm = useCallback(
    (railDropMm: number) => updateSlide({ railDropMm }),
    [updateSlide]
  );
  const setClearanceMm = useCallback(
    (clearanceMm: number) => updateSlide({ clearanceMm }),
    [updateSlide]
  );
  const toggle = useCallback(() => updateSlide({ enabled: !slide.enabled }), [updateSlide, slide]);

  /**
   * How far the tray stands proud of the bin's rim, in mm, or null when it sits
   * inside. Surfaced because the shipped default only keeps the tray inside for
   * a bin tall enough to give it the drop, and a tray sticking out of the top
   * reads as a bug rather than a setting.
   */
  const protrusionMm = useMemo(() => {
    const tray = geometry.tray;
    if (!tray) return null;
    const over = tray.restZ + tray.heightMm - binDimensions(params).wallHeight;
    return over > 0.05 ? over : null;
  }, [geometry, params]);

  const meta: SectionMeta = {
    summary: slide.enabled
      ? t('binDesigner.slideTray.summary', {
          width: slide.trayWidthUnits,
          mount: t(`binDesigner.slideTray.mount.${slide.railMount}`),
        })
      : undefined,
    disabledReason: blockedReason,
  };

  return {
    slide,
    meta,
    blockedReason,
    protrusionMm,
    constraints: SLIDE_CONSTRAINTS,
    handlers: {
      toggle,
      setMount,
      setTrayWidthUnits,
      setTrayDepthMm,
      setRailDropMm,
      setClearanceMm,
    },
  };
}
