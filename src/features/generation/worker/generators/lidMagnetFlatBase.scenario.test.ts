/**
 * Magnetic lids on low bins without a socket. The whole wall is free for the
 * magnet there, so the pads of these bins reach the floor, and a pocket that is
 * cut too deep would open it.
 */
// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  assertWatertight,
  boundingBox,
  verticalSolidSpans,
} from './__kernel-tests__/meshAssertions';
import { magnetSeatGap, worstSeatInterference } from './__kernel-tests__/lidSeating';
import { retentionMagnetInset } from './retentionMagnetGeometry';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { checkLidCompatibility } from '@/shared/utils/lidCompatibility';
import { resolveBinFloorMm } from '@/shared/utils/slotMath';
import {
  DEFAULT_TRAY_BOTTOM,
  LID_FIT_CLEARANCE,
  LID_MAGNET_POST_FLOOR,
  LID_MAGNET_SEAT_GAP,
  lidAnchorZ,
  resolveLidCavityExtraMm,
  resolveLidMateRelief,
} from '@/shared/types/bin';
import type { BinParams, LidAttachment } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

beforeAll(async () => {
  await initBrepjs();
}, 180_000);

const DIAMETER = 6;

function lowBin(
  base: Partial<BinParams['base']>,
  depth: number,
  over: Partial<BinParams> = {},
  attachment: LidAttachment = 'magnetic'
): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 1,
    ...over,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, ...base },
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      enabled: true,
      attachment,
      retentionMagnet: { diameter: DIAMETER, depth, edgeMagnets: 0 },
    },
  };
}

/** The four magnet axes, nudged off the seams of the meshed holes. */
function magnetAxes(): ReadonlyArray<readonly [number, number]> {
  const at = 42 - retentionMagnetInset(DIAMETER, undefined);
  return [-1, 1].flatMap((sx) => [-1, 1].map((sy) => [sx * at + 0.13, sy * at + 0.07] as const));
}

/** Top face of the pad around the magnet at `(x, y)`, probed beside its hole. */
function padTop(bin: MeshData, x: number, y: number): number {
  const r = DIAMETER / 2 + 0.5;
  const ring = [30, 120, 210, 300].map((deg) => {
    const t = (deg * Math.PI) / 180;
    const top = verticalSolidSpans(bin, x + r * Math.cos(t), y + r * Math.sin(t)).at(-1);
    return top?.[1] ?? -Infinity;
  });
  return Math.min(...ring);
}

const FLAT = { style: 'flat' } as const;
const RAISED = {
  style: 'lid',
  trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment: 'friction' },
} as const;
const NESTING = {
  style: 'lid',
  trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment: 'friction', floorAtBed: true },
} as const;

describe('a magnetic lid on a low bin without a socket', () => {
  it.each([
    ['flat base, 1u, 3 mm magnet', FLAT, 3, {}],
    ['flat base, 1u, 5.5 mm magnet', FLAT, 5.5, {}],
    // Near the deepest that fits, so the check and the generator must agree on the room.
    ['flat base, 2u of 3.5 mm, 3.84 mm magnet', FLAT, 3.84, { height: 2, heightUnitMm: 3.5 }],
    ['raised lid base, 1u, 3 mm magnet', RAISED, 3, {}],
    ['nesting base, 1u, 3 mm magnet', NESTING, 3, {}],
  ] as const)(
    '%s',
    async (label, base, depth, over) => {
      const { generateLid } = await import('./lidOrchestrator');
      const params = lowBin(base, depth, over);
      expect(checkLidCompatibility(params)).toEqual([]);

      const bin = getGenerateBin()(params, undefined, true);
      const lid = generateLid(params, undefined, true);
      if (!lid) throw new Error('expected the lid to build');
      for (const [mesh, part] of [
        [bin, 'bin'],
        [lid, 'lid'],
      ] as const) {
        assertStructurallyValid(mesh, `${label}, ${part}`);
        assertWatertight(mesh, `${label}, ${part}`);
      }

      for (const [x, y] of magnetAxes()) {
        const [padBottom, pocketFloor] = verticalSolidSpans(bin, x, y).at(-1) ?? [0, 0];
        expect(padTop(bin, x, y) - pocketFloor).toBeCloseTo(depth, 3);
        expect(pocketFloor - padBottom).toBeGreaterThan(LID_MAGNET_POST_FLOOR);
      }

      // The same bin without magnets says where its floor is. No column of it
      // may lose material, under the pads or anywhere else.
      const plain = getGenerateBin()(lowBin(base, depth, over, 'friction'), undefined, true);
      const box = boundingBox(plain.vertices);
      const opened: Array<readonly [number, number]> = [];
      let floors = 0;
      for (let x = box.minX + 0.37; x < box.maxX; x += 1) {
        for (let y = box.minY + 0.41; y < box.maxY; y += 1) {
          const floor = verticalSolidSpans(plain, x, y).at(0);
          if (!floor) continue;
          floors++;
          const kept = verticalSolidSpans(bin, x, y).some(
            ([lo, hi]) => lo <= floor[0] + 1e-3 && hi >= floor[1] - 1e-3
          );
          if (!kept) opened.push([x, y]);
        }
      }
      expect(floors).toBeGreaterThan(6000);
      expect(opened).toEqual([]);

      const anchor = lidAnchorZ(
        params.heightUnitMm,
        LID_FIT_CLEARANCE,
        resolveLidCavityExtraMm(params)
      );
      const atAnchor = boundingBox(bin.vertices).maxZ - anchor;
      const seated = atAnchor - resolveLidMateRelief(params) * Math.SQRT2;
      expect(magnetSeatGap(bin, lid, params, seated)).toBeCloseTo(LID_MAGNET_SEAT_GAP, 1);
      expect(worstSeatInterference(bin, lid, atAnchor).mm).toBeLessThan(0.01);
    },
    300_000
  );

  // A thick wall brings a thick floor, and a deep pocket may sink into it.
  it('leaves at least a stock floor under a pocket that sinks into a thick floor', () => {
    const params = lowBin(FLAT, 5.5, { wallThickness: 2.4 });
    expect(checkLidCompatibility(params)).toEqual([]);
    const bin = getGenerateBin()(params, undefined, true);
    assertWatertight(bin, 'flat base, 1u, 2.4 mm walls, 5.5 mm magnet');
    for (const [x, y] of magnetAxes()) {
      const under = verticalSolidSpans(bin, x, y);
      expect(under).toHaveLength(1);
      const [bottom, pocketFloor] = under[0];
      expect(pocketFloor).toBeLessThan(resolveBinFloorMm(params));
      expect(pocketFloor - bottom).toBeGreaterThan(resolveBinFloorMm(lowBin(FLAT, 5.5)));
    }
  }, 120_000);

  it('builds no lid and no pads for a magnet that is deeper than the pocket', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const params = lowBin(FLAT, 6);
    expect(generateLid(params)).toBeNull();
    const bin = getGenerateBin()(params, undefined, true);
    const plain = getGenerateBin()(lowBin(FLAT, 6, {}, 'friction'), undefined, true);
    expect(bin.triangleCount).toBe(plain.triangleCount);
  }, 120_000);
});
