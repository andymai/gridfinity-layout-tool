import { describe, expect, it } from 'vitest';
import { planFlatPartSeams } from './flatPartSeams';

const bed = (widthMm: number, depthMm = widthMm) => ({
  printBed: { widthMm, depthMm },
  nozzleSizeMm: 0.4,
});

describe('planFlatPartSeams', () => {
  it('gives no seam for a part that fits the bed', () => {
    expect(planFlatPartSeams(120, 80, bed(180))).toEqual({ x: [], y: [] });
  });

  it('gives no seam for a part that fits across the bed', () => {
    expect(planFlatPartSeams(80, 240, bed(250, 180))).toEqual({ x: [], y: [] });
  });

  it('cuts a long part in equal parts about its centre', () => {
    expect(planFlatPartSeams(300, 80, bed(180))).toEqual({ x: [0], y: [] });
    expect(planFlatPartSeams(80, 420, bed(180))).toEqual({ x: [], y: [-70, 70] });
  });

  it('counts the tongue against the bed', () => {
    // Two 179 mm halves fit a 180 mm bed without a tongue, and not with one.
    expect(planFlatPartSeams(358, 80, bed(180)).x).toHaveLength(2);
  });

  it('takes the bed direction that needs fewer parts', () => {
    // Along the bed: 2 by 2 parts. Across it: 3 by 1.
    const seams = planFlatPartSeams(400, 340, bed(350, 180));
    expect(seams.x).toHaveLength(2);
    expect(seams.y).toEqual([]);
  });

  it('gives no seam when the bed has no room for a jointed part', () => {
    expect(planFlatPartSeams(300, 80, bed(1))).toEqual({ x: [], y: [] });
  });
});
