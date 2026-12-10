import { describe, it, expect } from 'vitest';
import type { PathPoint } from '@/shared/types/bin';
import {
  GaugeOverworked,
  InwardGauge,
  inwardDeviation,
  islandsApart,
  type CleanedRings,
  type GaugeWork,
} from './inwardDeviation';
import type { Region } from './mirror';
import type { Pt } from './runs';
import { timeBudget } from '@/test/timeBudget';

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

const box = (x0: number, y0: number, x1: number, y1: number): PathPoint[] => [
  corner(x0, y0),
  corner(x1, y0),
  corner(x1, y1),
  corner(x0, y1),
];

/** A dense square ring, a point every quarter millimetre, as a scan delivers one. */
function denseBox(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const corners = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % 4];
    const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.25);
    return Array.from({ length: n }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / n,
      y: a.y + ((b.y - a.y) * k) / n,
    }));
  });
}

/**
 * The work of one measure, which time follows, so that a busy runner fails no speed check.
 * Past `most` it stops, so that a check of a path gone slow fails at once.
 */
function spentOn(cleaned: CleanedRings, original: Region, most = Infinity): number {
  const work: GaugeWork = { spent: 0, most };
  try {
    new InwardGauge(original, work).measure(cleaned);
  } catch (error) {
    if (!(error instanceof GaugeOverworked)) throw error;
  }
  return work.spent;
}

