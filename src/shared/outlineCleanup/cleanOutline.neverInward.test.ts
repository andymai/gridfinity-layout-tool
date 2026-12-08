import { describe, it, expect } from 'vitest';
import type { PathPoint } from '@/shared/types/bin';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { cuttablePolyline, flattenPathToPolyline } from '@/shared/utils/pathCutoutOutline';
import { flattenPath } from '@/shared/utils/pathGeometryBezier';
import {
  cleanOutline,
  NO_CLEANUP,
  type CleanedOutline,
  type CleanupSettings,
} from './cleanOutline';
import { GaugeOverworked, inwardDeviation, type GaugeWork } from './inwardDeviation';
import { mirrorAxis, type Region } from './mirror';
import type { Pt } from './runs';
import { handMadeOutlines, tracedOutlines } from './testing/cleanupFixtures';
import { timeBudget } from '@/test/timeBudget';

/** What still counts as no inward deviation at all, in mm: rounding, not a fit. */
const NONE_MM = 1e-3;

const OUTLINES: [string, Region][] = [...tracedOutlines(), ...handMadeOutlines()];

/** Every fit the controls can ask for, rounding and mirroring aside. */
const FITS: CleanupSettings[] = [0, 0.1, 0.3, 0.5, 1, 2].flatMap((simplify) =>
  [false, true].flatMap((curves) =>
    [false, true].map((straighten) => ({ ...NO_CLEANUP, simplify, curves, straighten }))
  )
);

const corners = (ring: readonly Pt[]): PathPoint[] =>
  ring.map((p) => ({ x: p.x, y: p.y, handleIn: null, handleOut: null, symmetric: false }));

/** How far, in mm, the cleaned pocket reaches outside the original. */
function outwardDeviation(cleaned: CleanedOutline, original: Region): number {
  return inwardDeviation(
    { path: corners(original.outline), holes: original.holes.map(corners) },
    {
      outline: flattenPath(cleaned.path, 0.002),
      holes: cleaned.holes.map((h) => flattenPath(h, 0.002)),
    }
  );
}

/** No ring crosses itself, as drawn or as the builder cuts it. */
const simple = (cleaned: CleanedOutline): boolean =>
  [cleaned.path, ...cleaned.holes].every(
    (ring) => !polylineCrosses(flattenPath(ring)) && cuttablePolyline(ring) !== null
  );

/**
 * Each outline cleaned once per setting, by default and holding the
 * original, each on first use: a test that reads only the default fits never
 * pays for every hold at once.
 */
const cleanings = new Map<string, CleanedOutline | null>();
function cleanedOnce(name: string, region: Region, settings: CleanupSettings) {
  const key = `${name}|${JSON.stringify(settings)}`;
  if (!cleanings.has(key)) cleanings.set(key, cleanOutline(region, settings));
  return cleanings.get(key) ?? null;
}
function cleaned(name: string, region: Region, settings: CleanupSettings) {
  return {
    get plain() {
      return cleanedOnce(name, region, settings);
    },
    get held() {
      return cleanedOnce(name, region, { ...settings, neverInward: true });
    },
  };
}

/** Points along each cubic of a ring, from the curve's own formula, at most 0.005 mm apart. */
function curvePoints(ring: readonly PathPoint[]): Pt[] {
  const out: Pt[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const c1 = { x: a.x + (a.handleOut?.dx ?? 0), y: a.y + (a.handleOut?.dy ?? 0) };
    const c2 = { x: b.x + (b.handleIn?.dx ?? 0), y: b.y + (b.handleIn?.dy ?? 0) };
    const reach = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y);
    const n = Math.max(1, Math.ceil((reach + Math.hypot(b.x - c2.x, b.y - c2.y)) / 0.005));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const u = 1 - t;
      out.push({
        x: u ** 3 * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * b.x,
        y: u ** 3 * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * b.y,
      });
    }
  });
  return out;
}

