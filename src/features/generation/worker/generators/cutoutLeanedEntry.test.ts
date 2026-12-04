// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { box, getBounds, intersect, measureVolume, rotate, unwrap } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { buildLeanedEntryTool } from './cutoutLeanedEntry';
import type { LeanedEntryTool } from './cutoutLeanedEntry';
import { polylineContour, roundedRectContour } from './cutoutEntryContour';
import { regularPolygonPoints } from '@/shared/utils/cutoutPolygon';

beforeAll(async () => {
  const { initBrepjs } = await import('./__kernel-tests__/wasmInit');
  await initBrepjs();
}, 60_000);

const WIDTH = 12;
const DEPTH = 10;
const FLARE = 2;
const CUT_DEPTH = 14;
const RIM_X = WIDTH / 2 + FLARE;

const rectangle = (): LeanedEntryTool['sections'] => ({
  contour: (fraction, yScale) => {
    const grow = fraction * FLARE;
    return roundedRectContour(WIDTH + 2 * grow, DEPTH + 2 * grow * yScale, 0.5 + grow);
  },
  rimReach: DEPTH / 2 + FLARE,
  rimHalfWidth: RIM_X,
});

const tool = (over: Partial<LeanedEntryTool> = {}): LeanedEntryTool => ({
  sections: rectangle(),
  leanDeg: 40,
  cutDepth: CUT_DEPTH,
  flare: FLARE,
  profile: 'chamfer',
  ...over,
});

function volumeOf(shape: Shape3D): number {
  const volume = measureVolume(shape);
  if (!volume.ok) throw new Error('measureVolume failed');
  return volume.value;
}

/** The tool as the caller leans it, cut to a horizontal slab at `z`. */
function sliceAt(built: Shape3D, leanDeg: number, z: number) {
  const leaned = rotate(built, leanDeg, { at: [0, 0, CUT_DEPTH], axis: [1, 0, 0] });
  const slab = box(200, 200, 0.04, { at: [0, 0, z] });
  const slice = unwrap(intersect(leaned, slab));
  try {
    return getBounds(slice);
  } finally {
    leaned.delete();
    slab.delete();
    slice.delete();
  }
}

/** Whether the leaned tool takes in the point (x, y, z), so the pocket is open there. */
function opensAt(built: Shape3D, leanDeg: number, cutDepth: number, at: [number, number, number]) {
  const leaned = rotate(built, leanDeg, { at: [0, 0, cutDepth], axis: [1, 0, 0] });
  const probe = box(0.02, 0.02, 0.02, { at });
  const met = unwrap(intersect(leaned, probe));
  try {
    return measureVolume(met).ok && volumeOf(met) > 1e-7;
  } finally {
    leaned.delete();
    probe.delete();
    met.delete();
  }
}

/** A slot that opens across the lean, `gap` mm high, in a 20 mm square. */
const slot = (gap: number): LeanedEntryTool['sections'] => ({
  contour: () =>
    polylineContour([
      { x: -10, y: -10 },
      { x: 10, y: -10 },
      { x: 10, y: -gap / 2 },
      { x: -5, y: -gap / 2 },
      { x: -5, y: gap / 2 },
      { x: 10, y: gap / 2 },
      { x: 10, y: 10 },
      { x: -10, y: 10 },
    ]),
  rimReach: 10,
  rimHalfWidth: 10,
});