describe('inwardDeviation', () => {
  const original = { outline: denseBox(0, 0, 20, 10), holes: [] };

  it('is zero for the same pocket and for a larger one', () => {
    expect(inwardDeviation({ path: box(0, 0, 20, 10), holes: [] }, original)).toBeLessThan(1e-9);
    expect(inwardDeviation({ path: box(-1, -1, 21, 11), holes: [] }, original)).toBe(0);
  });

  it('measures a pocket shrunk on one side by how far it shrank', () => {
    expect(inwardDeviation({ path: box(0, 0, 19.7, 10), holes: [] }, original)).toBeCloseTo(0.3, 6);
  });

  it('finds a notch that reaches into the pocket between its corners', () => {
    const notched = [
      corner(0, 0),
      corner(9, 0),
      corner(10, 0.4),
      corner(11, 0),
      corner(20, 0),
      corner(20, 10),
      corner(0, 10),
    ];
    expect(inwardDeviation({ path: notched, holes: [] }, original)).toBeCloseTo(0.4, 6);
  });

  it('counts an island that grows into the pocket, and not one that shrinks', () => {
    const holed = { outline: denseBox(0, 0, 20, 10), holes: [denseBox(8, 3, 12, 7)] };
    const grown = { path: box(0, 0, 20, 10), holes: [box(7.5, 3, 12, 7)] };
    const shrunk = { path: box(0, 0, 20, 10), holes: [box(8.5, 3.5, 11.5, 6.5)] };
    expect(inwardDeviation(grown, holed)).toBeCloseTo(0.5, 6);
    expect(inwardDeviation(shrunk, holed)).toBeLessThan(1e-9);
  });

  it('counts an island that appears inside the pocket away from its edges', () => {
    const cleaned = { path: box(0, 0, 20, 10), holes: [box(4, 4, 6, 6)] };
    expect(inwardDeviation(cleaned, original)).toBeGreaterThan(1);
  });

  it('finds a crossing narrower than the spacing of the points it measures at', () => {
    // A fin 0.005 mm wide on the original, and a slot 0.002 mm wide in the
    // cleaned pocket that cuts across it, both between measured points.
    const finned = {
      outline: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 5.008, y: 10 },
        { x: 5.008, y: 11 },
        { x: 5.003, y: 11 },
        { x: 5.003, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    const whole = box(-0.5, -0.5, 10.5, 11.5);
    const slotted = [
      corner(-0.5, -0.5),
      corner(10.5, -0.5),
      corner(10.5, 10.51),
      corner(4, 10.51),
      corner(4, 10.512),
      corner(10.5, 10.512),
      corner(10.5, 11.5),
      corner(-0.5, 11.5),
    ];
    expect(inwardDeviation({ path: whole, holes: [] }, finned)).toBe(0);
    const measured = inwardDeviation({ path: slotted, holes: [] }, finned);
    expect(measured).toBeGreaterThanOrEqual(0.001);
    expect(measured).toBeLessThanOrEqual(0.02);
  });

  it('counts a pocket that holds the original only in an island, edge on edge', () => {
    // The boundaries meet everywhere, but the original lies in the island.
    const square = {
      outline: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    const islanded = { path: box(-1, -1, 21, 11), holes: [box(0, 0, 20, 10)] };
    expect(inwardDeviation({ path: box(0, 0, 20, 10), holes: [] }, square)).toBeLessThan(1e-9);
    expect(inwardDeviation(islanded, square)).toBeGreaterThan(1e-3);
  });

  it('counts a short edge between two shared corners that cuts across the original', () => {
    // The original pokes 0.008 mm out between two corners the cleaned one
    // shares, closer together than the measured points.
    const spiked = {
      outline: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5.005, y: -0.008 },
        { x: 5.01, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    const cut = [
      corner(0, 0),
      corner(5, 0),
      corner(5.01, 0),
      corner(20, 0),
      corner(20, 10),
      corner(0, 10),
    ];
    expect(inwardDeviation({ path: cut, holes: [] }, spiked)).toBeGreaterThan(0.007);
  });

  it('measures a curve, not only its chords, where it bows into the pocket', () => {
    // The bottom edge bows up to an analytic peak 0.00064 mm above the
    // original's bottom, while chords at a coarse tolerance pass under it.
    const bowed: PathPoint[] = [
      { x: 0, y: 0, handleIn: null, handleOut: { dx: 20 / 3, dy: 1 }, symmetric: false },
      {
        x: 20,
        y: 0,
        handleIn: { dx: 40 / 3 - 20, dy: 0.3237735849 },
        handleOut: null,
        symmetric: false,
      },
      corner(20, 2),
      corner(0, 2),
    ];
    const above = {
      outline: [
        { x: 0, y: 0.5248386 },
        { x: 20, y: 0.5248386 },
        { x: 20, y: 2 },
        { x: 0, y: 2 },
      ],
      holes: [],
    };
    // The peak, from the cubic itself rather than from any flattening.
    let peak = 0;
    for (let i = 0; i <= 100_000; i++) {
      const t = i / 100_000;
      const y = 3 * (1 - t) ** 2 * t * 1 + 3 * (1 - t) * t ** 2 * 0.3237735849;
      peak = Math.max(peak, y);
    }
    const intrusion = peak - 0.5248386;
    expect(intrusion).toBeGreaterThan(0.0006);
    expect(inwardDeviation({ path: bowed, holes: [] }, above)).toBeGreaterThanOrEqual(intrusion);
  });

  it('measures a curve shorter than the spacing at which drawn points count as one', () => {
    // A cubic 0.02 mm long, from (10, 0) to (10.02, 0), whose bump rises past
    // a line the flattened points stay under.
    const tiny: PathPoint[] = [
      corner(0, 0),
      { x: 10, y: 0, handleIn: null, handleOut: { dx: 0.02 / 3, dy: 0.1 }, symmetric: false },
      {
        x: 10.02,
        y: 0,
        handleIn: { dx: -0.02 / 3, dy: 0.034 },
        handleOut: null,
        symmetric: false,
      },
      corner(20, 0),
      corner(20, 2),
      corner(0, 2),
    ];
    let peak = 0;
    for (let i = 0; i <= 100_000; i++) {
      const t = i / 100_000;
      peak = Math.max(peak, 3 * (1 - t) ** 2 * t * 0.1 + 3 * (1 - t) * t ** 2 * 0.034);
    }
    const line = 0.052902097;
    expect(peak - line).toBeGreaterThan(1e-4);
    const above = {
      outline: [
        { x: 0, y: line },
        { x: 20, y: line },
        { x: 20, y: 2 },
        { x: 0, y: 2 },
      ],
      holes: [],
    };
    expect(inwardDeviation({ path: tiny, holes: [] }, above)).toBeGreaterThanOrEqual(peak - line);
  });

  it('measures curves as the builder cuts them, where chords cut inside the curve', () => {
    // A circle of radius 10 drawn as four cubics, the standard approximation
    // that never dips inside the true circle; the dense original lies on it.
    const k = 0.5523 * 10;
    const circle: PathPoint[] = [
      { x: 10, y: 0, handleIn: { dx: 0, dy: -k }, handleOut: { dx: 0, dy: k }, symmetric: true },
      { x: 0, y: 10, handleIn: { dx: k, dy: 0 }, handleOut: { dx: -k, dy: 0 }, symmetric: true },
      { x: -10, y: 0, handleIn: { dx: 0, dy: k }, handleOut: { dx: 0, dy: -k }, symmetric: true },
      { x: 0, y: -10, handleIn: { dx: -k, dy: 0 }, handleOut: { dx: k, dy: 0 }, symmetric: true },
    ];
    const dense = Array.from({ length: 720 }, (_, i) => ({
      x: 10 * Math.cos((i * Math.PI) / 360),
      y: 10 * Math.sin((i * Math.PI) / 360),
    }));
    // Twelve chords a quarter turn sag 10 (1 - cos 3.75°) inside the circle.
    const sag = 10 * (1 - Math.cos((3.75 * Math.PI) / 180));
    const measured = inwardDeviation({ path: circle, holes: [] }, { outline: dense, holes: [] });
    expect(measured).toBeGreaterThan(0.8 * sag);
    expect(measured).toBeLessThan(1.2 * sag);
  });
});

describe('inwardDeviation, with islands that the cleaned pocket drops', () => {
  // A long pocket with eight islands, as a traced tray of tools gives one.
  const islands = Array.from({ length: 8 }, (_, k) => denseBox(20 + k * 35, 30, 30 + k * 35, 40));
  const original = { outline: denseBox(0, 0, 300, 70), holes: islands };
  // Dense rings, as a fitted outline flattens to, so the gauge's grid is fine.
  const rings = (ring: Pt[]) => ring.map((p) => corner(p.x, p.y));
  const kept = { path: rings(denseBox(0, 0, 300, 70)), holes: islands.map(rings) };
  const dropped = { path: rings(denseBox(0, 0, 300, 70)), holes: [] };

  it('reads a pocket that drops the islands as holding them, and a shortfall elsewhere in full', () => {
    expect(inwardDeviation(dropped, original)).toBeLessThan(1e-9);
    expect(inwardDeviation({ path: box(0, 0, 300, 68.5), holes: [] }, original)).toBeCloseTo(
      1.5,
      9
    );
  });

  // The samples of an island that the pocket drops lie deep inside it, far from any edge.
  it(
    'measures a pocket that drops the islands about as fast as one that keeps them',
    () => {
      const time = (cleaned: typeof kept) => {
        const start = performance.now();
        inwardDeviation(cleaned, original);
        return performance.now() - start;
      };
      time(kept);
      const keeping = Math.min(time(kept), time(kept));
      const dropping = Math.min(time(dropped), time(dropped));
      expect(dropping).toBeLessThan(4 * keeping + 50);
    },
    timeBudget(30_000)
  );
});

describe('inwardDeviation, with islands that do not sit apart inside the outline', () => {
  // Each case leaves no pocket over the original. The ray test reads these rings as the
  // search for the nearest edge does: 8, 5 and 8 mm from the edge that the original lies past.
  const original = { outline: denseBox(10, 10, 20, 20), holes: [] };
  const rings = (ring: Pt[]) => ring.map((p) => corner(p.x, p.y));
  const outline = rings(denseBox(0, 0, 30, 30));

  it('reads islands that overlap, nest or sit outside the outline as the plain search does', () => {
    const overlapping = [rings(denseBox(2, 2, 25, 28)), rings(denseBox(5, 2, 28, 28))];
    const nested = [rings(denseBox(2, 2, 28, 28)), rings(denseBox(5, 5, 25, 25))];
    expect(inwardDeviation({ path: outline, holes: overlapping }, original)).toBeCloseTo(8, 6);
    expect(inwardDeviation({ path: outline, holes: nested }, original)).toBeCloseTo(5, 6);
    expect(
      inwardDeviation(
        { path: rings(denseBox(40, 0, 70, 30)), holes: [rings(denseBox(2, 2, 28, 28))] },
        original
      )
    ).toBeCloseTo(8, 6);
  });
});

describe('inwardDeviation, with islands that the cleaned pocket shrinks', () => {
  // A ring with a point every `step` mm, so the gauge's cells come out about 4 steps wide.
  function fineBox(x0: number, y0: number, x1: number, y1: number, step: number): Pt[] {
    const corners = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    return corners.flatMap((a, i) => {
      const b = corners[(i + 1) % 4];
      const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step);
      return Array.from({ length: n }, (_, k) => ({
        x: a.x + ((b.x - a.x) * k) / n,
        y: a.y + ((b.y - a.y) * k) / n,
      }));
    });
  }
  const rings = (ring: Pt[]) => ring.map((p) => corner(p.x, p.y));
  const at = (k: number, grow: number) => {
    const [x, y] = [20 + (k % 16) * 16, 20 + Math.floor(k / 16) * 10];
    return fineBox(x - grow, y - grow, x + 4 + grow, y + 4 + grow, 0.0125);
  };
  const outline = fineBox(0, 0, 300, 70, 0.0125);
  const original = { outline, holes: Array.from({ length: 32 }, (_, k) => at(k, 0)) };
  const kept = { path: rings(outline), holes: original.holes.map(rings) };
  // Each island shrunk by half a millimetre, so each original island sample lies deep in the pocket.
  const shrunk = {
    path: rings(outline),
    holes: Array.from({ length: 32 }, (_, k) => rings(at(k, -0.5))),
  };

  it('reads them as holding the original', () => {
    expect(inwardDeviation(shrunk, original)).toBeLessThan(1e-9);
  });

  it(
    'measures them about as fast as islands that it keeps',
    () => {
      const time = (cleaned: typeof kept) => {
        const start = performance.now();
        inwardDeviation(cleaned, original);
        return performance.now() - start;
      };
      time(kept);
      const keeping = Math.min(time(kept), time(kept));
      const shrinking = Math.min(time(shrunk), time(shrunk));
      expect(shrinking).toBeLessThan(4 * keeping + 50);
    },
    timeBudget(30_000)
  );
});

describe('inwardDeviation, with the slow cases of its grid', () => {
  const rings = (ring: Pt[]) => ring.map((p) => corner(p.x, p.y));

  // Dense round islands make the cells small, and a long edge at a slant crosses many of them.
  it(
    'measures a pocket turned 45 degrees about as fast as one that is square',
    () => {
      const turned =
        (deg: number) =>
        (p: Pt): Pt => {
          const a = (deg * Math.PI) / 180;
          const [x, y] = [p.x - 100, p.y - 100];
          return {
            x: 100 + x * Math.cos(a) - y * Math.sin(a),
            y: 100 + x * Math.sin(a) + y * Math.cos(a),
          };
        };
      const island = (cx: number, cy: number) =>
        Array.from({ length: 1500 }, (_, i) => {
          const t = (2 * Math.PI * i) / 1500;
          return { x: cx + Math.cos(t), y: cy + Math.sin(t) };
        });
      const pocketAt = (deg: number) => {
        const outline = [
          { x: 25, y: 25 },
          { x: 175, y: 25 },
          { x: 175, y: 175 },
          { x: 25, y: 175 },
        ].map(turned(deg));
        const holes = Array.from({ length: 40 }, (_, k) =>
          island(40 + (k % 8) * 15, 60 + Math.floor(k / 8) * 15).map(turned(deg))
        );
        return {
          original: { outline, holes } as Region,
          cleaned: { path: rings(outline), holes: holes.map(rings) },
        };
      };
      const square = pocketAt(0);
      const slanted = pocketAt(45);
      // 1.03 times the square's; a box of each whole edge, not of its pieces, makes it 3.5.
      const most = 2 * spentOn(square.cleaned, square.original);
      expect(spentOn(slanted.cleaned, slanted.original, most)).toBeLessThan(most);
    },
    timeBudget(30_000)
  );

  // An island that the cleanup shrinks deep puts its samples far outside the original pocket.
  it(
    'measures an island shrunk by 5 mm about as fast as one that it keeps',
    () => {
      const box = (x0: number, y0: number, x1: number, y1: number) =>
        Array.from({ length: 4000 }, (_, i) => {
          const side = Math.floor(i / 1000);
          const t = (i % 1000) / 1000;
          const [a, b] = [
            [
              { x: x0, y: y0 },
              { x: x1, y: y0 },
            ],
            [
              { x: x1, y: y0 },
              { x: x1, y: y1 },
            ],
            [
              { x: x1, y: y1 },
              { x: x0, y: y1 },
            ],
            [
              { x: x0, y: y1 },
              { x: x0, y: y0 },
            ],
          ][side];
          return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        });
      const outline = box(0, 0, 80, 60);
      const original: Region = { outline, holes: [box(15, 15, 65, 45)] };
      const kept = { path: rings(outline), holes: [rings(box(15, 15, 65, 45))] };
      const shrunk = { path: rings(outline), holes: [rings(box(20, 20, 60, 40))] };
      expect(inwardDeviation(shrunk, original)).toBeLessThan(1e-9);
      // 3.4 times the kept island's; searching out to the edge, not stopping deep outside, makes it 43.
      const most = 5 * spentOn(kept, original);
      expect(spentOn(shrunk, original, most)).toBeLessThan(most);
    },
    timeBudget(30_000)
  );
});

describe('inwardDeviation, with a shortfall on one side and islands that it drops', () => {
  // The samples of each dropped island lie deep in the pocket, while a notch elsewhere falls 3 mm short.
  function fine(corners: Pt[]): Pt[] {
    return corners.flatMap((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.0125));
      return Array.from({ length: n }, (_, k) => ({
        x: a.x + ((b.x - a.x) * k) / n,
        y: a.y + ((b.y - a.y) * k) / n,
      }));
    });
  }
  const fineBox = (x0: number, y0: number, x1: number, y1: number) =>
    fine([
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ]);
  const rings = (ring: Pt[]) => ring.map((p) => corner(p.x, p.y));
  const original = {
    outline: fineBox(0, 0, 150, 60),
    holes: Array.from({ length: 24 }, (_, k) => {
      const [x, y] = [15 + (k % 12) * 10, 20 + Math.floor(k / 12) * 15];
      return fineBox(x, y, x + 3, y + 3);
    }),
  };

  it(
    'reads the shortfall, and measures as fast as with none',
    () => {
      const notched = {
        path: rings(
          fine([
            { x: 0, y: 0 },
            { x: 150, y: 0 },
            { x: 150, y: 60 },
            { x: 79, y: 60 },
            { x: 79, y: 57 },
            { x: 71, y: 57 },
            { x: 71, y: 60 },
            { x: 0, y: 60 },
          ])
        ),
        holes: [],
      };
      const whole = { path: rings(fineBox(0, 0, 150, 60)), holes: [] };
      expect(inwardDeviation(notched, original)).toBeCloseTo(3, 6);
      // 1.85 times the whole's; letting the shortfall end the dropped islands' early stop
      // makes it past 3.
      const most = 3 * spentOn(whole, original);
      expect(spentOn(notched, original, most)).toBeLessThan(most);
    },
    timeBudget(30_000)
  );
});

