import { describe, expect, it } from 'vitest';
import {
  READER_LIMITS,
  appReadMyLayoutData,
  formatReadMyLayout,
  readMyLayoutData,
} from '@/agent/contract';
import type { AppReadMyLayoutData } from '@/agent/contract';
import { runReaderTool } from '@/agent/reader/readers';
import type { ReaderSource } from '@/agent/reader/readers';
import { STAGING_ID } from '@/core/constants';
import { isOk, ok, storageUnavailable, err } from '@/core/result';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { mergeCheck } from './mergeCheck';

const at = (
  id: string,
  [x, y, width, depth]: readonly [number, number, number, number],
  extra: Partial<Bin> = {}
): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    height: heightUnits(3),
    ...extra,
  });

const drawer = (bins: Bin[], extra: Partial<Layout> = {}): Layout =>
  createTestLayout({
    name: 'Desk',
    drawer: { width: gridUnits(60), depth: gridUnits(60), height: heightUnits(12) },
    bins,
    ...extra,
  });

const source = (layout: Layout, extra: Partial<ReaderSource> = {}): ReaderSource => ({
  library: () => Promise.resolve(ok(null)),
  layout: () => Promise.resolve(ok(null)),
  settings: () => Promise.resolve(err(storageUnavailable('localStorage'))),
  openId: () => null,
  preview: () => layout,
  mergeCheck: (bins, open) => Promise.resolve(mergeCheck(bins, open)),
  ...extra,
});

async function read(from: ReaderSource, input: object): Promise<AppReadMyLayoutData> {
  const run = await runReaderTool(from, 'read_my_layout', input);
  if (!isOk(run)) throw new Error('the input is refused');
  return appReadMyLayoutData.parse(run.value);
}

async function merged(layout: Layout, mergeBins: readonly string[]) {
  const data = await read(source(layout), { mergeBins });
  return { merge: data.merge, text: formatReadMyLayout(data) };
}

