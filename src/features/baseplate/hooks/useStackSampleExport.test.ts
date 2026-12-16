import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { useStackSampleExport } from './useStackSampleExport';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
vi.mock('@/shared/exportDestination/deliverExport', () => ({ deliverExport: vi.fn() }));

const exportBaseplate =
  vi.fn<(params: ResolvedBaseplateParams, format: string) => Promise<never>>();
vi.mock('@/shared/generation/bridge', () => ({
  getActiveBridge: () => ({ exportBaseplate }),
  bridgeManager: {
    engineReady: true,
    subscribe: (listener: (ready: boolean) => void) => {
      listener(true);
      return () => undefined;
    },
  },
}));

async function sampledParams(): Promise<ResolvedBaseplateParams> {
  exportBaseplate.mockRejectedValue(new Error('only the params matter'));
  const { result } = renderHook(() => useStackSampleExport());
  await act(async () => {
    await result.current.downloadSample('stl');
  });
  return exportBaseplate.mock.calls[0][0];
}

describe('useStackSampleExport', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        gridUnitMm: mm(42),
        drawer: { ...state.layout.drawer, width: gridUnits(6), depth: gridUnits(4) },
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(5),
          stackPrint: { enabled: true, gapMm: mm(0.2) },
        },
      },
    }));
  });

  it('samples one cell of the grid, without the padding of the plate', async () => {
    const params = await sampledParams();
    expect(params).toMatchObject({ width: 1, depth: 1, paddingLeft: 0 });
  });

  it('samples a cell with both pitches of a grid that is not square', async () => {
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, gridUnitMmY: mm(50) } }));
    expect(await sampledParams()).toMatchObject({ gridUnitMm: 42, gridUnitMmY: 50 });
  });

  it('samples a low-profile cell for a low-profile plate', async () => {
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, lowProfileBase: true } }));
    expect((await sampledParams()).lowProfileBase).toBe(true);
  });

  it('leaves the shape of the drawer out of the cell', async () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        drawer: {
          ...state.layout.drawer,
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 252, y: 0 },
              { x: 252, y: 168 },
              { x: 40, y: 168 },
            ],
          },
        },
      },
    }));
    expect((await sampledParams()).outline).toBeUndefined();
  });
});
