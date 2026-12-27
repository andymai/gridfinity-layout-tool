import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { batch, commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layoutId } from '@/core/types';
import type { Layout } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { putBackRefused, takeBackStored } from './refusedResize';
import { resizeOf } from './resizeStep';
import type { Resize } from './resizeStep';

const DESIGN = designId('pens');
const [FIRST, SECOND, GONE] = [binId('first'), binId('second'), binId('gone')];
const at = (width: number) => ({ width, depth: 2, height: 3 });
const widths = ({ bins }: Layout) => Object.fromEntries(bins.map((bin) => [bin.id, bin.width]));
const now = () => widths(useLayoutStore.getState().layout);
const history = () => useHistoryStore.getState();

describe('putBackRefused', () => {
  const { updateBin, deleteBin } = createCqrsMutations(commandBus);

  beforeEach(() => {
    resetAllStores();
    history().clear();
    const linked = (id: string, y: number) =>
      createTestBin({
        id: binId(id),
        y: gridUnits(y),
        width: gridUnits(8),
        depth: gridUnits(2),
        height: heightUnits(3),
        linkedDesignId: DESIGN,
      });
    const layout = createTestLayout({
      bins: [linked('first', 0), linked('second', 2), linked('gone', 4)],
    });
    const drawer = { ...layout.drawer, width: gridUnits(20), depth: gridUnits(10) };
    useLayoutStore.setState({ layout: { ...layout, drawer } });
    expectOk(deleteBin(GONE));
    batch(() => {
      for (const id of [FIRST, SECOND]) expectOk(updateBin(id, { width: gridUnits(4) }));
    });
  });

  const restored = (direction: 'undo' | 'redo'): Resize => {
    const step = history().past.at(-1)?.step ?? 0;
    history().undo();
    if (direction === 'redo') history().redo();
    const [previousDimensions, newDimensions] =
      direction === 'undo' ? [at(4), at(8)] : [at(8), at(4)];
    return resizeOf({
      type: 'bin-resized',
      binId: FIRST,
      linkedDesignId: DESIGN,
      newDimensions,
      previousDimensions,
      restored: { direction, step },
    });
  };

  it('takes an undo back, also in the steps before it and for a bin deleted since', () => {
    const event = restored('undo');
    expect(now()).toEqual({ first: 8, second: 8 });

    putBackRefused(event, true, updateBin);

    expect(now()).toEqual({ first: 4, second: 4 });
    expect(history().past.map((entry) => widths(entry.layout))).toEqual([
      { first: 4, second: 4, gone: 4 },
    ]);
    expect(history().future.map((entry) => widths(entry.layout))).toEqual([
      { first: 4, second: 4 },
    ]);
  });

  it('adds no undo step when an edit since the undo dropped the redo', () => {
    const event = restored('undo');
    expectOk(updateBin(SECOND, { y: gridUnits(6) }));

    putBackRefused(event, true, updateBin);

    expect(now()).toEqual({ first: 4, second: 4 });
    expect(history().past).toHaveLength(2);
    history().undo();
    expect(now()).toEqual({ first: 4, second: 4 });
    expect(useLayoutStore.getState().layout.bins[1].y).toBe(2);
  });

  it('takes a redo back, and leaves the steps before it', () => {
    const event = restored('redo');
    expect(now()).toEqual({ first: 4, second: 4 });

    putBackRefused(event, true, updateBin);

    expect(now()).toEqual({ first: 8, second: 8 });
    expect(history().past.map((entry) => widths(entry.layout))).toEqual([
      { first: 8, second: 8, gone: 8 },
      { first: 8, second: 8 },
    ]);
  });

  it('leaves a bin alone that was resized since', () => {
    const event = restored('undo');
    expectOk(updateBin(SECOND, { width: gridUnits(6) }));

    putBackRefused(event, true, updateBin);

    expect(now()).toEqual({ first: 4, second: 6 });
  });

  it('leaves the bin of that id alone in a copy of the layout that opened since', () => {
    const event = resizeOf({
      type: 'bin-resized',
      binId: FIRST,
      linkedDesignId: DESIGN,
      newDimensions: at(4),
      previousDimensions: at(8),
    });
    const { layout, importLayout } = useLayoutStore.getState();
    const bins = layout.bins.map((bin) =>
      bin.id === FIRST ? { ...bin, width: gridUnits(6) } : bin
    );
    importLayout({ ...layout, bins }, layoutId('copy'), 'init');
    history().clear();

    putBackRefused(event, true, updateBin);

    expect(now()).toEqual({ first: 6, second: 8 });
  });

  it('takes the refused size out of the steps of a bin that was resized since', () => {
    const event = restored('undo');
    expectOk(updateBin(SECOND, { width: gridUnits(6) }));

    putBackRefused(event, true, updateBin);

    history().undo();
    expect(now()).toEqual({ first: 4, second: 4 });
  });
});

describe('takeBackStored', () => {
  const from = { ...DEFAULT_BIN_PARAMS, width: 2 };
  const to = { ...DEFAULT_BIN_PARAMS, width: 3 };
  const save = () =>
    saveDesign({
      id: DESIGN,
      name: 'Pens',
      params: to,
      thumbnail: null,
      exportFileNameConfig: null,
    });

  it('keeps an edit that another tab stores between its read and its write', async () => {
    const design = expectOk(await save());
    const { get } = IDBObjectStore.prototype;
    const read = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange
    ) {
      const request = get.call(this, key);
      request.addEventListener('success', () => {
        const params = { ...to, wallThickness: 2.4 };
        const updatedAt = new Date(Date.now() + 1000).toISOString();
        const store = this.transaction.db.transaction(this.name, 'readwrite');
        store.objectStore(this.name).put({ ...design, params, updatedAt });
      });
      return request;
    });
    onTestFinished(() => void read.mockRestore());

    expect(await takeBackStored(DESIGN, { from, to })).toBe(true);
    expect(expectOk(await loadDesign(DESIGN)).params).toMatchObject({
      width: 2,
      wallThickness: 2.4,
    });
  });

  it('says so when the design is gone', async () => {
    expect(await takeBackStored(designId('deleted'), { from, to })).toBe(false);
  });
});
