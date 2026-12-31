import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer';
import { stackOutlines } from './stackOutlines';

const low = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 3,
  height: 5,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lowFront: { side: 'front', heightMm: 10, angleDeg: 60 },
  ...over,
});

const xs = (points: readonly (readonly [number, number])[]): number[] => points.map(([x]) => x);
const zs = (points: readonly (readonly [number, number])[]): number[] => points.map(([, z]) => z);

describe('stackOutlines', () => {
  it('lines the backs up and steps each low front back by one grid unit', () => {
    const { outlines, widthMm } = stackOutlines([low(), low({ depth: 2 }), low({ depth: 1 })]);
    for (const { body } of outlines) expect(Math.max(...xs(body))).toBeCloseTo(widthMm);
    const fronts = outlines.map(({ body }) => Math.min(...xs(body)));
    expect(fronts[0]).toBeCloseTo(0);
    expect(fronts[1] - fronts[0]).toBeCloseTo(42);
    expect(fronts[2] - fronts[1]).toBeCloseTo(42);
  });

  it('stands each bin on the one below, one body height up', () => {
    const { outlines, heightMm } = stackOutlines([low(), low({ depth: 2 })]);
    expect(outlines[0].feet[0].z).toBe(0);
    expect(outlines[1].feet[0].z).toBeCloseTo(35);
    expect(heightMm).toBeCloseTo(Math.max(...zs(outlines[1].body)));
  });

  it('draws one foot for each cell between the low front and the back', () => {
    const { outlines } = stackOutlines([low(), low({ depth: 2 })]);
    expect(outlines.map(({ feet }) => feet.length)).toEqual([3, 2]);
  });

  it('reads the width of a bin whose low front faces a side', () => {
    const lowFront = { side: 'left', heightMm: 10, angleDeg: 60 } as const;
    const { outlines, widthMm } = stackOutlines([low({ width: 4, depth: 1, lowFront })]);
    expect(outlines[0].feet).toHaveLength(4);
    expect(widthMm).toBeGreaterThan(160);
  });

  it('draws the front lower than the back', () => {
    const [{ body }] = stackOutlines([low()]).outlines;
    const frontTop = Math.max(...body.filter(([x]) => x === 0).map(([, z]) => z));
    expect(frontTop).toBeLessThan(Math.max(...zs(body)) - 10);
  });

  it('draws nothing for a bin with no low front', () => {
    expect(stackOutlines([low({ lowFront: undefined })])).toEqual({
      outlines: [],
      widthMm: 0,
      heightMm: 0,
    });
  });
});
