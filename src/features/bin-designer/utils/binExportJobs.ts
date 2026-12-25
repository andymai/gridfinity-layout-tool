import { useSettingsStore } from '@/core/store';
import { getActiveBridge } from '@/shared/generation/bridge';
import type {
  CombinedExportResult,
  GenerationBridge,
  SplitExportResult,
} from '@/shared/generation/bridge';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { binBedFit, binNeedsSplit, wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '../constants/defaults';
import type { BinParams, ExportFileFormat } from '../types';
import type { LayoutPrintBed } from '../hooks/useLayoutPrintBed';
import { binCompanions } from './binParts';
import type { BinExportParts } from '@/features/bin-designer/utils/binExportParts';
import { runSplitBinExport } from './splitBinExport';
import { currentThreeMFPrintSettings } from '@/features/bin-designer/utils/currentThreeMFPrintSettings';
import { exportWithResilience } from '@/features/bin-designer/utils/exportWithResilience';
import type { ResilienceAttempts } from '@/features/bin-designer/utils/exportWithResilience';
import { exportLabelList } from '@/features/bin-designer/utils/labelListExport';
import type {
  LabelListExportRequest,
  LabelListExportResult,
} from '@/features/bin-designer/utils/labelListExport';

function activeBridge(): GenerationBridge {
  const bridge = getActiveBridge();
  if (!bridge) throw new Error('Bridge not available');
  return bridge;
}

/** The worker builds STL or STEP; a 3MF packs on the main thread from the STL. */
function workerFormat(format: ExportFileFormat): 'stl' | 'step' {
  return format === 'step' ? 'step' : 'stl';
}

/** A diagnosis's trial is no export of the reader's, so its requests go untimed. */
interface ExportJobOptions {
  readonly untracked?: boolean;
}

/** The worker call of a whole-bin export, with the settings that it reads now. */
export function wholeBinExport(
  params: BinParams,
  format: ExportFileFormat,
  bed: LayoutPrintBed,
  { untracked, parts = 'all' }: ExportJobOptions & { readonly parts?: BinExportParts } = {}
): (onProgress?: (progress: number) => void) => Promise<CombinedExportResult> {
  const nozzle = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
  // Scales a socket bin's pocket to the live nozzle, for this export only.
  const exportParams = withSocketNozzle(params, nozzle);
  const bedFit = wholeBinPartsBedFit(params, nozzle, bed.printBedSize, bed.printBedDepth);
  return (onProgress) =>
    activeBridge().exportCombined(exportParams, workerFormat(format), {
      bedFit,
      onProgress,
      untracked,
      ...(parts === 'lid' ? { only: 'lid' as const } : {}),
      // The STEP assembly compound would carry the lid along with the bin.
      ...(parts === 'bin' && format === 'step' ? { separatePieces: true } : {}),
    });
}

export function labelListExport(
  params: BinParams,
  format: ExportFileFormat,
  bed: LayoutPrintBed,
  {
    onAttempt,
    split,
    ...options
  }: Pick<LabelListExportRequest, 'baseName' | 'signal' | 'onProgress'> & {
    readonly onAttempt?: (attempts: ResilienceAttempts) => void;
    readonly split?: boolean;
  }
): Promise<LabelListExportResult> {
  const { printSettings, splitMode, extendLipColorAcrossSplits } =
    useSettingsStore.getState().settings;
  const cuts = split
    ? binSplitCuts(
        params,
        binBedFit(params, bed.printBedSize, bed.printBedDepth).squareOn,
        splitMode
      )
    : null;
  const total = { retryCount: 0, restartCount: 0 };
  const resilient = async <T>(run: (bridge: GenerationBridge) => Promise<T>): Promise<T> => {
    const before = { ...total };
    const outcome = await exportWithResilience(() => run(activeBridge()), {
      onAttempt: (attempts) => {
        total.retryCount = before.retryCount + attempts.retryCount;
        total.restartCount = before.restartCount + attempts.restartCount;
        onAttempt?.({ ...total });
      },
    });
    return outcome.result;
  };
  return exportLabelList({
    ...options,
    params,
    format,
    printSettings,
    threeMFPrintSettings: currentThreeMFPrintSettings(params),
    bedFit: wholeBinPartsBedFit(
      params,
      printSettings.nozzleSizeMm,
      bed.printBedSize,
      bed.printBedDepth
    ),
    ...(cuts
      ? {
          split: {
            cutPlanesX: cuts.cutPlanesX,
            cutPlanesY: cuts.cutPlanesY,
            printBed: {
              widthMm: bed.printBedSize,
              depthMm: bed.printBedDepth ?? bed.printBedSize,
            },
          },
          splitOptions: { extendLipColorAcrossCuts: extendLipColorAcrossSplits },
        }
      : {}),
    bridge: {
      exportCombined: (...args) => resilient((bridge) => bridge.exportCombined(...args)),
      exportLabelPlates: (...args) => resilient((bridge) => bridge.exportLabelPlates(...args)),
      exportSplitBin: (...args) => resilient((bridge) => bridge.exportSplitBin(...args)),
    },
  });
}

/** The export dialog's rule: a leaning bin, or one whose design keeps it whole, offers no split. */
export function offersSplit(params: BinParams, bed: LayoutPrintBed): boolean {
  const fit = binBedFit(params, bed.printBedSize, bed.printBedDepth);
  return params.splitToFitBed !== false && (binNeedsSplit(params, fit) || fit.diagonal);
}

export interface SplitBinExport {
  readonly pieces: () => Promise<SplitExportResult>;
  /** As `pieces`, on the active bridge only, where the pool's fallback ends, and with no pool report. */
  readonly piecesOnBridge: () => Promise<SplitExportResult>;
  /** The lid and the dividers, which the split leaves out; null for a bin without them. */
  readonly companions: (() => Promise<CombinedExportResult>) | null;
}

/** The worker calls of a split export, with the settings that they read now. */
export function splitBinExport(
  params: BinParams,
  format: ExportFileFormat,
  bed: LayoutPrintBed,
  { untracked }: ExportJobOptions = {}
): SplitBinExport {
  const { settings } = useSettingsStore.getState();
  const { cutPlanesX, cutPlanesY, totalPieceCount } = binSplitCuts(
    params,
    binBedFit(params, bed.printBedSize, bed.printBedDepth).squareOn,
    settings.splitMode
  );
  const connectorConfig = {
    ...(params.splitConnectors ?? DEFAULT_SPLIT_CONNECTOR_CONFIG),
    nozzleSizeMm: settings.printSettings.nozzleSizeMm,
  };
  const splitParams = withSocketNozzle(params, connectorConfig.nozzleSizeMm);
  const printBed = { widthMm: bed.printBedSize, depthMm: bed.printBedDepth ?? bed.printBedSize };
  return {
    pieces: () =>
      runSplitBinExport(
        splitParams,
        cutPlanesX,
        cutPlanesY,
        totalPieceCount,
        connectorConfig,
        format
      ),
    piecesOnBridge: () =>
      activeBridge().exportSplitBin(splitParams, cutPlanesX, cutPlanesY, {
        splitConnectorConfig: connectorConfig,
        format: workerFormat(format),
        untracked,
      }),
    companions:
      binCompanions(params).length > 0
        ? () =>
            // Under STEP the default compound would bundle the bin, which the
            // split pieces already cover.
            activeBridge().exportCombined(splitParams, workerFormat(format), {
              separatePieces: format === 'step',
              bedFit: { printBed, nozzleSizeMm: connectorConfig.nozzleSizeMm },
              untracked,
            })
        : null,
  };
}
