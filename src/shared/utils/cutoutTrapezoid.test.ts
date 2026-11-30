import { describe, it, expect } from 'vitest';
import {
  resolveTrapezoidTaper,
  trapezoidBox,
  trapezoidCorners,
  trapezoidEnds,
  trapezoidFromEnds,
  trapezoidOutline,
} from './cutoutTrapezoid';
import type { TrapezoidPoint } from './cutoutTrapezoid';

const chisel = { width: 20, depth: 120, taper: 0.4, cornerRadius: 0 };

function area(ring: readonly TrapezoidPoint[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

/** Distance from `p` to the infinite line through `a` and `b`, positive to the right of a→b. */
function rightOf(p: TrapezoidPoint, a: TrapezoidPoint, b: TrapezoidPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return ((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.hypot(dx, dy);
}

describe('resolveTrapezoidTaper', () => {
  it('reads a missing or broken taper as the default and clamps the rest', () => {
    expect(resolveTrapezoidTaper(undefined)).toBe(0.5);
    expect(resolveTrapezoidTaper(Number.NaN)).toBe(0.5);
    expect(resolveTrapezoidTaper(3)).toBe(0.95);
    expect(resolveTrapezoidTaper(-3)).toBe(-0.95);
    expect(resolveTrapezoidTaper(-0.25)).toBe(-0.25);
  });
});

describe('trapezoidEnds and trapezoidFromEnds', () => {
  it('narrows the top end for a positive taper and the bottom end for a negative one', () => {
    expect(trapezoidEnds({ width: 20, taper: 0.4 })).toEqual({ top: 12, bottom: 20 });
    expect(trapezoidEnds({ width: 20, taper: -0.4 })).toEqual({ top: 20, bottom: 12 });
    expect(trapezoidEnds({ width: 20, taper: 0 })).toEqual({ top: 20, bottom: 20 });
  });

  it('gives back the end widths it was made from', () => {
    for (const [top, bottom] of [
      [12, 20],
      [20, 12],
      [15, 15],
      [3.5, 41],
    ]) {
      const ends = trapezoidEnds(trapezoidFromEnds(top, bottom));
      expect(ends.top).toBeCloseTo(top, 9);
      expect(ends.bottom).toBeCloseTo(bottom, 9);
    }
  });

  it('keeps the narrow end at a twentieth of the width', () => {
    expect(trapezoidFromEnds(0, 20)).toEqual({ width: 20, taper: 0.95 });
    expect(trapezoidFromEnds(0, 0)).toEqual({ width: 0, taper: 0 });
  });
});

describe('trapezoidCorners', () => {
  it('puts a sharp trapezoid on its box, counter-clockwise from the bottom left', () => {
    const corners = trapezoidCorners(chisel);
    expect(corners?.map((c) => c.from)).toEqual([
      { x: -10, y: -60 },
      { x: 10, y: -60 },
      { x: 6, y: 60 },
      { x: -6, y: 60 },
    ]);
    expect(corners?.every((c) => c.radius === 0)).toBe(true);
  });

  it('is null for a cutout with no size', () => {
    expect(trapezoidCorners({ ...chisel, width: 0 })).toBeNull();
    expect(trapezoidCorners({ ...chisel, depth: -1 })).toBeNull();
  });

  it('moves every edge out by the growth and keeps the corners sharp', () => {
    const nominal = trapezoidCorners(chisel)?.map((c) => c.from) ?? [];
    const grown = trapezoidCorners(chisel, 0.7)?.map((c) => c.from) ?? [];
    expect(grown).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      // The grown edge's two ends both sit 0.7 outside the nominal edge's line.
      const a = nominal[i];
      const b = nominal[(i + 1) % 4];
      expect(rightOf(grown[i], a, b)).toBeCloseTo(0.7, 9);
      expect(rightOf(grown[(i + 1) % 4], a, b)).toBeCloseTo(0.7, 9);
    }
  });

  it('rounds each corner tangent to both of its edges', () => {
    const corners = trapezoidCorners({ ...chisel, cornerRadius: 2 }) ?? [];
    const sharp = trapezoidCorners(chisel)?.map((c) => c.from) ?? [];
    for (let i = 0; i < 4; i++) {
      const { centre, radius, from, to } = corners[i];
      expect(radius).toBe(2);
      expect(Math.hypot(from.x - centre.x, from.y - centre.y)).toBeCloseTo(2, 9);
      expect(Math.hypot(to.x - centre.x, to.y - centre.y)).toBeCloseTo(2, 9);
      // The centre lies 2 inside both edges that meet at the corner.
      const prev = sharp[(i + 3) % 4];
      const here = sharp[i];
      const next = sharp[(i + 1) % 4];
      expect(rightOf(centre, prev, here)).toBeCloseTo(-2, 9);
      expect(rightOf(centre, here, next)).toBeCloseTo(-2, 9);
      expect(rightOf(from, prev, here)).toBeCloseTo(0, 9);
      expect(rightOf(to, here, next)).toBeCloseTo(0, 9);
    }
  });

  it('keeps each fillet centre and grows its radius as the outline grows', () => {
    const round = { ...chisel, cornerRadius: 2 };
    const nominal = trapezoidCorners(round) ?? [];
    const grown = trapezoidCorners(round, 0.5) ?? [];
    for (let i = 0; i < 4; i++) {
      expect(grown[i].centre.x).toBeCloseTo(nominal[i].centre.x, 9);
      expect(grown[i].centre.y).toBeCloseTo(nominal[i].centre.y, 9);
      expect(grown[i].radius).toBeCloseTo(2.5, 9);
    }
  });

  it('clamps a radius too big for the narrow end, leaving it a straight span', () => {
    const corners = trapezoidCorners({ width: 20, depth: 40, taper: 0.8, cornerRadius: 50 }) ?? [];
    const top = corners[2];
    const topLeft = corners[3];
    expect(top.radius).toBeGreaterThan(0);
    expect(top.radius).toBeLessThan(20);
    // The top edge runs from the top-right fillet to the top-left one.
    expect(top.to.x - topLeft.from.x).toBeGreaterThan(0);
  });
});

describe('trapezoidOutline', () => {
  it('encloses the trapezoid area', () => {
    const ring = trapezoidOutline(chisel) ?? [];
    expect(area(ring)).toBeCloseTo(((12 + 20) / 2) * 120, 9);
  });

  it('removes what the fillets round off, and a circumscribed ring covers the arcs', () => {
    const round = { ...chisel, cornerRadius: 3 };
    const sharp = area(trapezoidOutline(chisel) ?? []);
    const fine = area(trapezoidOutline(round, 0, { segmentsPerTurn: 4096 }) ?? []);
    const inscribed = area(trapezoidOutline(round) ?? []);
    const covering = area(trapezoidOutline(round, 0, { circumscribe: true }) ?? []);
    // A fillet of radius r on a corner of angle θ removes r²·(cot(θ/2) − (π − θ)/2).
    const b = (12 - 20) / (2 * 120);
    const k = Math.hypot(1, b);
    const removed = 9 * 2 * (k - b + k + b - Math.PI / 2);
    expect(fine).toBeCloseTo(sharp - removed, 2);
    expect(inscribed).toBeLessThan(fine);
    expect(covering).toBeGreaterThan(fine);
  });

  it('is a rectangle at zero taper', () => {
    const ring = trapezoidOutline({ width: 10, depth: 6, taper: 0, cornerRadius: 0 }, 1);
    expect(ring).toEqual([
      { x: -6, y: -4 },
      { x: 6, y: -4 },
      { x: 6, y: 4 },
      { x: -6, y: 4 },
    ]);
  });
});

describe('trapezoidBox', () => {
  it('measures the grown outline, mitred corners included', () => {
    const ring = trapezoidOutline(chisel, 0.4) ?? [];
    const half = Math.max(...ring.map((p) => Math.abs(p.x)));
    const box = trapezoidBox(chisel, 0.4);
    expect(box.width).toBeCloseTo(2 * half, 9);
    expect(box.width).toBeGreaterThan(20 + 0.8);
    expect(box.depth).toBeCloseTo(120.8, 9);
  });

  it('measures a rounded outline at its arcs', () => {
    const round = { ...chisel, cornerRadius: 2 };
    const ring = trapezoidOutline(round, 0.4, { segmentsPerTurn: 4096 }) ?? [];
    const half = Math.max(...ring.map((p) => Math.abs(p.x)));
    expect(trapezoidBox(round, 0.4).width).toBeCloseTo(2 * half, 4);
  });
});
