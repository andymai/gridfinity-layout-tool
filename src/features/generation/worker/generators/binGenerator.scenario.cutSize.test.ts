// @vitest-environment node
/**
 * The designer's Fit section names the size a pocket is cut to. Measures the
 * cut pocket of the exported bin against that size.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { cutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import { cutoutCutSize } from '@/shared/utils/cutoutCutSize';
import type { CutSize } from '@/shared/utils/cutoutCutSize';
import { planNestedOpenings } from '@/shared/utils/nestedCutoutOpenings';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams, makeCutout } from './__kernel-tests__/scenarioTypes';

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

const HOST: BinParams = buildParams({
  width: 3,
  depth: 3,
  height: 6,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
});

/** Nearer the centre than the bin's walls, so only the pocket and its surface. */
const NEAR_MM = 50;

interface Measured {
  readonly floor: { readonly w: number; readonly d: number; readonly r: number };
  readonly rim: { readonly w: number; readonly d: number; readonly r: number };
}

function measure(
  pocket: Partial<Cutout>,
  host: BinParams = HOST
): { measured: Measured; cutout: Cutout; fill: number; size: CutSize | null } {
  const { innerW, innerD } = cutoutInterior(host);
  const fill = cutoutDepthFrame(host).fillDepthMm;
  const width = pocket.width ?? 0;
  const depth = pocket.depth ?? 0;
  const cutout = makeCutout({ x: innerW / 2 - width / 2, y: innerD / 2 - depth / 2, ...pocket });
  const params = { ...host, cutouts: [cutout] };
  const v = getGenerateBin()(params, undefined, true).vertices;

  let top = -Infinity;
  for (let i = 0; i + 2 < v.length; i += 3) {
    if (Math.abs(v[i] ?? 0) < NEAR_MM && Math.abs(v[i + 1] ?? 0) < NEAR_MM) {
      top = Math.max(top, v[i + 2] ?? top);
    }
  }
  const at = (z: number) => {
    let [x0, x1, y0, y1, r] = [Infinity, -Infinity, Infinity, -Infinity, 0];
    for (let i = 0; i + 2 < v.length; i += 3) {
      const [x, y] = [v[i] ?? 0, v[i + 1] ?? 0];
      if (Math.abs(x) >= NEAR_MM || Math.abs(y) >= NEAR_MM) continue;
      if (Math.abs((v[i + 2] ?? 0) - z) > 1e-3) continue;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
      r = Math.max(r, Math.hypot(x, y));
    }
    return { w: x1 - x0, d: y1 - y0, r };
  };
  const floor = at(top - Math.min(cutout.cutDepth, fill));
  const size = cutoutCutSize(cutout, params, planNestedOpenings(params.cutouts, fill));
  return { measured: { floor, rim: at(top) }, cutout, fill, size };
}

describe('the cut size the Fit section names', () => {
  it('is the wall and rim of a circle pocket', () => {
    const { measured, size } = measure({
      shape: 'circle',
      width: 81,
      depth: 81,
      cutDepth: 20,
      clearance: 0.4,
      chamferWidth: 1.2,
    });
    expect(2 * measured.floor.r).toBeCloseTo(size?.wall.w ?? 0, 2);
    expect(2 * measured.rim.r).toBeCloseTo(size?.rim?.w ?? 0, 2);
  }, 120_000);

  it('is the wall and rim of a rectangle pocket', () => {
    const { measured, size } = measure({
      shape: 'rectangle',
      width: 40,
      depth: 20,
      cutDepth: 20,
      chamferWidth: 1,
    });
    expect(measured.floor.w).toBeCloseTo(size?.wall.w ?? 0, 2);
    expect(measured.floor.d).toBeCloseTo(size?.wall.d ?? 0, 2);
    expect(measured.rim.w).toBeCloseTo(size?.rim?.w ?? 0, 2);
    expect(measured.rim.d).toBeCloseTo(size?.rim?.d ?? 0, 2);
  }, 120_000);

  it('is the rim of a pocket deeper than a shallow fill', () => {
    const { measured, cutout, fill, size } = measure(
      { shape: 'rectangle', width: 40, depth: 20, cutDepth: 5, chamferWidth: 3 },
      buildParams({ ...HOST, height: 1 })
    );
    expect(fill).toBeLessThan(cutout.cutDepth);
    expect(size?.rim?.w).toBeLessThan(46);
    expect(measured.rim.w).toBeCloseTo(size?.rim?.w ?? 0, 2);
    expect(measured.rim.d).toBeCloseTo(size?.rim?.d ?? 0, 2);
  }, 120_000);
});
