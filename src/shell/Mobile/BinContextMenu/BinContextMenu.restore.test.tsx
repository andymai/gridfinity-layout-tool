import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { STAGING_ID } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useToastStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { BinContextMenu } from '@/shell/Mobile/BinContextMenu/BinContextMenu';

const L1 = layerId('layer1');
const L2 = layerId('layer2');
const RESTORED = 'Restored 1 bin from stash';
const HALF_RESTORED = 'Restored 1/2 from stash (1 still in stash)';
const MOVED = '1 bin moved to layer';
const DRAG = 'Drag bin from stash to place it on a layer';

function binAt(id: string, x: number, y: number, overrides: Partial<Bin> = {}): Bin {
  return createTestBin({
    id: binId(id),
    layerId: L1,
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });
}

const stashedAt = (x: number, y: number): Bin => binAt('stashed', x, y, { layerId: STAGING_ID });

function moveToGrid(bin: Bin, overrides: Partial<Layout>, layerName?: string): void {
  useLayoutStore.setState({ layout: createTestLayout(overrides) });
  render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} source="staging" />);
  fireEvent.click(screen.getByText('Move to grid'));
  if (layerName !== undefined) fireEvent.click(screen.getByText(layerName));
}

function place(id: string): Pick<Bin, 'layerId' | 'x' | 'y'> | undefined {
  const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === id);
  return bin && { layerId: bin.layerId, x: bin.x, y: bin.y };
}

const toasts = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);
const undoSteps = (): number => useHistoryStore.getState().past.length;

describe('BinContextMenu "Move to grid" on a stashed bin', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('puts the bin back at its own place while another bin is in the corner', () => {
    const bin = stashedAt(4, 3);
    moveToGrid(bin, { bins: [binAt('corner', 0, 0), bin] });

    expect(place('stashed')).toEqual({ layerId: L1, x: 4, y: 3 });
    expect(toasts()).toEqual([RESTORED]);
  });

  it('puts the bin back at its own place on the chosen layer', () => {
    const bin = stashedAt(4, 3);
    moveToGrid(
      bin,
      {
        layers: [
          { id: L1, name: 'Lower', height: heightUnits(3) },
          { id: L2, name: 'Upper', height: heightUnits(3) },
        ],
        bins: [bin],
      },
      'Upper'
    );

    expect(place('stashed')).toEqual({ layerId: L2, x: 4, y: 3 });
    expect(toasts()).toEqual([RESTORED]);
  });

  it('uses the corner when the old place is taken, in one undo step', () => {
    const bin = stashedAt(4, 3);
    moveToGrid(bin, { bins: [binAt('taker', 4, 3), bin] });

    expect(place('stashed')).toEqual({ layerId: L1, x: 0, y: 0 });
    expect(toasts()).toEqual([MOVED]);
    expect(undoSteps()).toBe(1);

    act(() => useHistoryStore.getState().undo());
    expect(place('stashed')).toEqual({ layerId: STAGING_ID, x: 4, y: 3 });
  });

  it('uses the corner when the old place is outside a smaller drawer', () => {
    const bin = stashedAt(9, 7);
    moveToGrid(bin, {
      drawer: { width: gridUnits(5), depth: gridUnits(5), height: heightUnits(12) },
      bins: [bin],
    });

    expect(place('stashed')).toEqual({ layerId: L1, x: 0, y: 0 });
    expect(toasts()).toEqual([MOVED]);
  });

  it('keeps the bin in the stash when the layer is full, with no undo step', () => {
    const bin = stashedAt(4, 3);
    const full = binAt('full', 0, 0, { width: gridUnits(10), depth: gridUnits(8) });
    moveToGrid(bin, { bins: [full, bin] });

    expect(place('stashed')).toEqual({ layerId: STAGING_ID, x: 4, y: 3 });
    expect(toasts()).toEqual([DRAG]);
    expect(undoSteps()).toBe(0);
  });

  it('puts both halves of a stashed pair back, in one undo step', () => {
    const [block, rest] = createTestKnifePair({ layerId: STAGING_ID });
    moveToGrid(rest, { bins: [binAt('corner', 0, 0), block, rest] });

    expect(place('block')).toEqual({ layerId: L1, x: block.x, y: block.y });
    expect(place('rest')).toEqual({ layerId: L1, x: rest.x, y: rest.y });
    expect(toasts()).toEqual(['Restored 2 bins from stash']);
    expect(undoSteps()).toBe(1);
  });

  it.each(['block', 'rest'])('puts back only the half that fits, from the %s', (clicked) => {
    const [block, rest] = createTestKnifePair({ layerId: STAGING_ID });
    moveToGrid(clicked === 'block' ? block : rest, {
      bins: [binAt('taker', block.x, block.y), block, rest],
    });

    expect(place('block')).toEqual({ layerId: STAGING_ID, x: block.x, y: block.y });
    expect(place('rest')).toEqual({ layerId: L1, x: rest.x, y: rest.y });
    expect(toasts()).toEqual([HALF_RESTORED]);
  });

  it('puts one half back when its partner is already on the grid', () => {
    const [block, rest] = createTestKnifePair();
    const stashedRest = { ...rest, layerId: STAGING_ID };
    moveToGrid(stashedRest, { bins: [block, stashedRest] });

    expect(place('block')).toEqual({ layerId: L1, x: block.x, y: block.y });
    expect(place('rest')).toEqual({ layerId: L1, x: rest.x, y: rest.y });
    expect(toasts()).toEqual([RESTORED]);
  });

  it('takes the bin back to the stash with one undo', () => {
    const bin = stashedAt(4, 3);
    moveToGrid(bin, { bins: [binAt('corner', 0, 0), bin] });
    expect(undoSteps()).toBe(1);

    act(() => useHistoryStore.getState().undo());
    expect(place('stashed')).toEqual({ layerId: STAGING_ID, x: 4, y: 3 });
  });
});
