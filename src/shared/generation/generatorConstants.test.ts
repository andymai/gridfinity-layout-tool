import { describe, it, expect } from 'vitest';
import {
  safeSectionRect,
  capSectionRadius,
  MIN_ARC_RADIUS,
  LIP_OVERLAP,
  LIP_SUPPORT_DROP,
  LIP_TAPER_WIDTH,
  RIDGE_RELIEF_MM,
  lipSupportDepthMm,
} from './generatorConstants';

/**
 * The invariant both helpers exist for: brepjs sketches each corner arc tangent
 * to the side before it, so a radius AT half the shorter side leaves that side
 * zero-length and `drawRoundedRectangle` throws instead of clamping.
 */
function expectBuildable(width: number, depth: number, radius: number): void {
  expect(radius).toBeLessThan(Math.min(width, depth) / 2);
}

describe('safeSectionRect', () => {
  it('leaves a full-size section untouched', () => {
    expect(safeSectionRect(42, 42, 4)).toEqual({ width: 42, depth: 42, radius: 4 });
  });

  it('caps the radius against the size that survived its own floor', () => {
    // A 1mm-pitch cell at the deepest taper inset drives width and radius to
    // their floors, where an independent clamp leaves radius >= width / 2.
    const r = safeSectionRect(1 + 0.1 - 2 * 2.95, 1 + 0.1 - 2 * 2.95, 0.4 - 2.95);
    expectBuildable(r.width, r.depth, r.radius);
  });

  it('keeps the radius positive so every loft section carries the same curve count', () => {
    for (const size of [-5, 0, 0.01, 0.1, 1, 42]) {
      const r = safeSectionRect(size, size, -10);
      expect(r.radius).toBeGreaterThan(0);
      expectBuildable(r.width, r.depth, r.radius);
    }
  });

  it('never rounds a section too tightly for the polygon builder to arc it', () => {
    // `buildLoopDrawing` squares off any corner under MIN_ARC_RADIUS. A section
    // below that floor and one above it are handed to the same loft, whose
    // ruled surfaces cannot bridge their differing curve counts — so the size
    // floor is derived from this threshold rather than chosen alongside it.
    for (const size of [-5, 0, 0.01, 0.1, 0.25, 1, 42]) {
      for (const desired of [-10, 0, 0.01, 4]) {
        expect(safeSectionRect(size, size, desired).radius).toBeGreaterThanOrEqual(MIN_ARC_RADIUS);
      }
    }
  });

  it('caps against the shorter side of a non-square section', () => {
    const r = safeSectionRect(40, 0.2, 4);
    expectBuildable(r.width, r.depth, r.radius);
  });

  it('stays buildable across the designer grid-pitch range at every taper inset', () => {
    // The designer's pitch range against the socket profile's three insets.
    for (const pitch of [1, 2, 3, 4, 6, 6.5, 7, 12, 42, 200]) {
      for (const inset of [0, 2.15, 2.95]) {
        const cell = pitch - 0.5;
        const r = safeSectionRect(cell - 2 * inset, cell - 2 * inset, 4 - inset);
        expectBuildable(r.width, r.depth, r.radius);
        expect(r.radius).toBeGreaterThanOrEqual(MIN_ARC_RADIUS);
      }
    }
  });
});

describe('capSectionRadius', () => {
  it('leaves a radius that already fits alone', () => {
    expect(capSectionRadius(42, 42, 3.75)).toBe(3.75);
  });

  it('preserves a caller-chosen zero rather than imposing a floor', () => {
    // A wall thicker than BOX_CORNER_RADIUS squares off the cavity corner, and
    // an extruded footprint has no loft partner whose curve count it must match.
    expect(capSectionRadius(10, 10, 0)).toBe(0);
  });

  it('caps a fixed radius against a footprint smaller than twice it', () => {
    // A 5.5mm body against the fixed 3.75mm box radius.
    expectBuildable(5.5, 5.5, capSectionRadius(5.5, 5.5, 3.75));
  });
});

describe('lipSupportDepthMm', () => {
  it.each([1.2, 1.6, 2.6])('keeps the support at LIP_TAPER_WIDTH on a %smm wall', (wall) => {
    expect(lipSupportDepthMm(wall, 20)).toBe(LIP_TAPER_WIDTH);
  });

  it.each([
    [0.8, 3.0],
    [0.6, 3.2],
    [0.4, 3.4],
  ])('runs the 45° face down to a %smm wall, %smm under the base', (wall, depth) => {
    expect(lipSupportDepthMm(wall, 20)).toBeCloseTo(depth, 9);
    // On the wall's inner face: as far in as the face is from the throat's corner.
    expect(LIP_SUPPORT_DROP + LIP_TAPER_WIDTH - lipSupportDepthMm(wall, 20)).toBeCloseTo(wall, 9);
  });

  it('stops the support inside a body too short to reach the wall', () => {
    expect(lipSupportDepthMm(0.4, 3)).toBeCloseTo(3 - LIP_OVERLAP, 9);
  });

  it('never reaches less deep than LIP_TAPER_WIDTH', () => {
    expect(lipSupportDepthMm(0.4, 2.6)).toBe(LIP_TAPER_WIDTH);
    expect(lipSupportDepthMm(Number.NaN, 20)).toBe(LIP_TAPER_WIDTH);
  });
});

describe('RIDGE_RELIEF_MM', () => {
  it('clears the crest by the headroom a stock foot keeps over it', () => {
    // Half-clearance closed on the taper, plus the 0.1mm a stock bin stands
    // above the crest when it lands on the pocket floor. The seat itself is
    // measured on mated meshes in `lowProfileBase.kernel.test`.
    expect(RIDGE_RELIEF_MM).toBeCloseTo(0.35, 6);
  });
});
