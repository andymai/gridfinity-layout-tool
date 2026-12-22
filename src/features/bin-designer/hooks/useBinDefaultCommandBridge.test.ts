// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBinDefaultCommandBridge } from './useBinDefaultCommandBridge';
import { useBinDefaultsStore } from '../store/binDefaults';
import { hasCustomDefault } from '../storage/defaultParamsStorage';
import { useBinDefaultEntry } from '@/shared/utils/binDefaultEntry';
import { useDesignerStore } from '../store/designer';
import { resetAllStores } from '@/test/testUtils';

describe('useBinDefaultCommandBridge', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    useDesignerStore.setState({ itemKind: 'bin' });
    useBinDefaultsStore.setState({ hasCustomDefault: false });
  });

  it('saves the default when the set-default window event fires', () => {
    renderHook(() => useBinDefaultCommandBridge());
    act(() => window.dispatchEvent(new CustomEvent('bin-designer:set-default')));

    expect(hasCustomDefault()).toBe(true);
    expect(useBinDefaultsStore.getState().hasCustomDefault).toBe(true);
  });

  it('clears the default when the reset-default window event fires', () => {
    renderHook(() => useBinDefaultCommandBridge());
    act(() => window.dispatchEvent(new CustomEvent('bin-designer:set-default')));
    act(() => window.dispatchEvent(new CustomEvent('bin-designer:reset-default')));

    expect(hasCustomDefault()).toBe(false);
    expect(useBinDefaultsStore.getState().hasCustomDefault).toBe(false);
  });

  it('saves no default from a design that is not a bin', () => {
    renderHook(() => useBinDefaultCommandBridge());
    expect(useBinDefaultEntry.getState().canSet).toBe(true);
    act(() => useDesignerStore.setState({ itemKind: 'importedMesh' }));
    expect(useBinDefaultEntry.getState().canSet).toBe(false);
    act(() => window.dispatchEvent(new CustomEvent('bin-designer:set-default')));
    expect(hasCustomDefault()).toBe(false);
  });

  it('removes listeners on unmount', () => {
    const { unmount } = renderHook(() => useBinDefaultCommandBridge());
    unmount();
    act(() => window.dispatchEvent(new CustomEvent('bin-designer:set-default')));

    expect(hasCustomDefault()).toBe(false);
  });
});
