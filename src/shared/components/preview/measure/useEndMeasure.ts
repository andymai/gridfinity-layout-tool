import { useEffect, useRef } from 'react';
import type { MeasureActions } from './measureControl';

interface Measured {
  /** Changes with every edit of the model. */
  readonly model: unknown;
  /** What the scene draws, each part at its own place in the list, or null without it. */
  readonly drawn: readonly unknown[];
  /** Every mesh there is, drawn or not. One from before an edit stays until its new one is built. */
  readonly built: readonly unknown[];
  /** Names where the parts are. */
  readonly arrangement: string;
}

/**
 * Points are places in the scene, so an edit of the model or a move of its parts ends
 * a measurement. So does the first new mesh of a part after an edit, because the old
 * one can be measured until then; a finer mesh of the same model does not. Belongs
 * where it stays mounted while the model is away. Points can outlive that place, so
 * those that are there at its start belong to an earlier design.
 */
export function useEndMeasure(
  actions: MeasureActions,
  { model, drawn, built, arrangement }: Measured
): void {
  const seenRef = useRef<(Measured & { readonly outdated: readonly unknown[] }) | null>(null);
  useEffect(() => {
    const seen = seenRef.current;
    const edited = seen !== null && model !== seen.model;
    const moved = arrangement !== seen?.arrangement;
    const outdated = edited ? seen.built : (seen?.outdated ?? []);
    const renewed = seen?.drawn.some(
      (part, i) => part !== null && outdated.includes(part) && !outdated.includes(drawn[i])
    );
    if ((edited || moved || renewed) && actions.now().points.length > 0) actions.clear();
    seenRef.current = { model, drawn, built, arrangement, outdated };
  }, [actions, model, drawn, built, arrangement]);
}
