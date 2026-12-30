import { describe, expect, it } from 'vitest';
import type { TexturePattern } from '@/shared/types/bin';
import type { ConvexRegion } from './convexRegion';
import {
  planRelief,
  reliefSolid,
  reliefVolume,
  type ReliefObstacle,
  type ReliefSolid,
  type ReliefSpec,
} from './textureRelief';

const HEIGHTS = { bottomZ: -0.4, padZ: 0.2, topZ: 1 };

const rect = (x0: number, y0: number, x1: number, y1: number): ConvexRegion => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const spec = (over: Partial<ReliefSpec> = {}): ReliefSpec => ({
  outline: rect(-19, -40, 19, 40),
  obstacles: [],
  pattern: 'diamond',
  sizeMm: 3,
  gapMm: 1.5,
  ...over,
});

function plan(over: Partial<ReliefSpec> = {}) {
  const found = planRelief(spec(over));
  if (!found) throw new Error('no square fits');
  return found;
}

function triangles({ faces, underside }: ReliefSolid): [number, number, number][] {
  return [...faces, ...underside].flatMap((face) =>
    face.slice(1, -1).map((b, i): [number, number, number] => [face[face.length - 1], face[i], b])
  );
}

/** Edges that do not have exactly one face in each direction. */
function openEdges(solid: ReliefSolid): number {
  const seen = new Map<string, number>();
  for (const face of [...solid.faces, ...solid.underside]) {
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      const at = (id: number): string => solid.points[id].map((c) => c.toFixed(5)).join(',');
      const [key, way] = at(a) < at(b) ? [`${at(a)}|${at(b)}`, 1] : [`${at(b)}|${at(a)}`, 1000];
      seen.set(key, (seen.get(key) ?? 0) + way);
    });
  }
  return [...seen.values()].filter((count) => count !== 1001).length;
}

function volume(solid: ReliefSolid): number {
  return triangles(solid).reduce((sum, ids) => {
    const [a, b, c] = ids.map((id) => solid.points[id]);
    return (
      sum +
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6
    );
  }, 0);
}

const post: ReliefObstacle = {
  kind: 'ring',
  points: Array.from({ length: 24 }, (_, i) => {
    const turn = (i / 24) * 2 * Math.PI;
    return [4 + 6 * Math.cos(turn), 8 + 6 * Math.sin(turn)] as const;
  }),
};
const slab: ReliefObstacle = { kind: 'rect', x0: -19, x1: -2, y0: -22, y1: -18 };

describe('planRelief', () => {
  it('fits a whole number of squares between the borders', () => {
    const { x0, y0, rx, ry, runs } = plan();
    const tips = runs.flatMap(({ p, q }) => [
      [x0 + (p - 1) * rx, y0 + (q - 1) * ry],
      [x0 + (p + 1) * rx, y0 + (q + 1) * ry],
    ]);
    expect(Math.min(...tips.map(([x]) => x))).toBeCloseTo(-17.5, 6);
    expect(Math.max(...tips.map(([x]) => x))).toBeCloseTo(17.5, 6);
    expect(Math.min(...tips.map(([, y]) => y))).toBeCloseTo(-38.5, 6);
    expect(Math.max(...tips.map(([, y]) => y))).toBeCloseTo(38.5, 6);
  });

  it('gives nothing where not one square fits', () => {
    expect(planRelief(spec({ outline: rect(0, 0, 5, 40) }))).toBeNull();
    expect(
      planRelief(spec({ obstacles: [{ kind: 'rect', x0: -19, x1: 19, y0: -40, y1: 40 }] }))
    ).toBeNull();
  });

  it('keeps the border clear round each obstacle', () => {
    const { x0, y0, rx, ry, runs } = plan({ obstacles: [post, slab] });
    for (const { p, q } of runs) {
      const [x, y] = [x0 + p * rx, y0 + q * ry];
      for (let i = 0; i < 40; i++) {
        const turn = (i / 40) * 4;
        const side = Math.floor(turn);
        const t = turn - side;
        const [u, v] = [
          [1 - t, t],
          [-t, 1 - t],
          [t - 1, -t],
          [t, t - 1],
        ][side];
        const [ex, ey] = [x + u * rx, y + v * ry];
        expect(Math.hypot(ex - 4, ey - 8)).toBeGreaterThan(6 * Math.cos(Math.PI / 24) + 1.49);
        const away = Math.max(-19 - ex, ex + 2, -22 - ey, ey + 18);
        expect(away).toBeGreaterThan(1.49);
      }
    }
  });

  it('stays on its own side of an angled divider', () => {
    const outline: ConvexRegion = [
      [-19, -40],
      [2, -40],
      [14, 40],
      [-19, 40],
    ];
    const { x0, y0, rx, ry, runs } = plan({ outline });
    for (const { p, q } of runs) {
      const [right, y] = [x0 + (p + 1) * rx, y0 + q * ry];
      expect(right).toBeLessThan(2 + ((y + 40) / 80) * 12 - 1.49);
    }
  });

  it('keeps only the squares inside one piece of a split bin', () => {
    const whole = plan();
    const piece = plan({ within: { x0: -30, x1: 30, y0: -50, y1: 0 } });
    expect([piece.rx, piece.ry]).toEqual([whole.rx, whole.ry]);
    expect(piece.runs.every(({ q }) => piece.y0 + (q + 1) * piece.ry <= 0)).toBe(true);
    expect(piece.runs.length).toBeGreaterThan(whole.runs.length * 0.4);
  });

  it('joins the squares of a rib into one bar', () => {
    const { runs } = plan({ pattern: 'ribs' });
    expect(Math.max(...runs.map(({ length }) => length))).toBeGreaterThan(10);
    expect(runs.reduce((sum, { length }) => sum + length, 0)).toBe(plan().runs.length);
  });
});

describe('reliefSolid', () => {
  const patterns: TexturePattern[] = ['diamond', 'ribs'];
  const cases = patterns.flatMap((pattern) => [
    { name: `${pattern}, clear floor`, over: { pattern } },
    { name: `${pattern}, obstacles`, over: { pattern, obstacles: [post, slab] } },
    { name: `${pattern}, one row`, over: { pattern, outline: rect(0, 0, 40, 7.5) } },
    {
      name: `${pattern}, angled side`,
      over: { pattern, outline: [...rect(-19, -40, 2, 40).slice(0, 2), [14, 40], [-19, 40]] },
    },
  ]) as { name: string; over: Partial<ReliefSpec> }[];

  it.each(cases)('is closed, and has the volume that it reports: $name', ({ over }) => {
    const found = plan(over);
    const solid = reliefSolid([{ plan: found, heights: HEIGHTS }]);
    expect(openEdges(solid)).toBe(0);
    const buried = found.runs.reduce((n, { length }) => n + length, 0) * 2 * found.rx * found.ry;
    expect(volume(solid)).toBeCloseTo(reliefVolume(found, 0.2, 1) + buried * 0.4, 3);
  });

  it('has no triangle without an area', () => {
    const solid = reliefSolid([
      { plan: plan({ pattern: 'ribs', obstacles: [post, slab] }), heights: HEIGHTS },
    ]);
    const least = Math.min(
      ...triangles(solid).map((ids) => {
        const [a, b, c] = ids.map((id) => solid.points[id]);
        const [u, v] = [b.map((n, i) => n - a[i]), c.map((n, i) => n - a[i])];
        return Math.hypot(
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0]
        );
      })
    );
    expect(least).toBeGreaterThan(0.05);
  });
});
