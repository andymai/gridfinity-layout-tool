import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { batch, commandBus, createCqrsMutations } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { binId, designId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, BinId, BinUpdates } from '@/core/types';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import type * as StaleRecovery from '@/shared/pwa/staleRecovery';
import { useLinkingStore } from '../../store';
import { DesignLinkingLoading } from '../DesignLinkingLoading';
import { DesignLinkingFallback } from './DesignLinkingFallback';

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof StaleRecovery>()),
  reloadApp: vi.fn(),
}));

const updateBin = (id: BinId, updates: BinUpdates) =>
  createCqrsMutations(commandBus).updateBin(id, updates);
const bin = (id: string, x: number, width: number, linked?: string): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    width: gridUnits(width),
    depth: gridUnits(2),
    height: heightUnits(3),
    ...(linked === undefined ? {} : { linkedDesignId: designId(linked) }),
  });
const bins = (): readonly Bin[] => useLayoutStore.getState().layout.bins;
const toasts = () => useToastStore.getState().toasts;

const settle = (run: () => void): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

function announce(before: Bin, newWidth: number): void {
  const { width, depth, height, linkedDesignId } = before;
  if (linkedDesignId === undefined) return;
  emitSyncEvent({
    type: 'bin-resized',
    binId: before.id,
    linkedDesignId,
    newDimensions: { width: newWidth, depth, height },
    previousDimensions: { width, depth, height },
  });
}

