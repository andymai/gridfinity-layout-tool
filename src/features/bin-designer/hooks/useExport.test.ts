import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useExport } from '@/features/bin-designer/hooks/useExport';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { useToastStore } from '@/core/store/toast';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { mm } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { boxStl } from '@/test/meshFixtures';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '@/features/bin-designer/constants/defaults';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { recordCommunityExport } from '@/shared/api/communityAttribution';
import type { BinParams, ExportFileFormat } from '@/shared/types/bin';
import type { CommunityDesignLineage } from '@/shared/types/community';
import type * as PosthogModule from '@/shared/analytics/posthog';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { WorkerRequestError } from '@/features/generation/bridge/bridgeTypes';
import type * as BridgeTypes from '@/features/generation/bridge/bridgeTypes';

vi.mock('@/shared/api/communityAttribution', () => ({
  recordCommunityExport: vi.fn().mockResolvedValue(undefined),
}));
const mockRecordCommunityExport = vi.mocked(recordCommunityExport);

const mockTrackBinExportFailure = vi.fn();
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof PosthogModule>()),
  trackBinExportFailure: (...args: unknown[]) => mockTrackBinExportFailure(...args),
}));

vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });

// Mock the bridge module
const mockExportBin = vi.fn();
const mockExportCombined = vi.fn();
const mockExportSplitBin = vi.fn();
vi.mock('@/shared/generation/bridge', async () => ({
  isWorkerRefusal: (
    await vi.importActual<typeof BridgeTypes>('@/features/generation/bridge/bridgeTypes')
  ).isWorkerRefusal,
  getActiveBridge: () => ({
    exportBin: mockExportBin,
    exportCombined: mockExportCombined,
    exportSplitBin: mockExportSplitBin,
  }),
  getActiveKernel: () => 'occt-wasm',
  bridgeManager: {
    get engineReady() {
      return true;
    },
    subscribe: (listener: (ready: boolean) => void) => {
      listener(true);
      return () => {};
    },
    refresh: () => {},
    acquire: () => Promise.resolve(),
    release: () => {},
  },
  workerPoolManager: {
    get: () => null,
    acquire: () => Promise.reject(new Error('No pool in test')),
    release: () => {},
  },
}));

// Mock URL.createObjectURL and URL.revokeObjectURL
const originalURL = globalThis.URL;
const mockCreateObjectURL = vi.fn().mockReturnValue('blob:mock-url');
const mockRevokeObjectURL = vi.fn();

