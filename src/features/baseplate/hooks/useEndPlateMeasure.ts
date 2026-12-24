import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { MeasureActions } from '@/shared/components/preview/measure/measureControl';
import { useEndMeasure } from '@/shared/components/preview/measure/useEndMeasure';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

/** Ends a measurement of `plate` when what it measures changes or moves. */
export function useEndPlateMeasure(
  actions: MeasureActions,
  plate: unknown,
  arrangement: string
): void {
  // Every build starts with a tiling of its own, also one for another print bed or nozzle.
  const { tiling, body, pieces, rails } = useBaseplatePageStore(
    useShallow((s) => ({
      tiling: s.tiling,
      body: s.generation.mesh,
      pieces: s.pieceMeshes,
      rails: s.marginMeshes.length > 0 ? s.marginMeshes : null,
    }))
  );
  const main = tiling?.isSplit ? pieces : body;
  // A draft has the padding on its body, and the exact one as rails of their own, so
  // the second is no finer mesh of the first.
  const paddedMain = tiling && tiling.margins.length > 0 ? main : null;
  useEndMeasure(actions, {
    model: useMemo(() => [plate, tiling, paddedMain], [plate, tiling, paddedMain]),
    drawn: useMemo(() => [main, rails], [main, rails]),
    built: useMemo(() => [body, pieces, rails], [body, pieces, rails]),
    arrangement,
  });
}
