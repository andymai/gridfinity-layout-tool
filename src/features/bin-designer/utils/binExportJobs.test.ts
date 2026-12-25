import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/core/store';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { binBedFit } from '@/shared/utils/binSplitFit';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { DEFAULT_BIN_PARAMS, DEFAULT_SPLIT_CONNECTOR_CONFIG } from '../constants/defaults';
import type { BinParams } from '../types';
import { offersSplit, splitBinExport, wholeBinExport } from './binExportJobs';

const mocks = vi.hoisted(() => ({
  exportCombined: vi.fn(),
  exportSplitBin: vi.fn(),
  runSplitBinExport: vi.fn(),
}));

vi.mock('@/shared/generation/bridge', () => ({
  getActiveBridge: () => ({
    exportCombined: mocks.exportCombined,
    exportSplitBin: mocks.exportSplitBin,
  }),
}));

vi.mock('./splitBinExport', () => ({ runSplitBinExport: mocks.runSplitBinExport }));

// Wider than deep, so a swapped axis changes the bed that the parts fit.
const BED = { printBedSize: 220, printBedDepth: 180 };
const socketed: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' },
};
// Past the bed, so it splits.
const wide: BinParams = {
  ...socketed,
  width: 9,
  depth: 3,
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
};

describe('binExportJobs', () => {
  const before = useSettingsStore.getState().settings;

  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.setState({
      settings: { ...before, printSettings: { ...before.printSettings, nozzleSizeMm: 0.6 } },
    });
  });

  afterEach(() => {
    useSettingsStore.setState({ settings: before });
  });

  it('sends a whole export with the live nozzle and the bed of the layout', async () => {
    const onProgress = vi.fn();

    await wholeBinExport(socketed, '3mf', BED)(onProgress);

    expect(withSocketNozzle(socketed, 0.6)).not.toEqual(withSocketNozzle(socketed, 0.4));
    expect(mocks.exportCombined).toHaveBeenCalledWith(withSocketNozzle(socketed, 0.6), 'stl', {
      bedFit: { printBed: { widthMm: 220, depthMm: 180 }, nozzleSizeMm: 0.6 },
      onProgress,
      untracked: undefined,
    });
  });

  it('builds the lid alone when only the lid is asked for', async () => {
    await wholeBinExport(wide, '3mf', BED, { parts: 'lid' })();

    expect(mocks.exportCombined).toHaveBeenCalledWith(
      withSocketNozzle(wide, 0.6),
      'stl',
      expect.objectContaining({ only: 'lid' })
    );
  });

  it('asks for separate STEP pieces when the bin is exported without its lid', async () => {
    await wholeBinExport(wide, 'step', BED, { parts: 'bin' })();
    await wholeBinExport(wide, 'stl', BED, { parts: 'bin' })();

    expect(mocks.exportCombined).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      'step',
      expect.objectContaining({ separatePieces: true })
    );
    expect(mocks.exportCombined.mock.calls[1][2]).not.toHaveProperty('only');
  });

  it('cuts a split export for the bed of the layout, with the live nozzle', async () => {
    const cuts = binSplitCuts(
      wide,
      binBedFit(wide, 220, 180).squareOn,
      useSettingsStore.getState().settings.splitMode
    );
    const connectorConfig = {
      ...(wide.splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG),
      nozzleSizeMm: 0.6,
    };
    const splitParams = withSocketNozzle(wide, 0.6);

    const job = splitBinExport(wide, 'step', BED, { untracked: true });
    await job.pieces();
    await job.piecesOnBridge();
    await job.companions?.();

    expect(mocks.runSplitBinExport).toHaveBeenCalledWith(
      splitParams,
      cuts.cutPlanesX,
      cuts.cutPlanesY,
      cuts.totalPieceCount,
      connectorConfig,
      'step'
    );
    expect(mocks.exportSplitBin).toHaveBeenCalledWith(
      splitParams,
      cuts.cutPlanesX,
      cuts.cutPlanesY,
      { splitConnectorConfig: connectorConfig, format: 'step', untracked: true }
    );
    expect(mocks.exportCombined).toHaveBeenCalledWith(splitParams, 'step', {
      separatePieces: true,
      bedFit: { printBed: { widthMm: 220, depthMm: 180 }, nozzleSizeMm: 0.6 },
      untracked: true,
    });
  });

  it('bundles no companions for a bin without them, and none under STL', async () => {
    expect(splitBinExport({ ...wide, lid: DEFAULT_BIN_PARAMS.lid }, 'stl', BED).companions).toBe(
      null
    );

    await splitBinExport(wide, '3mf', BED).companions?.();
    expect(mocks.exportCombined).toHaveBeenCalledWith(
      expect.anything(),
      'stl',
      expect.objectContaining({ separatePieces: false })
    );
  });

  it('offers a split where the export dialog does', () => {
    const tall: BinParams = { ...DEFAULT_BIN_PARAMS, width: 8, depth: 8, height: 6 };

    expect(offersSplit(wide, BED)).toBe(true);
    expect(offersSplit(DEFAULT_BIN_PARAMS, BED)).toBe(false);
    const square = { printBedSize: 256, printBedDepth: undefined };
    const diagonal: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 7 };
    expect(binBedFit(diagonal, 256).diagonal).toBe(true);
    expect(offersSplit(diagonal, square)).toBe(true);
    expect(offersSplit({ ...diagonal, splitToFitBed: false }, square)).toBe(false);
    expect(offersSplit({ ...wide, splitToFitBed: false }, BED)).toBe(false);
    expect(offersSplit(tall, BED)).toBe(true);
    expect(offersSplit({ ...tall, slant: { angleDeg: 30, side: 'back' } }, BED)).toBe(false);
  });
});
