// @vitest-environment node
/**
 * The export socket, copied one holed foot per kind, against the fused socket
 * it replaces. Each is cut by the other: a foot of the wrong size or a hole
 * moved by 0.01 mm leaves a sliver far above the tolerance.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { cut, getSolids, measureVolume, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { SOCKET_SCENARIO_BINS } from './__kernel-tests__/socketScenarioBins';
import { createInitialContext } from './pipeline/context';
import { clearAllCaches } from './shapeCache';
import {
  baseSocketSpecFor,
  buildBaseSocketFromSpec,
  buildSocketExportSolid,
} from './socketPreviewMesh';

const MAX_DIFFERENCE_MM3 = 1e-3;

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

beforeEach(() => {
  clearAllCaches();
});

function differenceVolume(a: Shape3D, b: Shape3D): number {
  const rest = unwrap(cut(a as ValidSolid, b as ValidSolid));
  try {
    return getSolids(rest).length === 0 ? 0 : unwrap(measureVolume(rest));
  } finally {
    if (rest !== a) rest.delete();
  }
}

describe('export socket built from one holed foot per kind', () => {
  for (const { name, params } of SOCKET_SCENARIO_BINS) {
    it(`${name}: same solid as the fused socket`, () => {
      const ctx = createInitialContext(params);
      const spec = baseSocketSpecFor(ctx.params, ctx.dimensions);
      const fused = buildBaseSocketFromSpec(spec);
      const copied = buildSocketExportSolid(spec);
      try {
        expect(unwrap(measureVolume(copied))).toBeGreaterThan(0);
        expect(differenceVolume(copied, fused)).toBeLessThanOrEqual(MAX_DIFFERENCE_MM3);
        expect(differenceVolume(fused, copied)).toBeLessThanOrEqual(MAX_DIFFERENCE_MM3);
      } finally {
        copied.delete();
        // `fused` is owned by the socket cache.
      }
    });
  }
});
