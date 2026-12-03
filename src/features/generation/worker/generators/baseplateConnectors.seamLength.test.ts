// @vitest-environment node
/**
 * Split-seam connectors sit on the cell boundaries inside the seam. A seam one
 * cell long or shorter has none, so the integral styles put one connector at
 * the middle of its cell instead. The seated styles need the four-foot junction
 * a boundary gives, so they get none there, and the panel turns them off
 * (`splitSeamsHaveNoRoom`).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { getBounds } from 'brepjs';
import { snapClipLevels } from '@/shared/constants/connectors';
import type { BaseplateConnectorStyle, ResolvedBaseplateParams } from '@/shared/types/bin';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildConnectors } from './baseplateConnectors';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

// Tall enough that a snap clip is viable, so its zero on a short seam is a real zero.
const TOTAL_HEIGHT_MM = 12;

interface Sites {
  readonly count: number;
  /** Each site's center along the seam (Y), piece-centered mm. */
  readonly along: readonly number[];
}

function sitesOn(style: BaseplateConnectorStyle | undefined, depth: number): Sites {
  const params: ResolvedBaseplateParams = {
    width: 4,
    depth,
    gridUnitMm: 42,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 0,
    paddingBack: 0,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    lightweight: true,
    connectorNubs: true,
    connectorStyle: style,
    edges: { left: 'join', right: 'join', front: 'exterior', back: 'exterior' },
  };
  const { nubs, holes } = buildConnectors(
    params,
    TOTAL_HEIGHT_MM,
    params.width * params.gridUnitMm,
    depth * params.gridUnitMm,
    0,
    0
  );
  const shapes = [...nubs, ...holes];
  const along = shapes.map((shape) => {
    const b = getBounds(shape);
    return (b.yMin + b.yMax) / 2;
  });
  shapes.forEach((shape) => shape.delete());
  return { count: shapes.length, along };
}

describe('connector sites by seam length', () => {
  it('uses a plate height that a snap clip fits', () => {
    expect(snapClipLevels(TOTAL_HEIGHT_MM, 0).viable).toBe(true);
  });

  for (const style of [undefined, 'puzzle'] as const) {
    const name = style ?? 'dovetail';

    it(`${name} puts one connector at the middle of a seam one cell long or shorter`, () => {
      for (const depth of [1, 0.5]) {
        const { count, along } = sitesOn(style, depth);
        // One tongue on the left seam and one groove on the right seam.
        expect(count, `depth ${depth}`).toBe(2);
        for (const y of along) expect(y, `depth ${depth}`).toBeCloseTo(0, 6);
      }
    });

    it(`${name} keeps its boundary sites on a longer seam`, () => {
      // One boundary per seam: 21 mm off center at 1.5 cells, on center at 2.
      const seam = sitesOn(style, 1.5);
      expect(seam.count).toBe(2);
      for (const y of seam.along) expect(Math.abs(y)).toBeCloseTo(10.5, 6);
      expect(sitesOn(style, 2).count).toBe(2);
    });
  }

  for (const style of ['dovetailKey', 'snapClip'] as const) {
    it(`${style} has no site on a seam one cell long or shorter, and some on a longer one`, () => {
      expect(sitesOn(style, 1).count).toBe(0);
      expect(sitesOn(style, 0.5).count).toBe(0);
      expect(sitesOn(style, 1.5).count).toBeGreaterThan(0);
      expect(sitesOn(style, 2).count).toBeGreaterThan(0);
    });
  }
});
