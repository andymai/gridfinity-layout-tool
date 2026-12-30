/**
 * Cross-boundary equality test for the community-metrics mirror.
 *
 * api/ cannot import from src/, so the pitch, height unit and seating
 * tolerance `deriveCommunityMetrics` measures a published card with are
 * hand-copied from `GRIDFINITY_SPEC`, and its outer-dimension formula is a
 * hand-copy of `binDimensions`. Card metrics feed bed-fit and search facts, so
 * drift here is silent: nothing 400s, the numbers are just wrong.
 */
import { describe, expect, it } from 'vitest';

import {
  BIN_TOLERANCE_MM,
  DEFAULT_GRID_UNIT_MM,
  DEFAULT_HEIGHT_UNIT_MM,
  deriveCommunityMetrics,
} from './communityStore.js';
import { validateCommunityPublish } from './communityValidation.js';
import { validateDesignerShare } from './designerValidation.js';

import { binDimensions } from '../../src/shared/utils/binDimensions.js';
import { DEFAULT_BIN_PARAMS } from '../../src/shared/constants/bin.js';
import { GRIDFINITY_SPEC } from '../../src/shared/printSettings/gridfinityGeometry.js';
import type { BinParams } from '../../src/shared/types/bin.js';
import {
  GRID_PITCH_MM_MAX,
  GRID_PITCH_MM_MIN,
  HEIGHT_UNIT_MM_MAX,
  HEIGHT_UNIT_MM_MIN,
} from '../../src/shared/utils/drawerOutline.js';

const SHAPES: readonly (readonly [string, Partial<BinParams>])[] = [
  ['stock bin', {}],
  ['tall 1x1', { width: 1, depth: 1, height: 12 }],
  ['wide half-bin', { width: 4.5, depth: 2, height: 3 }],
  ['custom units', { width: 3, depth: 2, height: 5, gridUnitMm: 50, heightUnitMm: 10 }],
];

describe('units of a published design (cross-boundary mirror)', () => {
  const publishes = (units: Record<string, unknown>): boolean =>
    validateCommunityPublish({
      name: 'Socket Organizer',
      description: 'Holds 24 sockets.',
      authorName: 'Andy',
      category: 'tools',
      params: { ...DEFAULT_BIN_PARAMS, ...units },
      thumbnails: ['UklGRgAAAABXRUJQ'],
      glb: 'Z2xURgAAAAA=',
    }).valid;

  it('takes both ends of the range of the app, and a design without units', () => {
    expect(publishes({ gridUnitMm: undefined, heightUnitMm: undefined })).toBe(true);
    for (const gridUnitMm of [GRID_PITCH_MM_MIN, 25.4, GRID_PITCH_MM_MAX]) {
      expect(publishes({ gridUnitMm })).toBe(true);
    }
    for (const heightUnitMm of [HEIGHT_UNIT_MM_MIN, 3.5, HEIGHT_UNIT_MM_MAX]) {
      expect(publishes({ heightUnitMm })).toBe(true);
    }
  });

  it.each([
    { gridUnitMm: GRID_PITCH_MM_MIN - 0.5 },
    { gridUnitMm: GRID_PITCH_MM_MAX + 0.5 },
    { gridUnitMm: '42' },
    { heightUnitMm: HEIGHT_UNIT_MM_MIN - 0.5 },
    { heightUnitMm: HEIGHT_UNIT_MM_MAX + 0.5 },
    { heightUnitMm: null },
  ])('refuses %o', (units) => {
    expect(publishes(units)).toBe(false);
  });
});

describe('community metric defaults (cross-boundary mirror)', () => {
  it('takes its pitch, height unit and tolerance from the Gridfinity spec', () => {
    expect(DEFAULT_GRID_UNIT_MM).toBe(GRIDFINITY_SPEC.GRID_SIZE);
    expect(DEFAULT_HEIGHT_UNIT_MM).toBe(GRIDFINITY_SPEC.HEIGHT_UNIT);
    expect(BIN_TOLERANCE_MM).toBe(GRIDFINITY_SPEC.TOLERANCE);
  });

  it('falls back to those defaults when the params carry no units', () => {
    const metrics = deriveCommunityMetrics({ width: 2, depth: 2, height: 3 });
    const client = binDimensions({ ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 });
    expect(metrics.gridUnitMm).toBe(GRIDFINITY_SPEC.GRID_SIZE);
    expect(metrics.width).toBe(client.outerW);
    expect(metrics.height).toBe(client.totalH);
  });

  it.each(SHAPES)('%s: outer dimensions match binDimensions', (_label, overrides) => {
    const params: BinParams = { ...DEFAULT_BIN_PARAMS, ...overrides };
    const client = binDimensions(params);
    const metrics = deriveCommunityMetrics(params as unknown as Record<string, unknown>);
    expect(metrics.width).toBeCloseTo(client.outerW, 10);
    expect(metrics.depth).toBeCloseTo(client.outerD, 10);
    expect(metrics.height).toBeCloseTo(client.totalH, 10);
    expect(metrics.gridUnitMm).toBe(params.gridUnitMm);
  });

  // `binDimensions` measures depth with `gridUnitMmY ?? gridUnitMm` while
  // `deriveCommunityMetrics` has only one pitch to work with. The two agree
  // because a published design never carries the second one: `gridUnitMmY` is
  // outside `ALLOWED_PARAM_KEYS`, so the share validator strips it on the way
  // in. Allowlisting it without teaching the metrics about it would put every
  // non-square-pitch card's depth on the wrong axis, and this fires first.
  it('is never handed a Y pitch, because publish strips it', () => {
    const squarePitch: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      gridUnitMm: 42,
    };
    const share = {
      type: 'designer' as const,
      version: 1 as const,
      params: { ...squarePitch, gridUnitMmY: 30 },
    };
    const sanitized = validateDesignerShare(
      share,
      Buffer.byteLength(JSON.stringify(share), 'utf8')
    );
    expect(sanitized).toMatchObject({ valid: true });

    const stored = sanitized.valid ? sanitized.payload.params : {};
    expect(Object.keys(stored)).toContain('gridUnitMm');
    expect(Object.keys(stored)).not.toContain('gridUnitMmY');

    const client = binDimensions(squarePitch);
    const metrics = deriveCommunityMetrics(stored);
    expect(metrics.width).toBeCloseTo(client.outerW, 10);
    expect(metrics.depth).toBeCloseTo(client.outerD, 10);
  });
});