function inRing(p: Pt, ring: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function toRing(p: Pt, ring: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
}

/**
 * The shortfall found by brute force, apart from `inwardDeviation`: each
 * point of the original against the cleaned rings drawn from the cubics'
 * own formula and as the builder cuts them, by ray casting, and each point of
 * those rings against the original.
 */
function bruteShortfall(held: CleanedOutline, original: Region): number {
  const inPocket = (p: Pt, rings: readonly (readonly Pt[])[]) =>
    inRing(p, rings[0]) && !rings.slice(1).some((hole) => inRing(p, hole));
  const originalRings = [original.outline, ...original.holes];
  const near = (p: Pt, rings: readonly (readonly Pt[])[]) =>
    Math.min(...rings.map((ring) => toRing(p, ring)));
  let worst = 0;
  for (const flatten of [curvePoints, flattenPathToPolyline]) {
    const rings = [held.path, ...held.holes].map((ring) => flatten(ring));
    for (const p of originalRings.flat()) {
      if (!inPocket(p, rings)) worst = Math.max(worst, near(p, rings));
    }
    for (const q of rings.flat()) {
      if (inPocket(q, originalRings)) worst = Math.max(worst, near(q, originalRings));
    }
  }
  return worst;
}

describe('cleanOutline, never inward', () => {
  it(
    'strays inside the original by default, so the tests below can fail',
    () => {
      let worst = 0;
      for (const [name, region] of OUTLINES) {
        for (const settings of FITS) {
          const { plain } = cleaned(name, region, settings);
          if (plain) worst = Math.max(worst, inwardDeviation(plain, region));
        }
      }
      expect(worst).toBeGreaterThan(0.5);
    },
    timeBudget(30_000)
  );

  describe.each(OUTLINES)('on %s', (name, region) => {
    it.each(FITS)(
      'holds the whole original at simplify $simplify, curves $curves, straighten $straighten',
      (settings) => {
        const { plain, held } = cleaned(name, region, settings);
        // A fit that crosses itself has no inside to hold anything; one that
        // does not, holding the original, does not either.
        if (plain && simple(plain)) expect(held).not.toBeNull();
        if (!held) return;
        expect(simple(held)).toBe(true);
        expect(inwardDeviation(held, region)).toBeLessThan(NONE_MM);
      }
    );

    // Squaring a slanted edge leaves a wedge as wide as the slant, so only
    // fits that square nothing have a bound: the push takes up what the fit
    // fell short, and a spike's tip, which reaches out further, is capped.
    it('grows the pocket by little more than the simplify setting, unless edges are squared', () => {
      for (const settings of FITS.filter((s) => !s.straighten)) {
        const { held } = cleaned(name, region, settings);
        if (!held) continue;
        expect(outwardDeviation(held, region)).toBeLessThan(settings.simplify + 0.75);
      }
    });
  });

  // A check that shares no code with the gauge, on a spread of fits.
  it.each(OUTLINES)(
    'holds %s by a brute-force check from the curves themselves',
    (name, region) => {
      const spread = FITS.filter(
        (s) =>
          (s.simplify === 0.1 && s.curves && !s.straighten) ||
          (s.simplify === 0.5 && !s.curves && !s.straighten) ||
          (s.simplify === 1 && s.curves && s.straighten) ||
          (s.simplify === 2 && s.curves && !s.straighten)
      );
      for (const settings of spread) {
        const { held } = cleaned(name, region, settings);
        if (held) expect(bruteShortfall(held, region)).toBeLessThan(NONE_MM);
      }
    }
  );

  it('holds the original through rounding', () => {
    const rounded: CleanupSettings = {
      ...NO_CLEANUP,
      simplify: 0.3,
      curves: true,
      straighten: true,
      roundInside: 2,
      neverInward: true,
    };
    for (const [, region] of OUTLINES.slice(0, 4)) {
      const held = cleanOutline(region, rounded);
      if (!held) throw new Error('nothing left');
      expect(inwardDeviation(held, region)).toBeLessThan(NONE_MM);
    }
  });

  // Keeping one half would cut into the other, so the mirror holds both the
  // original and its mirror image, whichever half the setting names: every
  // half on the first outline, the low half on the rest.
  it.each(OUTLINES.slice(0, 4).map(([name, region], i) => [name, region, i] as const))(
    'mirrors %s to a pocket that holds the original and its mirror image',
    (_name, region, i) => {
      const axis = mirrorAxis(region.outline, 'detected');
      const c = Math.cos(2 * axis.angle);
      const s2 = Math.sin(2 * axis.angle);
      const reflect = (ring: readonly Pt[]) =>
        ring.map((p) => {
          const dx = p.x - axis.origin.x;
          const dy = p.y - axis.origin.y;
          return { x: axis.origin.x + dx * c + dy * s2, y: axis.origin.y + dx * s2 - dy * c };
        });
      const mirrored = { outline: reflect(region.outline), holes: region.holes.map(reflect) };
      const keeps = i === 0 ? (['low', 'high', 'average'] as const) : (['low'] as const);
      for (const keep of keeps) {
        const held = cleanOutline(region, {
          ...NO_CLEANUP,
          simplify: 0.3,
          curves: true,
          mirror: { axis: 'detected', keep },
          neverInward: true,
        });
        if (!held) throw new Error('nothing left');
        expect(inwardDeviation(held, region)).toBeLessThan(NONE_MM);
        expect(inwardDeviation(held, mirrored)).toBeLessThan(NONE_MM);
      }
    }
  );

  it('keeps today’s fit when the option is off', () => {
    const [, region] = OUTLINES[0];
    const settings = { ...NO_CLEANUP, simplify: 0.5, curves: true };
    expect(cleanOutline(region, { ...settings, neverInward: false })).toEqual(
      cleanOutline(region, settings)
    );
  });

  it('stops its search for a hold when the work passes the most, and counts the same each time', () => {
    // Teeth 0.15 mm thick: no fit at this simplify holds them, so the search runs to its last push.
    const teeth = Array.from({ length: 15 }, (_, t) => {
      const x = 30 + t * 0.3;
      return [
        { x, y: 30 },
        { x, y: 38 },
        { x: x + 0.15, y: 38 },
        { x: x + 0.15, y: 30 },
      ];
    }).flat();
    const comb: Region = {
      outline: [...teeth, { x: 34.5, y: 30 }, { x: 34.5, y: 25 }, { x: 30, y: 25 }],
      holes: [],
    };
    const settings = { ...NO_CLEANUP, simplify: 0.3, neverInward: true };
    const whole: GaugeWork = { spent: 0, most: Infinity };
    expect(cleanOutline(comb, settings, 0, undefined, whole)).toBeNull();
    const most = Math.floor(whole.spent / 3);
    const work: GaugeWork = { spent: 0, most };
    expect(() => cleanOutline(comb, settings, 0, undefined, work)).toThrow(GaugeOverworked);
    expect(work.spent).toBeGreaterThan(most);
    // One read charges its cell and the edges in it.
    expect(work.spent).toBeLessThan(most + 1000);
    const second: GaugeWork = { spent: 0, most: Infinity };
    cleanOutline(comb, settings, 0, undefined, second);
    expect(second.spent).toBe(whole.spent);
  });
});
