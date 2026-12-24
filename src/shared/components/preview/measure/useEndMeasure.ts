import { useEffect, useRef } from 'react';
import type { MeasureActions } from './measureControl';

interface Measured {
  /** Changes with every edit of the model. */
  readonly model: unknown;
  /** What the scene draws. */
  readonly mesh: unknown;
  /** Every mesh there is, drawn or not. One from before an edit stays until its new one is built. */
  readonly built: readonly unknown[];
  /** Names where the parts are. */
  readonly arrangement: string;
}

/**
 * Points are places in the scene, so an edit of the model or a move of its parts ends
 * a measurement. So does the first new mesh that shows after an edit, because the old
 * one can be measured until then; a finer mesh of the same model does not. Belongs
 * where it stays mounted while the model is away. Points can outlive that place, so
 * those that are there at its start belong to an earlier design.
 */
export function useEndMeasure(
  actions: MeasureActions,
  { model, mesh, built, arrangement }: Measured
): void {
  const seenRef = useRef<(Measured & { readonly outdated: readonly unknown[] }) | null>(null);
  useEffect(() => {
    const seen = seenRef.current;
    const edited = seen !== null && model !== seen.model;
    const moved = arrangement !== seen?.arrangement;
    const outdated = edited ? seen.built : (seen?.outdated ?? []);
    const renewed = outdated.includes(seen?.mesh) && !outdated.includes(mesh);
    if ((edited || moved || renewed) && actions.now().points.length > 0) actions.clear();
    seenRef.current = { model, mesh, built, arrangement, outdated };
  }, [actions, model, mesh, built, arrangement]);
}
