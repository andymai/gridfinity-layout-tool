// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { initTestKernel } from '@/test/initTestKernel';
import {
  assertWatertight,
  meshVolume,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import {
  buildParams,
  makeCutout,
} from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { generateBin } from '@/features/generation/worker/generators/binGenerator';

beforeAll(async () => {
  await initTestKernel();
}, 60_000);

const exportBin = (height: number, cutouts: Cutout[]) =>
  generateBin(
    buildParams({
      width: 2,
      depth: 2,
      height,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts,
    }),
    undefined,
    true
  );

describe('repeated pockets with a gap as wide as their round entry edge', () => {
  it.each([
    { x: 4, y: 6, width: 12, depth: 50, cutDepth: 5, edge: 1, cols: 2, height: 5 },
    { x: 5, y: 10, width: 16, depth: 50, cutDepth: 10, edge: 1, cols: 2, height: 5 },
    { x: 3, y: 6, width: 16, depth: 20, cutDepth: 8, edge: 2, cols: 3, height: 6 },
  ])(
    'keeps each of $cols pockets of $width x $depth x $cutDepth mm',
    ({ x, y, width, depth, cutDepth, edge, cols, height }) => {
      const pocket = { x, y, width, depth, cutDepth, chamferWidth: edge };
      const one = makeCutout({ ...pocket, entryProfile: 'round' });
      const row = makeCutout({
        ...pocket,
        entryProfile: 'round',
        array: {
          mode: 'grid',
          cols,
          rows: 1,
          pitchX: width + edge,
          pitchY: depth + edge,
          count: 1,
          radius: 0,
          startAngle: 0,
          rotateToCenter: false,
        },
      });
      const whole = meshVolume(exportBin(height, []));
      const removedByOne = whole - meshVolume(exportBin(height, [one]));
      const bin = exportBin(height, [row]);
      const removed = whole - meshVolume(bin);

      assertWatertight(bin);
      // Only the entry edges overlap, so each copy keeps its full volume below them.
      expect(removed).toBeGreaterThan(cols * width * depth * (cutDepth - edge));
      expect(removed).toBeLessThan(cols * removedByOne);
    }
  );
});
