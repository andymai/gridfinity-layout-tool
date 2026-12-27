import { beforeEach, describe, expect, it } from 'vitest';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits } from '@/core/types';
import type { Layout } from '@/core/types';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { completeInHistory, resizeOf } from './resizeStep';

const DESIGN = designId('pens');
const FIRST = binId('first');
const at = (width: number) => ({ width, depth: 2, height: 3 });
const widths = (layout: Layout) => layout.bins.map((bin) => bin.width);
const setWidth = (width: number) => {
  const { updateBin } = createCqrsMutations(commandBus);
  expectOk(updateBin(FIRST, { width: gridUnits(width) }));
};
const resizeTo = (width: number, from: number) => {
  setWidth(width);
  return resizeOf({
    type: 'bin-resized',
    binId: FIRST,
    linkedDesignId: DESIGN,
    newDimensions: at(width),
    previousDimensions: at(from),
  });
};

describe('completeInHistory', () => {
  beforeEach(() => {
    resetAllStores();
    useHistoryStore.getState().clear();
    const linked = (id: string, x: number) =>
      createTestBin({
        id: binId(id),
        x: gridUnits(x),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        linkedDesignId: DESIGN,
      });
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [linked('first', 0), linked('second', 5)] }),
    });
  });

  it('adds the other bins to the layouts that show the size, and to no other', () => {
    const resize = resizeTo(3, 2);
    setWidth(4);
    setWidth(5);

    completeInHistory(resize, at(3), [at(2)]);

    const { past } = useHistoryStore.getState();
    expect(past.map((entry) => widths(entry.layout))).toEqual([
      [2, 2],
      [3, 3],
      [4, 2],
    ]);
    expect(widths(useLayoutStore.getState().layout)).toEqual([5, 2]);
  });

  it('changes nothing for an undo, which has its bins in place', () => {
    const resize = resizeTo(3, 2);
    setWidth(4);
    const { past } = useHistoryStore.getState();
    completeInHistory({ ...resize, restored: { direction: 'redo', step: 1 } }, at(3), [at(2)]);
    expect(useHistoryStore.getState().past).toEqual(past);
  });
});
