import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useInteractionStore } from '@/core/store/interaction';
import { binId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useNewDesignFromDraw } from '@/features/design-linking/hooks/useNewDesignFromDraw';

const linking = vi.hoisted(() => ({ createDesignFromBin: vi.fn() }));
vi.mock('@/features/design-linking/hooks/useBinLinking', () => ({
  useBinLinking: () => linking,
}));

describe('useNewDesignFromDraw', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
  });

  it('designs the recorded bin once', () => {
    const { rerender } = renderHook(() => useNewDesignFromDraw());
    expect(linking.createDesignFromBin).not.toHaveBeenCalled();

    act(() => {
      useInteractionStore.getState().armNewDesignDraw();
      useInteractionStore.getState().recordNewDesignBin(binId('drawn'));
    });

    expect(linking.createDesignFromBin).toHaveBeenCalledOnce();
    expect(linking.createDesignFromBin).toHaveBeenCalledWith('drawn');
    expect(useInteractionStore.getState().newDesignBinId).toBeNull();

    rerender();
    expect(linking.createDesignFromBin).toHaveBeenCalledOnce();
  });

  it('designs a bin recorded before it mounts', () => {
    useInteractionStore.getState().recordNewDesignBin(binId('early'));
    renderHook(() => useNewDesignFromDraw());
    expect(linking.createDesignFromBin).toHaveBeenCalledOnce();
    expect(linking.createDesignFromBin).toHaveBeenCalledWith('early');
  });
});
