import { describe, expect, it } from 'vitest';
import {
  READER_LIMITS,
  appReadMyLayoutData,
  formatReadMyLayout,
  readMyLayoutData,
} from '@/agent/contract';
import { runReaderTool } from '@/agent/reader/readers';
import type { ReaderSource } from '@/agent/reader/readers';
import { STAGING_ID } from '@/core/constants';
import { isOk, ok } from '@/core/result';
import { binId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { mergeCheck } from '@/shell/AskAi/adapters/mergeCheck';

type Place = readonly [x: number, y: number, width: number, depth: number];

const at = (id: string, [x, y, width, depth]: Place, extra: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    height: heightUnits(3),
    ...extra,
  });

const BINS = [
  at('a', [0, 0, 1, 1]),
  at('b', [1, 0, 1, 1]),
  at('seven', [3, 0, 1, 7]),
  at('six', [3, 7, 1, 6]),
  at('front', [5, 0, 1, 6]),
  at('back', [5, 6, 1, 6]),
  at('long', [0, 20, 26, 1]),
  at('longer', [26, 20, 26, 1]),
  at('large', [0, 21, 20, 33]),
  at('larger', [20, 21, 20, 33]),
  at('up', [1, 0, 1, 1], { layerId: layerId('layer2') }),
  at('waits', [0, 0, 1, 1], { layerId: STAGING_ID }),
];

async function read(ids?: readonly string[], bins = BINS, check?: ReaderSource['mergeCheck']) {
  const layout = createTestLayout({ name: 'Desk', bins, printBedSize: mm(300) });
  const source: ReaderSource = {
    library: () => Promise.resolve(ok(null)),
    layout: () => Promise.resolve(ok(null)),
    settings: () => Promise.reject(new Error('not read')),
    preview: () => layout,
    mergeCheck: check ?? ((chosen, open) => Promise.resolve(mergeCheck(chosen, open))),
  };
  const run = await runReaderTool(source, 'read_my_layout', ids ? { mergeBins: ids } : {});
  if (!isOk(run)) throw new Error('the input is refused');
  const data = appReadMyLayoutData.parse(run.value);
  return { data, merge: data.merge, text: formatReadMyLayout(data) };
}

describe('the merge check in the layout read', () => {
  it('merges 1 x 6 behind 1 x 7', async () => {
    const { merge } = await read(['seven', 'six']);
    expect(merge).toMatchObject({ width: 1, depth: 13, compartments: 2 });
  });

  it('refuses walls that no grid can hold', async () => {
    const tight = [at('a', [0, 0, 0.5, 1]), at('b', [0.5, 0, 0.5, 1]), at('c', [1, 0, 49, 1])];
    const { merge, text } = await read(['a', 'b', 'c'], tight);
    expect(merge).toEqual({ outcome: 'refused', reason: { kind: 'no-grid', max: 12 } });
    expect(text).toContain('their sizes are too uneven, so no grid of at most 12 columns');
  });

  it('says that 13 bins in a column need a 1 x 13 grid, over the limit of 12', async () => {
    const thirteen = Array.from({ length: 13 }, (_, i) => at(`n${i}`, [0, i, 1, 1]));
    const { merge, text } = await read(
      thirteen.map(({ id }) => id),
      thirteen
    );
    const reason = { kind: 'grid-overflow', cols: 1, rows: 13, max: 12 };
    expect(merge).toEqual({ outcome: 'refused', reason });
    expect(text).toMatch(/a grid of 1 x 13 compartments, .* at most 12 columns and 12 rows/);
    expect(text).toContain('A merge of fewer bins can need a smaller grid.');
  });

  it.each([
    [['long', 'longer'], { kind: 'too-large', width: 52, depth: 1, max: 50 }, '50 units on a side'],
    [
      ['large', 'larger'],
      { kind: 'footprint-too-large', width: 40, depth: 33, max: 1024 },
      'at most 1024 square units',
    ],
    [['a', 'a'], { kind: 'too-few-bins', count: 1 }, 'a merge takes 2 bins or more'],
    [['a', 'gone'], { kind: 'unknown-bins', count: 1 }, 'does not have 1 of the ids'],
    [['a', 'waits'], { kind: 'in-stash', count: 1 }, '1 of them is in the stash'],
    [['a', 'up'], { kind: 'other-layers', layers: 2 }, 'they are on 2 layers'],
  ])('refuses %j with the reason', async (ids, reason, says) => {
    const { merge, text } = await read(ids);
    expect(merge).toEqual({ outcome: 'refused', reason });
    expect(text).toContain('the app cannot merge these bins');
    expect(text).toContain(says);
  });

  it('gives the size and the compartments of a merge that works', async () => {
    const { merge, text } = await read(['front', 'back']);
    expect(merge).toMatchObject({ width: 1, depth: 12, height: 3, inTheWay: 0, inPieces: true });
    expect(text).toContain('one bin of 1 x 12 units, 3u high, with 2 compartments');
    expect(text).toContain('It prints in pieces');
    expect(text).not.toContain('does not create it yet');
  });

  it('counts what the merge window warns about', async () => {
    const linked = at('a', [0, 0, 5, 1], { linkedDesignId: designId('d1') });
    const tall = at('b', [0, 1, 2, 2], { height: heightUnits(6) });
    const { merge, text } = await read(['a', 'b'], [linked, tall, at('other', [3, 1, 1, 1])]);
    expect(merge).toEqual({
      outcome: 'merges',
      width: 5,
      depth: 3,
      height: 6,
      compartments: 3,
      fromEmptySpace: 1,
      taller: 1,
      loseShape: 1,
      inTheWay: 1,
      inPieces: false,
    });
    expect(text).toContain('Compartments from empty space: 1. Bins that get taller: 1.');
    expect(text).toContain('does not create it yet');
  });

  it.each([
    ['gives nothing', () => Promise.resolve(null)],
    ['does not load', () => Promise.reject(new Error('no chunk'))],
  ])('says that it could not check when the check %s', async (_, check) => {
    const { merge, text } = await read(['a', 'b'], BINS, check);
    expect(merge).toEqual({ outcome: 'unavailable' });
    expect(text).toContain('could not check the merge');
  });

  it('leaves a read without mergeBins as it was, and the read of the MCP server', async () => {
    const plain = await read();
    const checked = await read(['a', 'b']);
    expect(plain.data).not.toHaveProperty('merge');
    expect(checked.data).toEqual({ ...plain.data, merge: checked.merge });
    expect(checked.text.startsWith(`${plain.text}\nMerge check:`)).toBe(true);
    expect(readMyLayoutData.safeParse(checked.data).success).toBe(false);
  });

  it('takes 2 to 80 ids', async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `b${i}`);
    await expect(read(ids(1))).rejects.toThrow('refused');
    await expect(read(ids(81))).rejects.toThrow('refused');
    expect((await read(ids(80))).merge?.outcome).toBe('refused');
  });

  it('keeps the merge result of a layout that fills the read budget', async () => {
    const items = [1, 2, 3].map((n) => ({ id: `i${n}`, name: '六角レンチ'.repeat(10) }));
    const bins = Array.from({ length: 120 }, (_, i) =>
      at(`b${i}`, [i % 12, Math.floor(i / 12), 1, 1], { label: '工具箱'.repeat(8), items })
    );
    const { data } = await read(['b0', 'b1'], bins);
    expect(data.merge?.outcome).toBe('merges');
    const bytes = new TextEncoder().encode(JSON.stringify(data)).length;
    expect(bytes).toBeLessThanOrEqual(READER_LIMITS.LAYOUT_BYTES);
  });
});
