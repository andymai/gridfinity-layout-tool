import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { designId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { LocalMutationsProvider } from '@/shared/contexts';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { useKnifeRestPairing } from './useKnifeRestPairing';

const BLOCK: CustomBinRef = {
  id: designId('knives'),
  name: 'Knife block',
  width: 2,
  depth: 2,
  height: 6,
  updatedAt: '2026-01-01T00:00:00.000Z',
  knifeRest: { side: 'right', alongU: 1, crossU: 2, heightU: 3, gapMm: 84 },
};

const bins = (): Bin[] => useLayoutStore.getState().layout.bins;

describe('useKnifeRestPairing', () => {
  beforeEach(() => {
    localStorage.clear();
    resetCustomBinsCache();
    useHistoryStore.getState().clear();
    upsertRegistryEntry(BLOCK);
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({ width: gridUnits(2), depth: gridUnits(2), linkedDesignId: BLOCK.id }),
        ],
      }),
    });
  });

  it('puts the rest beside its block, as one step that undo takes back', () => {
    renderHook(() => useKnifeRestPairing(), { wrapper: LocalMutationsProvider });

    const [block, rest] = bins();
    expect(rest).toMatchObject({ x: 4, y: 0, width: 1, depth: 2, height: 3, pairRole: 'rest' });
    expect(block).toMatchObject({ pairId: rest.pairId, pairRole: 'block' });

    act(() => useHistoryStore.getState().undo());
    expect(bins()).toHaveLength(1);
    expect(bins()[0].pairId).toBeUndefined();
  });

  it('takes the rest away when the design loses it, and unpairs the block', () => {
    renderHook(() => useKnifeRestPairing(), { wrapper: LocalMutationsProvider });
    expect(bins()).toHaveLength(2);

    act(() => {
      upsertRegistryEntry({ ...BLOCK, knifeRest: undefined });
    });

    expect(bins()).toHaveLength(1);
    expect(bins()[0].pairId).toBeUndefined();
    expect(bins()[0].pairRole).toBeUndefined();
  });
});
