// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { resetAllStores } from '@/test/testUtils';
import { useShareLoading } from './useShareLoading';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const fetchSpy = vi.fn<typeof fetch>();
const setParams = vi.fn();
const originalSetParams = useDesignerStore.getState().setParams;

function answer(status: number, body: unknown): void {
  fetchSpy.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

function toasts(): { message: string; type: string }[] {
  return useToastStore.getState().toasts.map(({ message, type }) => ({ message, type }));
}

describe('useShareLoading', () => {
  beforeEach(() => {
    resetAllStores();
    fetchSpy.mockReset();
    setParams.mockReset();
    vi.stubGlobal('fetch', fetchSpy);
    useDesignerStore.setState({ setParams });
    window.history.replaceState({}, '', '/designer?share=abc123&panel=lid');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useDesignerStore.setState({ setParams: originalSetParams });
    window.history.replaceState({}, '', '/');
  });

  it('applies the shared design as a loaded one, and says so', async () => {
    answer(200, { layout: { type: 'designer', params: { ...DEFAULT_BIN_PARAMS, width: 4 } } });
    const { result } = renderHook(() => useShareLoading());

    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));

    expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/api/share/abc123');
    expect(setParams).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ width: 4 }), {
      loaded: true,
    });
    expect(toasts()).toEqual([
      { message: 'binDesigner.toast.sharedDesignLoaded', type: 'success' },
    ]);
  });

  it('keeps the open design when the share does not load, and says so', async () => {
    answer(404, { code: 'NOT_FOUND', error: 'Share not found' });
    const { result } = renderHook(() => useShareLoading());

    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));

    expect(setParams).not.toHaveBeenCalled();
    expect(toasts()).toEqual([
      { message: 'binDesigner.toast.sharedDesignLoadFailed', type: 'error' },
    ]);
  });

  it('keeps the open design when a setting of the share has the wrong type', async () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true, width: {} };
    answer(200, { layout: { type: 'designer', params: { ...DEFAULT_BIN_PARAMS, label } } });
    const { result } = renderHook(() => useShareLoading());
    await waitFor(() => expect(result.current).toBe(false));

    expect(setParams).not.toHaveBeenCalled();
    expect(toasts()).toEqual([
      { message: 'binDesigner.toast.sharedDesignLoadFailed', type: 'error' },
    ]);
  });

  it('takes only the share parameter out of the address, before the answer comes', () => {
    fetchSpy.mockReturnValue(new Promise(() => {}));
    renderHook(() => useShareLoading());
    expect(window.location.pathname + window.location.search).toBe('/designer?panel=lid');
  });

  it('does nothing without a share parameter', () => {
    window.history.replaceState({}, '', '/designer?panel=lid');
    const { result } = renderHook(() => useShareLoading());

    expect(result.current).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?panel=lid');
  });
});
