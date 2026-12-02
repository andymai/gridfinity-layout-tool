import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { planLidSeams } from './lidBedSplit';

const bed = (widthMm: number, depthMm = widthMm) => ({
  printBed: { widthMm, depthMm },
  nozzleSizeMm: 0.4,
});

const bin = (over: Partial<BinParams>): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...over });

describe('planLidSeams', () => {
  it('gives no seam for a lid that fits the bed', () => {
    expect(planLidSeams(bin({ width: 4, depth: 4 }), bed(180))).toEqual({ x: [], y: [] });
  });

  it('cuts the long axis in equal parts about the centre', () => {
    const seams = planLidSeams(bin({ width: 6, depth: 2 }), bed(180));
    expect(seams).toEqual({ x: [0], y: [] });
  });

  it('cuts both axes of a lid that is too wide and too deep', () => {
    const seams = planLidSeams(bin({ width: 9, depth: 6 }), bed(180));
    expect(seams.x).toEqual([-63, 63]);
    expect(seams.y).toEqual([0]);
  });

  it('leaves room on the bed for the tongue', () => {
    // 6 units are 252 mm. The bin fits a 252 mm bed, and so does its lid whole,
    // but a 4 unit part with a tongue does not fit a 168 mm bed.
    const params = bin({ width: 8, depth: 1 });
    expect(planLidSeams(params, bed(168)).x).toHaveLength(2);
    expect(planLidSeams(params, bed(172)).x).toHaveLength(1);
  });

  it('keeps a design whole when it turns the split off', () => {
    const params = bin({ width: 8, depth: 2, splitToFitBed: false });
    expect(planLidSeams(params, bed(180))).toEqual({ x: [], y: [] });
  });
});
