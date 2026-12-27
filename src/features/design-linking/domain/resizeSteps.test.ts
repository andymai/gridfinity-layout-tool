import { describe, expect, it } from 'vitest';
import { binId, designId } from '@/core/types';
import { paramsAtSize } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { CellMask } from '@/shared/utils/cellMask';
import type { DesignResize } from './resizeSteps';
import { acrossResize, forgetResize, noteResize, noteStored, resizesIn } from './resizeSteps';

const resize: DesignResize = {
  binId: binId('bin'),
  previous: { width: 2, depth: 2, height: 3 },
  next: { width: 3, depth: 2, height: 3 },
};
const at = (width: number) => ({ ...DEFAULT_BIN_PARAMS, width });

describe('resizeSteps', () => {
  it('keeps every design of a step, and drops the steps that undo cannot reach', () => {
    for (let i = 0; i < 150; i++) noteResize(1, designId(`d${i}`), resize, new Set([1]));
    noteResize(2, designId('d0'), resize, new Set([1, 2]));
    expect(resizesIn(1).size).toBe(150);

    noteResize(3, designId('d0'), resize, new Set([2, 3]));
    expect(resizesIn(1).size).toBe(0);
    expect(resizesIn(2).size).toBe(1);
  });

  it('spans all resizes of a design in one step', () => {
    const id = designId('twice');
    noteResize(4, id, resize, new Set([4]));
    noteStored(4, id, at(2), at(3));
    noteResize(
      4,
      id,
      { ...resize, previous: resize.next, next: { ...resize.next, width: 4 } },
      new Set([4])
    );
    noteStored(4, id, at(3), at(4));
    expect(resizesIn(4).get(id)).toMatchObject({
      previous: { width: 2 },
      next: { width: 4 },
      stored: { from: { width: 2 }, to: { width: 4 } },
    });
    noteResize(4, designId('refused'), resize, new Set([4]));
    forgetResize(4, designId('refused'));
    expect([...resizesIn(4).keys()]).toEqual([id]);
  });

  it('takes back what the resize changed, and keeps what was edited since', () => {
    const from = { ...at(3), scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } };
    const to = { ...from, width: 2 };
    expect(acrossResize(to, to, from)).toBe(from);
    expect(acrossResize({ ...to, wallThickness: 2.4 }, to, from)).toMatchObject({
      width: 3,
      wallThickness: 2.4,
      scoop: { enabled: true },
    });
  });

  it('keeps a side that was edited since, when the resize did not change it', () => {
    const cells = Array.from({ length: 6 * 4 }, (_, i) => (i % 6 >= 4 && i >= 12 ? 0 : 1));
    const from = { ...at(3), cellMask: { cols: 6, rows: 4, cells } as unknown as CellMask };
    const { cellMask: _shape, ...plain } = from;
    const to = { ...plain, width: 2 };
    const back = acrossResize({ ...to, depth: 4 }, to, from);

    expect(back).toMatchObject({ width: 3, depth: 4 });
    expect(back.cellMask).toMatchObject({ cols: 6, rows: 8 });
    expect(acrossResize({ ...to, depth: 4 }, from, to)).toMatchObject({ width: 2, depth: 4 });
  });

  it('takes back a full fill that is held from the floor, after an edit of another setting', () => {
    const { cutoutConfig } = DEFAULT_BIN_PARAMS;
    const from = paramsAtSize(
      { ...DEFAULT_BIN_PARAMS, cutoutConfig: { ...cutoutConfig, fillReference: 'floor' } },
      { width: 2, depth: 2, height: 3 }
    );
    const to = paramsAtSize(from, { width: 2, depth: 2, height: 2 });
    expect([from.cutoutConfig.topOffset, to.cutoutConfig.topOffset]).toEqual([0, 0]);
    expect(acrossResize({ ...to, wallThickness: 2.4 }, to, from)).toMatchObject({
      height: 3,
      wallThickness: 2.4,
      cutoutConfig: { topOffset: 0 },
    });
  });

  it('takes back one setting of a group in which another was edited since', () => {
    const { cutoutConfig } = DEFAULT_BIN_PARAMS;
    const from = { ...at(3), height: 6, cutoutConfig: { ...cutoutConfig, topOffset: 5 } };
    const to = { ...from, height: 3, cutoutConfig: { ...cutoutConfig, topOffset: 0 } };
    const edited = { ...to, cutoutConfig: { ...to.cutoutConfig, minSpacing: 7 } };
    expect(acrossResize(edited, to, from)).toMatchObject({
      height: 6,
      cutoutConfig: { topOffset: 5, minSpacing: 7 },
    });
  });

  it('keeps what an earlier resize of the step stored when a later one fails', () => {
    const id = designId('half');
    noteResize(5, id, resize, new Set([5]));
    noteStored(5, id, at(2), at(3));
    forgetResize(5, id);
    expect(resizesIn(5).get(id)).toMatchObject({ stored: { to: { width: 3 } } });
  });
});