describe('islandsApart', () => {
  const pts = (...xy: [number, number][]): Pt[] => xy.map(([x, y]) => ({ x, y }));
  const outline = pts([0, 0], [100, 0], [100, 100], [0, 100]);

  it('passes islands that lie inside the outline and apart', () => {
    const holes = [pts([20, 20], [40, 20], [40, 40], [20, 40]), pts([60, 60], [80, 60], [80, 80])];
    expect(islandsApart({ outline, holes })).toBe(true);
  });

  it.each([
    ['crosses the outline', [pts([90, 40], [110, 45], [90, 60])]],
    [
      'leaves through two corners on the outline',
      [pts([90, 40], [100, 45], [110, 50], [100, 55], [90, 60])],
    ],
    ['has an edge on the outline', [pts([90, 40], [100, 40], [100, 60], [90, 60])]],
    ['lies outside, touching at its first corner', [pts([100, 50], [110, 45], [110, 55])]],
    ['touches an outline corner', [pts([100, 100], [90, 95], [95, 90])]],
    [
      'overlaps another along shared lines',
      [pts([20, 20], [40, 20], [40, 40], [20, 40]), pts([30, 20], [50, 20], [50, 40], [30, 40])],
    ],
    [
      'lies inside another',
      [pts([20, 20], [60, 20], [60, 60], [20, 60]), pts([30, 30], [40, 30], [40, 40])],
    ],
  ])('refuses an island that %s', (_name, holes) => {
    expect(islandsApart({ outline, holes })).toBe(false);
  });
});

