import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { useFitCheckExport } from '@/features/baseplate/hooks/useFitCheckExport';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const deliverExport = vi.fn();
vi.mock('@/shared/exportDestination/deliverExport', () => ({
  deliverExport: (...args: unknown[]) => deliverExport(...args),
}));

const trackEvent = vi.fn();
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: (...args: unknown[]) => trackEvent(...args),
}));

function stlBuf(): ArrayBuffer {
  const b = new ArrayBuffer(84 + 50);
  const dv = new DataView(b);
  dv.setUint32(80, 1, true);
  const floats = [0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0];
  floats.forEach((v, i) => dv.setFloat32(84 + i * 4, v, true));
  return b;
}

const exportBaseplate = vi.fn(() => Promise.resolve({ data: stlBuf(), fileName: 'p.stl' }));
let activeBridge: unknown = null;
vi.mock('@/shared/generation/bridge', () => ({
  getActiveBridge: () => activeBridge,
  bridgeManager: {
    get engineReady() {
      return activeBridge !== null;
    },
    subscribe: (listener: (ready: boolean) => void) => {
      listener(activeBridge !== null);
      return () => {};
    },
  },
}));

function setDrawer(width: number, depth: number): void {
  useLayoutStore.setState((s) => ({
    layout: {
      ...s.layout,
      drawer: { ...s.layout.drawer, width: gridUnits(width), depth: gridUnits(depth) },
      printBedSize: mm(400),
      baseplateParams: DEFAULT_BASEPLATE_PARAMS,
    },
  }));
}

describe('useFitCheckExport', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
    activeBridge = { exportBaseplate };
    exportBaseplate.mockClear();
    deliverExport.mockClear();
    trackEvent.mockClear();
  });

  it('is unavailable when the drawer is under 2 cells in both directions', () => {
    setDrawer(1, 1.5);
    const { result } = renderHook(() => useFitCheckExport());
    expect(result.current.available).toBe(false);
    expect(result.current.canExport).toBe(false);
  });

  it('is available for a 6 x 4 drawer', () => {
    setDrawer(6, 4);
    const { result } = renderHook(() => useFitCheckExport());
    expect(result.current.available).toBe(true);
    expect(result.current.canExport).toBe(true);
  });

  it('downloads both strips and records one analytics event', async () => {
    setDrawer(6, 4);
    const { result } = renderHook(() => useFitCheckExport());
    let ok = false;
    await act(async () => {
      ok = await result.current.downloadSample('stl', 'fit');
    });

    expect(ok).toBe(true);
    expect(exportBaseplate).toHaveBeenCalledTimes(2);
    expect(deliverExport).toHaveBeenCalledWith(expect.any(Blob), 'fit.zip');
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('baseplate_fit_check_exported', {
      format: 'stl',
      piece_count: 2,
      split: false,
    });
  });

  it('reports a worker failure as an error toast without a download', async () => {
    setDrawer(6, 4);
    exportBaseplate.mockRejectedValueOnce(new Error('kernel crashed'));
    const { result } = renderHook(() => useFitCheckExport());
    let ok = true;
    await act(async () => {
      ok = await result.current.downloadSample('stl', 'fit');
    });

    expect(ok).toBe(false);
    expect(deliverExport).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
    const messages = useToastStore.getState().toasts.map((toast) => toast.message);
    expect(messages).toContain('baseplate.fitCheck.exportFailed');
    expect(messages.join(' ')).not.toContain('kernel crashed');
  });
});
