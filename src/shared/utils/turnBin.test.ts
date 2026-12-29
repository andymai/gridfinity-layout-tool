import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layer } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { getRestingStack } from './restingStack';
import { turnBin } from './turnBin';

beforeEach(resetAllStores);

function turn(bins: readonly Bin[], id: string, layers?: Layer[]) {
  useLayoutStore.setState({
    layout: createTestLayout({ bins: [...bins], ...(layers && { layers }) }),
  });
  const { layout } = useLayoutStore.getState();
  const bin = layout.bins.find((b) => b.id === id);
  if (!bin) throw new Error(`no bin ${id}`);
  const addToast = vi.fn();
  const turned = turnBin(bin, {
    layout,
    updateBin: layoutCommands.updateBin,
    addToast,
    t: (key) => key,
  });
  const placed = useLayoutStore
    .getState()
    .layout.bins.map(({ x, y, width, depth }) => [x, y, width, depth]);
  return { turned, placed, toasts: addToast.mock.calls.map(([message]) => message) };
}

describe('turnBin', () => {
  it.each(['block', 'rest'])('turns a knife block and its rest together, from the %s', (id) => {
    const { turned, placed, toasts } = turn(createTestKnifePair(), id);
    expect(turned).toBe(true);
    expect(placed).toEqual([
      [0, 4, 3, 1],
      [0, 2, 1, 1],
    ]);
    expect(toasts).toEqual([]);
  });

  it('turns halves that each land on the cells of the other', () => {
    const [block, rest] = createTestKnifePair();
    const { turned, placed } = turn([block, { ...rest, depth: gridUnits(3) }], 'block');
    expect(turned).toBe(true);
    expect(placed).toEqual([
      [0, 4, 3, 1],
      [0, 2, 3, 1],
    ]);
  });

  it('turns neither half where a bin above would be left on a clearance', () => {
    const layers = [1, 2].map((n) => ({
      id: layerId(`layer-${n}`),
      name: `Layer ${n}`,
      height: heightUnits(3),
    }));
    const [block, rest] = createTestKnifePair({ layerId: layers[0].id });
    const pair = [block, { ...rest, depth: gridUnits(3) }];
    const low = createTestBin({
      id: binId('low'),
      layerId: layers[0].id,
      x: gridUnits(1),
      y: gridUnits(3),
      height: heightUnits(block.height - 1),
      clearanceHeight: heightUnits(1),
    });
    const above = createTestBin({
      id: binId('above'),
      layerId: layers[1].id,
      x: gridUnits(0),
      y: gridUnits(3),
      width: gridUnits(2),
    });
    expect(getRestingStack([...pair, low, above], layers).onClearance).toEqual([]);

    const { turned, placed, toasts } = turn([...pair, low, above], 'block', layers);
    expect(turned).toBe(false);
    expect(placed.slice(0, 2)).toEqual([
      [0, 2, 1, 3],
      [2, 2, 1, 3],
    ]);
    expect(toasts).toEqual(['toast.pairRotateBlocked']);
  });

  it('turns neither half where one has no room', () => {
    const pair = createTestKnifePair();
    const inTheWay = createTestBin({ id: binId('other'), x: gridUnits(2), y: gridUnits(4) });
    const { turned, placed, toasts } = turn([...pair, inTheWay], 'rest');
    expect(turned).toBe(false);
    expect(placed.slice(0, 2)).toEqual([
      [0, 2, 1, 3],
      [2, 2, 1, 1],
    ]);
    expect(toasts).toEqual(['toast.pairRotateBlocked']);
  });

  it('turns neither half where one has its size locked', () => {
    const [block, rest] = createTestKnifePair();
    const { turned, toasts } = turn([{ ...block, locked: true }, rest], 'rest');
    expect(turned).toBe(false);
    expect(toasts).toEqual(['toast.binSizeLocked']);
  });

  it('turns a stashed pair where it lies', () => {
    const { placed } = turn(createTestKnifePair({ layerId: STAGING_ID }), 'rest');
    expect(placed).toEqual([
      [0, 2, 3, 1],
      [2, 2, 1, 1],
    ]);
  });

  it('turns a block alone when its rest is in the stash', () => {
    const [block, rest] = createTestKnifePair();
    const { placed } = turn([block, { ...rest, layerId: STAGING_ID }], 'block');
    expect(placed).toEqual([
      [0, 2, 3, 1],
      [2, 2, 1, 1],
    ]);
  });

  it('says why a stashed bin with a side over the limit does not turn', () => {
    const long = createTestBin({ id: binId('long'), layerId: STAGING_ID, width: gridUnits(60) });
    const { turned, toasts } = turn([long], 'long');
    expect(turned).toBe(false);
    expect(toasts).toEqual(['toast.binTooLarge']);
  });

  it('says why a square design bin over the limit does not turn', () => {
    const side = gridUnits(60);
    const square = createTestBin({
      id: binId('square'),
      layerId: STAGING_ID,
      width: side,
      depth: side,
      linkedDesignId: designId('design'),
    });
    const { turned, toasts } = turn([square], 'square');
    expect(turned).toBe(false);
    expect(toasts).toEqual(['toast.binTooLarge']);
  });

  it('turns neither half of a stashed pair where one has a side over the limit', () => {
    const [block, rest] = createTestKnifePair({ layerId: STAGING_ID });
    const { turned, placed, toasts } = turn([block, { ...rest, depth: gridUnits(60) }], 'block');
    expect(turned).toBe(false);
    expect(placed).toEqual([
      [0, 2, 1, 3],
      [2, 2, 1, 60],
    ]);
    expect(toasts).toEqual(['toast.binTooLarge']);
  });

  it('says where a bin went when it had to move to turn', () => {
    const bin = createTestBin({ id: binId('long'), y: gridUnits(7), width: gridUnits(3) });
    const { turned, toasts } = turn([bin], 'long');
    expect(turned).toBe(true);
    expect(toasts).toEqual(['toast.rotateRepositioned']);
  });
});
