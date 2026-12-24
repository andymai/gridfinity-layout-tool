import { describe, it, expect } from 'vitest';
import { ghostOutlinePositions, type GhostPlate } from './ghostOutlinePositions';

const plate = (overrides: Partial<GhostPlate> = {}): GhostPlate => ({
  width: 2,
  depth: 1,
  gridUnitMm: 42,
  gridUnitMmY: 40,
  paddingLeft: 10,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 5,
  ...overrides,
});

function points(positions: readonly number[]): { x: number; y: number; z: number }[] {
  const out = [];
  for (let i = 0; i < positions.length; i += 3) {
    out.push({ x: positions[i], y: positions[i + 1], z: positions[i + 2] });
  }
  return out;
}

const range = (values: readonly number[]): [number, number] => [
  Math.min(...values),
  Math.max(...values),
];

describe('ghostOutlinePositions', () => {
  it('spans the padded slab, with the pockets centered on the origin', () => {
    const pts = points(ghostOutlinePositions(plate()));
    expect(range(pts.map((p) => p.x))).toEqual([-52, 42]);
    expect(range(pts.map((p) => p.y))).toEqual([-20, 25]);
    expect(pts).toHaveLength((4 + 4 + 4) * 2);
  });

  it('traces the plate shape, not its bounding rectangle', () => {
    const pts = points(
      ghostOutlinePositions(
        plate({
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 94, y: 0 },
              { x: 94, y: 20 },
              { x: 0, y: 45 },
            ],
          },
        })
      )
    );
    const cutCorner = pts.filter((p) => p.x === 42 && p.y === 25);
    expect(cutCorner).toHaveLength(0);
    expect(pts.some((p) => p.x === 42 && p.y === 0)).toBe(true);
  });

  it('follows an arc, and joins the faces only at real corners', () => {
    const pts = points(
      ghostOutlinePositions(
        plate({
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 94, y: 0, bulge: 0.4 },
              { x: 94, y: 45 },
              { x: 0, y: 45 },
            ],
          },
        })
      )
    );
    const uprights = [];
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i].z !== pts[i + 1].z) uprights.push(pts[i]);
    }
    expect(uprights).toHaveLength(4);
    expect(Math.max(...pts.map((p) => p.x))).toBeGreaterThan(42);
  });
});
