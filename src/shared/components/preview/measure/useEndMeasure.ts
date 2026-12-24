import { useEffect } from 'react';
import type { MeasureActions } from './measureControl';

/**
 * Points are places in the scene, so an edit of the model or a move of its parts ends
 * a measurement. Belongs where it stays mounted while the model is away.
 */
export function useEndMeasure(actions: MeasureActions, model: unknown, arrangement: string): void {
  useEffect(() => {
    if (actions.now().points.length > 0) actions.clear();
  }, [actions, model, arrangement]);
}
