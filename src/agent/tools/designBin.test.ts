import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { designBinData, designBinInput } from '@/agent/contract';
import type { DesignBinInput } from '@/agent/contract';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { readDesignFile } from '@/features/bin-designer/domain';
import { DESIGN_HASH_PREFIX, decodeDesignLink } from '@/shared/plan/designLink';
import { expectOk } from '@/test/testUtils';
import { runDesignBin } from './designBin';

const context = { origin: 'https://example.test' };
const tray = {
  name: 'Screw tray',
  set: [
    { path: 'width', value: 3 },
    { path: 'depth', value: 2 },
    { path: 'height', value: 4 },
    { path: 'compartments.cols', value: 3 },
  ],
};

async function designIn(link: string): Promise<{ name: string; params: Record<string, unknown> }> {
  const value = link.slice(link.indexOf(DESIGN_HASH_PREFIX) + DESIGN_HASH_PREFIX.length);
  const design = readDesignFile(expectOk(await decodeDesignLink(value)));
  if (design === null) throw new Error('The link holds no design that the designer opens.');
  return design;
}

describe('runDesignBin', () => {
  it('designs a bin from the defaults and gives a link that holds it', async () => {
    const output = await runDesignBin(tray, context);
    expect(output.isError).toBe(false);
    const data = designBinData.strict().parse(output.data);
    expect(data.size).toEqual({
      width: 3,
      depth: 2,
      height: 4,
      widthMm: 126,
      depthMm: 84,
      heightMm: 32.4,
    });
    expect(data.changes.map((change) => change.path)).toEqual(
      expect.arrayContaining(['width', 'height', 'compartments.cols'])
    );
    expect(data.link).toMatch(/^https:\/\/example\.test\/designer#design=v1\./);
    const design = await designIn(data.link);
    expect(design.name).toBe('Screw tray');
    expect(design.params).toEqual(data.settings);
    expect(output.content).toContain('3 x 2 units, 4u tall (126 x 84 x 32.4 mm');
    expect(output.content).toContain(data.link);
  });

  it('changes an earlier design through its link, and keeps what the call does not name', async () => {
    const first = await runDesignBin(tray, context);
    const second = await runDesignBin(
      { name: 'Screw tray, tall', set: [{ path: 'height', value: 6 }], base: first.data?.link },
      context
    );
    expect(second.isError).toBe(false);
    expect(second.data?.size).toMatchObject({ width: 3, depth: 2, height: 6 });
    expect(second.data?.changes.map((change) => change.path)).toContain('height');
    expect((second.data?.settings.compartments as { cols: number }).cols).toBe(3);
    expect((await designIn(second.data?.link ?? '')).name).toBe('Screw tray, tall');
  });

  it('counts raised walls and the stacking lip in the standing height', async () => {
    const heightOf = async (set: DesignBinInput['set']): Promise<number> =>
      (await runDesignBin({ name: 'Bin', set }, context)).data?.size.heightMm ?? Number.NaN;
    const bare = await heightOf([{ path: 'base.stackingLip', value: false }]);
    const lipped = await heightOf([{ path: 'height', value: 3 }]);
    const raised = await heightOf([{ path: 'extraWallHeightMm', value: 10 }]);
    expect(bare).toBe(21);
    expect(lipped).toBeGreaterThan(bare);
    expect(raised).toBeCloseTo(lipped + 10, 5);
  });

  it('says not set for a setting that had no value', async () => {
    const output = await runDesignBin(
      { name: 'Tiled', set: [{ path: 'base.tile', value: true }] },
      context
    );
    expect(output.data?.changes).toEqual([{ path: 'base.tile', from: null, to: true }]);
    expect(output.content).toContain('base.tile from not set to true');
  });

  it('gives the same bytes on a second run', async () => {
    expect(JSON.stringify(await runDesignBin(tray, context))).toBe(
      JSON.stringify(await runDesignBin(tray, context))
    );
  });

  it.each([
    ['a size past what the designer makes', { path: 'width', value: 400 }, 'width'],
    ['a setting that does not exist', { path: 'turboMode', value: true }, 'turboMode'],
    ['a setting that follows the layout', { path: 'gridUnitMm', value: 50 }, 'gridUnitMm'],
    [
      'a value of the wrong kind',
      { path: 'compartments.cols', value: 'three' },
      'compartments.cols',
    ],
  ])('refuses %s and names the setting', async (_name, change, named) => {
    const output = await runDesignBin({ name: 'Bad', set: [change] }, context);
    expect(output.isError).toBe(true);
    expect(output.data).toBeUndefined();
    expect(output.content).toContain(named);
  });

  it('names the settings beside a refused one, so the next call can pick a real one', async () => {
    const top = await runDesignBin(
      { name: 'Bad', set: [{ path: 'turboMode', value: 1 }] },
      context
    );
    expect(top.content).toMatch(/The top-level settings are: width, depth, height, /);
    const nested = await runDesignBin(
      { name: 'Bad', set: [{ path: 'base.magnets', value: true }] },
      context
    );
    expect(nested.content).toMatch(/The settings of base are: style, /);
  });

  it.each([
    ['a link with no design', 'https://example.test/designer#design=v1.AAAA'],
    ['a link from a newer version', 'https://example.test/designer#design=v2.AAAA'],
  ])('refuses %s as the base', async (_name, base) => {
    const output = await runDesignBin({ ...tray, base }, context);
    expect(output.isError).toBe(true);
    expect(output.content).toContain('base link');
  });
});

describe('designBinInput', () => {
  it('names no tool of the app panel, and keeps each change strict', () => {
    expect(JSON.stringify(z.toJSONSchema(designBinInput))).not.toContain('read_my');
    const extra = { name: 'A', set: [{ path: 'width', value: 2, note: 'x' }] };
    expect(designBinInput.safeParse(extra).success).toBe(false);
    expect(designBinInput.safeParse({ name: 'A', set: [{ path: 'width' }] }).success).toBe(false);
  });
});

describe('readDesignFile', () => {
  const file = (params: unknown, type = 'gridfinity-bin-design'): string =>
    JSON.stringify({ type, version: '1.0', name: 'A bin', params });

  it('reads a design file as the designer loads it', () => {
    expect(readDesignFile(file(DEFAULT_BIN_PARAMS))?.params.width).toBe(DEFAULT_BIN_PARAMS.width);
  });

  it('gives a low-profile design standard feet, as the link opener does', () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, lowProfile: true };
    const design = readDesignFile(file({ ...DEFAULT_BIN_PARAMS, base }));
    expect(design?.params.base).not.toHaveProperty('lowProfile');
  });

  it('refuses a design file with no version', () => {
    const json = JSON.stringify({
      type: 'gridfinity-bin-design',
      name: 'A',
      params: DEFAULT_BIN_PARAMS,
    });
    expect(readDesignFile(json)).toBeNull();
  });

  it('takes the unit sizes that the designer controls can set', () => {
    const wide = { ...DEFAULT_BIN_PARAMS, gridUnitMm: 100, heightUnitMm: 25 };
    expect(readDesignFile(file(wide))).not.toBeNull();
  });

  it.each([
    ['text that is not JSON', 'nope'],
    ['another type of file', file(DEFAULT_BIN_PARAMS, 'layout')],
    ['a size past what the designer makes', file({ ...DEFAULT_BIN_PARAMS, width: 400 })],
    ['settings with no structure', file({ width: 1 })],
  ])('refuses %s', (_name, json) => {
    expect(readDesignFile(json)).toBeNull();
  });
});
