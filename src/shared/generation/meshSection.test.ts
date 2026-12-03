import { describe, it, expect } from 'vitest';
import { squareFrustum as block } from '@/test/meshFixtures';
import {
  minTopShoulder,
  openingLevels,
  sliceMesh,
  type OpeningLevel,
  type SectionLoop,
} from './meshSection';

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

describe('openingLevels', () => {
  // The top face covers the whole footprint, so the shoulder is the top: 10.
  const flared = { ...block(10, 20, 10), sizeZ: 10 };
  const tool = { ...flared, topShoulder: minTopShoulder(flared.positions, flared.indices) };
  const moved = (levels: readonly OpeningLevel[] | null) =>
    (levels ?? []).flatMap(({ loops, shifts }) =>
      shifts.flatMap(([dx, dy]) =>
        loops.map((loop) => loop.map(([x, y]): [number, number] => [x + dx, y + dy]))
      )
    );

  it('reads the shoulder at the top of a block that widens upward', () => {
    expect(tool.topShoulder).toBeCloseTo(10, 5);
  });

  it('gives the narrower section where the cut stops below the fill height', () => {
    // Fill height 10 + 0 - 1 = 9; a 4 mm cut opens 14 mm wide.
    const levels = openingLevels(tool, 4, 0);
    expect(levels).toHaveLength(1);
    expect(levels?.[0].shifts).toEqual([[0, 0]]);
    const [minX, , maxX] = span(moved(levels));
    expect(maxX - minX).toBeCloseTo(14 - 0.01, 3);
  });

  it('moves each section only as far sideways as its copies move', () => {
    // A copy moved down and out by 3 / sqrt(2) shows the 16.1 mm section 2.1 mm
    // further out: 20.35 mm, where a full 3 mm on the widest section is 23.
    const [minX, , maxX] = span(moved(openingLevels(tool, 4, 3)));
    const section = 14 - 0.01 + 3 / Math.SQRT2;
    expect(maxX - minX).toBeCloseTo(section + 2 * (3 / Math.SQRT2), 3);
  });

  it('reads a cut shallower than the probe halfway down', () => {
    const [minX, , maxX] = span(moved(openingLevels(tool, 0.004, 0)));
    expect(maxX - minX).toBeCloseTo(10.002, 3);
  });

  it('leaves the silhouette where the cut reaches the fill height', () => {
    expect(openingLevels(tool, 9.5, 0)).toBeNull();
    // A clearance lifts the fill height with the grown shoulders.
    expect(openingLevels(tool, 9.5, 1)).not.toBeNull();
  });
});
