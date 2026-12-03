import { describe, it, expect } from 'vitest';
import { minTopShoulder, openingLoops, sliceMesh, type SectionLoop } from './meshSection';

/**
 * A closed block whose square bottom (`bottom` wide, at z 0) and square top
 * (`top` wide, at z `height`) share a centre: a box when the two match.
 */
function block(bottom: number, top: number, height: number) {
  const span = Math.max(bottom, top);
  const at = (w: number, z: number) => {
    const o = (span - w) / 2;
    return [o, o, z, o + w, o, z, o + w, o + w, z, o, o + w, z];
  };
  const positions = new Float32Array([...at(bottom, 0), ...at(top, height)]);
  // Outward-facing triangles: bottom 0-3, top 4-7, then the four sides.
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0,
    4, 3, 4, 7,
  ]);
  return { positions, indices };
}

const span = (loops: readonly SectionLoop[]) => {
  const xs = loops.flatMap((loop) => loop.map(([x]) => x));
  const ys = loops.flatMap((loop) => loop.map(([, y]) => y));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

describe('sliceMesh', () => {
  it('closes one loop round a box', () => {
    const { positions, indices } = block(10, 10, 6);
    const loops = sliceMesh(positions, indices, 3);
    expect(loops).toHaveLength(1);
    expect(span(loops)).toEqual([0, 0, 10, 10]);
  });

  it('follows a flank that widens upward', () => {
    const { positions, indices } = block(10, 20, 10);
    const [minX, , maxX] = span(sliceMesh(positions, indices, 5));
    expect(maxX - minX).toBeCloseTo(15, 5);
  });

  it('counts a vertex on the plane as below it', () => {
    const { positions, indices } = block(10, 10, 6);
    expect(sliceMesh(positions, indices, 6)).toEqual([]);
    expect(span(sliceMesh(positions, indices, 0))).toEqual([0, 0, 10, 10]);
  });
});

describe('openingLoops', () => {
  // The top face covers the whole footprint, so the shoulder is the top: 10.
  const flared = { ...block(10, 20, 10), sizeZ: 10 };
  const tool = { ...flared, topShoulder: minTopShoulder(flared.positions, flared.indices) };

  it('reads the shoulder at the top of a block that widens upward', () => {
    expect(tool.topShoulder).toBeCloseTo(10, 5);
  });

  it('gives the narrower section where the cut stops below the fill height', () => {
    // Fill height 10 + 0 - 1 = 9; a 4 mm cut opens 14 mm wide.
    const loops = openingLoops(tool, 4, 0);
    expect(loops).not.toBeNull();
    const [minX, , maxX] = span(loops ?? []);
    expect(maxX - minX).toBeCloseTo(14 - 0.01, 3);
  });

  it('adds the sections a clearance above and below the probe', () => {
    // At 4 ± 0.5 the block is 13.5 and 14.5 wide; the widest one bounds the outline.
    const [minX, , maxX] = span(openingLoops(tool, 4, 0.5) ?? []);
    expect(maxX - minX).toBeCloseTo(14.5 - 0.01, 3);
  });

  it('leaves the silhouette where the cut reaches the fill height', () => {
    expect(openingLoops(tool, 9.5, 0)).toBeNull();
    // A clearance lifts the fill height with the grown shoulders.
    expect(openingLoops(tool, 9.5, 1)).not.toBeNull();
  });
});
