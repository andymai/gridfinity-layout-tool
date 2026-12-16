import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { STAGING_ID } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { binId, gridUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useRestoreFromStash } from './useRestoreFromStash';

const L1 = layerId('layer1');

describe('useRestoreFromStash', () => {
  beforeEach(() => {
    resetAllStores();
    useHistoryStore.getState().clear();
  });

  it('adds no undo step when nothing fits', () => {
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({ id: binId('on'), layerId: L1, x: gridUnits(0) }),
          createTestBin({ id: binId('off'), layerId: STAGING_ID, x: gridUnits(0) }),
        ],
      }),
    });
    const { result } = renderHook(() => useRestoreFromStash());

    act(() => result.current([binId('off')], L1));

    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      type: 'info',
      message: 'Restored 0/1 from stash (1 still in stash)',
    });
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });
});
