import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createMeasureStore } from './measureStore';
import { useEndMeasure } from './useEndMeasure';

it('ends a measurement when the model or its arrangement changes', () => {
  const { state, actions } = createMeasureStore();
  const model = { width: 4 };
  const { rerender } = renderHook(
    (shown: { model: object; arrangement: string }) =>
      useEndMeasure(actions, { drawn: [], built: [], ...shown }),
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
      useEndMeasure(actions, {
        model: shown.model,
        drawn: [shown.mesh],
        built: [shown.mesh],
        arrangement: '',
      }),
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

it('starts without the points of a design that was open before', () => {
  const { state, actions } = createMeasureStore();
  actions.setActive(true);
  actions.setPoints([{ x: 1, y: 2, z: 3, kind: 'surface' }]);
  renderHook(() => useEndMeasure(actions, { model: 1, drawn: [1], built: [1], arrangement: '' }));
  expect(state.getState()).toMatchObject({ active: true, points: [] });
});

describe('a bin in pieces', () => {
  interface Shown {
    readonly model: number;
    readonly whole: string;
    readonly pieces: string | null;
  }

  function renderSplit(initialProps: Shown) {
    const { state, actions } = createMeasureStore();
    const { rerender } = renderHook(
      ({ model, whole, pieces }: Shown) =>
        useEndMeasure(actions, {
          model,
          drawn: [pieces ?? whole],
          built: [whole, pieces],
          arrangement: '',
        }),
      { initialProps }
    );
    const measure = (): void => actions.setPoints([{ x: 1, y: 2, z: 3, kind: 'surface' }]);
    return { rerender, measure, points: () => state.getState().points.length };
  }

  it('ends a measurement when its new pieces come after the new whole bin', () => {
    const { rerender, measure, points } = renderSplit({ model: 8, whole: '8', pieces: '8 cut' });
    rerender({ model: 9, whole: '8', pieces: '8 cut' });
    rerender({ model: 9, whole: '9', pieces: '8 cut' });
    measure();
    rerender({ model: 9, whole: '9', pieces: '9 cut' });
    expect(points()).toBe(0);
    measure();
    rerender({ model: 9, whole: '9', pieces: '9 cut exactly' });
    expect(points()).toBe(1);
  });

  it('ends one on the old whole bin that shows until a smaller one is built', () => {
    const { rerender, measure, points } = renderSplit({ model: 8, whole: '8', pieces: '8 cut' });
    rerender({ model: 4, whole: '8', pieces: null });
    measure();
    rerender({ model: 4, whole: '4', pieces: null });
    expect(points()).toBe(0);
  });
});

it('ends one on an old loose part when the new part comes after the new body', () => {
  const { state, actions } = createMeasureStore();
  const { rerender } = renderHook(
    ({ model, meshes }: { model: number; meshes: readonly (string | null)[] }) =>
      useEndMeasure(actions, { model, drawn: meshes, built: meshes, arrangement: '' }),
    { initialProps: { model: 4, meshes: ['body 4', 'rails 4'] } }
  );
  const measure = (): void => actions.setPoints([{ x: 1, y: 2, z: 3, kind: 'surface' }]);
  rerender({ model: 6, meshes: ['body 4', 'rails 4'] });
  rerender({ model: 6, meshes: ['body 6', 'rails 4'] });
  measure();
  rerender({ model: 6, meshes: ['body 6', 'rails 6'] });
  expect(state.getState().points).toHaveLength(0);
  measure();
  rerender({ model: 6, meshes: ['body 6 exactly', 'rails 6'] });
  expect(state.getState().points).toHaveLength(1);
});
