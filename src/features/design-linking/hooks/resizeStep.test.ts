import { beforeEach, describe, expect, it } from 'vitest';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Layout } from '@/core/types';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { completeStep, resizeOf } from './resizeStep';

const DESIGN = designId('pens');
const FIRST = binId('first');
const SECOND = binId('second');
const at = (width: number) => ({ width, depth: 2, height: 3 });
const widths = (layout: Layout) => layout.bins.map((bin) => bin.width);
const setWidth = (width: number) => {
  expectOk(createCqrsMutations(commandBus).updateBin(FIRST, { width: gridUnits(width) }));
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

describe('completeStep', () => {
  const { updateBin } = createCqrsMutations(commandBus);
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

  it('gives the size to the bins that wait for it, up to the step that gives them another one', () => {
    const resize = resizeTo(3, 2);
    setWidth(4);
    expectOk(updateBin(SECOND, { width: gridUnits(4) }));
    setWidth(5);

    completeStep(resize, { id: DESIGN, size: at(3), before: [at(2)] }, undefined, updateBin);

    const { past } = useHistoryStore.getState();
    expect(past.map((entry) => widths(entry.layout))).toEqual([
      [2, 2],
      [3, 3],
      [4, 3],
      [4, 4],
    ]);
    expect(widths(useLayoutStore.getState().layout)).toEqual([5, 4]);
  });

  it('takes the print mark off a bin that gets another size', () => {
    expectOk(updateBin(SECOND, { printed: true }));
    const resize = resizeTo(3, 2);
    setWidth(4);

    completeStep(resize, { id: DESIGN, size: at(3), before: [at(2)] }, undefined, updateBin);

    const after = useHistoryStore.getState().past.at(-1)?.layout.bins[1];
    expect(after?.width).toBe(3);
    expect(after?.printed).toBeUndefined();
  });

  it('leaves a bin as it is that would be too high in the drawer', () => {
    const { layout } = useLayoutStore.getState();
    const [first, second] = layout.bins;
    const [base] = layout.layers;
    const top = { ...base, id: layerId('top'), name: 'Top' };
    const under = {
      ...second,
      id: binId('under'),
      linkedDesignId: undefined,
      height: heightUnits(6),
    };
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, height: heightUnits(10) },
        layers: [base, top],
        bins: [first, { ...second, layerId: top.id }, under],
      },
    });
    const tall = { ...at(2), height: 6 };
    expectOk(updateBin(FIRST, { height: heightUnits(6) }));
    const resize = resizeOf({
      type: 'bin-resized',
      binId: FIRST,
      linkedDesignId: DESIGN,
      newDimensions: tall,
      previousDimensions: at(2),
    });
    expectOk(updateBin(FIRST, { height: heightUnits(7) }));

    completeStep(resize, { id: DESIGN, size: tall, before: [at(2)] }, undefined, updateBin);

    const after = useHistoryStore.getState().past.at(-1)?.layout.bins;
    expect(after?.map((bin) => bin.height)).toEqual([6, 3, 6]);
  });

  it('changes nothing for an undo, which has its bins in place', () => {
    const resize = resizeTo(3, 2);
    setWidth(4);
    const { past } = useHistoryStore.getState();
    completeStep(
      { ...resize, restored: { direction: 'redo', step: 1 } },
      { id: DESIGN, size: at(3), before: [at(2)] },
      undefined,
      updateBin
    );
    expect(useHistoryStore.getState().past).toEqual(past);
  });
});
