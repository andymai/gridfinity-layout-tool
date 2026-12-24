import { beforeEach, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '../store';
import { useDesignerMeasure } from './useDesignerMeasure';

const POINT = { x: 1, y: 2, z: 3, kind: 'surface' } as const;

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

it('measures in the designer store, with actions that stay the same', () => {
  const { result } = renderHook(() => useDesignerMeasure());
  const { actions } = result.current;
  act(() => {
    actions.setActive(true);
    actions.setMode('thickness');
    actions.addPoint(POINT);
  });
  expect(result.current).toMatchObject({ active: true, mode: 'thickness', points: [POINT] });
  expect(result.current.actions).toBe(actions);
  expect(actions.now()).toBe(useDesignerStore.getState().ui.measure);
  act(() => actions.clear());
  expect(result.current.points).toEqual([]);
});

it('stands down when a color tool takes over', () => {
  const { result } = renderHook(() => useDesignerMeasure());
  act(() => result.current.actions.setActive(true));
  act(() => useDesignerStore.getState().setColorTool('eyedropper'));
  expect(result.current.active).toBe(false);
});
