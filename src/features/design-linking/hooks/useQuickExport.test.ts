import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { unzipSync } from 'fflate';
import { binId, designId, gridUnits, layerId, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { ok } from '@/core/result';
import { useLayoutStore, useSettingsStore, useToastStore } from '@/core/store';
import { boxStl } from '@/test/meshFixtures';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { loadDesign, type BinParams, type SavedDesign } from '@/features/bin-designer';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  bridgeManager,
  type CombinedExportResult,
  type GenerationBridge,
} from '@/shared/generation/bridge';
import { triggerDownload } from '@/shared/generation/exportUtils';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import type * as BinParts from '@/features/bin-designer/utils/binParts';
import type * as FileNaming from '@/features/bin-designer/utils/fileNaming';
import type * as Validation from '@/features/bin-designer/utils/validation';
import type * as ExportUtils from '@/shared/generation/exportUtils';
import { useQuickExport } from './useQuickExport';

vi.mock('@/features/bin-designer', async () => ({
  loadDesign: vi.fn(),
  exportSplitParts: (
    await vi.importActual<typeof BinParts>('@/features/bin-designer/utils/binParts')
  ).exportSplitParts,
  generateFileName: vi.fn(() => 'box.stl'),
  placedFileName: (
    await vi.importActual<typeof FileNaming>('@/features/bin-designer/utils/fileNaming')
  ).placedFileName,
  placedBuildProblem: (
    await vi.importActual<typeof Validation>('@/features/bin-designer/utils/validation')
  ).placedBuildProblem,
}));

vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });

vi.mock('@/shared/generation/bridge', () => ({
  bridgeManager: { acquire: vi.fn(), release: vi.fn() },
}));

vi.mock('@/shared/generation/exportUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof ExportUtils>()),
  triggerDownload: vi.fn(),
}));

const D1 = designId('design-1');

function design(params: Partial<BinParams> = {}): SavedDesign {
  return {
    id: D1,
    name: 'Box',
    params: {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      ...params,
    },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

function piece(label: string, byte = 0): CombinedExportResult['pieces'][number] {
  return { data: new Uint8Array([byte, byte, byte, byte]).buffer, label };
}

async function downloaded(): Promise<[string, Record<string, number>]> {
  const [blob, name] = vi.mocked(triggerDownload).mock.calls[0];
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return [name, Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, bytes[0]]))];
}

const toastMessages = (): string[] => useToastStore.getState().toasts.map((t) => t.message);

