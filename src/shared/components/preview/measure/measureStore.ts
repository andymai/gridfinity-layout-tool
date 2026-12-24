import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { MeasureActions, MeasureControl, MeasureState } from './measureControl';
import { NO_MEASURE, withPoint } from './measureControl';

export interface MeasureStore {
  readonly state: StoreApi<MeasureState>;
  readonly actions: MeasureActions;
}

/**
 * For a page without a place of its own for this. The points go with every change
 * of tool or mode: its panel is the only way to clear them, and a wall's two
 * faces are not two picks.
 */
export function createMeasureStore(): MeasureStore {
  const state = createStore<MeasureState>(() => NO_MEASURE);
  return {
    state,
    actions: {
      now: state.getState,
      setActive: (active) => state.setState({ active, points: [] }),
      setMode: (mode) => state.setState({ mode, points: [] }),
      addPoint: (point) => state.setState((s) => ({ points: withPoint(s.points, point) })),
      setPoints: (points) => state.setState({ points }),
      clear: () => state.setState({ points: [] }),
    },
  };
}

export function useMeasureControl({ state, actions }: MeasureStore): MeasureControl {
  return { ...useStore(state), actions };
}
