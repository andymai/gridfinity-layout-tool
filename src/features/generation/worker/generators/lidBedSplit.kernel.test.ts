/**
 * Real-kernel checks for a lid cut to fit the print bed. The lid parts are
 * separate solids, never in the bin mesh, so the bin scenario suite cannot see
 * them.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { getBounds, getSolids, measureVolume, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { planLidSeams } from '@/shared/utils/lidBedSplit';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildLid, buildStackPlate } from './lidBuilder';
import { splitFlatPart } from './flatPartSplit';
import { exportLidParts, exportStackPlateParts } from './lidOrchestrator';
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

function planFor(params: BinParams): FlatSplitPlan {
  const seams = planLidSeams(params, BED);
  const inputs = resolveLidInputs(params);
  return {
    seamsX: seams.x,
    seamsY: seams.y,
    plateZ: [-inputs.topThickness, -inputs.topThickness + Math.min(inputs.topThickness, 0.6)],
    edgeInsetMm: inputs.cavityInset + 1,
    nozzleSizeMm: BED.nozzleSizeMm,
  };
}

const volume = (shape: Shape3D): number => unwrap(measureVolume(shape));

interface Cut {
  readonly whole: number;
  readonly parts: readonly { volume: number; solids: number; w: number; d: number }[];
}

function cutLid(params: BinParams): Cut {
  const lid = buildLid(params);
  const whole = volume(lid);
  const parts = unwrap(splitFlatPart(lid, planFor(params)));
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

function expectSound(cut: Cut, count: number): void {
  expect(cut.parts).toHaveLength(count);
  for (const part of cut.parts) {
    expect(part.solids).toBe(1);
    expect(Math.min(part.w, part.d)).toBeLessThanOrEqual(180);
    expect(Math.max(part.w, part.d)).toBeLessThanOrEqual(180);
  }
  const sum = cut.parts.reduce((total, part) => total + part.volume, 0);
  // A groove is its tongue grown by the fit clearance, so the parts lose a
  // little of the whole and never gain.
  expect(sum).toBeLessThanOrEqual(cut.whole + 1e-3);
  expect(sum).toBeGreaterThan(cut.whole * 0.995);
}

describe('a lid cut for the print bed', () => {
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

  it('leaves a lid that fits the bed in one part', () => {
    const params = lidded({ width: 4 });
    expect(planLidSeams(params, BED)).toEqual({ x: [], y: [] });
  });

  it('cuts the glue-on stack plate at the same seams', () => {
    const params = lidded({}, { stackableTop: true, separateStackPlate: true });
    const plate = buildStackPlate(params);
    expect(plate).not.toBeNull();
    if (!plate) return;
    const whole = volume(plate);
    const parts = unwrap(splitFlatPart(plate, { ...planFor(params), plateZ: [0, 0.6] }));
    try {
      expect(parts).toHaveLength(2);
      const sum = parts.reduce((total, part) => total + volume(part), 0);
      expect(sum).toBeGreaterThan(whole * 0.995);
      expect(sum).toBeLessThanOrEqual(whole + 1e-3);
    } finally {
      for (const part of parts) part.delete();
    }
  });

  it('exports the parts with a label for each, and nothing for a lid that fits', async () => {
    const params = lidded({}, { stackableTop: true, separateStackPlate: true });
    const lid = await exportLidParts(params, 'stl', BED);
    expect(lid?.map((piece) => piece.label)).toEqual(['lid-part-1', 'lid-part-2']);
    for (const piece of lid ?? []) expect(piece.data.byteLength).toBeGreaterThan(84);
    const plate = await exportStackPlateParts(params, 'step', BED);
    expect(plate?.map((piece) => piece.label)).toEqual([
      'lid-baseplate-part-1',
      'lid-baseplate-part-2',
    ]);
    expect(await exportLidParts(lidded({ width: 4 }), 'stl', BED)).toBeNull();
    expect(await exportStackPlateParts(lidded({}), 'stl', BED)).toBeNull();
  });
});
