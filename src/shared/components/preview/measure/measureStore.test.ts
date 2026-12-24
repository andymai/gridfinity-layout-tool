import { expect, it } from 'vitest';
import type { MeasurePoint } from './measure3d';
import { NO_MEASURE } from './measureControl';
import { createMeasureStore } from './measureStore';

const at = (x: number): MeasurePoint => ({ x, y: 0, z: 0, kind: 'surface' });

it('starts a new measurement with the third pick', () => {
  const { actions } = createMeasureStore();
  actions.addPoint(at(1));
  actions.addPoint(at(2));
  expect(actions.now().points).toEqual([at(1), at(2)]);
  actions.addPoint(at(3));
  expect(actions.now().points).toEqual([at(3)]);
});

it('drops the points with every change of tool or mode', () => {
  const { actions } = createMeasureStore();
  const measured = (): number => {
    const { length } = actions.now().points;
    actions.setPoints([at(1), at(2)]);
    return length;
  };
  measured();
  actions.setMode('thickness');
  expect(measured()).toBe(0);
  actions.setActive(true);
  expect(measured()).toBe(0);
  actions.clear();
  expect(actions.now()).toEqual({ active: true, mode: 'thickness', points: [] });
});

it('keeps pages apart', () => {
  createMeasureStore().actions.setActive(true);
  expect(createMeasureStore().actions.now()).toEqual(NO_MEASURE);
});
