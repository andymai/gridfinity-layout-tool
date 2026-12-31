// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import {
  columnCrossings,
  meshVolume,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { groupedScoop } from './scenarios/groupedScoop';

runScenarios(groupedScoop);

const ADAPTIVE_SCOOP_MM3: Readonly<Record<string, number>> = {
  'circle + rectangle group with scoop generates valid mesh': 18.33,
  'two overlapping rectangles with scoop generates valid mesh': 26.32,
  'rotated shapes in group with scoop': 21.4,
  'group with asymmetric W/D scoop on each member generates valid mesh': 60.15,
  'group with rotated member + asymmetric W/D exercises rotation-aware classifier': 57.8,
};

// A refused fillet leaves the bottom edges square, and that bin is valid too.
describe('a scoop leaves material at the bottom edges of a group', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 30_000);

  it.each(groupedScoop.map(({ name, params }) => ({ name, params: buildParams(params) })))(
    '$name',
    ({ name, params }) => {
      const square = params.cutouts.map((cutout) => ({
        ...cutout,
        scoopRadius: 0,
        scoopRadiusW: 0,
        scoopRadiusD: 0,
      }));
      const volume = (cutouts: typeof params.cutouts): number =>
        meshVolume(getGenerateBin()({ ...params, cutouts }, undefined, true));
      const left = volume(params.cutouts) - volume(square);
      expect(left).toBeGreaterThan(10);
      if (name in ADAPTIVE_SCOOP_MM3) expect(left).toBeCloseTo(ADAPTIVE_SCOOP_MM3[name], 1);
    }
  );
});

describe('the floor of rectangles in line', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 30_000);

  const inLine = groupedScoop.filter(({ name }) => name.includes('in line'));

  it.each(inLine.map(({ name, params }) => ({ name, params: buildParams(params) })))(
    'is flat from end to end: $name',
    ({ params }) => {
      const mesh = getGenerateBin()(params, undefined, true);
      const [first, second] = params.cutouts;
      const overlapX = (second.x + first.x + first.width) / 2;
      const innerW = params.width * 42 - 0.5 - 2 * params.wallThickness;
      const innerD = params.depth * 42 - 0.5 - 2 * params.wallThickness;
      const floorAt = (x: number): number => {
        const top = columnCrossings(mesh, x - innerW / 2, first.y + 6.1 - innerD / 2).at(-1);
        if (top === undefined) throw new Error('no floor');
        return top;
      };
      const beside = floorAt(first.x + 5.1);
      for (let x = overlapX - 4; x <= overlapX + 4; x += 0.25) {
        expect(floorAt(x) - beside).toBeLessThan(0.05);
      }
    }
  );
});
