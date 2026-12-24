import { useMemo } from 'react';
import type {
  MeasureActions,
  MeasureControl,
} from '@/shared/components/preview/measure/measureControl';
import { useDisplayedDesigner, useGetDisplayed } from '../store/displayedDesign';

/** The designer keeps its measurement in its store, where the color tools can end it. */
export function useDesignerMeasure(): MeasureControl {
  const state = useDisplayedDesigner((s) => s.ui.measure);
  const get = useGetDisplayed();
  const actions = useMemo<MeasureActions>(
    () => ({
      now: () => get().ui.measure,
      setActive: (active) => get().setMeasureActive(active),
      setMode: (mode) => get().setMeasureMode(mode),
      addPoint: (point) => get().addMeasurePoint(point),
      setPoints: (points) => get().setMeasurePoints(points),
      clear: () => get().clearMeasure(),
    }),
    [get]
  );
  return { ...state, actions };
}
