import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/core/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { ExportTimeoutError, WorkerRequestError } from '@/features/generation/bridge/bridgeTypes';
import type * as BridgeTypes from '@/features/generation/bridge/bridgeTypes';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import type { BinParams } from '../types';
import { causeSearchFits, exportTrial } from './exportTrial';

const mocks = vi.hoisted(() => ({
  exportCombined: vi.fn(),
  exportSplitBin: vi.fn(),
  acquirePool: vi.fn(),
}));

vi.mock('@/shared/generation/bridge', async () => ({
  isWorkerRefusal: (
    await vi.importActual<typeof BridgeTypes>('@/features/generation/bridge/bridgeTypes')
  ).isWorkerRefusal,
  getActiveBridge: () => ({
    exportCombined: mocks.exportCombined,
    exportSplitBin: mocks.exportSplitBin,
  }),
  getActiveKernel: () => 'occt-wasm',
  workerPoolManager: { acquire: mocks.acquirePool, release: () => {} },
}));

const BED = { printBedSize: 256, printBedDepth: undefined };
const refusal = (): WorkerRequestError =>
  new WorkerRequestError('Combined export failed: degenerate geometry', 'BREP_BOOLEAN_FAILED');
const withLid: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
};

function trial(params: BinParams, split: boolean, format: 'stl' | 'step' | '3mf' = 'stl') {
  return exportTrial({ params, split, format }, BED)(params, new AbortController().signal);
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

  it('counts a refusal as not built, with no retry', async () => {
    const error = refusal();
    mocks.exportCombined.mockRejectedValue(error);

    await expect(trial(DEFAULT_BIN_PARAMS, false)).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'export' },
    });
    expect(mocks.exportCombined).toHaveBeenCalledTimes(1);
  });

  it('counts a timeout as not built', async () => {
    mocks.exportCombined.mockRejectedValue(new ExportTimeoutError());

    await expect(trial(DEFAULT_BIN_PARAMS, false)).resolves.toMatchObject({ built: false });
  });

  it('stops the search on a rejection that says nothing about the design', async () => {
    mocks.exportCombined.mockRejectedValue(new Error('Export superseded'));

    await expect(trial(DEFAULT_BIN_PARAMS, false)).rejects.toThrow('Export superseded');
  });

  it('builds the split pieces on one bridge, never the pool, and tags their refusal as split', async () => {
    const error = new WorkerRequestError('Split export failed: lost geometry');
    mocks.exportSplitBin.mockRejectedValue(error);

    await expect(trial(withLid, true)).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'split' },
    });
    expect(mocks.acquirePool).not.toHaveBeenCalled();
    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });

  it('builds the companions of a split export after its pieces, as an export', async () => {
    const error = refusal();
    mocks.exportCombined.mockRejectedValue(error);

    await expect(trial(withLid, true, 'step')).resolves.toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'export' },
    });
    expect(mocks.exportSplitBin).toHaveBeenCalledTimes(1);
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      expect.anything(),
      'step',
      expect.objectContaining({ separatePieces: true })
    );
  });

  it('sends no companions after a stop during the pieces', async () => {
    const stop = new AbortController();
    mocks.exportSplitBin.mockImplementation(async () => {
      stop.abort();
      return { pieces: [] };
    });

    await expect(
      exportTrial({ params: withLid, split: true, format: 'stl' }, BED)(withLid, stop.signal)
    ).resolves.toEqual({ built: false, failure: null });
    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });

  it('sends each request of a split trial untracked', async () => {
    await expect(trial(withLid, true)).resolves.toEqual({ built: true });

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
      exportTrial({ params: DEFAULT_BIN_PARAMS, split: false, format: 'stl' }, BED)(
        DEFAULT_BIN_PARAMS,
        stopped.signal
      )
    ).resolves.toEqual({ built: false, failure: null });

    expect(mocks.exportCombined).not.toHaveBeenCalled();
  });
});
