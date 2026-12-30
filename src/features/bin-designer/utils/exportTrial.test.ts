import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/core/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { ExportTimeoutError, WorkerRequestError } from '@/features/generation/bridge/bridgeTypes';
import type * as BridgeTypes from '@/features/generation/bridge/bridgeTypes';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import type { BinParams } from '../types';
import { causeSearchFits, exportTrial } from './exportTrial';

const mocks = vi.hoisted(() => ({
  bridgeKernel: 'occt-wasm',
  exportCombined: vi.fn(),
  exportSplitBin: vi.fn(),
  acquirePool: vi.fn(),
}));

vi.mock('@/shared/generation/bridge', async () => ({
  isWorkerRefusal: (
    await vi.importActual<typeof BridgeTypes>('@/features/generation/bridge/bridgeTypes')
  ).isWorkerRefusal,
  getActiveBridge: () => ({
    kernel: mocks.bridgeKernel,
    exportCombined: mocks.exportCombined,
    exportSplitBin: mocks.exportSplitBin,
  }),
  getActiveKernel: () => 'occt-wasm',
  workerPoolManager: { acquire: mocks.acquirePool, release: () => {} },
}));

const BED = { printBedSize: 256, printBedDepth: undefined };
const refusal = (): WorkerRequestError =>
  new WorkerRequestError('Combined export failed: degenerate geometry', 'BREP_BOOLEAN_FAILED');
// Past the 256 mm bed, so the dialog splits it.
const wideWithLid: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 8,
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
};

function trial(params: BinParams, split: boolean, format: 'stl' | 'step' | '3mf' = 'stl') {
  return exportTrial({ params, split, format, parts: 'all' }, BED)(
    params,
    new AbortController().signal
  );
}

describe('causeSearchFits', () => {
  it('fits a refusal of the design', () => {
    expect(causeSearchFits(refusal())).toBe(true);
    expect(causeSearchFits(new WorkerRequestError('Split export failed: lost geometry'))).toBe(
      true
    );
  });

  it('does not fit an engine that broke, ran out or did not run the request', () => {
    expect(causeSearchFits(new WorkerRequestError('heap', 'OUT_OF_MEMORY'))).toBe(false);
    expect(causeSearchFits(new WorkerRequestError('trap', 'KERNEL_CRASHED'))).toBe(false);
    expect(causeSearchFits(new ExportTimeoutError())).toBe(false);
    expect(causeSearchFits(new Error('Export superseded'))).toBe(false);
    expect(causeSearchFits(Object.assign(new Error('refused'), { code: 'INVALID_PARAMS' }))).toBe(
      false
    );
  });
});

