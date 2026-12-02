/**
 * Real-kernel checks for the companion parts cut to fit the print bed: the
 * lid, its stack plate, the slide tray and the handle rest. They are separate
 * solids, never in the bin mesh, so the bin scenario suite cannot see them.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { makeCutout } from './__kernel-tests__/scenarioTypes';
import { getBounds, getSolids, measureVolume, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_LID_SLIDE_CONFIG } from '@/shared/types/bin';
import { isOk } from '@/core/result';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildLid, buildStackPlate } from './lidBuilder';
import { planSeamsForSolid, splitFlatPart } from './flatPartSplit';
import { exportLidPieces } from './lidOrchestrator';
import { exportSlideTrayPieces } from './slideOrchestrator';
import { exportKnifeRestPieces } from './knifeRestBuilder';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import type { CombinedExportPiece } from '../../bridge/types';
import type { FlatSplitPlan } from './flatPartSplit';

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

const BED = { printBed: { widthMm: 180, depthMm: 180 }, nozzleSizeMm: 0.4 };

function lidded(over: Partial<BinParams>, lid: Partial<BinParams['lid']> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 6,
    depth: 2,
    height: 3,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, ...lid },
    ...over,
  };
}

function planFor(params: BinParams, solid: Shape3D, bedMm = 180): FlatSplitPlan {
  const seams = planSeamsForSolid(solid, {
    ...BED,
    printBed: { widthMm: bedMm, depthMm: bedMm },
  });
  const inputs = resolveLidInputs(params);
  return {
    seamsX: seams.x,
    seamsY: seams.y,
    plateZ: [-inputs.topThickness, -inputs.topThickness + Math.min(inputs.topThickness, 0.6)],
    edgeInsetMm: inputs.cavityInset + 1,
    nozzleSizeMm: BED.nozzleSizeMm,
  };
}

/** The parts of `solid`, which a failed cut leaves for this to delete. */
function cutParts(solid: Shape3D, plan: FlatSplitPlan): Shape3D[] {
  const split = splitFlatPart(solid, plan);
  if (isOk(split)) return split.value;
  solid.delete();
  throw split.error;
}

const volume = (shape: Shape3D): number => unwrap(measureVolume(shape));

interface Cut {
  readonly whole: number;
  readonly parts: readonly { volume: number; solids: number; w: number; d: number }[];
}

function cutLid(params: BinParams, bedMm = 180): Cut {
  const lid = buildLid(params);
  const whole = volume(lid);
  const parts = cutParts(lid, planFor(params, lid, bedMm));
  try {
    return {
      whole,
      parts: parts.map((part) => {
        const b = getBounds(part);
        return {
          volume: volume(part),
          solids: getSolids(part).length,
          w: b.xMax - b.xMin,
          d: b.yMax - b.yMin,
        };
      }),
    };
  } finally {
    for (const part of parts) part.delete();
  }
}

function expectSound(cut: Cut, count: number, bedMm = 180): void {
  expect(cut.parts).toHaveLength(count);
  for (const part of cut.parts) {
    expect(part.solids).toBe(1);
    expect(Math.max(part.w, part.d)).toBeLessThanOrEqual(bedMm);
  }
  const sum = cut.parts.reduce((total, part) => total + part.volume, 0);
  // A groove is its tongue grown by the fit clearance, so the parts lose a
  // little of the whole and never gain.
  expect(sum).toBeLessThanOrEqual(cut.whole + 1e-3);
  expect(sum).toBeGreaterThan(cut.whole * 0.995);
}

interface StlMeasure {
  readonly volume: number;
  readonly longest: number;
}

function measureStl(piece: CombinedExportPiece): StlMeasure {
  const { vertices } = unwrap(parseSTLBinary(piece.data));
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  let volume = 0;
  for (let t = 0; t < vertices.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = vertices.subarray(t, t + 9);
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    for (const [x, y] of [
      [ax, ay],
      [bx, by],
      [cx, cy],
    ]) {
      lo[0] = Math.min(lo[0], x);
      lo[1] = Math.min(lo[1], y);
      hi[0] = Math.max(hi[0], x);
      hi[1] = Math.max(hi[1], y);
    }
  }
  return { volume: Math.abs(volume), longest: Math.max(hi[0] - lo[0], hi[1] - lo[1]) };
}

/** The exported parts fit the bed and together keep the material of the whole part. */
function expectPartsOf(
  parts: readonly CombinedExportPiece[],
  whole: CombinedExportPiece,
  bedMm: number
): void {
  const measured = parts.map(measureStl);
  for (const part of measured) {
    expect(part.volume).toBeGreaterThan(0);
    expect(part.longest).toBeLessThanOrEqual(bedMm);
  }
  const sum = measured.reduce((total, part) => total + part.volume, 0);
  const all = measureStl(whole).volume;
  expect(sum).toBeGreaterThan(all * 0.99);
  expect(sum).toBeLessThan(all * 1.01);
}

