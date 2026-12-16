// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { getBounds } from 'brepjs';
import {
  buildSeatedSlideTray,
  exportSlideTray,
  generateSlideTray,
  shouldGenerateSlideTray,
  slideInputForParams,
} from './slideOrchestrator';
import { resolveSlideGeometry, sectionBounds } from '@/shared/utils/slideGeometry';

const enabled = { ...DEFAULT_BIN_PARAMS.slide, enabled: true };

describe('slide tray export', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  it('produces nothing when the feature is off', async () => {
    const params = buildParams({ width: 3, depth: 2, height: 6 });
    expect(shouldGenerateSlideTray(params)).toBe(false);
    expect(await exportSlideTray(params, 'stl')).toBeNull();
  });

  it('exports a named STL for a standard bin', async () => {
    const params = buildParams({ width: 3, depth: 2, height: 6, slide: enabled });
    const result = await exportSlideTray(params, 'stl');
    expect(result).not.toBeNull();
    expect(result?.fileName).toBe('gridfinity-3x2-slide-tray.stl');
    expect(new DataView(result?.data ?? new ArrayBuffer(84)).getUint32(80, true)).toBeGreaterThan(
      0
    );
  }, 60_000);

  it('exports STEP under the step format', async () => {
    const params = buildParams({ width: 3, depth: 2, height: 6, slide: enabled });
    expect((await exportSlideTray(params, 'step'))?.fileName).toBe(
      'gridfinity-3x2-slide-tray.step'
    );
  }, 60_000);

  for (const [name, extra] of [
    ['a solid bin', { base: { ...DEFAULT_BIN_PARAMS.base, solid: true } }],
    ['a slotted bin', { style: 'slotted' as const }],
  ] as const) {
    it(`produces nothing for ${name}`, async () => {
      // The resolver's rejections are the single gate: the export path repeats
      // none of them, so a new rejection cannot be forgotten here.
      const params = buildParams({ width: 3, depth: 2, height: 6, ...extra, slide: enabled });
      expect(await exportSlideTray(params, 'stl')).toBeNull();
    }, 60_000);
  }

  it('resolves the same track the pipeline fuses onto the bin', () => {
    // The exported tray is dimensioned against this; if the two inputs drifted,
    // the tray would be built for a rail the bin does not have.
    const params = buildParams({ width: 3, depth: 2, height: 6, slide: enabled });
    const g = resolveSlideGeometry(slideInputForParams(params));
    expect(g.rejection).toBeNull();
    expect(g.tray).not.toBeNull();
    expect(g.rails.length).toBeGreaterThan(0);
  });

  it('keeps the rim track clear of the tray on a bin with an overhang', () => {
    const params = buildParams({
      width: 3,
      depth: 2,
      height: 6,
      slide: { ...enabled, railMount: 'rim' },
      overhang: { enabled: true, left: 0, right: 0, front: 6, back: 6, feet: false },
    });
    const g = resolveSlideGeometry(slideInputForParams(params));
    const half = (g.tray?.depthMm ?? 0) / 2;
    const inTheWay = g.rails
      .map(sectionBounds)
      .filter((b) => b.zMax > (g.tray?.restZ ?? 0) + 1 && b.yMin < half && b.yMax > -half);
    expect(half).toBeGreaterThan(0);
    expect(inTheWay).toEqual([]);
  });

  it('gives the preview the XY where the STEP assembly seats the tray', () => {
    // A one-sided overhang moves the cavity, and the rail with it.
    const params = buildParams({
      width: 3,
      depth: 2,
      height: 6,
      slide: enabled,
      overhang: { enabled: true, left: 6, right: 0, front: 4, back: 0, feet: false },
    });
    const preview = generateSlideTray(params);
    const seated = buildSeatedSlideTray(params);
    if (!preview || !seated) throw new Error('expected a tray');
    try {
      const b = getBounds(seated);
      expect(Math.abs(preview.restY)).toBeGreaterThan(1);
      expect(preview.restX).toBeCloseTo((b.xMin + b.xMax) / 2, 3);
      expect(preview.restY).toBeCloseTo((b.yMin + b.yMax) / 2, 3);
    } finally {
      seated.delete();
    }
  }, 60_000);
});
