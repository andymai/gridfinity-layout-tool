import { describe, it, expect } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import { trapezoidBox } from './cutoutTrapezoid';
import { surfaceOpening } from './leanedOpening';

const rect = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'r',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 12,
  depth: 6,
  cutDepth: 40,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const bounds = (c: Cutout, depth = c.cutDepth) => {
  const region = surfaceOpening(c, depth);
  const pts = (region ?? [[[]]])[0][0];
  return {
    minX: Math.min(...pts.map((p) => p[0])),
    maxX: Math.max(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])),
    maxY: Math.max(...pts.map((p) => p[1])),
  };
};

/** Whether (x, y) falls inside a ring, by the crossings of a ray along +X. */
const inside = (ring: readonly (readonly number[])[], x: number, y: number): boolean => {
  let crossings = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) crossings++;
  });
  return crossings % 2 === 1;
};

const cos80 = Math.cos((80 * Math.PI) / 180);
const tan80 = Math.tan((80 * Math.PI) / 180);

describe('surfaceOpening', () => {
  it('is the drawn outline for an upright pocket', () => {
    const b = bounds(rect());
    expect(b).toEqual({ minX: 0, maxX: 12, minY: 0, maxY: 6 });
  });

  it('stretches a deep leaned pocket across the lean by 1 / cos', () => {
    const b = bounds(rect({ leanDeg: 80 }));
    expect(b.minX).toBeCloseTo(0, 6);
    expect(b.maxX).toBeCloseTo(12, 6);
    expect(b.minY).toBeCloseTo(3 - 3 / cos80, 6);
    expect(b.maxY).toBeCloseTo(3 + 3 / cos80, 6);
  });

  it('ends where the tilted floor of a shallow pocket meets the surface', () => {
    const b = bounds(rect({ leanDeg: 80, cutDepth: 5 }));
    expect(b.minY).toBeCloseTo(3 - 3 / cos80, 6);
    expect(b.maxY).toBeCloseTo(3 + 5 / tan80 / cos80, 6);
    const back = bounds(rect({ leanDeg: -80, cutDepth: 5 }));
    expect(back.minY).toBeCloseTo(3 - 5 / tan80 / cos80, 6);
    expect(back.maxY).toBeCloseTo(3 + 3 / cos80, 6);
  });

  it('opens by the insertion clearance too', () => {
    const b = bounds(rect({ shape: 'slot', leanDeg: 80, clearance: 2 }));
    expect(b.maxY - b.minY).toBeCloseTo(8 / cos80, 6);
  });

  it('grows by the entry edge on every side, and past the upright wall on the lean side', () => {
    const b = bounds(rect({ leanDeg: 80, chamferWidth: 1 }));
    expect(b.minX).toBeCloseTo(-1, 6);
    expect(b.maxX).toBeCloseTo(13, 6);
    expect(b.minY).toBeCloseTo(3 - 3 / cos80 - 1, 6);
    expect(b.maxY).toBeCloseTo(3 + 3 / cos80 + tan80 + 1, 6);
    const back = bounds(rect({ leanDeg: -80, chamferWidth: 1 }));
    expect(back.minY).toBeCloseTo(3 - 3 / cos80 - tan80 - 1, 6);
    expect(back.maxY).toBeCloseTo(3 + 3 / cos80 + 1, 6);
  });

  it('opens one hole when the upright wall stands farther along the lean than the rim reaches', () => {
    // The rim reaches 21.5 mm across the lean, and the wall stands 28.4 mm along it.
    const narrow = rect({ width: 20, depth: 2, leanDeg: 80, chamferWidth: 5 });
    expect(surfaceOpening(narrow, narrow.cutDepth)).toHaveLength(1);
    const b = bounds(narrow);
    expect(b.minY).toBeCloseTo(1 - 1 / cos80 - 5, 4);
    expect(b.maxY).toBeCloseTo(1 + 1 / cos80 + 5 + 5 * tan80, 4);
  });

  it('leaves no fin where the rim comes to a point across the lean', () => {
    const hexagon = rect({
      shape: 'polygon',
      sides: 6,
      width: 20,
      depth: 17.32,
      leanDeg: 45,
      chamferWidth: 2,
    });
    const ring = surfaceOpening(hexagon, hexagon.cutDepth)?.[0][0] ?? [];
    // 0.2 mm in from the point, halfway along the 2 mm the wall stands.
    expect(inside(ring, 10 + 12 - 0.2, 17.32 / 2 + 1)).toBe(true);
  });

  it('keeps a knife edge on a path whose rim would cross itself when swept', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const slotted = (gap: number): Cutout =>
      rect({
        shape: 'path',
        width: 20,
        depth: 20,
        leanDeg: 27,
        chamferWidth: 1,
        path: [
          corner(0, 0),
          corner(20, 0),
          corner(20, 10 - gap / 2),
          corner(5, 10 - gap / 2),
          corner(5, 10 + gap / 2),
          corner(20, 10 + gap / 2),
          corner(20, 20),
          corner(0, 20),
        ],
      });
    // Under a 27° lean the wall stands 0.51 mm along it. A 2.1 mm slot is 2.36 mm
    // across once stretched, and the 1 mm edge leaves 0.36 mm of it at the rim,
    // so its lower jaw would stand up past the upper one. A 6 mm slot keeps 4.7 mm.
    const cos27 = Math.cos((27 * Math.PI) / 180);
    const tan27 = Math.tan((27 * Math.PI) / 180);
    expect(bounds(slotted(2.1)).maxY).toBeCloseTo(10 + 10 / cos27 + 1, 4);
    expect(bounds(slotted(6)).maxY).toBeCloseTo(10 + 10 / cos27 + 1 + tan27, 4);
  });

  it('grows a circle by the edge along both of its axes', () => {
    const circle = rect({
      shape: 'circle',
      width: 16,
      depth: 16,
      leanDeg: 60,
      chamferWidth: 2,
    });
    const b = bounds(circle);
    const cos60 = Math.cos((60 * Math.PI) / 180);
    expect(b.maxX - b.minX).toBeCloseTo(16 + 4, 1);
    expect(b.maxY - b.minY).toBeCloseTo(16 / cos60 + 2 * Math.tan((60 * Math.PI) / 180) + 4, 1);
  });

  it('opens a trapezoid as wide as its rim is cut', () => {
    const trapezoid = rect({
      shape: 'trapezoid',
      width: 20,
      depth: 30,
      taper: 0.4,
      cornerRadius: 2,
      leanDeg: -30,
      chamferWidth: 1.5,
    });
    const b = bounds(trapezoid);
    const cos30 = Math.cos((30 * Math.PI) / 180);
    expect(b.maxX - b.minX).toBeCloseTo(trapezoidBox(trapezoid, 1.5).width, 1);
    expect(b.maxY - b.minY).toBeCloseTo(30 / cos30 + 1.5 * Math.tan((30 * Math.PI) / 180) + 3, 1);
  });

  it('still ends at the floor of a shallow pocket with an entry edge', () => {
    const b = bounds(rect({ leanDeg: 80, cutDepth: 5, chamferWidth: 1 }));
    expect(b.minY).toBeCloseTo(3 - 3 / cos80 - 1, 6);
    expect(b.maxY).toBeCloseTo(3 + 5 / Math.sin((80 * Math.PI) / 180), 6);
    expect(b.maxX).toBeCloseTo(13, 6);
  });

  it('widens only the half the floor tips away from on a path with islands', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = rect({
      shape: 'path',
      width: 20,
      depth: 20,
      leanDeg: 60,
      chamferWidth: 1,
      path: [corner(0, 0), corner(20, 0), corner(20, 20), corner(0, 20)],
      holes: [[corner(8, 8), corner(12, 8), corner(12, 12), corner(8, 12)]],
    });
    const region = surfaceOpening(path, path.cutDepth);
    expect(region?.[0]).toHaveLength(2);
    const ys = (region?.[0][0] ?? []).map((p) => p[1]);
    expect(Math.min(...ys)).toBeCloseTo(10 - 11 / Math.cos((60 * Math.PI) / 180), 4);
    expect(Math.max(...ys)).toBeCloseTo(10 + 10 / Math.cos((60 * Math.PI) / 180), 4);
  });

  it('keeps a path island out of the opening', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = rect({
      shape: 'path',
      width: 20,
      depth: 20,
      leanDeg: 60,
      path: [corner(0, 0), corner(20, 0), corner(20, 20), corner(0, 20)],
      holes: [[corner(8, 8), corner(12, 8), corner(12, 12), corner(8, 12)]],
    });
    const region = surfaceOpening(path, path.cutDepth);
    expect(region).toHaveLength(1);
    expect(region?.[0]).toHaveLength(2);
  });

  it('keeps every hole when the floor cuts a shape in two', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const arch = rect({
      shape: 'path',
      width: 20,
      depth: 20,
      leanDeg: 60,
      path: [
        corner(0, 0),
        corner(4, 0),
        corner(4, 14),
        corner(16, 14),
        corner(16, 0),
        corner(20, 0),
        corner(20, 20),
        corner(0, 20),
      ],
    });
    expect(surfaceOpening(arch, 3)).toHaveLength(2);
  });

  it('turns the opening with the shape', () => {
    const b = bounds(rect({ leanDeg: 80, rotation: 90 }));
    expect(b.minX).toBeCloseTo(6 - 3 / cos80, 6);
    expect(b.maxX).toBeCloseTo(6 + 3 / cos80, 6);
    expect(b.minY).toBeCloseTo(-3, 6);
    expect(b.maxY).toBeCloseTo(9, 6);
  });
});
