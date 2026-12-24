import { useEffect, useRef } from 'react';
import type { MeasureActions } from './measureControl';

interface Measured {
  /** Changes with every edit of the model. */
  readonly model: unknown;
  /** What the scene draws. The mesh of before an edit stays until the new one is built. */
  readonly mesh: unknown;
  /** Names where the parts are. */
  readonly arrangement: string;
}

/**
 * Points are places in the scene, so an edit of the model or a move of its parts ends
 * a measurement. So does the first mesh after an edit, because the old one can be
 * measured until then; a finer mesh of the same model does not. Belongs where it stays
 * mounted while the model is away.
 */
export function useEndMeasure(
  actions: MeasureActions,
  { model, mesh, arrangement }: Measured
): void {
  const seenRef = useRef<(Measured & { readonly awaitsMesh: boolean }) | null>(null);
  useEffect(() => {
    const seen = seenRef.current;
    const edited = model !== seen?.model;
    const newMesh = mesh !== seen?.mesh;
    const moved = arrangement !== seen?.arrangement;
    const awaited = edited || seen?.awaitsMesh === true;
    if ((moved || edited || (newMesh && awaited)) && actions.now().points.length > 0) {
      actions.clear();
    }
    seenRef.current = { model, mesh, arrangement, awaitsMesh: awaited && !newMesh };
  }, [actions, model, mesh, arrangement]);
}
