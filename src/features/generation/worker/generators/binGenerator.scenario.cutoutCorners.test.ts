// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { meshVolume } from './__kernel-tests__/meshAssertions';
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { buildParams, makeCutout } from './__kernel-tests__/scenarioTypes';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { cutoutCorners } from './scenarios/cutoutCorners';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

runScenarios(cutoutCorners);

describe('the scoop of a pocket in a corner', () => {
  it.each([0.8, 1.2])('is the same with and without a chamfer, wall %s mm', (wallThickness) => {
    const volume = (chamferWidth: number, scoopRadius: number): number =>
      meshVolume(
        getGenerateBin()(
          buildParams({
            style: 'solid',
            base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
            wallThickness,
            cutouts: [makeCutout({ width: 22, depth: 16, chamferWidth, scoopRadius })],
          }),
          undefined,
          true
        )
      );
    const leftByScoop = (chamferWidth: number): number =>
      volume(chamferWidth, 2) - volume(chamferWidth, 0);

    const plain = leftByScoop(0);
    expect(plain).toBeGreaterThan(60);
    expect(leftByScoop(1.5)).toBeCloseTo(plain, 1);
  });
});
