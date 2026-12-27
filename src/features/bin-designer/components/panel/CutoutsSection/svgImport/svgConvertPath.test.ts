import { afterEach, describe, it, expect, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';
import { convertPath } from './svgConvertPath';
import { IDENTITY, type Matrix } from '@/shared/utils/svg';
import type { ViewBox } from './types';
import { MAX_CUTOUT_HOLES, type PathPoint } from '@/features/bin-designer/types';
import { EdgeGrid } from '@/shared/utils/outlineSegments';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import { polygonArea } from '@/shared/utils/polygon';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const VIEW_BOX: ViewBox = { minX: 0, minY: 0, width: 100, height: 100 };

function makePath(d: string): Element {
  const el = document.createElement('path');
  el.setAttribute('d', d);
  return el;
}

// ─── convertPath ─────────────────────────────────────────────────────────────

describe('convertPath', () => {
  it('returns null when the element has no d attribute', () => {
    const el = document.createElement('path');
    expect(convertPath(el, IDENTITY, VIEW_BOX)).toBeNull();
  });

  it('returns null for a move-only path (no drawable geometry)', () => {
    // "M 5 5" produces a contour with only 1 command — convertContour returns null
    expect(convertPath(makePath('M 5 5'), IDENTITY, VIEW_BOX)).toBeNull();
  });

  it('simple M L L Z triangle produces one path spec with 3 points', () => {
    const result = convertPath(makePath('M 10 10 L 90 10 L 50 80 Z'), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    expect(result![0].shape).toBe('path');
    expect(result![0].path).toHaveLength(3);
  });

  it('all path point coordinates are Number.isFinite', () => {
    const result = convertPath(makePath('M 0 0 L 10 0 L 5 10 Z'), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    const path = result![0].path;
    // Assert path exists/non-empty so the finite checks can't pass vacuously
    // (a path spec without a `path` array would otherwise skip the loop).
    expect(path).toBeDefined();
    expect(path?.length).toBeGreaterThan(0);
    for (const pt of path ?? []) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }
  });

  it('Y axis is flipped: M 10 10 maps to y = viewHeight - 10', () => {
    // transformPoint(10, 10, IDENTITY, {0,0,100,100}) → (10, 100-10) = (10, 90)
    const result = convertPath(makePath('M 10 10 L 90 10 L 50 80 Z'), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    const pt = result![0].path![0];
    expect(pt.x).toBeCloseTo(10, 5);
    expect(pt.y).toBeCloseTo(90, 5);
  });

  it('translate matrix shifts all path point x-coordinates by the translation', () => {
    const tx: Matrix = [1, 0, 0, 1, 20, 0];
    const base = convertPath(makePath('M 10 10 L 90 10 L 50 80 Z'), IDENTITY, VIEW_BOX);
    const shifted = convertPath(makePath('M 10 10 L 90 10 L 50 80 Z'), tx, VIEW_BOX);
    expect(base).not.toBeNull();
    expect(shifted).not.toBeNull();
    for (let i = 0; i < 3; i++) {
      expect(shifted![0].path![i].x).toBeCloseTo(base![0].path![i].x + 20, 5);
      // Y coordinates are unaffected by a pure x-translate
      expect(shifted![0].path![i].y).toBeCloseTo(base![0].path![i].y, 5);
    }
  });

  it('two M sub-paths produce two specs', () => {
    const d = 'M 0 0 L 10 0 L 5 10 Z M 20 0 L 30 0 L 25 10 Z';
    const result = convertPath(makePath(d), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    expect(result).toHaveLength(2);
    expect(result![0].shape).toBe('path');
    expect(result![1].shape).toBe('path');
  });

  it('C (cubic bezier) command adds handles to the adjacent path points', () => {
    // M 0 0 C 0 50 100 50 100 0 — a smooth arch
    const result = convertPath(makePath('M 0 0 C 0 50 100 50 100 0'), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    const path = result![0].path ?? [];
    expect(path.length).toBeGreaterThanOrEqual(2);
    const hasHandle = path.some((pt) => pt.handleOut !== null || pt.handleIn !== null);
    expect(hasHandle).toBe(true);
  });

  it('C command assigns correct handleOut on the preceding point', () => {
    // M 0 0 C 0 50 100 50 100 0
    // cp1=(0,50) in SVG → transformPoint → (0, 50) in cutout space
    // prev=(0,0) in SVG → transformPoint → (0, 100) in cutout space
    // handleOut.dx = 0-0=0, handleOut.dy = 50-100=-50
    const result = convertPath(makePath('M 0 0 C 0 50 100 50 100 0'), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    const pt0 = result![0].path![0];
    expect(pt0.handleOut).not.toBeNull();
    expect(pt0.handleOut!.dx).toBeCloseTo(0, 5);
    expect(pt0.handleOut!.dy).toBeCloseTo(-50, 5);
  });

  it.each([
    [
      'S',
      'M 0 50 C 0 20 40 20 40 50 S 80 80 80 50 Z',
      'M 0 50 C 0 20 40 20 40 50 C 40 80 80 80 80 50 Z',
    ],
    ['T', 'M 0 50 Q 20 10 40 50 T 80 50 Z', 'M 0 50 Q 20 10 40 50 Q 60 90 80 50 Z'],
    [
      'relative s',
      'm 0 50 c 0 -30 40 -30 40 0 s 40 30 40 0 z',
      'M 0 50 C 0 20 40 20 40 50 C 40 80 80 80 80 50 Z',
    ],
  ])('reads the smooth curve of %s as the curve it stands for', (_command, short, spelledOut) => {
    const path = convertPath(makePath(short), IDENTITY, VIEW_BOX);
    expect(path).not.toBeNull();
    expect(path).toEqual(convertPath(makePath(spelledOut), IDENTITY, VIEW_BOX));
  });

  it('Z deduplication: closing a path whose last point coincides with the first shrinks point count', () => {
    // Explicitly place the last point where the M is, so the closing anchor is a duplicate
    const withDup = 'M 0 0 L 10 0 L 5 10 L 0 0 Z';
    const result = convertPath(makePath(withDup), IDENTITY, VIEW_BOX);
    expect(result).not.toBeNull();
    // The duplicate endpoint at (0,0) should be removed; we should have 3 points, not 4
    expect(result![0].path).toHaveLength(3);
  });

  it('keeps the closing curve: a C ending on the start anchor lands as its handleIn', () => {
    // How every vector editor closes a curved shape. The final control point
    // (30,10) arrives at an anchor coincident with the M, which dedup drops —
    // the handle has to survive that or the closing span becomes a chord.
    const result = convertPath(
      makePath('M 0 0 C 10 0 20 0 30 0 C 30 10 10 10 0 0 Z'),
      IDENTITY,
      VIEW_BOX
    );
    const path = result?.[0].path;
    expect(path).toHaveLength(2);

    // cp2=(10,10) in SVG → (10, 90) flipped; anchor (0,0) → (0, 100).
    // Asserted as a whole so a dropped handle fails here rather than reading
    // as an absent-but-tolerated value.
    expect(path?.[0].handleIn).toEqual({
      dx: expect.closeTo(10, 5),
      dy: expect.closeTo(-10, 5),
    });
  });
});

describe('convertPath subpaths and fill rules', () => {
  // A 40 × 40 square with a 10 × 10 square inside it, both drawn clockwise.
  const SAME = 'M 0 0 L 40 0 L 40 40 L 0 40 Z M 15 15 L 25 15 L 25 25 L 15 25 Z';
  // The same, the inner one drawn the other way round.
  const OPPOSITE = 'M 0 0 L 40 0 L 40 40 L 0 40 Z M 15 15 L 15 25 L 25 25 L 25 15 Z';

  const withRule = (d: string, rule?: string, onParent = false): Element => {
    const el = makePath(d);
    if (rule && !onParent) el.setAttribute('fill-rule', rule);
    if (rule && onParent) {
      const g = document.createElement('g');
      g.setAttribute('style', `fill:black; fill-rule: ${rule}`);
      g.appendChild(el);
    }
    return el;
  };

  it('makes an inner subpath an island under evenodd', () => {
    const specs = convertPath(withRule(SAME, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(1);
    expect(specs?.[0].holes).toHaveLength(1);
    expect(specs?.[0].holes?.[0].map((p) => p.x).sort((a, b) => a - b)).toEqual([15, 15, 25, 25]);
  });

  it('reads the fill rule from a parent group style', () => {
    const specs = convertPath(withRule(SAME, 'evenodd', true), IDENTITY, VIEW_BOX);
    expect(specs?.[0].holes).toHaveLength(1);
  });

  it('makes a counter-wound inner subpath an island under nonzero', () => {
    const specs = convertPath(withRule(OPPOSITE), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(1);
    expect(specs?.[0].holes).toHaveLength(1);
  });

  it('keeps a same-wound inner subpath as a pocket of its own under nonzero', () => {
    const specs = convertPath(withRule(SAME), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(2);
    expect(specs?.every((s) => s.holes === undefined)).toBe(true);
  });

  // Starts inside the outline but runs out past its right edge.
  it('keeps a subpath that crosses the outline as a pocket of its own', () => {
    const d = 'M 0 0 L 40 0 L 40 40 L 0 40 Z M 30 15 L 50 15 L 50 25 L 30 25 Z';
    const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(2);
    expect(specs?.every((s) => s.holes === undefined)).toBe(true);
  });

  // Every corner of the bar sits inside the U, but its middle crosses the notch.
  it('keeps a subpath that crosses a concave outline as a pocket of its own', () => {
    const d = 'M 0 0 L 10 0 L 10 10 L 7 10 L 7 3 L 3 3 L 3 10 L 0 10 Z M 1 5 L 9 5 L 9 6 L 1 6 Z';
    const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(2);
    expect(specs?.every((s) => s.holes === undefined)).toBe(true);
  });

  it('nests a detailed compound path quickly', () => {
    const ring = (r: number, n: number, ccw: boolean) =>
      Array.from({ length: n }, (_, k) => {
        const a = ((ccw ? -k : k) / n) * 2 * Math.PI;
        return `${k === 0 ? 'M' : 'L'} ${50 + r * Math.cos(a)} ${50 + r * Math.sin(a)}`;
      }).join(' ') + ' Z';
    const d = Array.from({ length: 100 }, (_, i) => ring(49 - i * 0.45, 200, i % 2 === 1)).join(
      ' '
    );
    const start = cpuTimeMs();
    const specs = convertPath(withRule(d), IDENTITY, VIEW_BOX);
    expect(cpuTimeMs() - start).toBeLessThan(timeBudget(3000));
    expect(specs?.length).toBeGreaterThan(0);
  });

  it('nests many rings that are all inside each other quickly', () => {
    const d = Array.from({ length: 1000 }, (_, i) => {
      const r = 49 - i * 0.045;
      return `M ${50 - r} 50 A ${r} ${r} 0 1 0 ${50 + r} 50 A ${r} ${r} 0 1 0 ${50 - r} 50 Z`;
    }).join(' ');
    const start = cpuTimeMs();
    const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(cpuTimeMs() - start).toBeLessThan(timeBudget(3000));
    expect(specs).toHaveLength(500);
    expect(specs?.every((s) => s.holes?.length === 1)).toBe(true);
  });

  it('counts every ring around a subpath when two of them cross', () => {
    const d = 'M 0 0 H 60 V 60 H 0 Z M 30 10 H 80 V 50 H 30 Z M 40 20 H 50 V 40 H 40 Z';
    const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(3);
    expect(specs?.every((s) => s.holes === undefined)).toBe(true);
  });

  // Windings +, +, -, -: filled 1, 2, 1, then 0 in the middle.
  it('keeps the centre of nested rings whose winding comes back to zero', () => {
    const cw = (a: number, b: number) => `M ${a} ${a} L ${b} ${a} L ${b} ${b} L ${a} ${b} Z`;
    const ccw = (a: number, b: number) => `M ${a} ${a} L ${a} ${b} L ${b} ${b} L ${b} ${a} Z`;
    const d = [cw(0, 80), cw(10, 70), ccw(20, 60), ccw(30, 50)].join(' ');
    const specs = convertPath(withRule(d), IDENTITY, VIEW_BOX) ?? [];
    // Every pocket around the middle keeps it, so none of them cuts it away.
    expect(specs.length).toBeGreaterThan(0);
    for (const spec of specs) {
      const xs = (spec.holes ?? []).flat().map((p) => p.x);
      expect(Math.min(...xs)).toBeCloseTo(30, 6);
      expect(Math.max(...xs)).toBeCloseTo(50, 6);
    }
  });

  it('keeps at most the cap of islands, the largest first', () => {
    const outline = 'M 0 0 L 100 0 L 100 100 L 0 100 Z';
    const islands = Array.from({ length: MAX_CUTOUT_HOLES + 1 }, (_, k) => {
      const x = 2 + (k % 9) * 11;
      const y = 2 + Math.floor(k / 9) * 11;
      const s = k === MAX_CUTOUT_HOLES ? 2 : 4;
      return `M ${x} ${y} L ${x + s} ${y} L ${x + s} ${y + s} L ${x} ${y + s} Z`;
    });
    const [spec] =
      convertPath(withRule([outline, ...islands].join(' '), 'evenodd'), IDENTITY, VIEW_BOX) ?? [];
    expect(spec.holes).toHaveLength(MAX_CUTOUT_HOLES);
    const smallest = Math.min(
      ...(spec.holes ?? []).map(
        (h) => Math.max(...h.map((p) => p.x)) - Math.min(...h.map((p) => p.x))
      )
    );
    expect(smallest).toBeCloseTo(4, 6);
  });

  it('makes a shape inside an island its own pocket again', () => {
    const d = `${SAME} M 18 18 L 22 18 L 22 22 L 18 22 Z`;
    const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
    expect(specs).toHaveLength(2);
    expect(specs?.filter((s) => s.holes)).toHaveLength(1);
  });

  describe('with an inner subpath that touches the outline', () => {
    const areaOf = (path: readonly PathPoint[] = []) => polygonArea(flattenPath(path, 0.001));
    const cutArea = (d: string, rule = 'evenodd'): number[] =>
      (convertPath(withRule(d, rule), IDENTITY, VIEW_BOX) ?? [])
        .map((s) => areaOf(s.path) - (s.holes ?? []).reduce((sum, h) => sum + areaOf(h), 0))
        .sort((a, b) => b - a);

    const OUTLINE = 'M 0 0 H 20 V 20 H 0 Z';
    const ON_EDGE = 'M 0 5 H 10 V 15 H 0 Z';

    it('takes a notch out of the outline', () => {
      const specs = convertPath(withRule(`${OUTLINE} ${ON_EDGE}`, 'evenodd'), IDENTITY, VIEW_BOX);
      expect(specs).toHaveLength(1);
      expect(specs?.[0].holes).toBeUndefined();
      expect(specs?.[0].path).toHaveLength(8);
      expect(cutArea(`${OUTLINE} ${ON_EDGE}`)).toEqual([expect.closeTo(300, 6)]);
    });

    it('takes the notch by winding under nonzero', () => {
      const against = 'M 0 5 V 15 H 10 V 5 Z';
      expect(cutArea(`${OUTLINE} ${against}`, 'nonzero')).toEqual([expect.closeTo(300, 6)]);
      expect(cutArea(`${OUTLINE} ${ON_EDGE}`, 'nonzero')).toHaveLength(2);
    });

    it.each([
      ['past', 'M -0.001 5 H 10 V 15 H -0.001 Z'],
      ['short of', 'M 0.001 5 H 10 V 15 H 0.001 Z'],
      ['across', 'M -0.001 5 H 10 V 15 H 0.001 Z'],
    ])('takes the notch when rounding leaves its edge %s the outline', (_, rounded) => {
      const specs = convertPath(withRule(`${OUTLINE} ${rounded}`, 'evenodd'), IDENTITY, VIEW_BOX);
      expect(specs).toHaveLength(1);
      expect(specs?.[0].holes).toBeUndefined();
      expect(specs?.[0].path).toHaveLength(8);
    });

    it('takes the notch where a corner meets the top of a curve', () => {
      const curve = 'M 0 10 Q 10 20 20 15 L 20 0 H 0 Z';
      const tooth = 'M 12 14 L 13.3333333333 16.6666666667 L 14 14 Z';
      const [whole] = cutArea(curve);
      expect(cutArea(`${curve} ${tooth}`)).toEqual([expect.closeTo(whole - 8 / 3, 1)]);
    });

    it('keeps the shape of an edge with too many curves to fit again', () => {
      const teeth = Array.from({ length: 150 }, (_, i) => `q 0.15 ${i % 2 ? -4 : -2} 0.3 0 h 0.1`);
      const comb = `M 0 10 ${teeth.join(' ')} V 40 H 0 Z`;
      const [whole] = cutArea(comb);
      const [notched, ...rest] = cutArea(`${comb} M 0 20 H 10 V 30 H 0 Z`);
      expect(rest).toEqual([]);
      expect(Math.abs(whole - 100 - notched)).toBeLessThan(0.5);
    });

    it('keeps an island that stands just clear of a curve, also beside a notch', () => {
      const disc = 'M 100 50 A 50 50 0 0 1 0 50 A 50 50 0 0 1 100 50 Z';
      const clear = 'M 99.739324 54.898754 L 85 60 V 50 Z';
      const notch = 'M 50 50 L 14.644661 14.644661 A 50 50 0 0 0 14.644661 85.355339 Z';
      const [spec, ...rest] =
        convertPath(withRule(`${disc} ${clear} ${notch}`, 'evenodd'), IDENTITY, VIEW_BOX) ?? [];
      expect(rest).toEqual([]);
      expect(spec.holes?.some((hole) => Math.abs(areaOf(hole) - 73.697) < 0.01)).toBe(true);
    });

    it.each([
      ['touches', '-0.075', 0.02],
      ['stands clear of', '-0.07', 0.015],
    ])('keeps a thin island under a slight curve when it %s the curve', (_, y, area) => {
      const bowed = 'M 0 0 Q 10 -0.2 20 0 V 20 H 0 Z';
      const thin = `M 5 ${y} L 4 -0.045 L 6 -0.065 Z`;
      const specs = convertPath(withRule(`${bowed} ${thin}`, 'evenodd'), IDENTITY, VIEW_BOX);
      expect(specs?.map((s) => s.holes?.map(areaOf))).toEqual([[expect.closeTo(area, 3)]]);
    });

    it('cuts two pockets when it runs from edge to edge', () => {
      expect(cutArea(`${OUTLINE} M 0 5 H 20 V 15 H 0 Z`)).toEqual([
        expect.closeTo(100, 6),
        expect.closeTo(100, 6),
      ]);
    });

    it('keeps the islands that stand clear, each in the pocket around it', () => {
      const across = 'M 0 5 H 20 V 15 H 0 Z';
      const specs = convertPath(
        withRule(`${OUTLINE} ${across} M 8 1 H 12 V 4 H 8 Z M 2 16 H 4 V 18 H 2 Z`, 'evenodd'),
        IDENTITY,
        VIEW_BOX
      );
      expect(specs?.map((s) => s.holes?.length)).toEqual([1, 1]);
      expect(cutArea(`${OUTLINE} ${ON_EDGE} M 14 8 H 17 V 12 H 14 Z`)).toEqual([
        expect.closeTo(288, 6),
      ]);
    });

    it('takes two islands that touch each other out as one', () => {
      expect(cutArea(`${OUTLINE} ${ON_EDGE} M 10 8 H 15 V 12 H 10 Z`)).toEqual([
        expect.closeTo(280, 6),
      ]);
    });

    it('cuts a shape again inside the notch', () => {
      expect(cutArea(`${OUTLINE} ${ON_EDGE} M 0 8 H 4 V 12 H 0 Z`)).toEqual([
        expect.closeTo(300, 6),
        expect.closeTo(16, 6),
      ]);
    });

    it('follows a curve that both subpaths run along, and keeps it a curve', () => {
      const disc = 'M 50 10 A 40 40 0 0 1 50 90 A 40 40 0 0 1 50 10 Z';
      const slice = 'M 50 50 L 78.284271 21.715729 A 40 40 0 0 1 78.284271 78.284271 Z';
      const [area, ...rest] = cutArea(`${disc} ${slice}`);
      expect(area / (Math.PI * 1600 * 0.75)).toBeCloseTo(1, 3);
      expect(rest).toEqual([]);
      const [spec] = convertPath(withRule(`${disc} ${slice}`, 'evenodd'), IDENTITY, VIEW_BOX) ?? [];
      expect(spec.path?.some((p) => p.handleOut !== null)).toBe(true);
      expect(spec.path?.length).toBeLessThan(20);
    });

    describe('and the contacts are too many or too tangled to cut', () => {
      afterEach(() => vi.restoreAllMocks());

      const around = (n: number, at: (k: number) => string): string =>
        `M${Array.from({ length: n }, (_, k) => at(k)).join('L')}Z`;
      const polar = (cx: number, cy: number, r: number, a: number): string =>
        `${(cx + r * Math.cos(a)).toFixed(3)} ${(cy + r * Math.sin(a)).toFixed(3)}`;

      it('leaves rings that cross to the edge test, not to a boolean for each pair', () => {
        const difference = vi.spyOn(polygonClipping, 'difference');
        const rings = Array.from({ length: 65 }, (_, i) => {
          const point = (k: number, r: number) =>
            polar(50, 50, r, i * 0.37 + (k / 16) * 2 * Math.PI);
          const lobes = Array.from(
            { length: 8 },
            (_lobe, k) => `Q${point(2 * k + 1, k % 2 ? 31 : 49)} ${point(2 * k + 2, 40 - i / 100)}`
          );
          return `M${point(0, 40 - i / 100)}${lobes.join('')}Z`;
        });
        const specs = convertPath(withRule(rings.join(''), 'evenodd'), IDENTITY, VIEW_BOX);
        expect(specs).toHaveLength(65);
        expect(difference.mock.calls.length).toBeLessThan(65);
      });

      it('keeps every ring a pocket of its own once the booleans take too many points', () => {
        const difference = vi.spyOn(polygonClipping, 'difference');
        const discs = Array.from({ length: 300 }, (_, i) => {
          const r = 45 - i / 10;
          return around(500, (k) => polar(5 + r, 50, r, Math.PI + (k / 500) * 2 * Math.PI));
        });
        const specs = convertPath(withRule(discs.join(''), 'evenodd'), IDENTITY, VIEW_BOX);
        expect(specs).toHaveLength(300);
        expect(difference.mock.calls.length).toBeLessThan(300);
      });

      // Islands on top of each other along the left edge, each with its own points there.
      const stacked = (n: number, points: number, shiftOf: (i: number) => number): string => {
        const island = (_: unknown, i: number) => {
          const ys = Array.from(
            { length: points },
            (_point, k) => `V${(95 - ((k + shiftOf(i)) / points) * 90).toFixed(4)}`
          );
          return `M0 5H40V95H0${ys.join('')}Z`;
        };
        return `M0 0H100V100H0Z${Array.from({ length: n }, island).join('')}`;
      };
      const pointsTaken = (calls: readonly (readonly unknown[])[]): number =>
        calls.reduce((sum, rings) => sum + rings.flat(2).length, 0);

      it('gives a boolean a point that many islands share once for each ring', () => {
        const difference = vi.spyOn(polygonClipping, 'difference');
        const d = stacked(100, 100, (i) => (i % 2 ? 0.25 : 0.75));
        expect(cutArea(d)).toEqual([expect.closeTo(6400, 6)]);
        expect(pointsTaken(difference.mock.calls)).toBeLessThan(50_000);
      });

      it('counts the points that the islands put on the edges of each other', () => {
        const difference = vi.spyOn(polygonClipping, 'difference');
        const d = stacked(100, 40, (i) => (i + 0.5) / 100);
        const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
        expect(specs).toHaveLength(101);
        expect(specs?.every((s) => s.holes === undefined)).toBe(true);
        expect(pointsTaken(difference.mock.calls)).toBeLessThan(200_000);
      });

      const gridLookups = (run: () => void): number => {
        const { collect } = EdgeGrid.prototype;
        let lookups = 0;
        EdgeGrid.prototype.collect = function (...args) {
          lookups++;
          collect.apply(this, args);
        };
        try {
          run();
        } finally {
          EdgeGrid.prototype.collect = collect;
        }
        return lookups;
      };

      it('stops before it compares each pair of a pile of detailed islands', () => {
        const d = stacked(499, 95, () => 0.5);
        const lookups = gridLookups(() => {
          expect(convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX)).toHaveLength(500);
        });
        expect(lookups).toBeLessThan(1_000_000);
      });

      it('does not compare the edges of a curved ring with one that it starts outside of', () => {
        const arches = Array.from({ length: 100 }, (_, i) => {
          const [r, inner] = [49 - i * 0.4, 48.8 - i * 0.4];
          return `M${50 + r} 50A${r} ${r} 0 0 1 ${50 - r} 50H${50 - inner}A${inner} ${inner} 0 0 0 ${50 + inner} 50Z`;
        });
        const lookups = gridLookups(() => {
          expect(cutArea(arches.join(''))).toHaveLength(100);
        });
        expect(lookups).toBeLessThan(10_000);
      });

      it('notches an edge with many detailed islands, each compared only with those near it', () => {
        const bites = Array.from({ length: 400 }, (_, i) =>
          around(60, (k) => polar(i / 4 + 0.125, 0, 0.1, (k / 59) * Math.PI))
        );
        const d = `M0 0H100V100H0Z${bites.join('')}`;
        const lookups = gridLookups(() => {
          expect(cutArea(d)).toEqual([expect.closeTo(10_000 - 400 * 0.0157, 0)]);
        });
        expect(lookups).toBeLessThan(1_000_000);
      });

      it('gives no boolean an island that crosses itself, also beside a notch', () => {
        const difference = vi.spyOn(polygonClipping, 'difference');
        const star = around(401, (k) =>
          polar(20, 20, 10, Math.PI + ((k * 200) / 401) * 2 * Math.PI)
        );
        const d = `M 0 0 H 40 V 40 H 0 Z M 0 10 H 10 V 30 H 0 Z ${star}`;
        const specs = convertPath(withRule(d, 'evenodd'), IDENTITY, VIEW_BOX);
        expect(specs?.map((s) => [areaOf(s.path), s.holes?.map((h) => h.length)])).toEqual([
          [1600, [401]],
          [200, undefined],
        ]);
        for (const rings of difference.mock.calls) expect(rings.flat(2).length).toBeLessThan(50);
      });

      it('keeps the ring a pocket of its own when the boolean fails', () => {
        const { difference } = polygonClipping;
        vi.spyOn(polygonClipping, 'difference').mockImplementation((...rings) => {
          const left = difference(...rings);
          if (left.length > 0) throw new Error('Unable to complete output ring');
          return left;
        });
        expect(cutArea(`${OUTLINE} ${ON_EDGE}`)).toEqual([
          expect.closeTo(400, 6),
          expect.closeTo(100, 6),
        ]);
      });
    });
  });
});
