import { describe, expect, it } from 'vitest';
import { extrudedStl } from './traceStl';

const triangles = (stl: ArrayBuffer): number => new DataView(stl).getUint32(80, true);

describe('extrudedStl', () => {
  it('leaves out the stem between two lobes, which has no width', () => {
    // Here the shared signedArea misses 0 for the stem, and the export gets a sliver.
    const x = 10.4;
    const [foot, low, high] = [10.1, 40.7, 80.3].map((y) => ({ x, y }));
    const lobe = (at: { x: number; y: number }) => [
      at,
      { x: x + 5, y: at.y - 2 },
      { x: x + 5, y: at.y + 2 },
      at,
    ];
    const base = [foot, { x: x - 9, y: 1 }, { x: x + 9, y: 1 }];
    const outline = [...base, foot, ...lobe(low), ...lobe(high)];

    // A prism on a triangle has 8 faces: two caps and two on each side.
    expect(triangles(extrudedStl([{ outline, islands: [] }], 3))).toBe(3 * 8);
  });
});
