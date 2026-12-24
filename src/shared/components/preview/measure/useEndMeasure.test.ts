import { expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createMeasureStore } from './measureStore';
import { useEndMeasure } from './useEndMeasure';

it('ends a measurement when the model or its arrangement changes', () => {
  const { state, actions } = createMeasureStore();
  const model = { width: 4 };
  const { rerender } = renderHook(
    (shown: { model: object; arrangement: string }) =>
      useEndMeasure(actions, { mesh: null, ...shown }),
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

it('ends a measurement of the old mesh when the new one arrives, and keeps it for a finer one', () => {
  const { state, actions } = createMeasureStore();
  const { rerender } = renderHook(
    (shown: { model: number; mesh: string }) =>
      useEndMeasure(actions, { ...shown, arrangement: '' }),
    { initialProps: { model: 4, mesh: 'draft of 4' } }
  );
  const measure = (): void => actions.setPoints([{ x: 1, y: 2, z: 3, kind: 'surface' }]);

  measure();
  rerender({ model: 4, mesh: 'exact 4' });
  expect(state.getState().points).toHaveLength(1);

  rerender({ model: 6, mesh: 'exact 4' });
  measure();
  rerender({ model: 6, mesh: 'draft of 6' });
  expect(state.getState().points).toHaveLength(0);

  measure();
  rerender({ model: 6, mesh: 'exact 6' });
  expect(state.getState().points).toHaveLength(1);
});
