// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import {
  box,
  drawRoundedRectangle,
  getBounds,
  intersect,
  measureVolume,
  rotate,
  unwrap,
} from 'brepjs';
import type { Shape3D } from 'brepjs';
import { buildLeanedEntryTool } from './cutoutLeanedEntry';
import type { LeanedEntryTool } from './cutoutLeanedEntry';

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
  outline: (fraction, yScale = 1) => {
    const grow = fraction * FLARE;
    return drawRoundedRectangle(WIDTH + 2 * grow, DEPTH + 2 * grow * yScale, 0.5 + grow);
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
