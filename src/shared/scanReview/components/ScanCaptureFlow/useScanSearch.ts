import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { isOk } from '@/core/result';
import type { SceneTrace, SceneTraceOptions } from '@/shared/scanTrace';
import { traceAll } from '../../scanFlow';
import type { SharpenInput } from '../../useServerSharpen';
import { withSearch, type Review, type ReviewSnapshot, type Status } from './scanStatus';

/**
 * A new place to look for the tools in the photo on screen: the device traces
 * it again with `options`, and the server traces it with them. `review` is what
 * shows while the device works, and `fallback` stays when it finds nothing.
 */
export function useScanSearch(
  setStatus: Dispatch<SetStateAction<Status>>,
  startSharpen: (input: SharpenInput) => void
) {
  return useCallback(
    (
      review: Review,
      options: SceneTraceOptions,
      foundByItself: boolean,
      previous: ReviewSnapshot,
      fallback: SceneTrace
    ) => {
      setStatus({ ...review, resegmenting: true });
      const { canvas, image } = review;
      void traceAll(canvas, image, options).then((traced) => {
        const scene = isOk(traced) ? traced.value.scene : fallback;
        setStatus((s) =>
          s.kind !== 'review'
            ? s
            : withSearch(s, scene, isOk(traced) ? traced.value.canRefine : s.canRefine, previous)
        );
        startSharpen({
          canvas,
          image,
          hints: scene.shapes,
          reference: scene.reference,
          foundByItself,
          options,
        });
      });
    },
    [setStatus, startSharpen]
  );
}
