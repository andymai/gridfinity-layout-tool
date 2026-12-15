// @vitest-environment node
/**
 * The stem guard reports something the mesh cannot: a caption whose strokes are
 * finer than a nozzle resolves is watertight, correctly shaped, and prints as a
 * blob. So the tests are about the REPORT, measured against real font outlines.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { loadTestFonts } from '@/test/loadTestFonts';
import { planTypeStem } from './typeStemGuard';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { STEM_FIX_GROWTH, sizeLimitFor } from '@/shared/utils/typePlan';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

const withWallText = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 3,
  height: 6,
  surfaceText: { walls: { front: 'CABLES' } },
  ...over,
});

describe('planTypeStem', () => {
  it('says nothing about a design with no text at all', () => {
    expect(planTypeStem({ ...DEFAULT_BIN_PARAMS })).toBeUndefined();
  });

  it('scales the stem with the rendered size, so the panel can judge any nozzle', () => {
    const at = (fixedSize: number) =>
      planTypeStem(
        withWallText({
          textDefaults: {
            ...DEFAULT_TEXT_STYLE_DEFAULTS,
            sizeMode: 'fixed',
            fixedSize,
            minFontSize: fixedSize,
          },
        })
      );
    const small = at(2.5);
    const large = at(12);
    expect(small?.fontSizeMm).toBeCloseTo(2.5, 1);
    expect(large?.fontSizeMm).toBeCloseTo(12, 1);
    expect(small?.minStemMm).toBeLessThan(0.8);
    expect(large?.minStemMm).toBeGreaterThan(0.8);
  });

  it('sizes a back-wall caption to the shelf the stacking lip leaves in view', () => {
    const tabCaption = (stackingLip: boolean) =>
      planTypeStem({
        ...DEFAULT_BIN_PARAMS,
        textDefaults: DEFAULT_TEXT_STYLE_DEFAULTS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 8 },
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['M3'] },
      });
    const open = tabCaption(false)?.fontSizeMm ?? 0;
    const lipped = tabCaption(true)?.fontSizeMm ?? Infinity;
    expect(lipped).toBeLessThan(open);
  });

  const tabbed = (depth: number, over: Partial<BinParams> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 6,
    textDefaults: DEFAULT_TEXT_STYLE_DEFAULTS,
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth },
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['M3'] },
    ...over,
  });

  it('reports the room of the tightest caption host, which the stroke fix must not pass', () => {
    const stem = planTypeStem(tabbed(8, { surfaceText: { walls: { front: 'CABLES' } } }));
    expect(stem?.minRoomMm).toBeGreaterThan(2);
    expect(stem?.minRoomMm).toBeLessThan(5);
  });

  it('says when the finest caption fills its tab, and the depth that grows it by one fix step', () => {
    const stem = planTypeStem(tabbed(8));
    expect(stem?.atRoom).toBe(true);
    const deeper = stem?.deeperTabMm ?? 0;
    expect(deeper).toBeGreaterThan(8);
    const grown = planTypeStem(tabbed(deeper));
    expect(grown?.roomMm ?? 0).toBeGreaterThanOrEqual(STEM_FIX_GROWTH * (stem?.roomMm ?? Infinity));
  });

  it('offers the depth at which the next build renders the caption grown, past a fixed size', () => {
    const style = { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed' as const, fixedSize: 5 };
    const stem = planTypeStem(tabbed(8, { textDefaults: style }));
    expect(stem?.atRoom).toBe(true);
    const target = STEM_FIX_GROWTH * (stem?.fontSizeMm ?? Infinity);
    expect(target).toBeGreaterThan(style.fixedSize);
    const deeper = stem?.deeperTabMm ?? 0;
    expect(deeper).toBeGreaterThan(8);
    expect(planTypeStem(tabbed(deeper, { textDefaults: style }))?.fontSizeMm).toBe(5);
    const limit = sizeLimitFor(style, undefined, target);
    expect(limit.label).toEqual({});
    const fixed = planTypeStem(
      tabbed(deeper, { textDefaults: { ...style, ...limit.textDefaults } })
    );
    expect(fixed?.fontSizeMm ?? 0).toBeGreaterThanOrEqual(target - 0.05);
  });

  it("offers a depth past the label's own size ceiling, which the fix raises with it", () => {
    const room = planTypeStem(tabbed(8))?.fontSizeMm ?? 0;
    const ceiling = room * 1.2;
    const params = (depth: number, fontSizeOverride: number) =>
      tabbed(depth, {
        label: {
          ...DEFAULT_BIN_PARAMS.label,
          enabled: true,
          depth,
          textStyle: { fontSizeOverride },
        },
      });
    const stem = planTypeStem(params(8, ceiling));
    expect(stem?.atRoom).toBe(true);
    const target = STEM_FIX_GROWTH * (stem?.fontSizeMm ?? Infinity);
    expect(target).toBeGreaterThan(ceiling);
    const deeper = stem?.deeperTabMm ?? 0;
    expect(deeper).toBeGreaterThan(8);
    const limit = sizeLimitFor(DEFAULT_TEXT_STYLE_DEFAULTS, { fontSizeOverride: ceiling }, target);
    expect(limit).toEqual({ textDefaults: {}, label: { fontSizeOverride: target } });
    const fixed = planTypeStem(params(deeper, target));
    expect(fixed?.fontSizeMm ?? 0).toBeGreaterThanOrEqual(target - 0.05);
  });

  it('measures the room of a caption that wraps, which no smaller one-line size shows', () => {
    // At the 3 mm floor the caption fits only as two lines. Measured with a
    // lower floor, the fit keeps one smaller line and the room reads too small.
    const stem = planTypeStem({
      ...DEFAULT_BIN_PARAMS,
      width: 1,
      depth: 1,
      height: 3,
      textDefaults: DEFAULT_TEXT_STYLE_DEFAULTS,
      surfaceText: { walls: { front: 'PHILLIPS PAN HEAD SCREWS M3 X 12' } },
    });
    expect(stem?.roomMm ?? 0).toBeGreaterThanOrEqual((stem?.fontSizeMm ?? Infinity) - 0.01);
    expect(stem?.atRoom).toBe(true);
    expect(stem?.deeperTabMm).toBeUndefined();
  });

  it('offers no deeper tab for a wall caption that sits below its room', () => {
    const stem = planTypeStem(
      withWallText({
        textDefaults: {
          ...DEFAULT_TEXT_STYLE_DEFAULTS,
          sizeMode: 'fixed',
          fixedSize: 3,
          minFontSize: 3,
        },
      })
    );
    expect(stem?.atRoom).toBeUndefined();
    expect(stem?.deeperTabMm).toBeUndefined();
  });

  it('measures a wider stem in the heavier cut, which is the offered fix', () => {
    const small = { sizeMode: 'fixed' as const, fixedSize: 3.2, minFontSize: 3.2 };
    const regular = planTypeStem(
      withWallText({ textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, ...small } })
    );
    const bold = planTypeStem(
      withWallText({
        textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, ...small, font: 'atkinson-bold' },
      })
    );
    // Same size, same caption, heavier face: the stem is what changed.
    expect(bold?.minStemMm ?? 0).toBeGreaterThan(regular?.minStemMm ?? Infinity);
  });
});