describe('the work of a gauge', () => {
  const original: Region = { outline: denseBox(0, 0, 40, 30), holes: [denseBox(10, 10, 20, 20)] };
  const cleaned = { path: box(-0.2, -0.2, 40.2, 30.2), holes: [box(10.2, 10.2, 19.8, 19.8)] };
  const spentOn = (run: (work: GaugeWork) => void): number => {
    const work: GaugeWork = { spent: 0, most: Infinity };
    run(work);
    return work.spent;
  };
  const measure = (work: GaugeWork) => new InwardGauge(original, work).measure(cleaned);

  it('counts the same work on each run, and more for a second measure', () => {
    const once = spentOn(measure);
    expect(once).toBeGreaterThan(0);
    expect(spentOn(measure)).toBe(once);
    const twice = spentOn((work) => {
      const gauge = new InwardGauge(original, work);
      gauge.measure(cleaned);
      gauge.measure(cleaned);
    });
    expect(twice).toBe(2 * once);
  });

  it('stops a measure when its work passes the most, within one cell of it', () => {
    const most = Math.floor(spentOn(measure) / 2);
    const work: GaugeWork = { spent: 0, most };
    expect(() => measure(work)).toThrow(GaugeOverworked);
    expect(work.spent).toBeGreaterThan(most);
    // One read charges its cell and the edges in it.
    expect(work.spent).toBeLessThan(most + 100);
  });

  it('charges a cell with no edge in it, so a long search costs what it takes', () => {
    const dense: Region = { outline: denseBox(0, 0, 40, 30), holes: [] };
    const spent = (inset: number) =>
      spentOn((work) =>
        new InwardGauge(dense, work).measure({
          path: box(inset, inset, 40 - inset, 30 - inset),
          holes: [],
        })
      );
    // Each point of the original searches 12 mm of empty cells for the nearest edge.
    expect(spent(12)).toBeGreaterThan(4 * spent(0.2));
  });

  it('charges the test of the islands to the same work', () => {
    const apart = spentOn((work) => islandsApart(original, work));
    expect(apart).toBeGreaterThan(0);
    const work: GaugeWork = { spent: 0, most: apart - 1 };
    expect(() => islandsApart(original, work)).toThrow(GaugeOverworked);
  });

  it('measures the same with a count as with none', () => {
    const work: GaugeWork = { spent: 0, most: Infinity };
    const tight = { path: box(0.3, 0, 40, 30), holes: [] };
    expect(new InwardGauge(original, work).measure(tight)).toBe(inwardDeviation(tight, original));
  });
});
