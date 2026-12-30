import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import { gridUnits, mm } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { clearExportCache } from '../utils/exportCache';
import { useBaseplateExport } from './useBaseplateExport';
import type { UseBaseplateExportReturn } from './useBaseplateExport';
import type { BaseplateTiling } from '../types/tiling';

const h = vi.hoisted(() => ({
  exportBaseplate: vi.fn(),
  exportConnectorKey: vi.fn(),
  deliverExport: vi.fn(),
  trackToolConverted: vi.fn(),
  engineReady: true,
}));

vi.mock('@/shared/analytics/posthog', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  trackToolConverted: h.trackToolConverted,
}));
vi.mock('@/shared/exportDestination/deliverExport', () => ({ deliverExport: h.deliverExport }));
vi.mock('@/shared/generation/bridge', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getActiveBridge: () => ({
    exportBaseplate: h.exportBaseplate,
    exportConnectorKey: h.exportConnectorKey,
  }),
  workerPoolManager: { get: () => null },
  bridgeManager: {
    get engineReady() {
      return h.engineReady;
    },
    subscribe: (listener: (ready: boolean) => void) => {
      listener(h.engineReady);
      return () => {};
    },
  },
}));

const tiling = (bedOverages: BaseplateTiling['bedOverages']): BaseplateTiling => ({
  isSplit: true,
  pieces: [],
  margins: [],
  cols: 2,
  rows: 1,
  colSizes: [6, 6],
  rowSizes: [4],
  totalWidthUnits: 12,
  totalDepthUnits: 4,
  bedLoads: 2,
  stackCount: 1,
  stackSeparatorThickness: 0,
  paddingReductionHint: null,
  isCustomSplit: true,
  bedOverages,
});

describe('useBaseplateExport', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().clearPreview();
    useBaseplatePageStore.setState({
      generation: {
        ...useBaseplatePageStore.getState().generation,
        mesh: { vertices: new Float32Array([0]), error: null } as never,
      },
    });
  });

  it('is defined', () => {
    expect(useBaseplateExport).toBeDefined();
  });

  it('allows export when every piece fits the bed', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(true);
  });

  // A user-drawn seam can leave a piece larger than the bed. The preview
  // keeps rendering it (mid-edit feedback is the point) but exporting would ship
  // an STL the slicer refuses, so the button goes dead until the plan is fixed.
  it('blocks export while a proposed change shows as a preview', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    useBaseplatePageStore
      .getState()
      .setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
    expect(result.current.previewShowing).toBe(true);
  });

  it('blocks export while a proposed grid shift shows as a preview', () => {
    useBaseplatePageStore.getState().setTiling(tiling([]));
    useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 });
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
    expect(result.current.previewShowing).toBe(true);
  });

  it('blocks export while any piece exceeds the bed', () => {
    useBaseplatePageStore
      .getState()
      .setTiling(tiling([{ label: 'A1', overWidthMm: 80, overDepthMm: 0 }]));
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
  });

  it('builds a plate once more when its worker crashed', async () => {
    const crash = Object.assign(new Error('Geometry kernel crashed'), { code: 'KERNEL_CRASHED' });
    h.exportBaseplate.mockResolvedValue({ data: new ArrayBuffer(84) }).mockRejectedValueOnce(crash);
    const { result } = renderHook(() => useBaseplateExport());

    await act(async () => {
      expect(await result.current.downloadBaseplate('stl', { splitEnabled: false })).toBe(true);
    });

    expect(h.exportBaseplate).toHaveBeenCalledTimes(2);
    expect(h.deliverExport).toHaveBeenCalledOnce();
  });

  it('does not report a plate with its keys as a split', async () => {
    const data = buildSTLBufferFromIndexed(
      new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
      new Float32Array(9),
      new Uint32Array([0, 1, 2])
    );
    h.exportBaseplate.mockResolvedValue({ data });
    h.exportConnectorKey.mockResolvedValue({ data });
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(5), depth: gridUnits(4) },
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          connectorNubs: true,
          connectorStyle: 'dovetailKey',
          connectorSlotsAllEdges: true,
        },
      },
    });
    const report = async (isSplit: boolean, splitEnabled: boolean): Promise<unknown> => {
      useBaseplatePageStore.getState().setTiling({ ...tiling([]), isSplit });
      const { result } = renderHook(() => useBaseplateExport());
      await act(async () => {
        expect(await result.current.downloadBaseplate('stl', { splitEnabled })).toBe(true);
      });
      return h.trackToolConverted.mock.lastCall;
    };

    const whole = ['baseplate', { format: 'stl', split: false, piece_count: 2 }];
    expect(await report(false, true)).toEqual(whole);
    expect(await report(true, false)).toEqual(whole);
    expect(await report(true, true)).toMatchObject(['baseplate', { split: true }]);
  });

  describe('a split plate as 3MF', () => {
    async function download(
      options: Parameters<UseBaseplateExportReturn['downloadBaseplate']>[1],
      sizeMm = 100
    ): Promise<[Blob, string]> {
      h.exportBaseplate.mockResolvedValue({
        data: buildSTLBufferFromIndexed(
          new Float32Array([0, 0, 0, sizeMm, 0, 0, 0, sizeMm, 0]),
          new Float32Array(9),
          new Uint32Array([0, 1, 2])
        ),
      });
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(10), depth: gridUnits(4) },
          printBedSize: mm(256),
        },
      });
      const { result } = renderHook(() => useBaseplateExport());
      await act(async () => {
        expect(await result.current.downloadBaseplate('3mf', options)).toBe(true);
      });
      expect(h.deliverExport).toHaveBeenCalledOnce();
      return h.deliverExport.mock.lastCall as [Blob, string];
    }
    const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);

    beforeEach(async () => {
      await clearExportCache();
      h.deliverExport.mockClear();
      h.exportBaseplate.mockReset();
    });

    it('is one project file with every piece', async () => {
      const [blob, fileName] = await download({ oneProject: true });
      expect(fileName).toBe('gridfinity-baseplate-10x4.3mf');
      const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
      const model = strFromU8(files['3D/3dmodel.model']);
      expect([...model.matchAll(/<object [^>]*name="([^"]*)"/g)].map(([, name]) => name)).toEqual([
        'A1',
        'B1',
      ]);
      expect(toasts()).toEqual(['Baseplate exported (2 pieces)']);
    });

    it('is a ZIP with one file for each piece when the person picks that', async () => {
      const [blob, fileName] = await download({});
      expect(fileName).toBe('gridfinity-baseplate-10x4.zip');
      const files = Object.keys(unzipSync(new Uint8Array(await blob.arrayBuffer())));
      expect(files.filter((name) => name.endsWith('.3mf'))).toHaveLength(2);
      expect(files).toContain('print-guide.txt');
    });

    it('gives no file when a piece has no geometry, and says that the export failed', async () => {
      useBaseplatePageStore.getState().setTiling(tiling([]));
      await download({ oneProject: true });
      await clearExportCache();
      h.deliverExport.mockClear();
      h.exportBaseplate.mockResolvedValue({ data: new ArrayBuffer(84) });
      const { result } = renderHook(() => useBaseplateExport());
      await act(async () => {
        expect(await result.current.downloadBaseplate('3mf', { oneProject: true })).toBe(false);
      });
      expect(h.deliverExport).not.toHaveBeenCalled();
      expect(toasts()).toContain('Export failed. Try again');
    });

    it('names the parts that no bed holds', async () => {
      await download({ oneProject: true }, 300);
      expect(toasts()).toContain('Larger than your print bed: A1, B1');
    });
  });
});

