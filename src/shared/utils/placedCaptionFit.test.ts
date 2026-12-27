// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { planLabelTextOverflow } from '@/features/generation/worker/generators/labelTextFit';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { resetTypeFontsForTest } from '@/shared/fonts/typeFontRegistry';
import type { BinParams } from '@/shared/types/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { serveTestFonts } from '@/test/testTypeMeasurer';
import { withPlacedCaption } from './placedCaption';
import { loadCaptionFit } from './placedCaptionFit';
import { DEFAULT_PULL_TAB } from './pullTabPlan';

const NOZZLE_MM = 0.4;

const label = (over: Partial<BinParams['label']> = {}): BinParams['label'] => ({
  ...DEFAULT_BIN_PARAMS.label,
  enabled: true,
  ...over,
});

const bin = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  nozzleSizeMm: NOZZLE_MM,
  width: 1,
  depth: 2,
  height: 6,
  label: label(),
  ...over,
});

const DESIGNS: Record<string, BinParams> = {
  'one compartment': bin(),
  'half a unit wide': bin({ width: 0.5 }),
  'three units wide': bin({ width: 3 }),
  'a deeper tab': bin({ label: label({ depth: 20 }) }),
  'a narrow tab': bin({ width: 2, label: label({ width: 50 }) }),
  'a tab with a retaining rim': bin({ label: label({ lip: true }) }),
  'tabs on both edges': bin({ label: label({ edges: 'both' }) }),
  'one tab for the whole row': bin({
    width: 2,
    label: label({ span: true }),
    compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1] },
  }),
  'its own text size': bin({ label: label({ textStyle: { fontSizeOverride: 5 } }) }),
  'an overhang': bin({ overhang: { left: 4, right: 4, front: 0, back: 0, enabled: true } }),
  'a thick pull tab wall': bin({
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true, thickness: 6, wall: 'depth' },
  }),
  'a plate of one unit': bin({ label: label({ mode: 'socket', depth: 14 }) }),
  'a plate of two units': bin({ width: 2, label: label({ mode: 'socket', depth: 14 }) }),
};

const LABELS = [
  'M3',
  'Washers',
  'M3x10 button head',
  'M3x10 button head cap screws',
  'M3x10 button head cap screws, stainless steel, full thread',
  'Kabelverschraubungen',
];

describe('loadCaptionFit', () => {
  beforeAll(async () => {
    await initBrepjs();
    await loadTestFonts();
  }, 30_000);

  beforeEach(() => {
    resetTypeFontsForTest();
    serveTestFonts();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.each(Object.entries(DESIGNS))('agrees with the build on %s', async (_name, params) => {
    const fits = await loadCaptionFit(params, NOZZLE_MM);
    const builds = (caption: string): boolean =>
      planLabelTextOverflow(withPlacedCaption(params, caption, NOZZLE_MM)).length === 0;

    expect(fits && LABELS.filter(fits)).toEqual(LABELS.filter(builds));
  });

  it('separates a short label from a long one on a bin of one unit', async () => {
    const fits = await loadCaptionFit(bin({ depth: 1, height: 3 }), NOZZLE_MM);

    expect([fits?.('M3'), fits?.('M3x10 button head')]).toEqual([true, false]);
  });

  it('gives no answer when the design has a caption of its own', async () => {
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['Screws'] };

    expect(await loadCaptionFit(bin({ compartments }), NOZZLE_MM)).toBeNull();
  });

  it('gives no answer when the font does not load', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));

    await expect(loadCaptionFit(bin(), NOZZLE_MM)).rejects.toThrow('did not load');
  });
});