describe('useQuickExport', () => {
  const exportCombined = vi.fn<
    (params: BinParams, format: string) => Promise<CombinedExportResult>
  >(async () => ({ pieces: [piece('bin')], format: 'stl' }));
  const exportSplitBin = vi.fn<GenerationBridge['exportSplitBin']>(async () => ({
    pieces: [
      { ...piece('A1', 1), col: 0, row: 0 },
      { ...piece('B1', 2), col: 1, row: 0 },
    ],
  }));

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    vi.mocked(bridgeManager.acquire).mockResolvedValue({
      exportCombined,
      exportSplitBin,
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);
  });

  async function runExport(bin: Partial<Bin> = {}): Promise<void> {
    const { result } = renderHook(() => useQuickExport());
    await act(() =>
      result.current.exportToSTL(D1, 'Box', createTestBin({ linkedDesignId: D1, ...bin }))
    );
  }

  async function exportedParams(bin: Partial<Bin> = {}): Promise<BinParams> {
    await runExport(bin);
    return exportCombined.mock.calls[0][0];
  }

  it('exports nothing where the grid makes the compartments too small to build', async () => {
    const compartments = { ...DEFAULT_BIN_PARAMS.compartments, cols: 4, cells: [0, 1, 2, 3] };
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 1, depth: 1, compartments })));
    useLayoutStore.setState({ layout: createTestLayout({ gridUnitMm: mm(8) }) });
    await runExport();
    expect(exportCombined).not.toHaveBeenCalled();
    expect(toastMessages()).toEqual([
      "Not exported: the compartments are too small at this layout's grid unit",
    ]);
  });

  it('exports nothing where the height unit makes the bin too short for its base', async () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, spacer: true };
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ height: 1, base })));
    useLayoutStore.setState({ layout: createTestLayout({ heightUnitMm: mm(3) }) });
    await runExport();
    expect(exportCombined).not.toHaveBeenCalled();
    expect(toastMessages()).toEqual([
      "Not exported: the bin is too short for its base at this layout's height unit",
    ]);
  });

  it('exports nothing where the grid makes the bin too narrow for a foot', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 0.5, depth: 1 })));
    useLayoutStore.setState({ layout: createTestLayout({ gridUnitMm: mm(15) }) });
    await runExport();
    expect(exportCombined).not.toHaveBeenCalled();
    expect(toastMessages()).toEqual([
      "Not exported: the bin is too narrow for a foot at this layout's grid unit",
    ]);
  });

  it('exports the block of a pair from its handle rest', async () => {
    const pairId = 'pair-1';
    const block = createTestBin({
      id: binId('block'),
      linkedDesignId: D1,
      x: gridUnits(3),
      width: gridUnits(1),
      depth: gridUnits(2),
      pairId,
      pairRole: 'block',
    });
    const rest = createTestBin({
      id: binId('rest'),
      linkedDesignId: D1,
      pairId,
      pairRole: 'rest',
    });
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 2, depth: 1 })));
    useLayoutStore.setState({
      layout: createTestLayout({
        gridUnitMm: mm(60),
        gridUnitMmY: mm(50),
        bins: [block, rest],
      }),
    });
    await runExport(block);
    await runExport(rest);
    const [fromBlock, fromRest] = exportCombined.mock.calls.map(([params]) => params);
    expect(fromBlock).toMatchObject({ gridUnitMm: 50, gridUnitMmY: 60 });
    expect(fromRest).toEqual(fromBlock);
    const names = vi.mocked(triggerDownload).mock.calls.map(([, name]) => name);
    expect(names).toEqual(['box_pos3-0.stl', 'box_pos3-0.stl']);
  });

  it('prints the bin label in a blank single caption', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design()));
    expect((await exportedParams({ label: 'Screws' })).compartments.compartmentTexts).toEqual([
      'Screws',
    ]);
  });

  it('prints the bin label on a floor that follows it, and names the file for it', async () => {
    const surfaceText = { floorText: 'HARDWARE', floorTextFromBin: true } as const;
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ surfaceText })));
    expect((await exportedParams({ label: 'M3' })).surfaceText?.floorText).toBe('M3');
    expect(vi.mocked(triggerDownload).mock.calls[0][1]).toContain('(M3)');
  });

  describe('a floor text that finds no room', () => {
    const omitted = { floorTextOmitted: true } as const;
    const shown = () =>
      useToastStore.getState().toasts.map((t) => [t.type, t.message, t.duration === 0]);

    it('is named beside the export until the user closes the message', async () => {
      const surfaceText = { floorText: 'Own', floorTextFromBin: true } as const;
      vi.mocked(loadDesign).mockResolvedValue(ok(design({ surfaceText })));
      exportCombined.mockResolvedValueOnce({ pieces: [piece('bin')], format: 'stl', ...omitted });
      await runExport({ label: 'Washers' });
      expect(triggerDownload).toHaveBeenCalledOnce();
      expect(shown()).toEqual([
        ['info', 'No room for the floor text in: Washers. It is left out. Exported "Box"', true],
      ]);

      await runExport({ label: 'M3' });
      expect(shown()).toEqual([['success', 'Exported "Box"', false]]);
    });

    it('is named also for a bin that is cut for the print bed', async () => {
      const surfaceText = { floorText: 'Own' };
      vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 8, surfaceText })));
      exportSplitBin.mockResolvedValueOnce({
        pieces: [{ ...piece('A1', 1), col: 0, row: 0 }],
        ...omitted,
      });
      await runExport({ label: 'Washers' });
      expect(shown()[0][1]).toContain('No room for the floor text in: Box. It is left out.');
    });
  });

  it('keeps the design caption when it has its own', async () => {
    vi.mocked(loadDesign).mockResolvedValue(
      ok(
        design({
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['HARDWARE'] },
        })
      )
    );
    expect((await exportedParams({ label: 'Screws' })).compartments.compartmentTexts).toEqual([
      'HARDWARE',
    ]);
  });

  it('downloads a lone body as a plain STL', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design()));
    await runExport();
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    expect(vi.mocked(triggerDownload).mock.calls[0][1]).toBe('box.stl');
  });

  it('names the file of a bin that its place changes apart from the file of its design', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 2, depth: 1 })));
    useLayoutStore.setState({
      layout: createTestLayout({ gridUnitMm: mm(60), gridUnitMmY: mm(50) }),
    });
    const at = { x: gridUnits(3), y: gridUnits(0) };
    await runExport({ ...at, width: gridUnits(2), depth: gridUnits(1) });
    await runExport({ ...at, width: gridUnits(1), depth: gridUnits(2) });
    await runExport({ ...at, width: gridUnits(2), depth: gridUnits(1), label: 'Screws' });
    expect(vi.mocked(triggerDownload).mock.calls.map(([, name]) => name)).toEqual([
      'box.stl',
      'box_pos3-0.stl',
      'box (Screws).stl',
    ]);
  });

  it('names two bins at one position apart by their layers', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 2, depth: 1 })));
    const layout = createTestLayout({ gridUnitMm: mm(60), gridUnitMmY: mm(50) });
    const [bottom] = layout.layers;
    const upper = { ...bottom, id: layerId('upper'), name: 'Upper' };
    useLayoutStore.setState({ layout: { ...layout, layers: [bottom, upper] } });
    const turned = { width: gridUnits(1), depth: gridUnits(2) };
    await runExport({ ...turned, layerId: bottom.id });
    await runExport({ ...turned, layerId: upper.id });
    expect(vi.mocked(triggerDownload).mock.calls.map(([, name]) => name)).toEqual([
      'box_pos0-0.stl',
      'box_pos0-0_layer2.stl',
    ]);
  });

  it('ships feet, lid and dividers alongside the body in a ZIP', async () => {
    vi.mocked(loadDesign).mockResolvedValue(ok(design()));
    exportCombined.mockResolvedValueOnce({
      pieces: [piece('bin', 1), piece('lid', 2), piece('feet', 3), piece('dividers', 4)],
      format: 'stl',
    });
    await runExport();
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    expect(await downloaded()).toEqual([
      'box.zip',
      { 'box_bin.stl': 1, 'box_lid.stl': 2, 'box_feet.stl': 3, 'box_dividers.stl': 4 },
    ]);
  });

  describe('a bin that is larger than the print bed', () => {
    const size = { width: 8, depth: 1 };
    const place = { width: gridUnits(8), depth: gridUnits(1) };

    it('is cut into pieces that fit, each in its own file', async () => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design(size)));
      await runExport(place);
      expect(exportCombined).not.toHaveBeenCalled();
      const [, cutsX, cutsY] = exportSplitBin.mock.calls[0];
      expect([cutsX, cutsY]).toEqual([[0], []]);
      expect(await downloaded()).toEqual(['box_split.zip', { 'box_A1.stl': 1, 'box_B1.stl': 2 }]);
    });

    it('ships its other parts with the pieces, cut for the same bed', async () => {
      const base = { ...DEFAULT_BIN_PARAMS.base, feet: 'detachable' as const };
      vi.mocked(loadDesign).mockResolvedValue(ok(design({ ...size, base })));
      exportCombined.mockResolvedValueOnce({
        pieces: [piece('feet', 4)],
        format: 'stl',
      });
      await runExport(place);
      expect(await downloaded()).toEqual([
        'box_split.zip',
        { 'box_A1.stl': 1, 'box_B1.stl': 2, 'box_feet.stl': 4 },
      ]);
      expect(exportCombined.mock.calls[0]).toMatchObject([
        size,
        'stl',
        { only: 'companions', bedFit: { printBed: { widthMm: 256, depthMm: 256 } } },
      ]);
    });

    it('prints whole where its design says so', async () => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design({ ...size, splitToFitBed: false })));
      await runExport(place);
      expect(exportSplitBin).not.toHaveBeenCalled();
      expect(vi.mocked(triggerDownload).mock.calls[0][1]).toBe('box.stl');
    });
  });

  describe('a bin whose mesh has an absent triangle', () => {
    const FAULT = /^Box: The shape of this bin has a fault/;
    const open = { data: boxStl({ open: true }), label: 'bin' };

    it('is not downloaded until the person accepts the fault', async () => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design()));
      exportCombined.mockResolvedValueOnce({ pieces: [open], format: 'stl' });
      await runExport();
      expect(triggerDownload).not.toHaveBeenCalled();
      expect(toastMessages()).toEqual([expect.stringMatching(FAULT)]);

      const { action, duration } = useToastStore.getState().toasts[0];
      expect(duration).toBe(0);
      expect(action?.label).toBe('Download anyway');
      await act(async () => action?.onClick());
      expect(vi.mocked(triggerDownload).mock.calls.map(([, name]) => name)).toEqual(['box.stl']);
      expect(toastMessages()).toEqual(['Exported "Box"']);
      expect(exportCombined).toHaveBeenCalledTimes(1);
    });

    it('is not downloaded when only one of its split pieces has the fault', async () => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design({ width: 8, depth: 1 })));
      exportSplitBin.mockResolvedValueOnce({
        pieces: [
          { data: boxStl(), label: 'A1', col: 0, row: 0 },
          { ...open, label: 'B1', col: 1, row: 0 },
        ],
      });
      await runExport({ width: gridUnits(8), depth: gridUnits(1) });
      expect(triggerDownload).not.toHaveBeenCalled();
      expect(toastMessages()).toEqual([expect.stringMatching(FAULT)]);
    });

    it('loses its warning when the next export of the bin has a closed mesh', async () => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design()));
      const closed = { data: boxStl(), label: 'bin' };
      exportCombined.mockResolvedValueOnce({ pieces: [open], format: 'stl' });
      exportCombined.mockResolvedValueOnce({ pieces: [closed], format: 'stl' });
      await runExport();
      await runExport();
      expect(triggerDownload).toHaveBeenCalledTimes(1);
      expect(toastMessages()).toEqual(['Exported "Box"']);
    });
  });

  it('sizes a label socket for the configured nozzle', async () => {
    useSettingsStore.setState((s) => ({
      settings: {
        ...s.settings,
        printSettings: { ...s.settings.printSettings, nozzleSizeMm: 0.6 },
      },
    }));
    vi.mocked(loadDesign).mockResolvedValue(
      ok(design({ label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' } }))
    );
    expect((await exportedParams()).nozzleSizeMm).toBe(0.6);
  });

  it('gives the bin the file that the layout export gives it', async () => {
    const layout = createTestLayout({ gridUnitMm: mm(50), heightUnitMm: mm(10) });
    useLayoutStore.setState({ layout });
    const saved = design();
    vi.mocked(loadDesign).mockResolvedValue(ok(saved));
    const bin: Partial<Bin> = {
      linkedDesignId: D1,
      overhang: { left: 4, right: 0, front: 0, back: 0, feet: false },
    };

    const params = await exportedParams(bin);

    expect(params).toMatchObject({ gridUnitMm: 50, heightUnitMm: 10, overhang: { left: 4 } });
    if (!saved.params) throw new Error('expected a parametric design');
    expect(params).toEqual(placedBinExport(createTestBin(bin), saved.params, layout).params);
  });

  describe('an export that fails', () => {
    const FAILED = ['Failed to export bin design'];

    beforeEach(() => {
      vi.mocked(loadDesign).mockResolvedValue(ok(design()));
    });

    it('shows a toast and reports the error once', async () => {
      const error = new Error('Combined export failed: boolean failed');
      exportCombined.mockRejectedValueOnce(error);
      await runExport();
      expect(toastMessages()).toEqual(FAILED);
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [error, { source: 'quick_export', export_format: 'stl' }],
      ]);
      expect(bridgeManager.release).toHaveBeenCalledTimes(1);
    });

    it('reports an engine that does not start under its own source', async () => {
      const error = new Error('Worker failed to initialize');
      vi.mocked(bridgeManager.acquire).mockRejectedValue(error);
      await runExport();
      expect(toastMessages()).toEqual(FAILED);
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [error, { source: 'quick_export_engine_start', export_format: 'stl' }],
      ]);
      expect(bridgeManager.release).not.toHaveBeenCalled();
    });

    it('does not blame the engine for an error before its start', async () => {
      const error = new Error('Connection is closing');
      vi.mocked(loadDesign).mockRejectedValue(error);
      await runExport();
      expect(toastMessages()).toEqual(FAILED);
      expect(vi.mocked(captureException).mock.calls).toEqual([
        [error, { source: 'quick_export', export_format: 'stl' }],
      ]);
    });

    it('reports nothing when a newer export replaced it', async () => {
      exportCombined.mockRejectedValueOnce(new Error('Export superseded'));
      await runExport();
      expect(toastMessages()).toEqual(FAILED);
      expect(captureException).not.toHaveBeenCalled();
    });
  });
});
