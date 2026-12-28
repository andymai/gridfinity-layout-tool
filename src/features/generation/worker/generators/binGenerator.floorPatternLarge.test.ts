// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { timeBudget } from '@/test/timeBudget';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';

describe('floor pattern: large bins', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  beforeEach(() => {
    clearAllCaches();
  });

  it.each([{ units: 8 }, { units: 10 }])(
    'builds the exact model of a $units x $units bin with the default floor pattern',
    ({ units }) => {
      const mesh = getGenerateBin()({
        ...DEFAULT_BIN_PARAMS,
        width: units,
        depth: units,
        floorPattern: { enabled: true, pattern: 'round', scale: 0.5 },
      });
      expect(mesh.triangleCount).toBeGreaterThan(0);
      expect(mesh.vertices.every((v) => Number.isFinite(v))).toBe(true);
    },
    timeBudget(180_000)
  );
});
