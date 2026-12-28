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
const open = () => useDesignerStore.getState();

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
    vi.stubGlobal('fetch', fetchSpy);
    useDesignerStore.setState({ currentDesignId: 'open', params: DEFAULT_BIN_PARAMS });
    window.history.replaceState({}, '', '/designer?share=abc123&panel=lid');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('opens the shared design as a new design, and says so', async () => {
    answer(200, { layout: { type: 'designer', params: { ...DEFAULT_BIN_PARAMS, width: 4 } } });
    const { result } = renderHook(() => useShareLoading());

    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));

    expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/api/share/abc123');
    expect(open().params.width).toBe(4);
    expect(open().currentDesignId).not.toBe('open');
    expect(toasts()).toEqual([
      { message: 'binDesigner.toast.sharedDesignLoaded', type: 'success' },
    ]);
  });

  it('keeps the open design when the share does not load, and says so', async () => {
    answer(404, { code: 'NOT_FOUND', error: 'Share not found' });
    const { result } = renderHook(() => useShareLoading());

    expect(result.current).toBe(true);
    await waitFor(() => expect(result.current).toBe(false));

    expect(open()).toMatchObject({ currentDesignId: 'open', params: DEFAULT_BIN_PARAMS });
    expect(toasts()).toEqual([
      { message: 'binDesigner.toast.sharedDesignLoadFailed', type: 'error' },
    ]);
  });

  it('keeps the open design when a setting of the share has the wrong type', async () => {
    answer(200, { layout: { type: 'designer', params: { label: { edges: 'x' } } } });
    const { result } = renderHook(() => useShareLoading());
    await waitFor(() => expect(result.current).toBe(false));

    expect(open()).toMatchObject({ currentDesignId: 'open', params: DEFAULT_BIN_PARAMS });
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