describe('useExport', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    mockExportBin.mockReset();
    mockExportCombined.mockReset();
    mockExportSplitBin.mockReset();
    // Apply URL mock before each test
    Object.defineProperty(globalThis, 'URL', {
      value: {
        ...originalURL,
        createObjectURL: mockCreateObjectURL,
        revokeObjectURL: mockRevokeObjectURL,
      },
      writable: true,
    });
    // Reset store to defaults
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      lineage: null,
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
    vi.restoreAllMocks();
  });

  it('canExport is false when no mesh is available', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.canExport).toBe(false);
  });

  it('canExport is true when mesh with vertices exists', () => {
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.canExport).toBe(true);
  });

  it('refuses a download while a design preview shows, and says why', async () => {
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });
    useDesignPreviewStore.setState({
      session: {
        id: 1,
        phase: 'open',
        error: null,
        params: DEFAULT_BIN_PARAMS,
        proposal: DEFAULT_BIN_PARAMS,
        generation: { status: 'complete', mesh: null, isDraft: false },
        splitPieceMeshes: [],
      },
    });

    const { result } = renderHook(() => useExport());
    let succeeded = true;
    await act(async () => {
      succeeded = await result.current.downloadBin('stl', {
        style: 'descriptive',
        customName: '',
        format: 'stl',
      });
    });
    expect(succeeded).toBe(false);
    expect(mockExportCombined).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'Apply or discard the preview first'
    );
    useDesignPreviewStore.setState({ session: null });
  });

  it('canExport is false when mesh has an error', () => {
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'error',
        mesh: {
          vertices: null,
          normals: null,
          indices: null,
          edgeVertices: null,
          error: 'Generation failed',
          timingMs: 0,
        },
        progress: 0,
      },
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.canExport).toBe(false);
  });

  it('provides print estimates', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.estimates.volumeMm3).toBeGreaterThan(0);
    expect(result.current.estimates.gramsFilament).toBeGreaterThan(0);
    expect(result.current.estimates.metersFilament).toBeGreaterThan(0);
  });

  it('provides downloadBin function', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.downloadBin).toBeTypeOf('function');
  });

  it('isExporting is initially false', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.isExporting).toBe(false);
  });

  it('downloadBin with stl format creates blob URL and triggers download via bridge', async () => {
    // Set up valid mesh
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });

    // Mock combined export to return single bin piece (no dividers)
    mockExportCombined.mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
      format: 'stl',
    });

    // Mock DOM APIs - only intercept 'a' elements to not break renderHook container
    const mockAnchor = {
      href: '',
      download: '',
      click: vi.fn(),
      parentNode: document.body,
    };
    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) => {
        if (tag === 'a') return mockAnchor as unknown as HTMLAnchorElement;
        return originalCreateElement(tag);
      });
    const appendChildSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation((node) => node);
    const removeChildSpy = vi
      .spyOn(document.body, 'removeChild')
      .mockImplementation((node) => node);

    const { result } = renderHook(() => useExport());

    await act(async () => {
      await result.current.downloadBin('stl', {
        style: 'descriptive',
        customName: '',
        format: 'stl',
      });
    });

    expect(mockExportCombined).toHaveBeenCalledWith(
      expect.any(Object),
      'stl',
      expect.objectContaining({ onProgress: expect.any(Function) })
    );
    expect(mockCreateObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(mockAnchor.click).toHaveBeenCalled();
    expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

    createElementSpy.mockRestore();
    appendChildSpy.mockRestore();
    removeChildSpy.mockRestore();
  });

  it('downloadBin gives one ZIP with a bin for each line of a label list', async () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        labelList: [['M3'], ['M4']],
      },
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });
    mockExportCombined.mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
      format: 'stl',
    });
    const mockAnchor = { href: '', download: '', click: vi.fn(), parentNode: document.body };
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'a' ? (mockAnchor as unknown as HTMLAnchorElement) : originalCreateElement(tag)
    );
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => node);
    vi.spyOn(document.body, 'removeChild').mockImplementation((node) => node);

    const { result } = renderHook(() => useExport());
    let succeeded = false;
    await act(async () => {
      succeeded = await result.current.downloadBin('stl', {
        style: 'compact',
        customName: '',
        format: 'stl',
      });
    });

    expect(succeeded).toBe(true);
    expect(mockExportCombined).toHaveBeenCalledTimes(2);
    expect(mockAnchor.download).toMatch(/_labels\.zip$/);
  });

  describe('with a label list', () => {
    const listParams = {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      labelList: [['M3'], ['M4']],
    };

    beforeEach(() => {
      localStorage.clear();
      useDesignerStore.setState({ params: listParams });
      const originalCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
        tag === 'a'
          ? ({ href: '', download: '', click: vi.fn() } as unknown as HTMLAnchorElement)
          : originalCreateElement(tag)
      );
      vi.spyOn(document.body, 'appendChild').mockImplementation((node) => node);
      vi.spyOn(document.body, 'removeChild').mockImplementation((node) => node);
    });

    afterEach(() => {
      localStorage.clear();
    });

    it('reports success after the export', async () => {
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
        format: 'stl',
      });
      const { result } = renderHook(() => useExport());
      let succeeded = false;
      await act(async () => {
        succeeded = await result.current.downloadBin('stl', {
          style: 'compact',
          customName: '',
          format: 'stl',
        });
      });
      expect(succeeded).toBe(true);
    });

    it('reports the worker restarts of every line when the export fails', async () => {
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
      mockExportCombined.mockRejectedValue(
        Object.assign(new Error('Combined export failed: table index is out of bounds'), {
          code: 'KERNEL_CRASHED',
        })
      );
      const { result } = renderHook(() => useExport());
      await act(async () => {
        await result.current.downloadBin('stl', {
          style: 'compact',
          customName: '',
          format: 'stl',
        });
      });
      expect(mockExportCombined).toHaveBeenCalledTimes(4);
      expect(mockTrackBinExportFailure).toHaveBeenCalledWith(
        expect.objectContaining({ retry_count: 0, restart_count: 2 })
      );
    });
  });

  describe('the report of label list lines that failed', () => {
    const CONFIG = { style: 'compact', customName: '', format: 'stl' } as const;
    // Not retried, so the export does not wait between tries.
    const failure = (message: string): Error => new WorkerRequestError(message, 'EMPTY_GEOMETRY');
    const mesh = (open = false) => ({ pieces: [{ data: boxStl({ open }), label: 'bin' }] });
    const reports = () => vi.mocked(captureException).mock.calls;

    beforeEach(() => {
      vi.mocked(captureException).mockClear();
      const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, label, labelList: [['M3'], ['M4'], ['M5']] },
      });
    });

    async function download(): Promise<boolean> {
      const { result } = renderHook(() => useExport());
      return act(() => result.current.downloadBin('stl', CONFIG));
    }

    it('gives the first error once, with the number of lines, beside the ZIP', async () => {
      const first = failure('no solid');
      mockExportCombined
        .mockResolvedValue(mesh())
        .mockRejectedValueOnce(first)
        .mockRejectedValueOnce(failure('no wire'));

      expect(await download()).toBe(true);

      expect(reports()).toEqual([
        [first, { source: 'label_list_export', export_format: 'stl', failed_count: 2 }],
      ]);
      expect(useToastStore.getState().toasts.filter(({ type }) => type === 'error')).toEqual([]);
    });

    it('gives the reason in the one report when every line fails', async () => {
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
      const first = failure('no solid');
      mockExportCombined.mockRejectedValue(failure('no wire')).mockRejectedValueOnce(first);

      expect(await download()).toBe(false);

      expect(reports()).toHaveLength(1);
      const [error, context] = reports()[0];
      expect(error).toMatchObject({ message: 'Every line of the label list failed', cause: first });
      expect(context).toMatchObject({ source: 'bin_export' });
      expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
        'The geometry engine had trouble with this bin. Try again, or report an issue if the problem persists.',
      ]);
    });

    it.each(['before', 'after'])(
      'leaves out a line that a newer export replaced %s the real failure',
      async (order) => {
        const real = failure('no solid');
        const replaced = new Error('Export superseded');
        const [first, second] = order === 'before' ? [replaced, real] : [real, replaced];
        mockExportCombined
          .mockResolvedValue(mesh())
          .mockRejectedValueOnce(first)
          .mockRejectedValueOnce(second);

        expect(await download()).toBe(true);

        expect(reports()).toEqual([
          [real, { source: 'label_list_export', export_format: 'stl', failed_count: 1 }],
        ]);
      }
    );

    it('gives the real reason when a newer export replaced the first line and the rest failed', async () => {
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
      const real = failure('no solid');
      mockExportCombined
        .mockRejectedValue(real)
        .mockRejectedValueOnce(new Error('Export superseded'));

      expect(await download()).toBe(false);

      expect(reports()).toHaveLength(1);
      expect(reports()[0][0]).toMatchObject({ cause: real });
    });

    it('gives none when the person cancelled after a line failed', async () => {
      const { result } = renderHook(() => useExport());
      mockExportCombined.mockImplementation(async () => {
        result.current.cancelExport();
        throw failure('no solid');
      });

      expect(await act(() => result.current.downloadBin('stl', CONFIG))).toBe(false);

      expect(mockExportCombined).toHaveBeenCalledTimes(1);
      expect(reports()).toEqual([]);
    });

    it('gives none for the warning about a fault in a mesh', async () => {
      mockExportCombined.mockResolvedValue(mesh(true));
      expect(await download()).toBe(false);
      expect(reports()).toEqual([]);
    });
  });

  it('downloadBin with step format calls bridge with step', async () => {
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });

    mockExportCombined.mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(200), label: 'assembly' }],
      format: 'step',
    });

    const mockAnchor = {
      href: '',
      download: '',
      click: vi.fn(),
      parentNode: document.body,
    };
    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) => {
        if (tag === 'a') return mockAnchor as unknown as HTMLAnchorElement;
        return originalCreateElement(tag);
      });
    const appendChildSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation((node) => node);
    const removeChildSpy = vi
      .spyOn(document.body, 'removeChild')
      .mockImplementation((node) => node);

    const { result } = renderHook(() => useExport());

    await act(async () => {
      await result.current.downloadBin('step', {
        style: 'descriptive',
        customName: '',
        format: 'step',
      });
    });

    expect(mockExportCombined).toHaveBeenCalledWith(
      expect.any(Object),
      'step',
      expect.objectContaining({ onProgress: expect.any(Function) })
    );
    expect(mockAnchor.download).toContain('.step');

    createElementSpy.mockRestore();
    appendChildSpy.mockRestore();
    removeChildSpy.mockRestore();
  });

  it('downloadBin respects name style parameter', async () => {
    useDesignerStore.setState({
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });

    mockExportCombined.mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
      format: 'stl',
    });

    const mockAnchor = {
      href: '',
      download: '',
      click: vi.fn(),
      parentNode: document.body,
    };
    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) => {
        if (tag === 'a') return mockAnchor as unknown as HTMLAnchorElement;
        return originalCreateElement(tag);
      });
    const appendChildSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation((node) => node);
    const removeChildSpy = vi
      .spyOn(document.body, 'removeChild')
      .mockImplementation((node) => node);

    const { result } = renderHook(() => useExport());

    await act(async () => {
      await result.current.downloadBin('stl', {
        style: 'compact',
        customName: '',
        format: 'stl',
      });
    });

    expect(mockAnchor.download).toContain('gf_');

    createElementSpy.mockRestore();
    appendChildSpy.mockRestore();
    removeChildSpy.mockRestore();
  });

  it('estimates update when params change', () => {
    const { result, rerender } = renderHook(() => useExport());
    const initialVolume = result.current.estimates.volumeMm3;

    act(() => {
      useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    });

    rerender();
    expect(result.current.estimates.volumeMm3).toBeGreaterThan(initialVolume);
  });

  it('estimates cost updates when print settings change', () => {
    const { result, rerender } = renderHook(() => useExport());
    const initialCost = result.current.estimates.cost;

    // Double the filament cost
    act(() => {
      useSettingsStore.getState().updateSetting('printSettings', {
        ...DEFAULT_PRINT_SETTINGS,
        filamentCostPerKg: 40,
      });
    });

    rerender();
    expect(result.current.estimates.cost).toBeGreaterThan(initialCost);
  });

  it('estimates print time updates when layer height changes', () => {
    const { result, rerender } = renderHook(() => useExport());
    const baselineTime = result.current.estimates.printTimeMinutes;

    // Use thinner layers → should increase time
    act(() => {
      useSettingsStore.getState().updateSetting('printSettings', {
        ...DEFAULT_PRINT_SETTINGS,
        layerHeightMm: 0.1,
      });
    });

    rerender();
    expect(result.current.estimates.printTimeMinutes).toBeGreaterThan(baselineTime);
  });

  // ─── Split export tests ──────────────────────────────────────────────────

  it('needsSplit is false when bin fits print bed', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.splitPieceCount).toBe(1);
  });

  it('needsSplit is true when width exceeds maxGridUnits', () => {
    act(() => {
      useDesignerStore.getState().setParams({ width: 8 });
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.needsSplit).toBe(true);
    expect(result.current.splitPieceCount).toBeGreaterThan(1);
  });

  it('needsSplit is true when depth exceeds maxGridUnits', () => {
    act(() => {
      useDesignerStore.getState().setParams({ depth: 8 });
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.needsSplit).toBe(true);
  });

  it('offers a split, without needing one, for a bin that fits the bed diagonally', () => {
    useLayoutStore.setState((s) => ({
      layout: { ...s.layout, printBedSize: mm(256), printBedDepth: undefined },
    }));
    act(() => {
      useDesignerStore.getState().setParams({ width: 1.5, depth: 7 });
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.fitsDiagonally).toBe(true);
    expect(result.current.splitPieceCount).toBe(2);
  });

  it('keeps an oversized bin whole when its design turns splitting off', () => {
    act(() => {
      useDesignerStore.getState().setParams({ width: 8 });
      useDesignerStore.getState().setSplitToFitBed(false);
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.keptWhole).toBe(true);
    expect(result.current.splitPieceCount).toBe(1);
  });

  it('splits the same bin with the switch on', () => {
    act(() => {
      useDesignerStore.getState().setParams({ width: 8 });
    });

    const { result } = renderHook(() => useExport());
    expect(result.current.keptWhole).toBe(false);
    expect(result.current.needsSplit).toBe(true);
  });

  it('provides downloadSplit function', () => {
    const { result } = renderHook(() => useExport());
    expect(result.current.downloadSplit).toBeTypeOf('function');
  });

  it('downloadSplit calls bridge.exportSplitBin and creates ZIP', async () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 10,
        },
        progress: 1,
      },
    });

    mockExportSplitBin.mockResolvedValue({
      pieces: [
        { data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 },
        { data: new ArrayBuffer(50), label: 'piece-2x1', col: 2, row: 1 },
      ],
    });

    const mockAnchor = {
      href: '',
      download: '',
      click: vi.fn(),
      parentNode: document.body,
    };
    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) => {
        if (tag === 'a') return mockAnchor as unknown as HTMLAnchorElement;
        return originalCreateElement(tag);
      });
    const appendChildSpy = vi
      .spyOn(document.body, 'appendChild')
      .mockImplementation((node) => node);
    const removeChildSpy = vi
      .spyOn(document.body, 'removeChild')
      .mockImplementation((node) => node);

    const { result } = renderHook(() => useExport());

    await act(async () => {
      await result.current.downloadSplit('stl', {
        style: 'descriptive',
        customName: '',
        format: 'stl',
      });
    });

    expect(mockExportSplitBin).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Array),
      expect.any(Array),
      expect.objectContaining({
        splitConnectorConfig: expect.objectContaining({ enabled: true }),
      })
    );
    expect(mockCreateObjectURL).toHaveBeenCalled();
    expect(mockAnchor.download).toContain('_split.zip');
    expect(mockAnchor.click).toHaveBeenCalled();
    expect(mockRevokeObjectURL).toHaveBeenCalled();

    createElementSpy.mockRestore();
    appendChildSpy.mockRestore();
    removeChildSpy.mockRestore();
  });

  // ─── Split export under STEP ─────────────────────────────────────

  describe('downloadSplit under STEP', () => {
    /** Stub the download DOM plumbing; returns the anchor plus a restore fn. */
    function mockDownloadDom(): {
      anchor: { href: string; download: string; click: ReturnType<typeof vi.fn> };
      restore: () => void;
    } {
      const anchor = { href: '', download: '', click: vi.fn(), parentNode: document.body };
      const originalCreateElement = document.createElement.bind(document);
      const createElementSpy = vi
        .spyOn(document, 'createElement')
        .mockImplementation((tag: string) => {
          if (tag === 'a') return anchor as unknown as HTMLAnchorElement;
          return originalCreateElement(tag);
        });
      const appendChildSpy = vi
        .spyOn(document.body, 'appendChild')
        .mockImplementation((node) => node);
      const removeChildSpy = vi
        .spyOn(document.body, 'removeChild')
        .mockImplementation((node) => node);
      return {
        anchor,
        restore: () => {
          createElementSpy.mockRestore();
          appendChildSpy.mockRestore();
          removeChildSpy.mockRestore();
        },
      };
    }

    function setOversizedBin(overrides: Partial<typeof DEFAULT_BIN_PARAMS> = {}): void {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3, ...overrides },
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'complete',
          mesh: {
            vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
            indices: new Uint32Array([0, 1, 2]),
            edgeVertices: new Float32Array(0),
            error: null,
            timingMs: 10,
          },
          progress: 1,
        },
      });
    }

    it('leaves the texture out of the file when asked, and keeps it in the design', async () => {
      const { restore } = mockDownloadDom();
      const params = { ...DEFAULT_BIN_PARAMS, floorTexture: { pattern: 'diamond' } as const };
      useDesignerStore.setState({ params });
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(50), label: 'bin' }],
      });
      mockExportSplitBin.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 }],
      });
      const { result } = renderHook(() => useExport());
      const config = { style: 'descriptive', customName: '', format: 'step' } as const;
      for (const smooth of [false, true]) {
        mockExportCombined.mockClear();
        mockExportSplitBin.mockClear();
        await act(async () => {
          await result.current.downloadBin('step', config, undefined, { smooth });
          await result.current.downloadSplit('step', config, undefined, 'all', { smooth });
        });
        const sent = [mockExportCombined, mockExportSplitBin].map(
          (mock) => mock.mock.calls[0]?.[0]
        );
        expect(sent.map((built) => 'floorTexture' in built)).toEqual([!smooth, !smooth]);
      }
      expect(useDesignerStore.getState().params).toBe(params);
      restore();
    });

    it('asks the worker for STEP pieces and names them .step in the ZIP', async () => {
      setOversizedBin();
      mockExportSplitBin.mockResolvedValue({
        pieces: [
          { data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 },
          { data: new ArrayBuffer(50), label: 'piece-2x1', col: 2, row: 1 },
        ],
      });
      const dom = mockDownloadDom();

      const { result } = renderHook(() => useExport());
      let succeeded = false;
      await act(async () => {
        succeeded = await result.current.downloadSplit('step', {
          style: 'descriptive',
          customName: '',
          format: 'step',
        });
      });

      expect(succeeded).toBe(true);
      expect(mockExportSplitBin).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Array),
        expect.any(Array),
        expect.objectContaining({ format: 'step' })
      );

      // Read the real ZIP the hook built. Entry names live uncompressed in the
      // local file headers, so a `.stl` extension here would be a wrong-format
      // archive that still downloaded happily.
      const blob = mockCreateObjectURL.mock.calls[0][0] as Blob;
      const entryNames = await blob.text();
      expect(entryNames).toContain('.step');
      expect(entryNames).not.toContain('.stl');
      expect(dom.anchor.download).toContain('_split.zip');

      dom.restore();
    });

    it('takes lid companions as separate STEP pieces, not the bin-bearing compound', async () => {
      // A lid makes the split export run a second combined pass for companions.
      // The body is already covered by the split pieces, so that pass must not
      // build or ship the whole bin a second time.
      setOversizedBin({
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      });
      mockExportSplitBin.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 }],
      });
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(20), label: 'lid' }],
        faceGroups: [],
      });
      const dom = mockDownloadDom();

      const { result } = renderHook(() => useExport());
      await act(async () => {
        await result.current.downloadSplit('step', {
          style: 'descriptive',
          customName: '',
          format: 'step',
        });
      });

      expect(mockExportCombined).toHaveBeenCalledWith(
        expect.any(Object),
        'step',
        expect.objectContaining({ only: 'companions' })
      );
      const blob = mockCreateObjectURL.mock.calls[0][0] as Blob;
      expect(await blob.text()).toContain('lid.step');

      dom.restore();
    });

    it('puts the slide tray in the ZIP when it is the only extra part', async () => {
      setOversizedBin({
        height: 6,
        slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true },
      });
      mockExportSplitBin.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 }],
      });
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(20), label: 'slide-tray' }],
        faceGroups: [],
      });
      const dom = mockDownloadDom();

      const { result } = renderHook(() => useExport());
      await act(async () => {
        await result.current.downloadSplit('stl', {
          style: 'descriptive',
          customName: '',
          format: 'stl',
        });
      });

      expect(mockExportCombined).toHaveBeenCalledTimes(1);
      const blob = mockCreateObjectURL.mock.calls[0][0] as Blob;
      expect(await blob.text()).toContain('slide-tray.stl');

      dom.restore();
    });
  });

  // ─── Export attribution tests ────────────────────────────────────────────

  describe('export attribution', () => {
    const TEST_LINEAGE: CommunityDesignLineage = {
      parentId: 'parent-design-id',
      rootId: 'root-design-id',
      parentName: 'Parent design',
      parentAuthorName: 'Parent Author',
      rootAuthorName: 'Root Author',
    };

    /** Stub the download DOM plumbing; returns a restore function. */
    function mockDownloadDom(): () => void {
      const mockAnchor = {
        href: '',
        download: '',
        click: vi.fn(),
        parentNode: document.body,
      };
      const originalCreateElement = document.createElement.bind(document);
      const createElementSpy = vi
        .spyOn(document, 'createElement')
        .mockImplementation((tag: string) => {
          if (tag === 'a') return mockAnchor as unknown as HTMLAnchorElement;
          return originalCreateElement(tag);
        });
      const appendChildSpy = vi
        .spyOn(document.body, 'appendChild')
        .mockImplementation((node) => node);
      const removeChildSpy = vi
        .spyOn(document.body, 'removeChild')
        .mockImplementation((node) => node);
      return () => {
        createElementSpy.mockRestore();
        appendChildSpy.mockRestore();
        removeChildSpy.mockRestore();
      };
    }

    const EXPORT_CONFIG = {
      style: 'descriptive',
      customName: '',
      format: 'stl',
    } as const;

    it('credits the lineage parent exactly once per completed export', async () => {
      useDesignerStore.setState({ lineage: TEST_LINEAGE });
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
        format: 'stl',
      });
      const restoreDom = mockDownloadDom();

      const { result } = renderHook(() => useExport());

      await act(async () => {
        const succeeded = await result.current.downloadBin('stl', EXPORT_CONFIG);
        expect(succeeded).toBe(true);
      });

      expect(mockRecordCommunityExport).toHaveBeenCalledTimes(1);
      expect(mockRecordCommunityExport).toHaveBeenCalledWith('parent-design-id');

      // A second completed export attributes again: dedupe is server-side.
      await act(async () => {
        await result.current.downloadBin('stl', EXPORT_CONFIG);
      });
      expect(mockRecordCommunityExport).toHaveBeenCalledTimes(2);

      restoreDom();
    });

    it('does not attribute when the design has no lineage', async () => {
      mockExportCombined.mockResolvedValue({
        pieces: [{ data: new ArrayBuffer(100), label: 'bin' }],
        format: 'stl',
      });
      const restoreDom = mockDownloadDom();

      const { result } = renderHook(() => useExport());

      await act(async () => {
        const succeeded = await result.current.downloadBin('stl', EXPORT_CONFIG);
        expect(succeeded).toBe(true);
      });

      expect(mockRecordCommunityExport).not.toHaveBeenCalled();

      restoreDom();
    });

    it('does not attribute when the export fails', async () => {
      // The failure toast builds a report-issue URL via `new URL(...)`, which
      // the suite-wide createObjectURL mock (a plain object) cannot construct.
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
      useDesignerStore.setState({ lineage: TEST_LINEAGE });
      // Non-retryable error code so exportWithResilience fails immediately.
      mockExportCombined.mockRejectedValue(new Error('invalid params'));
      const restoreDom = mockDownloadDom();

      const { result } = renderHook(() => useExport());

      await act(async () => {
        const succeeded = await result.current.downloadBin('stl', EXPORT_CONFIG);
        expect(succeeded).toBe(false);
      });

      expect(mockRecordCommunityExport).not.toHaveBeenCalled();

      restoreDom();
    });

    it('reports the restart a kernel crash cost when the export still fails', async () => {
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
      // A worker-reported crash skips the in-process retries and restarts the
      // worker once; both attempts fail here, so only the failure path can
      // carry the counts to telemetry.
      mockExportCombined.mockRejectedValue(
        Object.assign(new Error('Combined export failed: table index is out of bounds'), {
          code: 'KERNEL_CRASHED',
        })
      );
      const restoreDom = mockDownloadDom();

      const { result } = renderHook(() => useExport());

      await act(async () => {
        const succeeded = await result.current.downloadBin('stl', EXPORT_CONFIG);
        expect(succeeded).toBe(false);
      });

      expect(mockExportCombined).toHaveBeenCalledTimes(2);
      expect(mockTrackBinExportFailure).toHaveBeenCalledWith(
        expect.objectContaining({
          error_code: 'KERNEL_CRASHED',
          retry_count: 0,
          restart_count: 1,
        })
      );

      restoreDom();
    });

    it('credits the lineage parent on a completed split export', async () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
        lineage: TEST_LINEAGE,
      });
      mockExportSplitBin.mockResolvedValue({
        pieces: [
          { data: new ArrayBuffer(50), label: 'piece-1x1', col: 1, row: 1 },
          { data: new ArrayBuffer(50), label: 'piece-2x1', col: 2, row: 1 },
        ],
      });
      const restoreDom = mockDownloadDom();

      const { result } = renderHook(() => useExport());

      await act(async () => {
        const succeeded = await result.current.downloadSplit('stl', EXPORT_CONFIG);
        expect(succeeded).toBe(true);
      });

      expect(mockRecordCommunityExport).toHaveBeenCalledTimes(1);
      expect(mockRecordCommunityExport).toHaveBeenCalledWith('parent-design-id');

      restoreDom();
    });
  });

  describe('the cause search after a failed export', () => {
    const CONFIG = { style: 'descriptive', customName: '', format: 'stl' } as const;
    // INVALID_PARAMS takes no retry, so the download fails at once.
    const refusal = (): WorkerRequestError =>
      new WorkerRequestError('Combined export failed: degenerate geometry', 'INVALID_PARAMS');

    async function failDownload(
      result: { current: ReturnType<typeof useExport> },
      error: unknown
    ): Promise<void> {
      mockExportCombined.mockRejectedValue(error);
      await act(async () => {
        await result.current.downloadBin('stl', CONFIG);
      });
    }

    beforeEach(() => {
      // The failure toast builds its report URL with `new URL(...)`.
      Object.defineProperty(globalThis, 'URL', { value: originalURL, writable: true });
    });

    it('offers a trial once the worker refuses the export', async () => {
      const { result } = renderHook(() => useExport());
      expect(result.current.findCause).toBeNull();

      await failDownload(result, refusal());

      expect(result.current.findCause).toMatchObject({ format: 'stl', split: false });
      expect(mockExportCombined.mock.calls[0]?.[2]).not.toMatchObject({ untracked: true });
    });

    it('offers none when the engine ran out of memory', async () => {
      const { result } = renderHook(() => useExport());

      await failDownload(result, new WorkerRequestError('heap', 'OUT_OF_MEMORY'));

      expect(result.current.findCause).toBeNull();
    });

    it('drops the trial when the settings change', async () => {
      const { result } = renderHook(() => useExport());
      await failDownload(result, refusal());

      act(() => {
        useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, height: 4 } });
      });

      expect(result.current.findCause).toBeNull();
    });

    it('drops the trial when the next download starts', async () => {
      const { result } = renderHook(() => useExport());
      await failDownload(result, refusal());

      mockExportCombined.mockReturnValue(new Promise(() => {}));
      act(() => {
        void result.current.downloadBin('stl', CONFIG);
      });

      expect(result.current.findCause).toBeNull();
    });

    it('drops the trial when the next split download starts', async () => {
      const { result } = renderHook(() => useExport());
      await failDownload(result, refusal());

      mockExportSplitBin.mockReturnValue(new Promise(() => {}));
      act(() => {
        void result.current.downloadSplit('stl', CONFIG);
      });

      expect(result.current.findCause).toBeNull();
    });

    it('tries the export that failed, the split one included', async () => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 } });
      const error = new WorkerRequestError('Split export failed: lost geometry', 'INVALID_PARAMS');
      mockExportSplitBin.mockRejectedValue(error);
      const { result } = renderHook(() => useExport());
      await act(async () => {
        await result.current.downloadSplit('stl', CONFIG);
      });
      mockExportSplitBin.mockClear();
      expect(result.current.findCause).toMatchObject({ format: 'stl', split: true });

      const tried = await result.current.findCause?.trial(
        useDesignerStore.getState().params,
        new AbortController().signal
      );

      expect(tried).toEqual({
        built: false,
        failure: { error, kernel: 'occt-wasm', stage: 'split' },
      });
      expect(mockExportSplitBin).toHaveBeenCalledTimes(1);
    });
  });

  describe('a mesh with a fault', () => {
    const CONFIG = { style: 'descriptive', customName: '', format: 'stl' } as const;
    const LID = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const partsOf = (stls: Record<string, 'open' | 'closed'>) => ({
      pieces: Object.entries(stls).map(([label, mesh]) => ({
        data: boxStl({ open: mesh === 'open' }),
        label,
      })),
    });
    const setWindowOpen = (exportDialogOpen: boolean): void =>
      useDesignerStore.setState({ ui: { ...DEFAULT_UI_STATE, exportDialogOpen } });

    beforeEach(() => setWindowOpen(true));

    const downloadNow = (
      { downloadSplit, downloadBin }: ReturnType<typeof useExport>,
      kind: 'whole' | 'split' = 'whole',
      format: ExportFileFormat = 'stl'
    ) => (kind === 'split' ? downloadSplit : downloadBin)(format, { ...CONFIG, format });

    async function download(
      { current }: { current: ReturnType<typeof useExport> },
      ...options: [kind?: 'whole' | 'split', format?: ExportFileFormat]
    ): Promise<boolean> {
      const succeeded = await act(() => downloadNow(current, ...options));
      expect(mockCreateObjectURL).toHaveBeenCalledTimes(succeeded ? 1 : 0);
      mockCreateObjectURL.mockClear();
      return succeeded;
    }

    it.each([
      ['whole', 'stl', 'closed', 'closed', true],
      ['whole', 'stl', 'open', 'closed', false],
      ['whole', '3mf', 'closed', 'open', false],
      ['whole', 'step', 'open', 'open', true],
      ['split', 'stl', 'closed', 'closed', true],
      ['split', 'stl', 'open', 'closed', false],
      ['split', '3mf', 'closed', 'open', false],
    ] as const)('%s as %s, with a bin %s and a lid %s', async (kind, format, bin, lid, passes) => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, lid: LID } });
      mockExportSplitBin.mockResolvedValue(partsOf({ 'piece-1x1': 'closed', 'piece-2x1': bin }));
      mockExportCombined.mockResolvedValue(partsOf(kind === 'whole' ? { bin, lid } : { lid }));
      const { result } = renderHook(() => useExport());

      expect(await download(result, kind, format)).toBe(passes);
      expect(result.current.meshFault).toBe(!passes);
      expect(useToastStore.getState().toasts.filter(({ type }) => type === 'error')).toEqual([]);
    });

    it.each(['whole', 'split'] as const)('lets one %s download go ahead', async (kind) => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8 } });
      mockExportSplitBin.mockResolvedValue(partsOf({ 'piece-1x1': 'open' }));
      mockExportCombined.mockResolvedValue(partsOf({ bin: 'open' }));
      const { result } = renderHook(() => useExport());
      expect(await download(result, kind)).toBe(false);

      await act(async () => result.current.downloadAnyway(() => downloadNow(result.current, kind)));
      expect(mockCreateObjectURL).toHaveBeenCalledTimes(1);
      expect(result.current.meshFault).toBe(false);
      mockCreateObjectURL.mockClear();
      expect(await download(result, kind)).toBe(false);

      act(() => result.current.downloadAnyway(() => undefined));
      expect(await download(result, kind)).toBe(false);
    });

    it('shows the toast also when the open window shows a changed design', async () => {
      const { result } = renderHook(() => useExport());
      mockExportCombined.mockImplementation(async () => {
        useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, height: 4 } });
        return partsOf({ bin: 'open' });
      });
      await download(result);
      expect(useToastStore.getState().toasts.at(-1)?.action?.label).toBe('Download anyway');
    });

    it('stops a label list at its first bin with a fault, and names the text', async () => {
      const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, label, labelList: [['M3'], ['Å'], ['M5']] },
      });
      mockExportCombined
        .mockResolvedValueOnce(partsOf({ bin: 'closed' }))
        .mockResolvedValue(partsOf({ bin: 'open' }));
      const { result } = renderHook(() => useExport());

      expect(await download(result)).toBe(false);
      expect(mockExportCombined).toHaveBeenCalledTimes(2);
      expect(result.current.meshFault).toBe(true);
      expect(result.current.meshFaultMessage).toMatch(
        /gap\. The text on the bin can be the cause\.$/
      );

      await act(async () => result.current.downloadAnyway(() => downloadNow(result.current)));
      await vi.waitFor(() => expect(mockCreateObjectURL).toHaveBeenCalledTimes(1));
      expect(mockExportCombined).toHaveBeenCalledTimes(5);
      mockCreateObjectURL.mockClear();
      expect(await download(result)).toBe(false);
    });

    it('gives no warning for a label list that the person cancelled', async () => {
      setWindowOpen(false);
      const label = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, label, labelList: [['Å']] } });
      const { result } = renderHook(() => useExport());
      mockExportCombined.mockImplementation(async () => {
        result.current.cancelExport();
        return partsOf({ bin: 'open' });
      });
      await download(result);
      expect(useToastStore.getState().toasts).toEqual([]);
      expect(result.current.meshFault).toBe(false);
    });

    const LABEL = { ...DEFAULT_BIN_PARAMS.label, enabled: true };
    it.each<[string, Partial<BinParams>, RegExp]>([
      ['no text', {}, /small gap\.$/],
      ['a wall text', { surfaceText: { walls: { front: 'Å' } } }, /can be the cause\.$/],
      ['a label list', { label: LABEL, labelList: [['Å']] }, /can be the cause\.$/],
      ['a list, but no tabs', { labelList: [['Å']] }, /small gap\.$/],
      ['label plates', { label: { ...LABEL, mode: 'socket' }, labelList: [['Å']] }, /cause\.$/],
    ])('names the text only when the bin has one: %s', (_name, overrides, message) => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, ...overrides } });
      expect(renderHook(() => useExport()).result.current.meshFaultMessage).toMatch(message);
    });

    it('tests only the part that the person chose', async () => {
      mockExportCombined.mockResolvedValue(partsOf({ bin: 'closed', lid: 'open' }));
      const { result } = renderHook(() => useExport());
      await act(() => result.current.downloadBin('stl', CONFIG, 'Box', { parts: 'bin' }));
      expect(result.current.meshFault).toBe(false);
    });

    it('shows a toast when the window closed, and tests a design that changed after it', async () => {
      setWindowOpen(false);
      mockExportCombined.mockResolvedValue(partsOf({ bin: 'open' }));
      const { result } = renderHook(() => useExport());
      await download(result);
      const downloadAnyway = useToastStore.getState().toasts.at(-1)?.action;
      expect(downloadAnyway?.label).toBe('Download anyway');

      await act(async () => downloadAnyway?.onClick());
      expect(mockCreateObjectURL).toHaveBeenCalledTimes(1);

      act(() => useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, height: 4 } }));
      await act(async () => downloadAnyway?.onClick());
      expect(mockCreateObjectURL).toHaveBeenCalledTimes(1);
      expect(result.current.meshFault).toBe(true);

      act(() => useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, height: 5 } }));
      expect(result.current.meshFault).toBe(false);
    });
  });
});