describe('the merge check in the layout read', () => {
  it('says that 1 x 6 behind 1 x 7 needs a 1 x 13 grid, over the limit of 12', async () => {
    const layout = drawer([at('a', [0, 0, 1, 7]), at('b', [0, 7, 1, 6])]);
    const { merge, text } = await merged(layout, ['a', 'b']);
    expect(merge).toEqual({
      outcome: 'refused',
      reason: { kind: 'grid-overflow', cols: 1, rows: 13, max: 12 },
    });
    expect(text).toContain('The app cannot merge these bins');
    expect(text).toContain('a grid of 1 x 13 compartments');
    expect(text).toContain('at most 12 columns and 12 rows');
  });

  it('gives the size and the compartments of a merge that works', async () => {
    const layout = drawer([at('a', [0, 0, 1, 6]), at('b', [0, 6, 1, 6])], {
      printBedSize: mm(600),
    });
    const { merge, text } = await merged(layout, ['a', 'b']);
    expect(merge).toEqual({
      outcome: 'merges',
      width: 1,
      depth: 12,
      height: 3,
      compartments: 2,
      fromEmptySpace: 0,
      taller: 0,
      loseShape: 0,
      inTheWay: 0,
      inPieces: false,
    });
    expect(text).toContain('one bin of 1 x 12 units, 3u high, with 2 compartments');
    expect(text).toContain('It prints in one piece.');
    expect(text).not.toContain('does not create it yet');
  });

  it('counts what the merge window warns about', async () => {
    const layout = drawer([
      at('a', [0, 0, 5, 1], { linkedDesignId: designId('d1') }),
      at('b', [0, 1, 2, 2], { height: heightUnits(6) }),
      at('other', [3, 1, 1, 1]),
    ]);
    const { merge, text } = await merged(layout, ['a', 'b']);
    expect(merge).toMatchObject({
      outcome: 'merges',
      height: 6,
      compartments: 3,
      fromEmptySpace: 1,
      taller: 1,
      loseShape: 1,
      inTheWay: 1,
      inPieces: false,
    });
    expect(text).toContain('Compartments from empty space: 1.');
    expect(text).toContain('does not create it yet');
    const wide = drawer([at('a', [0, 0, 6, 1]), at('b', [6, 0, 6, 1])]);
    expect((await merged(wide, ['a', 'b'])).text).toContain('It prints in pieces');
  });

  it.each([
    ['too-large', [0, 0, 26, 1], [26, 0, 26, 1], '52 x 1', 'at most 50 units on a side'],
    ['footprint-too-large', [0, 0, 20, 33], [20, 0, 20, 33], '40 x 33', 'at most 1024 square'],
  ] as const)('gives the numbers of a merge that is %s', async (kind, a, b, size, limit) => {
    const { merge, text } = await merged(drawer([at('a', a), at('b', b)]), ['a', 'b']);
    expect(merge).toMatchObject({ outcome: 'refused', reason: { kind } });
    expect(text).toContain(`${size} units`);
    expect(text).toContain(limit);
  });

  it('counts a bin that the list names two times as one bin', async () => {
    const { merge, text } = await merged(drawer([at('a', [0, 0, 1, 1])]), ['a', 'a']);
    expect(merge).toEqual({ outcome: 'refused', reason: { kind: 'too-few-bins', count: 1 } });
    expect(text).toContain('a merge takes 2 bins or more');
  });

  it('refuses unknown ids, stashed bins and bins of two layers', async () => {
    const layout = drawer([
      at('a', [0, 0, 1, 1]),
      at('up', [1, 0, 1, 1], { layerId: layerId('layer2') }),
      at('waits', [0, 0, 1, 1], { layerId: STAGING_ID }),
    ]);
    const reasonOf = async (ids: string[]) => {
      const { merge, text } = await merged(layout, ids);
      expect(text).toContain('The app cannot merge these bins');
      return merge?.outcome === 'refused' ? merge.reason : merge;
    };
    expect(await reasonOf(['a', 'gone'])).toEqual({ kind: 'unknown-bins', count: 1 });
    expect(await reasonOf(['a', 'waits'])).toEqual({ kind: 'in-stash', count: 1 });
    expect(await reasonOf(['a', 'up'])).toEqual({ kind: 'other-layers', layers: 2 });
  });

  it('says that it could not check when the check is absent, gives nothing or fails', async () => {
    const layout = drawer([at('a', [0, 0, 1, 1]), at('b', [1, 0, 1, 1])]);
    for (const check of [
      undefined,
      () => Promise.resolve(null),
      () => Promise.reject(new Error('no chunk')),
    ]) {
      const data = await read(source(layout, { mergeCheck: check }), { mergeBins: ['a', 'b'] });
      expect(data.merge).toEqual({ outcome: 'unavailable' });
      expect(formatReadMyLayout(data)).toContain('could not check the merge');
    }
  });

  it('leaves a read without mergeBins as it was, and out of the read of the MCP server', async () => {
    const layout = drawer([at('a', [0, 0, 1, 1]), at('b', [1, 0, 1, 1])]);
    const plain = await read(source(layout), {});
    const checked = await read(source(layout), { mergeBins: ['a', 'b'] });
    const { merge: _merge, ...rest } = checked;
    expect(plain).toEqual(rest);
    expect(plain).not.toHaveProperty('merge');
    expect(formatReadMyLayout(checked).startsWith(formatReadMyLayout(plain))).toBe(true);
    expect(readMyLayoutData.safeParse(checked).success).toBe(false);
  });

  it('takes 2 to 80 ids', async () => {
    const layout = drawer([at('a', [0, 0, 1, 1])]);
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `b${i}`);
    for (const n of [1, 81]) {
      const run = await runReaderTool(source(layout), 'read_my_layout', { mergeBins: ids(n) });
      expect(isOk(run)).toBe(false);
    }
    expect((await read(source(layout), { mergeBins: ids(80) })).merge).toMatchObject({
      reason: { kind: 'unknown-bins', count: 80 },
    });
  });

  it('keeps the merge result of a layout that fills the read budget', async () => {
    const items = [1, 2, 3].map((n) => ({ id: `i${n}`, name: '六角レンチ'.repeat(10) }));
    const bins = Array.from({ length: 120 }, (_, i) =>
      at(`bin-${i}`, [i % 12, Math.floor(i / 12), 1, 1], { label: '工具箱'.repeat(8), items })
    );
    const data = await read(source(drawer(bins)), { mergeBins: ['bin-0', 'bin-1'] });
    expect(data.merge?.outcome).toBe('merges');
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThanOrEqual(
      READER_LIMITS.LAYOUT_BYTES
    );
  });
});
