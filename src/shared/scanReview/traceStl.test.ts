import { describe, expect, it } from 'vitest';
import { extrudedStl } from './traceStl';

/** The y of the three corners of each triangle. */
function cornerYs(stl: ArrayBuffer): number[][] {
  const view = new DataView(stl);
  return Array.from({ length: view.getUint32(80, true) }, (_, i) =>
    [0, 1, 2].map((corner) => view.getFloat32(84 + i * 50 + 12 + corner * 12 + 4, true))
  );
}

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

    const faces = cornerYs(extrudedStl([{ outline, islands: [] }], 3));
    const within = (from: number, to: number) =>
      faces.filter((ys) => ys.every((y) => y > from - 0.01 && y < to + 0.01)).length;

    // A prism on a triangle has 8 faces: two caps and two on each side.
    expect(within(1, foot.y)).toBe(8);
    expect(within(low.y - 2, low.y + 2)).toBe(8);
    expect(within(high.y - 2, high.y + 2)).toBe(8);
    expect(faces).toHaveLength(3 * 8);
  });
});
