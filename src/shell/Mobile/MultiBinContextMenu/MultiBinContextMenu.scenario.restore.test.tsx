import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MultiBinContextMenu } from './MultiBinContextMenu';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { STAGING_ID } from '@/core/constants';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { binId, gridUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';

const L1 = layerId('layer1');
const stashed = (id: string, x: number): Bin =>
  createTestBin({ id: binId(id), layerId: STAGING_ID, x: gridUnits(x), width: gridUnits(2) });

describe('MultiBinContextMenu Layer', () => {
  beforeEach(() => {
    resetAllStores();
    useHistoryStore.getState().clear();
  });

  function restore(bins: Bin[], selected: string[]): void {
    useLayoutStore.setState({ layout: createTestLayout({ bins }) });
    render(
      <MultiBinContextMenu
        binIds={selected.map(binId)}
        position={{ x: 0, y: 0 }}
        onClose={() => {}}
        source="staging"
      />
    );
    fireEvent.click(screen.getByText('Layer'));
    fireEvent.click(screen.getByText('Layer 1'));
  }

  const layers = (): Record<string, string> =>
    Object.fromEntries(useLayoutStore.getState().layout.bins.map((b) => [b.id, b.layerId]));

  it('puts every stashed bin back in its own place, as one undo step', () => {
    restore([stashed('a', 0), stashed('b', 2), stashed('c', 4)], ['a', 'b', 'c']);

    expect(layers()).toEqual({ a: L1, b: L1, c: L1 });
    expect(useLayoutStore.getState().layout.bins.map((b) => b.x)).toEqual([0, 2, 4]);
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Restored 3 bins from stash');
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it('restores the bins that fit and says how many stay in the stash', () => {
    const blocker = createTestBin({ id: binId('on'), layerId: L1, x: gridUnits(0) });
    restore([blocker, stashed('a', 0), stashed('b', 2)], ['a', 'b']);

    expect(layers()).toEqual({ on: L1, a: STAGING_ID, b: L1 });
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'Restored 1/2 from stash (1 still in stash)'
    );
  });
});
