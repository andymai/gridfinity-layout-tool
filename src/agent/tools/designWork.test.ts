import { describe, expect, it } from 'vitest';
import { designBinData, designBinInput } from '../contract/designBin';
import { designBinsInput } from '../contract/designBins';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { Cutout } from '@/features/bin-designer/types';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { designLinkUrl } from '@/shared/plan/designLink';
import { expectOk } from '@/test/testUtils';
import { runDesignBin } from './designBin';
import { runDesignBins } from './designBins';

const context = { origin: 'https://example.test' };

function trayOf(cutouts: readonly Cutout[]): { name: string; base: string } {
  const base = { ...DEFAULT_BIN_PARAMS.base, solid: true };
  const size = { width: 16, depth: 16, height: 6, style: 'solid' };
  const params = { ...DEFAULT_BIN_PARAMS, ...size, base, cutouts };
  return { name: 'Tray', base: expectOk(designLinkUrl(context.origin, { name: 'Tray', params })) };
}

const rows = (cols: number, count: number, pitch: number): Partial<Cutout> => ({
  array: { mode: 'grid', cols, rows: count, pitchX: pitch, pitchY: pitch } as Cutout['array'],
});

function comb(id: string, more: Partial<Cutout> = {}): Cutout {
  const corner = { handleIn: null, handleOut: null, symmetric: false };
  const side = Array.from({ length: 50 }, (_, i) => ({ x: (i % 2) * 40, y: i, ...corner }));
  const path = [...side, ...side.map((p) => ({ ...p, x: p.x + 2 })).reverse()];
  return { ...createDefaultCutout(id, 'path', 1, 1, 42, 50), cutDepth: 3, path, ...more };
}

const combs = trayOf(Array.from({ length: 12 }, (_, i) => comb(`k${i}`)));
const fits = (count: number, tray = combs) => ({
  ...tray,
  pockets: Array.from({ length: count }, (_, i) => ({ path: `fit.${i + 1}`, value: {} })),
});
const design = (input: unknown) => runDesignBin(designBinInput.parse(input), context);

// The full run on main counts coverage, which makes the pocket search several times slower.
describe('the pocket work of one design call', { timeout: 120_000 }, () => {
  it('runs fit steps up to the limit, and refuses one more', async () => {
    const under = await design(fits(9));
    expect(under.isError, under.content.slice(0, 200)).toBe(false);
    expect(under.drawing).toBeDefined();
    const over = await design(fits(10));
    expect(over.content).toMatch(/^pockets: The pocket changes of this call \(10\) are too much/);
  });

  it('counts each copy of a repeat in a fit step', async () => {
    const oneFit = (cols: number) => design(fits(1, trayOf([comb('a', rows(cols, 20, 8))])));
    expect((await oneFit(1)).isError).toBe(false);
    expect((await oneFit(20)).content).toContain('are too much work');
  });

  it('shares the limit between the designs of one call', async () => {
    const designs = [fits(9), fits(9), { name: 'Plain', set: [{ path: 'width', value: 3 }] }];
    const { data } = await runDesignBins(designBinsInput.parse({ designs }), context);
    expect(data?.results.map((one) => one.refusal === null)).toEqual([true, false, true]);
  });

  it('checks no pocket whose copies have too many points, and says so', async () => {
    const under = await design(trayOf([comb('a', rows(15, 10, 1))]));
    expect(under.content).not.toContain('have more outline points');
    const over = await design(trayOf([comb('a', rows(20, 10, 1))]));
    expect(over.content).toContain('have more outline points');
    expect(designBinData.strict().safeParse(over.data).success).toBe(true);
  });

  it('draws the pockets up to the copy limit, and gives no drawing above it', async () => {
    const hole = createDefaultCutout('a', 'rectangle', 5, 5, 4, 4);
    const full = { ...hole, ...rows(20, 20, 8) };
    expect((await design(trayOf([full]))).drawing).toBeDefined();
    const over = await design(trayOf([full, { ...hole, id: 'b' }]));
    expect(over.drawing).toBeUndefined();
    expect(over.content).toContain('The result has no drawing');
  });
});