describe('DesignLinkingFallback', () => {
  let unmount: () => void;

  function show(...shown: Bin[]): readonly Bin[] {
    useLayoutStore.setState({ layout: createTestLayout({ bins: shown }) });
    return bins();
  }

  beforeEach(() => {
    resetAllStores();
    vi.mocked(reloadApp).mockClear();
    ({ unmount } = render(<DesignLinkingFallback />));
  });

  afterEach(() => {
    unmount();
  });

  it('puts a bin back where it was when it shrank from its left edge', async () => {
    const before = show(bin('a', 0, 3, 'tray'), bin('next', 3, 1));
    await settle(() => {
      batch(() => updateBin(binId('a'), { x: gridUnits(1), width: gridUnits(2) }));
      announce(before[0], 2);
    });
    expect(bins()).toEqual(before);
  });

  it('takes back a resize of several designs once, with one message', async () => {
    const before = show(bin('a', 0, 1, 'tray'), bin('b', 3, 1, 'box'), bin('c', 6, 1));
    await settle(() => {
      batch(() => {
        for (const { id } of before) updateBin(id, { width: gridUnits(2) });
      });
      announce(before[0], 2);
      announce(before[1], 2);
    });
    expect(bins()).toEqual(before);
    expect(toasts()).toHaveLength(1);
  });

  // A drag of several bins sends one event for each design, with its first bin.
  it('takes back the other bin of a design when the first one could not grow', async () => {
    const before = show(bin('a', 0, 1, 'tray'), bin('b', 3, 1, 'tray'));
    await settle(() => {
      updateBin(binId('b'), { width: gridUnits(2) });
      announce(before[0], 2);
    });
    expect(bins()).toEqual(before);
    expect(toasts()).toHaveLength(1);
  });

  it('takes back a drag when only the second design could grow', async () => {
    const before = show(bin('a', 0, 1, 'tray'), bin('b', 3, 1, 'box'));
    await settle(() => {
      updateBin(binId('b'), { width: gridUnits(2) });
      announce(before[0], 2);
      announce(before[1], 2);
    });
    expect(bins()).toEqual(before);
  });

  // The drag names the design by its block. A rest has a size of its own.
  it('leaves the new size of a handle rest alone when its block could not grow', async () => {
    const pair = { pairId: 'knives' };
    const [block] = show(
      { ...bin('block', 0, 1, 'tray'), ...pair, pairRole: 'block' },
      { ...bin('rest', 3, 1, 'tray'), ...pair, pairRole: 'rest' }
    );
    await settle(() => {
      updateBin(binId('rest'), { width: gridUnits(2) });
      announce(block, 2);
    });
    expect(bins().map(({ width }) => width)).toEqual([1, 2]);
    expect(toasts()).toHaveLength(0);
  });

  it('leaves an earlier resize alone when the layout refuses the next one', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'));
    await settle(() => updateBin(first.id, { width: gridUnits(2), height: heightUnits(4) }));
    const before = bins();
    await settle(() => announce(before[0], 3));
    expect(bins()).toEqual(before);
    expect(toasts()).toHaveLength(0);
  });

  // The inspector sends the event inside its batch, before the undo step exists.
  it('leaves the edits before the resize alone, and no step to bring the resize back', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'));
    updateBin(first.id, { label: 'Screws' });
    const before = bins();
    await settle(() =>
      batch(() => {
        updateBin(first.id, { width: gridUnits(2) });
        announce(before[0], 2);
      })
    );
    expect(bins()).toEqual(before);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useHistoryStore.getState().canRedo).toBe(false);
  });

  it('takes back nothing for a resize that the layout refused', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'));
    updateBin(first.id, { label: 'Screws' });
    await settle(() => announce(bins()[0], 2));
    expect(bins()[0].label).toBe('Screws');
    expect(toasts()).toHaveLength(0);
  });

  it('leaves an earlier delete of a linked bin alone when the layout refuses a resize', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'), bin('b', 3, 1, 'tray'));
    createCqrsMutations(commandBus).deleteBin(binId('b'));
    await settle(() => announce(first, 2));
    expect(bins().map(({ id }) => id)).toEqual(['a']);
    expect(toasts()).toHaveLength(0);
  });

  // The event carries the size of the first bin of the design, and the other one stands turned.
  it('takes back a turned bin of the design when the first one could not grow', async () => {
    const turned = { ...bin('b', 3, 2, 'tray'), depth: gridUnits(1) };
    const before = show(bin('a', 0, 1, 'tray'), turned);
    await settle(() => {
      updateBin(binId('b'), { width: gridUnits(3) });
      announce(before[0], 2);
    });
    expect(bins()).toEqual(before);
    expect(toasts()).toHaveLength(1);
  });

  it('leaves an earlier turn of a linked bin alone when the layout refuses a resize', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'), bin('b', 3, 1, 'tray'));
    await settle(() => updateBin(binId('b'), { width: gridUnits(2), depth: gridUnits(1) }));
    const before = bins();
    await settle(() => announce(first, 2));
    expect(bins()).toEqual(before);
    expect(toasts()).toHaveLength(0);
  });

  it('says that the design did not update, with a reload', async () => {
    const [first] = show(bin('a', 0, 1, 'tray'));
    await settle(() => {
      updateBin(first.id, { width: gridUnits(2) });
      announce(first, 2);
    });
    const [toast] = toasts();
    expect(toast).toMatchObject({
      type: 'error',
      message: 'Failed to update linked design',
      action: { label: 'Reload' },
    });
    void toast.action?.onClick();
    expect(reloadApp).toHaveBeenCalledOnce();
  });

  it('says once that a resize from before the failure did not reach the design', async () => {
    unmount();
    const { rerender, unmount: leave } = render(<DesignLinkingLoading />);
    const [first] = show(bin('a', 0, 1, 'tray'));
    await settle(() => {
      updateBin(first.id, { width: gridUnits(2) });
      announce(first, 2);
    });
    expect(toasts()).toHaveLength(0);

    rerender(<DesignLinkingFallback />);
    expect(toasts()).toMatchObject([{ type: 'error', message: 'Failed to update linked design' }]);

    leave();
    useToastStore.setState({ toasts: [] });
    ({ unmount } = render(<DesignLinkingFallback />));
    expect(toasts()).toHaveLength(0);
  });

  it.each([
    [
      'link an existing design',
      () => useLinkingStore.getState().showLinkDesignDialog(binId('a'), 1, 2, 3),
      () => useLinkingStore.getState().pendingLinkDesign,
    ],
    [
      'design a bin that was just drawn',
      () => useInteractionStore.getState().recordNewDesignBin(binId('a')),
      () => useInteractionStore.getState().newDesignBinId,
    ],
  ])('says that it cannot %s, and offers a reload', (_what, ask, pending) => {
    show(bin('a', 0, 1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(ask);
    const message = screen.getByRole('dialog', { name: 'Something went wrong' });

    fireEvent.click(within(message).getByRole('button', { name: 'Reload' }));
    expect(reloadApp).toHaveBeenCalledExactlyOnceWith('design_linking_chunk_load');
    expect(pending()).toBeNull();
    expect(message).not.toBeInTheDocument();
  });
});
