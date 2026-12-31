import { useMemo, useState } from 'react';
import { rulerReference, type Point, type SceneReference } from '@/shared/scanTrace';
import { modelScaleFor } from './scanFlow';
import type { SharpenState } from './useServerSharpen';

export interface AiScale {
  readonly a: Point;
  readonly b: Point;
  readonly lengthMm: number;
  /** The scale as a ruler between the two marks. */
  readonly reference: SceneReference;
}

/**
 * The tape or ruler that an AI trace read in the photo, while it is on offer:
 * the trace is done, the photo has no scale, and the reader has not said no
 * to this reading. The reader decides, since a misread number would size every
 * cutout wrong.
 */
export function useAiScale(
  canvas: HTMLCanvasElement | null,
  state: SharpenState,
  units: 'mm' | 'px' | null
): { readonly offer: AiScale | null; readonly refuse: () => void } {
  const [refused, setRefused] = useState<object | null>(null);
  const scale =
    canvas && state.model && state.stage === 'done' && units === 'px'
      ? modelScaleFor(canvas)
      : null;
  return useMemo(() => {
    const ruler = scale && rulerReference(scale.a, scale.b, scale.lengthMm);
    const offer: AiScale | null =
      scale && ruler?.kind === 'ruler' && refused !== scale
        ? { ...scale, reference: { kind: 'ruler', ruler: { ...ruler.ruler, fromPhoto: true } } }
        : null;
    return { offer, refuse: () => setRefused(scale) };
  }, [scale, refused]);
}
