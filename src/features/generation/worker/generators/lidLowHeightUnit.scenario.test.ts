/**
 * Lids and tray bases under a height unit that is shorter than the stacking lip
 * needs. Their lip pocket then opens into the plate, and the loft that cuts it
 * turns inside out: the part loses its volume, or a tray base loses its bin.
 */
// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { stackSeat } from './__kernel-tests__/binStacking';
import {
  lidSeatedZOffset,
  lidZOffset,
  magnetSeatGap,
  worstSeatInterference,
} from './__kernel-tests__/lidSeating';
import { assertWatertight, boundingBox, meshVolume } from './__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import {
  DEFAULT_TRAY_BOTTOM,
  LID_MAGNET_DEPTH_MAX_MM,
  LID_MAGNET_SEAT_GAP,
  LID_MATE_CLEARANCE_MAX_MM,
} from '@/shared/types/bin';
import type { BinParams, LidAttachment, TrayAttachment } from '@/shared/types/bin';
import { trayNestMm } from '@/shared/utils/binDimensions';

beforeAll(async () => {
  await initBrepjs();
}, 180_000);

const LOW_UNITS = [3, 4, 5, 5.5];

function liddedBin(heightUnitMm: number, attachment: LidAttachment): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 8,
    heightUnitMm,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment },
  };
}

async function matedPair(params: BinParams) {
  const { generateLid } = await import('./lidOrchestrator');
  const bin = getGenerateBin()(params, undefined, false);
  const lid = generateLid(params);
  if (!lid) throw new Error('expected the lid to build');
  return { bin, lid, dz: lidZOffset(params) };
}

describe.each<LidAttachment>(['friction', 'clickRails', 'magnetic', 'hinge'])(
  'a %s lid',
  (attachment) => {
    it.each(LOW_UNITS)(
      'is whole, and seats as it does at 7 mm, under a %s mm unit',
      async (heightUnitMm) => {
        const stock = await matedPair(liddedBin(7, attachment));
        const low = await matedPair(liddedBin(heightUnitMm, attachment));

        assertWatertight(low.lid, `${attachment} lid`);
        const plateMm3 = 80 * 80 * 0.8;
        expect(meshVolume(low.lid)).toBeGreaterThan(plateMm3);
        expect(meshVolume(low.lid)).toBeLessThan(meshVolume(stock.lid) * 1.1);
        const top = (mesh: typeof low.lid) => boundingBox(mesh.vertices).maxZ;
        expect(top(low.lid)).toBeCloseTo(top(stock.lid), 2);
        expect(worstSeatInterference(low.bin, low.lid, low.dz).mm).toBeLessThan(
          worstSeatInterference(stock.bin, stock.lid, stock.dz).mm + 0.05
        );
      },
      120_000
    );
  }
);

it.each([...LOW_UNITS, 6])(
  'a magnetic lid with the loosest fit settles down to its magnets under a %s mm unit',
  async (heightUnitMm) => {
    const params = liddedBin(heightUnitMm, 'magnetic');
    const loose = {
      ...params,
      lid: { ...params.lid, mateClearanceMm: LID_MATE_CLEARANCE_MAX_MM },
    };
    const { bin, lid } = await matedPair(loose);
    expect(worstSeatInterference(bin, lid, lidSeatedZOffset(loose)).mm).toBeLessThan(0.05);
  },
  120_000
);

it.each([0, 1, 4])(
  'a lid with deep magnets and %s mm of extra height seats under a 3 mm unit',
  async (extraHeightMm) => {
    const params = liddedBin(3, 'magnetic');
    const retentionMagnet = { ...params.lid.retentionMagnet, depth: LID_MAGNET_DEPTH_MAX_MM };
    const deep = { ...params, lid: { ...params.lid, retentionMagnet, extraHeightMm } };
    const { bin, lid } = await matedPair(deep);
    assertWatertight(lid, 'deep magnet lid');
    expect(worstSeatInterference(bin, lid, lidSeatedZOffset(deep)).mm).toBeLessThan(0.05);
  },
  120_000
);

/** The bin and the tray base that caps it, where the tray comes to rest. */
function stackedTray(
  receiver: BinParams,
  tray: BinParams
): { lower: MeshData; upper: MeshData; junctionMm: number; dz: number } {
  const lower = getGenerateBin()(receiver, undefined, true);
  const upper = getGenerateBin()(tray, undefined, true);
  const { junctionMm } = stackSeat(upper, lower);
  return { lower, upper, junctionMm, dz: boundingBox(lower.vertices).maxZ - junctionMm };
}

function receiverFor(tray: BinParams): BinParams {
  const bin = liddedBin(tray.heightUnitMm, 'magnetic');
  const { width, depth, lid } = tray;
  return { ...bin, width, depth, lid: { ...bin.lid, retentionMagnet: lid.retentionMagnet } };
}

