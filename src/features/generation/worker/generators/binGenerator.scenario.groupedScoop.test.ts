// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { meshVolume } from './__kernel-tests__/meshAssertions';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { groupedScoop } from './scenarios/groupedScoop';

runScenarios(groupedScoop);

// The kernel refuses these at every radius, so their bottom edges stay square.
const NO_SCOOP = [
  'group with different cut depths and scoop',
  'aggressive scoop radius near maximum tests progressive fallback',
];
const scooped = groupedScoop.filter(({ name }) => !NO_SCOOP.includes(name));

// A refused fillet leaves the bottom edges square, and that bin is valid too.
describe('a scoop leaves material at the bottom edges of a group', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 30_000);

  it.each(scooped.map(({ name, params }) => ({ name, params: buildParams(params) })))(
    '$name',
    ({ params }) => {
      const square = params.cutouts.map((cutout) => ({
        ...cutout,
        scoopRadius: 0,
        scoopRadiusW: 0,
        scoopRadiusD: 0,
      }));
      const volume = (cutouts: typeof params.cutouts): number =>
        meshVolume(getGenerateBin()({ ...params, cutouts }, undefined, true));
      expect(volume(params.cutouts) - volume(square)).toBeGreaterThan(10);
    }
  );
});
