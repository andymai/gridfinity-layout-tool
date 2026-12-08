/**
 * Scenario test: a finger scoop stands on the floor and lands on it tangentially.
 *
 * A watertight, manifold export can still be the wrong solid: a ramp authored
 * from the box bottom buries its lower floor-thickness and meets the floor at
 * an angle short of its run, and a body whose fuse glued instead of unioned
 * collapses to an outer shell with the ramp subtracted and no floor under it.
 * This probes the real export body: floor solid under the ramp, ramp solid
 * above the floor at mid-run, and only a hair of ramp just before the run ends.
 *
 * Cross-kernel:
 *   BREPJS_KERNEL=brepkit pnpm exec vitest run --project=generators scoopFloor
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import type * as BrepJs from 'brepjs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import {
  computeInteriorHeight,
  resolveScoopLipOffset,
  resolveScoopProfile,
  scoopFrameHeights,
} from '@/shared/utils/scoopCalculations';
import { LIP_SMALL_TAPER, LIP_TAPER_WIDTH } from './generatorConstants';
import { getLastSolid, setLastSolid } from './shapeCache';

beforeAll(async () => {
  await initBrepjs();
}, 120_000);

type Brep = typeof BrepJs;
type BinSolid = NonNullable<ReturnType<typeof getLastSolid>>;

/** The share of a `w`×`d`×`h` box centred at `at` that the bin fills, 0 to 1. */
function solidProbe(brep: Brep, bin: BinSolid) {
  const { box, intersect, isErr, measureVolume, unwrap } = brep;
  return (w: number, d: number, h: number, at: [number, number, number]): number => {
    const probe = box(w, d, h, { at });
    try {
      const hit = intersect(bin, probe, { optimisation: 'none' });
      if (isErr(hit)) {
        // A probe clear of the body intersects to nothing, which the kernel
        // reports as "not a 3D shape". Anything else is a boolean failure
        // and must fail the probe, not read as open space.
        if (hit.error.code === 'INTERSECT_NOT_3D') return 0;
        throw new Error(`${hit.error.code}: ${hit.error.message}`);
      }
      try {
        return unwrap(measureVolume(hit.value)) / (w * d * h);
      } finally {
        hit.value.delete();
      }
    } finally {
      probe.delete();
    }
  };
}

describe('finger scoop on the floor through the real kernel', () => {
  const cases: [string, Partial<BinParams>][] = [
    ['standard base', { height: 6, scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } }],
    [
      'flat base',
      {
        height: 6,
        scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
        base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      },
    ],
  ];

  for (const [name, overrides] of cases) {
    it(`${name}: floor under the ramp, ramp on the floor, tangent landing`, async () => {
      const { exportBin } = await import('./binExporter');
      const { deriveDimensions } = await import('./pipeline/context');

      const params = buildParams(overrides);
      setLastSolid(null);
      await exportBin(params, 'stl');
      const bin = getLastSolid();
      expect(bin).not.toBeNull();
      if (!bin) return;

      const dim = deriveDimensions(params, true);
      const floorTop = dim.baseOffsetZ + dim.floorThickness;
      const frame = scoopFrameHeights(
        dim.wallHeight,
        computeInteriorHeight(dim.wallHeight, dim.hasLip, LIP_SMALL_TAPER),
        dim.floorThickness
      );
      const lipOffset = resolveScoopLipOffset(
        params.scoop,
        dim.innerD,
        true,
        dim.hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        params.wallThickness,
        LIP_TAPER_WIDTH
      );
      const profile = resolveScoopProfile(
        params.scoop,
        dim.innerD,
        true,
        dim.hasLip,
        frame.wallHeight,
        frame.interiorHeight,
        lipOffset
      );
      expect(profile).not.toBeNull();
      if (!profile) return;
      const { run, height } = profile;
      const wallY = -dim.innerD / 2;
      const rampStartY = wallY + lipOffset;

      const solidFraction = solidProbe(await import('brepjs'), bin);

      // Floor under the ramp: the slab between the bin bottom and the floor top
      // is solid where the ramp sits.
      expect(
        solidFraction(10, run * 0.4, dim.floorThickness * 0.8, [
          0,
          rampStartY + run * 0.3,
          floorTop - dim.floorThickness / 2,
        ])
      ).toBeGreaterThan(0.95);

      // Ramp on the floor: at mid-run a quarter arc of rise `height` stands
      // height·(1−sin 60°) ≈ 0.134·height above the floor.
      const midRise = height * (1 - Math.sin(Math.PI / 3));
      expect(
        solidFraction(10, 1, midRise * 0.8, [0, rampStartY + run / 2, floorTop + midRise * 0.4])
      ).toBeGreaterThan(0.95);

      // Tangent landing: one millimetre before the run ends the arc is only
      // ~1/(2·run) mm tall, so a probe a full millimetre above the floor there
      // must be empty.
      expect(solidFraction(10, 0.6, 0.6, [0, rampStartY + run - 1, floorTop + 1.3])).toBeLessThan(
        0.02
      );
      expect(
        solidFraction(10, 0.6, 0.6, [0, rampStartY + run - 4, floorTop + 0.35])
      ).toBeGreaterThan(0.2);
    }, 300_000);
  }

  // #5614: a short ramp on a lipped bin used to fill its wall out to the lip's
  // inner face all the way up to the lip, so a 0.8mm wall printed 2.6mm thick.
  it('a short scoop on a thin lipped wall leaves the wall at its own thickness', async () => {
    const { exportBin } = await import('./binExporter');
    const { deriveDimensions } = await import('./pipeline/context');
    const { lipSupportDepthMm } = await import('./generatorConstants');

    const params = buildParams({
      width: 1,
      depth: 1,
      height: 6,
      wallThickness: 0.8,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true, radius: 'auto', autoMaxHeight: 13 },
    });
    setLastSolid(null);
    await exportBin(params, 'stl');
    const bin = getLastSolid();
    expect(bin).not.toBeNull();
    if (!bin) return;

    const dim = deriveDimensions(params, true);
    expect(dim.hasLip).toBe(true);
    const floorTop = dim.baseOffsetZ + dim.floorThickness;
    const wallY = -dim.innerD / 2;
    // The band between the ramp's 13mm top and the foot of the lip's support.
    const bandLo = floorTop + 13 + 1;
    const bandHi = dim.wallTopZ - lipSupportDepthMm(params.wallThickness) - 1;
    expect(bandHi - bandLo).toBeGreaterThan(5);
    const at = (y: number): [number, number, number] => [0, y, (bandLo + bandHi) / 2];
    const solidFraction = solidProbe(await import('brepjs'), bin);

    expect(solidFraction(10, 0.5, bandHi - bandLo, at(wallY - 0.4))).toBeGreaterThan(0.95);
    expect(solidFraction(10, 1.4, bandHi - bandLo, at(wallY + 0.9))).toBeLessThan(0.02);
  }, 300_000);
});