describe('companion parts cut for the print bed', () => {
  it('cuts a long lid in two parts that each carry the joint', () => {
    const cut = cutLid(lidded({}));
    expectSound(cut, 2);
    // The tongue makes the low part longer than half the lid.
    expect(cut.parts[0].w).toBeGreaterThan(cut.parts[1].w + 1);
  });

  it('cuts a wide and deep lid on both axes', () => {
    expectSound(cutLid(lidded({ width: 6, depth: 6 })), 4);
  });

  it('cuts a lid with a stack grid on top', () => {
    expectSound(cutLid(lidded({}, { stackableTop: true })), 2);
  });

  it('cuts a magnetic lid and a sliding lid', () => {
    expectSound(cutLid(lidded({}, { attachment: 'magnetic' })), 2);
    expectSound(
      cutLid(
        lidded(
          { base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } },
          { attachment: 'slide' }
        )
      ),
      2
    );
  });

  it('counts the pull tab of a sliding lid against the bed', () => {
    const slide = (pull: 'none' | 'tab'): BinParams =>
      lidded(
        { width: 8, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } },
        { attachment: 'slide', slide: { ...DEFAULT_LID_SLIDE_CONFIG, pull, entrySide: 'right' } }
      );
    // Two halves of the plain plate fit a 170 mm bed. The tab makes the lid
    // 6 mm longer, and a half with its tongue then does not fit.
    expectSound(cutLid(slide('none'), 170), 2, 170);
    expectSound(cutLid(slide('tab'), 170), 3, 170);
  });

  it('cuts the glue-on stack plate', () => {
    const params = lidded({}, { stackableTop: true, separateStackPlate: true });
    const plate = buildStackPlate(params);
    expect(plate).not.toBeNull();
    if (!plate) return;
    const whole = volume(plate);
    const parts = cutParts(plate, { ...planFor(params, plate), plateZ: [0, 0.6] });
    try {
      expect(parts).toHaveLength(2);
      const sum = parts.reduce((total, part) => total + volume(part), 0);
      expect(sum).toBeGreaterThan(whole * 0.995);
      expect(sum).toBeLessThanOrEqual(whole + 1e-3);
    } finally {
      for (const part of parts) part.delete();
    }
  });

  it('exports the lid and its plate as parts, and whole when they fit', async () => {
    const params = lidded({}, { stackableTop: true, separateStackPlate: true });
    const cut = await exportLidPieces(params, 'stl', undefined, undefined, BED);
    expect(cut.pieces.map((piece) => piece.label)).toEqual([
      'lid-part-1',
      'lid-part-2',
      'lid-baseplate-part-1',
      'lid-baseplate-part-2',
    ]);
    expect(cut.lidFaceGroups).toBeUndefined();
    const whole = await exportLidPieces(params, 'stl');
    expectPartsOf(cut.pieces.slice(0, 2), whole.pieces[0], 180);
    expectPartsOf(cut.pieces.slice(2), whole.pieces[1], 180);

    const fits = await exportLidPieces(lidded({ width: 4 }), 'stl', undefined, undefined, BED);
    expect(fits.pieces.map((piece) => piece.label)).toEqual(['lid']);
    expect(fits.lidFaceGroups?.length).toBeGreaterThan(0);
  });

  it('cuts a slide tray that is deeper than the bed', async () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 6,
      height: 6,
      slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true },
    };
    const parts = await exportSlideTrayPieces(params, 'stl', undefined, undefined, BED);
    expect(parts.map((piece) => piece.label)).toEqual(['slide-tray-part-1', 'slide-tray-part-2']);
    expectPartsOf(parts, (await exportSlideTrayPieces(params, 'stl'))[0], 180);
    const fits = await exportSlideTrayPieces(
      { ...params, depth: 3 },
      'stl',
      undefined,
      undefined,
      BED
    );
    expect(fits.map((piece) => piece.label)).toEqual(['slide-tray']);
  });

  it('cuts a slide tray that is wider than a bin that fits the bed, on both axes', async () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 6,
      height: 6,
      slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true, railMount: 'rim', trayWidthUnits: 6 },
    };
    const parts = await exportSlideTrayPieces(params, 'stl', undefined, undefined, BED);
    expect(parts).toHaveLength(4);
    expectPartsOf(parts, (await exportSlideTrayPieces(params, 'stl'))[0], 180);
  });

  it('cuts a handle rest that is longer than the bed', async () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      style: 'solid',
      width: 6,
      depth: 1,
      height: 8,
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      knifeRest: { enabled: true, depthU: 2 },
      cutouts: [
        makeCutout({
          shape: 'knifeSlot',
          x: 20,
          y: 16,
          width: 215,
          depth: 3.8,
          cutDepth: 51,
          chamferWidth: 1.2,
          knife: {
            presetId: 'chef8',
            bladeLengthMm: 205,
            heelHeightMm: 47,
            spineThicknessMm: 2.3,
            handleWidthMm: 23,
            handleHeightMm: 23,
            openEnd: 'end',
          },
        }),
      ],
    };
    const small = { printBed: { widthMm: 60, depthMm: 60 }, nozzleSizeMm: 0.4 };
    const parts = await exportKnifeRestPieces(params, 'stl', undefined, undefined, small);
    expect(parts.map((piece) => piece.label)).toEqual(['knife-rest-part-1', 'knife-rest-part-2']);
    const whole = await exportKnifeRestPieces(params, 'stl', undefined, undefined, BED);
    expect(whole.map((piece) => piece.label)).toEqual(['knife-rest']);
    expectPartsOf(parts, whole[0], 60);
  });
});
