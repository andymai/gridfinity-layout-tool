import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConnectorSampleExport } from './useConnectorSampleExport';
import { triggerDownload } from '@/shared/generation/exportUtils';
import { useToastStore } from '@/core/store/toast';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { storedGenerationInput } from './storedGenerationInput';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

let activeBridge: unknown = null;
// `acquire()` publishes the bridge before `init()` resolves, so readiness can
// lag a non-null bridge. Null follows the bridge; set it to force that window.
let engineReadyOverride: boolean | null = null;
function currentlyReady(): boolean {
  return engineReadyOverride ?? activeBridge !== null;
}
const readyListeners = new Set<(ready: boolean) => void>();
function broadcastReady(ready: boolean): void {
  for (const listener of readyListeners) listener(ready);
}
vi.mock('@/shared/generation/bridge', () => ({
  getActiveBridge: () => activeBridge,
  bridgeManager: {
    get engineReady() {
      return currentlyReady();
    },
    subscribe: (listener: (ready: boolean) => void) => {
      readyListeners.add(listener);
      listener(currentlyReady());
      return () => readyListeners.delete(listener);
    },
  },
}));

vi.mock('@/shared/generation/exportUtils', () => ({
  triggerDownload: vi.fn(),
  FORMAT_MIME_TYPES: { stl: 'model/stl', step: 'model/step', '3mf': 'model/3mf' },
  FORMAT_EXTENSIONS: { stl: '.stl', step: '.step', '3mf': '.3mf' },
}));

// 3MF conversion is exercised via lightweight mocks — the STL→mesh→3MF pipeline
// itself is covered by the parser/export unit tests.
vi.mock('@/shared/generation/stlParser', async () => {
  const { ok } = await import('@/core/result');
  return {
    parseSTLBinary: () =>
      ok({
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      }),
  };
});
vi.mock('@/shared/generation/export', () => ({
  export3MF: () => new Blob(['3mf']),
}));