describe('buildLeanedEntryTool', () => {
  const lean = 40;
  const cos = Math.cos((lean * Math.PI) / 180);
  const tan = Math.tan((lean * Math.PI) / 180);

  it('opens the surface one edge width past the wall on every side', () => {
    const built = buildLeanedEntryTool(tool());
    try {
      const b = sliceAt(built, lean, CUT_DEPTH);
      expect(b.xMax).toBeCloseTo(RIM_X, 1);
      expect(b.xMin).toBeCloseTo(-RIM_X, 1);
      expect(b.yMax).toBeCloseTo(DEPTH / 2 / cos + FLARE * tan + FLARE, 1);
      expect(b.yMin).toBeCloseTo(-(DEPTH / 2 / cos + FLARE), 1);
    } finally {
      built.delete();
    }
  });

  it('stands the wall upright under the edge on the side it leans toward', () => {
    // The overhang there meets the surface at 90° less the lean. Upright for
    // one edge width, it meets it square, so the edge cuts a corner that a
    // straight pocket would have. The other side keeps the lean.
    const built = buildLeanedEntryTool(tool());
    try {
      for (const below of [0.5, 1, 1.5]) {
        const b = sliceAt(built, lean, CUT_DEPTH - below);
        expect(b.yMax).toBeCloseTo(DEPTH / 2 / cos + FLARE * tan + FLARE - below, 1);
        expect(b.yMin).toBeCloseTo(-(DEPTH / 2 / cos) + below * tan - (FLARE - below), 1);
      }
      const wall = sliceAt(built, lean, CUT_DEPTH - 3);
      expect(wall.yMax).toBeCloseTo(DEPTH / 2 / cos + 3 * tan, 1);
    } finally {
      built.delete();
    }
  });

  it('stands it up on the other side for a lean the other way', () => {
    const built = buildLeanedEntryTool(tool({ leanDeg: -lean }));
    try {
      const b = sliceAt(built, -lean, CUT_DEPTH - 1);
      expect(b.yMin).toBeCloseTo(-(DEPTH / 2 / cos + FLARE * tan + FLARE - 1), 1);
      expect(b.yMax).toBeCloseTo(DEPTH / 2 / cos - tan + (FLARE - 1), 1);
    } finally {
      built.delete();
    }
  });

  it('opens one hole when the upright wall stands farther along the lean than the rim reaches', () => {
    // 2 mm deep under an 80° lean, the rim reaches 21.5 mm across the lean and
    // the upright wall stands 28.4 mm along it. Two copies of the rim would
    // leave a strip of plastic between two holes.
    const edge = 5;
    const narrow: LeanedEntryTool['sections'] = {
      contour: (fraction, yScale) => {
        const w = 20 + 2 * fraction * edge;
        const d = 2 + 2 * fraction * edge * yScale;
        return roundedRectContour(w, d, Math.min(0.5 + fraction * edge, Math.min(w, d) / 2 - 0.01));
      },
      rimReach: 1 + edge,
      rimHalfWidth: 10 + edge,
    };
    const built = buildLeanedEntryTool(
      tool({ sections: narrow, leanDeg: 80, cutDepth: 40, flare: edge })
    );
    try {
      for (const y of [12, 14, 16]) expect(opensAt(built, 80, 40, [0, y, 39.95])).toBe(true);
    } finally {
      built.delete();
    }
  });

  it('leaves no fin where the rim comes to a point across the lean', () => {
    // Two copies of a hexagon's rim meet at its point only where they overlap.
    const hexagon: LeanedEntryTool['sections'] = {
      contour: (fraction, yScale) =>
        polylineContour(
          regularPolygonPoints(6, 20 + 2 * fraction * FLARE, 17.32 + 2 * fraction * FLARE * yScale)
        ),
      rimReach: 17.32 / 2 + FLARE,
      rimHalfWidth: 10 + FLARE,
    };
    const built = buildLeanedEntryTool(tool({ sections: hexagon, leanDeg: 45 }));
    try {
      // 0.2 mm in from the point, halfway along the upright wall's stand.
      expect(opensAt(built, 45, CUT_DEPTH, [10 + FLARE - 0.25, 1, CUT_DEPTH - 0.05])).toBe(true);
    } finally {
      built.delete();
    }
  });

  it('keeps a knife edge where the swept rim would cross itself', () => {
    // At 45° the wall stands one edge width, 2 mm, along the lean. A slot 1 mm
    // high is 1.4 mm across once stretched, so its lower jaw would stand up
    // past its upper one; one 3 mm high is 4.2 mm across.
    const tan45 = 1;
    const cos45 = Math.SQRT1_2;
    const tight = buildLeanedEntryTool(tool({ sections: slot(1), leanDeg: 45 }));
    const open = buildLeanedEntryTool(tool({ sections: slot(3), leanDeg: 45 }));
    try {
      expect(sliceAt(tight, 45, CUT_DEPTH).yMax).toBeCloseTo(10 / cos45, 1);
      expect(sliceAt(open, 45, CUT_DEPTH).yMax).toBeCloseTo(10 / cos45 + FLARE * tan45, 1);
    } finally {
      tight.delete();
      open.delete();
    }
  });

  it('stands a sharp wall up when its edge rounds the corners', () => {
    // A rim grown from a sharp corner is round, so the wall's slice has fewer
    // pieces than the rim's.
    const sharp: LeanedEntryTool['sections'] = {
      ...rectangle(),
      contour: (fraction, yScale) => {
        const grow = fraction * FLARE;
        return roundedRectContour(WIDTH + 2 * grow, DEPTH + 2 * grow * yScale, grow);
      },
    };
    for (const leanDeg of [lean, -lean]) {
      const built = buildLeanedEntryTool(tool({ sections: sharp, leanDeg, profile: 'round' }));
      try {
        const b = sliceAt(built, leanDeg, CUT_DEPTH);
        const far = DEPTH / 2 / cos + FLARE * tan + FLARE;
        expect(leanDeg > 0 ? b.yMax : -b.yMin).toBeCloseTo(far, 1);
      } finally {
        built.delete();
      }
    }
  });

  it('keeps the rim straight up above the surface, whatever the lean', () => {
    const built = buildLeanedEntryTool(tool());
    try {
      const above = sliceAt(built, lean, CUT_DEPTH + 0.5);
      const surface = sliceAt(built, lean, CUT_DEPTH);
      expect(above.yMax).toBeCloseTo(surface.yMax, 1);
      expect(above.yMin).toBeCloseTo(surface.yMin, 1);
    } finally {
      built.delete();
    }
  });

  it('is trimmed at the floor of the pocket', () => {
    const built = buildLeanedEntryTool(tool());
    try {
      expect(getBounds(built).zMin).toBeCloseTo(0, 3);
    } finally {
      built.delete();
    }
  });

  it('opens in the level plane of a tray floor when it has an opening depth', () => {
    const openingDepth = 4;
    const built = buildLeanedEntryTool(tool({ openingDepth, carry: 1, bandOnly: true }));
    try {
      const b = sliceAt(built, lean, CUT_DEPTH - openingDepth);
      expect(b.yMin).toBeCloseTo(openingDepth * tan - (DEPTH / 2 / cos + FLARE), 1);
      expect(b.yMax).toBeCloseTo((openingDepth + FLARE) * tan + DEPTH / 2 / cos + FLARE, 1);
      expect(b.xMax).toBeCloseTo(RIM_X, 1);
    } finally {
      built.delete();
    }
  });

  it('cuts only the band when asked, which is less than the whole tool', () => {
    const whole = buildLeanedEntryTool(tool());
    const band = buildLeanedEntryTool(tool({ bandOnly: true }));
    try {
      expect(volumeOf(band)).toBeGreaterThan(0);
      expect(volumeOf(band)).toBeLessThan(volumeOf(whole));
    } finally {
      whole.delete();
      band.delete();
    }
  });

  it('flares a round entry less than a chamfer, 0.5 mm below the surface', () => {
    const chamfer = buildLeanedEntryTool(tool({ bandOnly: true }));
    const round = buildLeanedEntryTool(tool({ bandOnly: true, profile: 'round' }));
    try {
      const chamferSlice = sliceAt(chamfer, lean, CUT_DEPTH - 0.5);
      const roundSlice = sliceAt(round, lean, CUT_DEPTH - 0.5);
      expect(chamferSlice.xMax).toBeCloseTo(RIM_X - 0.5, 1);
      expect(roundSlice.xMax).toBeLessThan(chamferSlice.xMax - 0.1);
      expect(volumeOf(round)).toBeLessThan(volumeOf(chamfer));
    } finally {
      chamfer.delete();
      round.delete();
    }
  });
});
