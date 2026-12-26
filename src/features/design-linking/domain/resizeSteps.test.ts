import { describe, expect, it } from 'vitest';
import { binId, designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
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
    forgetResize(4, id);
    expect(resizesIn(4).size).toBe(0);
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
});