describe('exportTrial', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exportCombined.mockResolvedValue({ pieces: [] });
    mocks.exportSplitBin.mockResolvedValue({ pieces: [] });
  });

  it('leaves the texture out of each trial when the export did', async () => {
    const textured: BinParams = { ...DEFAULT_BIN_PARAMS, floorTexture: { pattern: 'ribs' } };
    for (const smooth of [false, true]) {
      mocks.exportCombined.mockClear();
      await exportTrial(
        { params: textured, split: false, format: 'step', parts: 'all', smooth },
        BED
      )(textured, new AbortController().signal);
      const sent = mocks.exportCombined.mock.calls[0]?.[0] as BinParams;
      expect('floorTexture' in sent).toBe(!smooth);
    }
  });

  it('builds the whole export once, as the download sends it', async () => {
    const before = useSettingsStore.getState().settings;
    useSettingsStore.setState({
      settings: { ...before, printSettings: { ...before.printSettings, nozzleSizeMm: 0.6 } },
    });
    const socketed: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' },
    };

    await expect(trial(socketed, false, '3mf')).resolves.toEqual({ built: true });
    useSettingsStore.setState({ settings: before });
    expect(withSocketNozzle(socketed, 0.6)).not.toBe(socketed);
    expect(mocks.exportCombined).toHaveBeenCalledTimes(1);
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      withSocketNozzle(socketed, 0.6),
      'stl',
      expect.objectContaining({ bedFit: expect.any(Object), untracked: true })
    );

    await trial(DEFAULT_BIN_PARAMS, false, 'step');
    expect(mocks.exportCombined).toHaveBeenLastCalledWith(
      expect.anything(),
      'step',
      expect.anything()
    );
  });

  it('builds only the lid after a lid-only export failed', async () => {
    const withLid: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    };
    const lidTrial = exportTrial(
      { params: withLid, split: false, format: 'stl', parts: 'lid' },
      BED
    );

    await expect(lidTrial(withLid, new AbortController().signal)).resolves.toEqual({
      built: true,
    });
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      expect.anything(),
      'stl',
      expect.objectContaining({ only: 'lid' })
    );

    mocks.exportCombined.mockClear();
    const noLid: BinParams = { ...withLid, lid: { ...withLid.lid, enabled: false } };
    await expect(lidTrial(noLid, new AbortController().signal)).resolves.toEqual({
      built: false,
      failure: null,
    });
    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });

  it('counts a refusal as not built, with no retry', async () => {
    const error = refusal();
    mocks.exportCombined.mockRejectedValue(error);

    await expect(trial(DEFAULT_BIN_PARAMS, false)).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'export' },
    });
    expect(mocks.exportCombined).toHaveBeenCalledTimes(1);
  });

  it('tags a refusal with the kernel of the bridge, not the engine setting', async () => {
    mocks.bridgeKernel = 'brepkit';
    mocks.exportCombined.mockRejectedValue(refusal());

    await expect(trial(DEFAULT_BIN_PARAMS, false)).resolves.toMatchObject({
      failure: { kernel: 'brepkit' },
    });
    mocks.bridgeKernel = 'occt-wasm';
  });

  it('stops the search when the engine breaks, runs out or runs out of time', async () => {
    for (const error of [
      new WorkerRequestError('heap', 'OUT_OF_MEMORY'),
      new WorkerRequestError('trap', 'KERNEL_CRASHED'),
      new ExportTimeoutError(),
    ]) {
      mocks.exportCombined.mockRejectedValueOnce(error);
      await expect(trial(DEFAULT_BIN_PARAMS, false)).rejects.toBe(error);
    }
  });

  it('stops the search on a rejection that says nothing about the design', async () => {
    mocks.exportCombined.mockRejectedValue(new Error('Export superseded'));

    await expect(trial(DEFAULT_BIN_PARAMS, false)).rejects.toThrow('Export superseded');
  });

  it('builds the split pieces on one bridge, never the pool, and tags their refusal as split', async () => {
    const error = new WorkerRequestError('Split export failed: lost geometry');
    mocks.exportSplitBin.mockRejectedValue(error);

    await expect(trial(wideWithLid, true)).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'split' },
    });
    expect(mocks.acquirePool).not.toHaveBeenCalled();
    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });

  it('builds the companions of a split export after its pieces, as an export', async () => {
    const error = refusal();
    mocks.exportCombined.mockRejectedValue(error);

    await expect(trial(wideWithLid, true, 'step')).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'export' },
    });
    expect(mocks.exportSplitBin).toHaveBeenCalledTimes(1);
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      expect.anything(),
      'step',
      expect.objectContaining({ only: 'companions' })
    );
  });

  it('builds whole a candidate that the dialog would not split, such as one that leans', async () => {
    const tall: BinParams = { ...DEFAULT_BIN_PARAMS, width: 8, depth: 8, height: 6 };
    const leaning: BinParams = { ...tall, slant: { angleDeg: 30, side: 'back' } };
    const error = refusal();
    mocks.exportCombined.mockRejectedValue(error);

    await expect(
      exportTrial({ params: tall, split: true, format: 'stl', parts: 'all' }, BED)(
        leaning,
        new AbortController().signal
      )
    ).resolves.toEqual({ built: false, failure: { error, kernel: 'occt-wasm', stage: 'export' } });
    expect(mocks.exportSplitBin).not.toHaveBeenCalled();
    expect(mocks.exportCombined).toHaveBeenCalledTimes(1);
  });

  it('sends no companions after a stop during the pieces', async () => {
    const stop = new AbortController();
    mocks.exportSplitBin.mockImplementation(async () => {
      stop.abort();
      return { pieces: [] };
    });

    await expect(
      exportTrial({ params: wideWithLid, split: true, format: 'stl', parts: 'all' }, BED)(
        wideWithLid,
        stop.signal
      )
    ).resolves.toEqual({ built: false, failure: null });
    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });

  it('sends each request of a split trial untracked', async () => {
    await expect(trial(wideWithLid, true)).resolves.toEqual({ built: true });

    expect(mocks.exportSplitBin).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ untracked: true })
    );
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      expect.anything(),
      'stl',
      expect.objectContaining({ untracked: true })
    );
  });

  it('builds nothing for settings that fail validation, or after a stop', async () => {
    const invalid: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 60 },
    };
    await expect(trial(invalid, false)).resolves.toEqual({ built: false, failure: null });

    const stopped = new AbortController();
    stopped.abort();
    await expect(
      exportTrial({ params: DEFAULT_BIN_PARAMS, split: false, format: 'stl', parts: 'all' }, BED)(
        DEFAULT_BIN_PARAMS,
        stopped.signal
      )
    ).resolves.toEqual({ built: false, failure: null });

    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });
});