describe('useConnectorSampleExport', () => {
  beforeEach(() => {
    resetAllStores();
    activeBridge = null;
    engineReadyOverride = null;
    useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
    vi.mocked(triggerDownload).mockClear();
  });

  it('follows engine readiness reactively, not the render-time bridge', () => {
    // A refresh nulls the bridge before the replacement boots; the button must
    // come back when readiness is broadcast, with nothing else re-rendering.
    activeBridge = null;
    const { result } = renderHook(() => useConnectorSampleExport());
    expect(result.current.canExport).toBe(false);
    activeBridge = {};
    act(() => broadcastReady(true));
    expect(result.current.canExport).toBe(true);
  });

  it('refuses to export and surfaces an error when no bridge is ready', async () => {
    const { result } = renderHook(() => useConnectorSampleExport());
    let ok = true;
    await act(async () => {
      ok = await result.current.downloadSample('stl');
    });
    expect(ok).toBe(false);
    expect(triggerDownload).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts[0].message).toBe('baseplate.exportNotReady');
  });

  it('refuses to export while the published bridge is still initializing', async () => {
    const exportConnectorSample = vi.fn();
    activeBridge = { exportConnectorSample };
    engineReadyOverride = false;

    const { result } = renderHook(() => useConnectorSampleExport());
    let ok = true;
    await act(async () => {
      ok = await result.current.downloadSample('stl');
    });

    expect(ok).toBe(false);
    expect(exportConnectorSample).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts[0].message).toBe('baseplate.exportNotReady');
  });

  it('exports STL straight from the bridge', async () => {
    const exportConnectorSample = vi
      .fn()
      .mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x.stl' });
    activeBridge = { exportConnectorSample };

    const { result } = renderHook(() => useConnectorSampleExport());
    let ok = false;
    await act(async () => {
      ok = await result.current.downloadSample('stl');
    });

    expect(ok).toBe(true);
    expect(exportConnectorSample).toHaveBeenCalledWith(expect.anything(), 'stl');
    expect(triggerDownload).toHaveBeenCalledTimes(1);
  });

  it('gives the worker the plate that the layout prints', async () => {
    const exportConnectorSample = vi
      .fn()
      .mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x.stl' });
    activeBridge = { exportConnectorSample };
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        gridUnitMmY: mm(50),
        lowProfileBase: true,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          screwHoles: {
            enabled: true,
            diameter: mm(3.4),
            headStyle: 'countersink',
            headDiameter: mm(6.5),
            counterboreDepth: mm(2),
            screwsPerPiece: 4,
            edgeInsetCells: 0,
          },
        },
      },
    }));

    const { result } = renderHook(() => useConnectorSampleExport());
    await act(async () => {
      await result.current.downloadSample('stl');
    });

    const sampled: unknown = exportConnectorSample.mock.calls[0][0];
    expect(sampled).toEqual(storedGenerationInput().params);
    expect(sampled).toMatchObject({ gridUnitMmY: 50, lowProfileBase: true });
  });

  it('makes a full-height sample of a stacked plate that exports as STEP, which never stacks', async () => {
    const exportConnectorSample = vi.fn().mockResolvedValue({ data: new ArrayBuffer(8) });
    activeBridge = { exportConnectorSample };
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          solidFloor: true,
          stackPrint: { enabled: true, gapMm: mm(0.2) },
        },
      },
    }));
    const { result } = renderHook(() => useConnectorSampleExport());
    const sampledFor = async (format: 'stl' | 'step'): Promise<unknown> => {
      useBaseplatePageStore
        .getState()
        .setExportFileNameConfig({ style: 'descriptive', customName: '', format });
      await act(async () => {
        await result.current.downloadSample('stl');
      });
      return exportConnectorSample.mock.lastCall?.[0];
    };

    expect(await sampledFor('stl')).toMatchObject({ solidFloor: false, stackSeamTrimMm: 0.4 });
    const step = await sampledFor('step');
    expect(step).toMatchObject({ solidFloor: true });
    expect(step).not.toHaveProperty('stackSeamTrimMm');
  });

  it('leaves out a screw pad that only a split piece needs when the plate exports whole', async () => {
    const exportConnectorSample = vi.fn().mockResolvedValue({ data: new ArrayBuffer(8) });
    activeBridge = { exportConnectorSample };
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        drawer: { ...state.layout.drawer, width: gridUnits(7), depth: gridUnits(7) },
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          screwHoles: {
            enabled: true,
            diameter: mm(3.4),
            headStyle: 'countersink',
            headDiameter: mm(6.5),
            counterboreDepth: mm(2),
            screwsPerPiece: 4,
            edgeInsetCells: 0,
          },
        },
      },
    }));
    const { result } = renderHook(() => useConnectorSampleExport());
    const padFor = async (split: boolean): Promise<unknown> => {
      act(() => useBaseplatePageStore.getState().setSplitExport(split));
      await act(async () => {
        await result.current.downloadSample('stl');
      });
      return exportConnectorSample.mock.lastCall?.[0].screwPadThicknessMm;
    };

    expect(await padFor(true)).toBeGreaterThan(0);
    expect(await padFor(false)).toBe(0);
  });

  it('honors a custom base name in the downloaded filename', async () => {
    const exportConnectorSample = vi
      .fn()
      .mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x.stl' });
    activeBridge = { exportConnectorSample };

    const { result } = renderHook(() => useConnectorSampleExport());
    await act(async () => {
      await result.current.downloadSample('stl', 'my-card');
    });

    expect(triggerDownload).toHaveBeenCalledWith(expect.anything(), 'my-card.stl');
  });

  it('requests STL from the bridge and converts it for 3MF', async () => {
    const exportConnectorSample = vi
      .fn()
      .mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x.stl' });
    activeBridge = { exportConnectorSample };

    const { result } = renderHook(() => useConnectorSampleExport());
    let ok = false;
    await act(async () => {
      ok = await result.current.downloadSample('3mf');
    });

    expect(ok).toBe(true);
    // 3MF is synthesized from an STL export, never requested directly.
    expect(exportConnectorSample).toHaveBeenCalledWith(expect.anything(), 'stl');
    expect(triggerDownload).toHaveBeenCalledTimes(1);
  });
});
