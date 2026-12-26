import { describe, it, expect } from 'vitest';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';
import { convertPath } from './svgConvertPath';
import { IDENTITY, type Matrix } from '@/shared/utils/svg';
import type { ViewBox } from './types';
import { MAX_CUTOUT_HOLES } from '@/features/bin-designer/types';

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
});
