import { expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createMeasureStore } from './measureStore';
import { useEndMeasure } from './useEndMeasure';

it('ends a measurement when the model or its arrangement changes', () => {
  const { state, actions } = createMeasureStore();
  const model = { width: 4 };
  const { rerender } = renderHook(
    (shown: { model: object; arrangement: string }) =>
      useEndMeasure(actions, shown.model, shown.arrangement),
    { initialProps: { model, arrangement: 'apart' } }
  );
  const measure = (): void => {
    actions.setActive(true);
    actions.addPoint({ x: 1, y: 2, z: 3, kind: 'surface' });
  };

  measure();
  rerender({ model, arrangement: 'apart' });
  expect(state.getState().points).toHaveLength(1);
  rerender({ model, arrangement: 'closed' });
  expect(state.getState()).toMatchObject({ active: true, points: [] });

  measure();
  rerender({ model: { width: 6 }, arrangement: 'closed' });
  expect(state.getState()).toMatchObject({ active: true, points: [] });
});
