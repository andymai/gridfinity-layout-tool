// @vitest-environment node
/**
 * Every connector style cuts on a cell boundary inside the seam, so a seam one
 * cell long gets none. The baseplate panel tells the user so
 * (`splitSeamsHaveNoRoom`); if a style ever places a connector on a one-cell
 * seam, that hint is wrong and has to go.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { snapClipLevels } from '@/shared/constants/connectors';
import type { BaseplateConnectorStyle, ResolvedBaseplateParams } from '@/shared/types/bin';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildConnectors } from './baseplateConnectors';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

// Tall enough that a snap clip is viable, so its zero on a short seam is a real zero.
const TOTAL_HEIGHT_MM = 12;

function countSites(style: BaseplateConnectorStyle | undefined, depth: number): number {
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
  const count = nubs.length + holes.length;
  [...nubs, ...holes].forEach((shape) => shape.delete());
  return count;
}

describe('connector sites by seam length', () => {
  it('uses a plate height that a snap clip fits', () => {
    expect(snapClipLevels(TOTAL_HEIGHT_MM, 0).viable).toBe(true);
  });

  for (const style of [undefined, 'puzzle', 'dovetailKey', 'snapClip'] as const) {
    it(`${style ?? 'dovetail'} has no site on a seam of one cell or less, and some on a longer one`, () => {
      expect(countSites(style, 1)).toBe(0);
      expect(countSites(style, 0.5)).toBe(0);
      expect(countSites(style, 1.5)).toBeGreaterThan(0);
      expect(countSites(style, 2)).toBeGreaterThan(0);
    });
  }
});