describe('useBaseplateExport reason', () => {
  const page = useBaseplatePageStore;
  const reset = (): void => {
    resetAllStores();
    page.setState(page.getInitialState(), true);
    h.engineReady = true;
  };
  const showPlate = (): void =>
    page.getState().setGenerationResult({
      vertices: new Float32Array([0]),
      normals: null,
      indices: null,
      edgeVertices: null,
      error: null,
      timingMs: 0,
    });
  const showPreview = (): void =>
    page.getState().setPreviewParams({ ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true });
  const engine = (status: 'loading' | 'ready' | 'error' | 'unsupported', ready = false): void => {
    page.getState().setWasmStatus(status);
    h.engineReady = ready;
  };
  const overBed = (): void =>
    page.getState().setTiling(tiling([{ label: 'A1', overWidthMm: 80, overDepthMm: 0 }]));

  beforeEach(() => {
    reset();
    engine('ready', true);
  });
  afterEach(reset);

  it.each<[string, () => void]>([
    ['preview', () => (showPlate(), showPreview())],
    ['unsupported', () => (showPlate(), engine('unsupported'))],
    ['failed', () => (showPlate(), engine('error'))],
    ['stopped', () => (showPlate(), engine('ready'))],
    ['overBed', () => (showPlate(), overBed())],
    ['buildFailed', () => page.getState().setGenerationStatus('error')],
    ['loading', () => (showPlate(), engine('loading'))],
    ['building', () => page.getState().setGenerationStatus('generating')],
  ])('gives %s as the reason', (reason, arrange) => {
    arrange();
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(false);
    expect(result.current.blockedBy).toBe(reason);
  });

  it('gives the reason that a person can act on before one that passes by itself', () => {
    engine('loading');
    overBed();
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.blockedBy).toBe('overBed');
  });

  it('gives no reason while export is possible, also after a failed build kept the plate', () => {
    showPlate();
    page.getState().keepPlateAfterFailure('boom');
    const { result } = renderHook(() => useBaseplateExport());
    expect(result.current.canExport).toBe(true);
    expect(result.current.blockedBy).toBeNull();
  });
});