function magneticTray(heightUnitMm: number, floorAtBed: boolean, magnetDepth: number): BinParams {
  const { lid, base } = DEFAULT_BIN_PARAMS;
  const retentionMagnet = { ...lid.retentionMagnet, depth: magnetDepth };
  const trayBottom = {
    ...DEFAULT_TRAY_BOTTOM,
    attachment: 'magnetic' as const,
    floorAtBed,
    retentionMagnet,
  };
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 6,
    heightUnitMm,
    base: { ...base, style: 'lid', stackingLip: true, trayBottom },
    lid: { ...lid, enabled: false, retentionMagnet },
  };
}

describe.each([
  // A raised tray comes to rest on the lip, a nesting one on the magnet pads.
  ['raised', false, LID_MAGNET_SEAT_GAP],
  ['nesting', true, 0],
] as const)('a %s tray base', (_name, floorAtBed, gapAtRestMm) => {
  it.each(
    [...LOW_UNITS, 7].flatMap((unit) =>
      [2, LID_MAGNET_DEPTH_MAX_MM].map((magnetDepth): [number, number] => [unit, magnetDepth])
    )
  )(
    'drops all the way onto a bin under a %s mm unit, with %s mm deep magnets',
    (heightUnitMm, magnetDepth) => {
      const tray = magneticTray(heightUnitMm, floorAtBed, magnetDepth);
      const receiver = receiverFor(tray);
      const { lower, upper, junctionMm, dz } = stackedTray(receiver, tray);
      expect(worstSeatInterference(lower, upper, dz).mm).toBeLessThan(0.05);
      expect(magnetSeatGap(lower, upper, receiver, dz)).toBeCloseTo(gapAtRestMm, 1);
      // The drawer check must not let it sink deeper than it does.
      expect(junctionMm - trayNestMm(tray)).toBeGreaterThan(-0.05);
      expect(junctionMm - trayNestMm(tray)).toBeLessThan(0.5);
    },
    120_000
  );

  it.each([3, 5, 7])(
    'stands on the bed with its deepest magnets, under a %s mm unit',
    (heightUnitMm) => {
      const params = magneticTray(heightUnitMm, floorAtBed, LID_MAGNET_DEPTH_MAX_MM);
      const mesh = getGenerateBin()(params, undefined, true);
      assertWatertight(mesh, 'deep magnet tray');
      const { minZ, maxZ } = boundingBox(mesh.vertices);
      expect(minZ).toBeCloseTo(0, 2);
      expect(maxZ).toBeCloseTo(assembledHeight(params).totalMm, 1);
    },
    120_000
  );

  it.each(
    LOW_UNITS.flatMap((unit) =>
      (['friction', 'clickRails', 'magnetic'] as const).map(
        (attachment): [number, TrayAttachment] => [unit, attachment]
      )
    )
  )(
    'keeps its bin under a %s mm unit with %s',
    (heightUnitMm, attachment) => {
      const params: BinParams = {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        height: 6,
        heightUnitMm,
        base: {
          ...DEFAULT_BIN_PARAMS.base,
          style: 'lid',
          stackingLip: true,
          trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment, floorAtBed },
        },
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: false },
      };
      const mesh = getGenerateBin()(params, undefined, true);
      assertWatertight(mesh, `${attachment} tray`);
      const { minZ, maxZ } = boundingBox(mesh.vertices);
      expect(minZ).toBeCloseTo(0, 2);
      expect(maxZ).toBeCloseTo(assembledHeight(params).totalMm, 1);
    },
    120_000
  );
});

it.each<[string, number, number, number, number]>([
  ['one tapered section above its magnets', 7, 5.5, 2, 2],
  ['deep magnets on a half cell', 4, LID_MAGNET_DEPTH_MAX_MM, 1.5, 2],
])(
  'a nesting base with %s is whole and drops all the way',
  (_name, heightUnitMm, magnetDepth, width, depth) => {
    const tray = { ...magneticTray(heightUnitMm, true, magnetDepth), width, depth };
    const receiver = receiverFor(tray);
    const { lower, upper, dz } = stackedTray(receiver, tray);
    assertWatertight(upper, 'nesting tray');
    const { minZ, maxZ } = boundingBox(upper.vertices);
    expect(minZ).toBeCloseTo(0, 2);
    expect(maxZ).toBeCloseTo(assembledHeight(tray).totalMm, 1);
    expect(worstSeatInterference(lower, upper, dz).mm).toBeLessThan(0.05);
    expect(magnetSeatGap(lower, upper, receiver, dz)).toBeCloseTo(0, 1);
  },
  120_000
);
