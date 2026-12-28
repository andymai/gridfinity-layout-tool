// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { findMeshFault } from '@/features/generation/export/meshFault';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { exportBin } from '@/features/generation/worker/generators/binExporter';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

beforeEach(() => clearAllCaches());

describe('mesh fault check on a real export', () => {
  it('passes a 4 x 4 x 6 bin with a honeycomb wall pattern', async () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 4,
      depth: 4,
      height: 6,
      wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'honeycomb' },
    };
    const result = await exportBin(params, 'stl');
    expect(findMeshFault(result.data)).toBeNull();
  }, 120000);
});
