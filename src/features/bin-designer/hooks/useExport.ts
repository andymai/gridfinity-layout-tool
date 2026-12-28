/**
 * Export hook for the bin designer.
 *
 * Manages export lifecycle: generates high-quality mesh via worker,
 * triggers browser download, and computes live print estimates.
 *
 * Supports STL (binary mesh), STEP (exact BREP), and 3MF (mesh + metadata).
 * When a bin has removable dividers, they are automatically included:
 * - 3MF: multiple named objects (bin + per-axis dividers) in one file
 * - STEP: compound assembly with bin + divider parts
 * - STL: ZIP archive with separate files per piece
 *
 * Resilience layer (added in #harden-bin-export):
 * - Bridge calls run through `exportWithResilience` so transient WASM/BREP
 *   wobble retries automatically (and the worker is refreshed once before
 *   final failure).
 * - All worker errors funnel through a single catch that fires telemetry
 *   and surfaces a toast with Retry + Report-issue affordances. The previous
 *   bare `try { } finally { setIsExportingBin(false) }` swallowed errors as
 *   unhandled rejections.
 * - Clicks made before the engine is ready are queued and dispatched once
 *   `bridgeManager.subscribe` reports readiness, instead of silently no-oping.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useSettingsStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { binBedFit, binNeedsSplit } from '@/shared/utils/binSplitFit';
import { DEFAULT_PATTERN_SCALE } from '@/features/bin-designer/types';
import { getActiveBridge, getActiveKernel, bridgeManager } from '@/shared/generation/bridge';
import type { CombinedExportResult } from '@/shared/generation/bridge';
import { generateFileName } from '@/features/bin-designer/utils/fileNaming';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { getErrorCauses, getErrorCode } from '@/shared/utils/errors';
import { packagePiecesAsZip } from '@/shared/generation/zipExport';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import type {
  BinParams,
  ExportFileNameConfig,
  ExportFileFormat,
} from '@/features/bin-designer/types';
import type { PrintEstimate } from '@/shared/printSettings';
import type { FaceGroupData } from '@/shared/types/generation';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { slottedHasDividers } from '@/shared/utils/slotMath';
import { exportWithResilience } from '@/features/bin-designer/utils/exportWithResilience';
import {
  buildBinDownloadPayload,
  buildReportIssueUrl,
  buildSplit3MFPieces,
} from '@/features/bin-designer/utils/binDownloadHelpers';
import {
  labelListExport,
  splitBinExport,
  wholeBinExport,
} from '@/features/bin-designer/utils/binExportJobs';
import { hasLabelList } from '@/features/bin-designer/utils/labelListExport';
import { selectBinParts } from '@/features/bin-designer/utils/binExportParts';
import type { BinExportParts } from '@/features/bin-designer/utils/binExportParts';
import { causeSearchFits, exportTrial } from '@/features/bin-designer/utils/exportTrial';
import type { FailedExport } from '@/features/bin-designer/utils/exportTrial';
import type { TryBuild } from '@/features/bin-designer/utils/findBuildCause';
import { currentThreeMFPrintSettings } from '@/features/bin-designer/utils/currentThreeMFPrintSettings';
import type { ThreeMFPrintSettings } from '@/shared/generation/export';
import { findMeshFault } from '@/shared/generation/export';
import {
  trackBinExportFailure,
  trackBinExportSucceeded,
  trackEvent,
  captureException,
} from '@/shared/analytics/posthog';
import { recordCommunityExport } from '@/shared/api/communityAttribution';
import { isMultiColorDesign } from '@/features/bin-designer/utils/multiColorDesign';
import { useTranslation } from '@/i18n';
import { usePlannerBridge } from './usePlannerBridge';
import { useLayoutPrintBed } from './useLayoutPrintBed';
import { blockedByDesignPreview } from '../store/designPreview';

interface UseExportReturn {
  /** Whether a main bin or split export is currently in progress */
  readonly isExportingBin: boolean;
  /** Whether any export is currently in progress */
  readonly isExporting: boolean;
  /** Export progress in [0, 1] while exporting (for a determinate progress bar). */
  readonly exportProgress: number;
  /** Whether mesh data is available for export (bridge active + mesh exists) */
  readonly canExport: boolean;
  /** Whether the geometry engine is ready to handle export requests */
  readonly engineReady: boolean;
  /** Current print estimates based on params */
  readonly estimates: PrintEstimate;
  /**
   * Download bin (and dividers if present) in the specified format.
   *
   * Resolves to `true` when a file was triggered for download, `false` if the
   * export was queued for engine warmup or failed (in which case an error toast
   * has already been shown via the hook's own error path). Callers should gate
   * any post-success UX (success toast, dialog close) on the boolean result —
   * **never** assume resolution implies success, since errors are caught
   * internally to fire telemetry + the Retry/Report-issue toast.
   */
  readonly downloadBin: (
    format: ExportFileFormat,
    config: ExportFileNameConfig,
    designName?: string,
    options?: BinExportOptions
  ) => Promise<boolean>;
  /** Whether the bin has exportable dividers (used for display extension) */
  readonly hasDividers: boolean;
  /** Whether the bin exceeds print bed and needs splitting */
  readonly needsSplit: boolean;
  /**
   * The bin overruns the bed square-on but fits lying at an angle, so it
   * prints whole and a split is only offered.
   */
  readonly fitsDiagonally: boolean;
  /** The bin overruns the bed and its design turns splitting off, so it exports whole. */
  readonly keptWhole: boolean;
  /** Number of pieces the bin would be split into */
  readonly splitPieceCount: number;
  /**
   * Trigger split export download as ZIP via worker bridge.
   *
   * Same boolean contract as {@link downloadBin}: `true` on completed download,
   * `false` on queue-for-warmup, format mismatch, or caught failure.
   */
  readonly downloadSplit: (
    format: ExportFileFormat,
    config: ExportFileNameConfig,
    designName?: string,
    parts?: Exclude<BinExportParts, 'lid'>
  ) => Promise<boolean>;
  readonly cancelExport: () => void;
  /** Set while the worker refused the last export of the settings that are live now. */
  readonly findCause: ExportCauseSearch | null;
  readonly meshFault: HeldMeshFault | null;
  readonly downloadAnyway: () => boolean;
  readonly dismissMeshFault: () => void;
}

export interface HeldMeshFault {
  readonly format: ExportFileFormat;
  readonly split: boolean;
  readonly parts: BinExportParts;
  readonly config: ExportFileNameConfig;
}

interface HeldExport extends HeldMeshFault {
  readonly params: BinParams;
  readonly extendLipColorAcrossSplits: boolean;
  readonly blob: Blob;
  readonly fileName: string;
  readonly telemetry: ExportTelemetry;
}

type ExportTelemetry = Parameters<typeof trackBinExportSucceeded>[0];

function hasMeshFault(
  format: ExportFileFormat,
  pieces: readonly { readonly data: ArrayBuffer }[]
): boolean {
  return format !== 'step' && pieces.some(({ data }) => findMeshFault(data) !== null);
}

export interface ExportCauseSearch {
  /** Builds that export again, for the cause search. */
  readonly trial: TryBuild;
  readonly format: ExportFileFormat;
  readonly split: boolean;
  readonly parts: BinExportParts;
}

/** Args of the most recent export click — replayed when the engine becomes ready. */
export interface BinExportOptions {
  readonly labelList?: boolean;
  readonly split?: boolean;
  readonly parts?: BinExportParts;
}

interface QueuedExport {
  kind: 'bin' | 'split';
  format: ExportFileFormat;
  config: ExportFileNameConfig;
  designName?: string;
  options?: BinExportOptions;
}

export function useExport(): UseExportReturn {
  const t = useTranslation();
  const offerPlannerBridge = usePlannerBridge();
  const { params, mesh, lineage } = useDesignerStore(
    useShallow((state) => ({
      params: state.params,
      mesh: state.generation.mesh,
      lineage: state.lineage,
    }))
  );

  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const extendLipColorAcrossSplits = useSettingsStore((s) => s.settings.extendLipColorAcrossSplits);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  const addToast = useToastStore((s) => s.addToast);

  const [isExportingBin, setIsExportingBin] = useState(false);
  const isExporting = isExportingBin;
  // 0–1 export progress for the determinate progress bar (worker-reported).
  const [exportProgress, setExportProgress] = useState(0);
  const [failedExport, setFailedExport] = useState<FailedExport | null>(null);
  const [heldExport, setHeldExport] = useState<HeldExport | null>(null);

  // Track engine readiness via bridgeManager subscription. `subscribe()` fires
  // synchronously with the current state, so the initial value is correct.
  const [engineReady, setEngineReady] = useState(() => bridgeManager.engineReady);
  useEffect(() => {
    const unsubscribe = bridgeManager.subscribe(setEngineReady);
    return unsubscribe;
  }, []);

  // Export requires both a preview mesh (to show UI) and a ready engine (to
  // regenerate). `engineReady` rather than a render-time getActiveBridge():
  // the subscription re-renders this hook when a refreshed worker comes back.
  const canExport = mesh !== null && mesh.vertices !== null && mesh.error === null && engineReady;

  const hasDividers = params.style === 'slotted' && slottedHasDividers(params.slotConfig);
  const hasLid = shouldGenerateLid(params);

  const estimates = useMemo(() => estimatePrint(params, printSettings), [params, printSettings]);

  // Split detection — reads the bin's own grid unit rather than
  // defaultGridUnitMm from settings, which may be stale, and charges the bin's
  // overhang against the bed. A split cuts square-on even when the whole part
  // would fit lying diagonally, since that split is the user's choice.
  const bedFit = useMemo(
    () => binBedFit(params, printBedSize, printBedDepth),
    [printBedSize, printBedDepth, params]
  );
  const chunkLimit = bedFit.squareOn;
  const exceedsSquareOn = params.width > chunkLimit.width || params.depth > chunkLimit.depth;
  const needsSplit = binNeedsSplit(params, bedFit);

  const appSplitMode = useSettingsStore((s) => s.settings.splitMode);
  const splitPieceCount = useMemo(
    () => (exceedsSquareOn ? binSplitCuts(params, chunkLimit, appSplitMode).totalPieceCount : 1),
    [params, chunkLimit, exceedsSquareOn, appSplitMode]
  );

  // Forward declarations so the queued-export effect can call the downloads.
  const downloadBinRef = useRef<UseExportReturn['downloadBin'] | null>(null);
  const downloadSplitRef = useRef<UseExportReturn['downloadSplit'] | null>(null);

  // Most recent queued click (made while the engine was still warming up).
  // Only the latest click is replayed — earlier ones are superseded.
  const pendingExportRef = useRef<QueuedExport | null>(null);
  const labelListAbortRef = useRef<AbortController | null>(null);
  const cancelExport = useCallback(() => labelListAbortRef.current?.abort(), []);

  // Whenever the engine comes online, replay any queued click.
  useEffect(() => {
    if (!engineReady) return;
    const queued = pendingExportRef.current;
    if (!queued) return;
    pendingExportRef.current = null;
    if (queued.kind === 'bin') {
      void downloadBinRef.current?.(
        queued.format,
        queued.config,
        queued.designName,
        queued.options
      );
    } else {
      void downloadSplitRef.current?.(
        queued.format,
        queued.config,
        queued.designName,
        queued.options?.parts === 'bin' ? 'bin' : 'all'
      );
    }
  }, [engineReady]);

  /**
   * Build the property block shared by success and failure telemetry.
   * Reads at the call site so reactive captures don't go stale.
   */
  const buildExportTelemetry = useCallback(
    (
      format: ExportFileFormat,
      durationMs: number,
      retryCount: number,
      restartCount: number,
      isSplit: boolean
    ) => ({
      format,
      duration_ms: durationMs,
      retry_count: retryCount,
      restart_count: restartCount,
      bin_width: params.width,
      bin_depth: params.depth,
      bin_height: params.height,
      bin_style: params.style,
      has_dividers: hasDividers,
      has_lid: hasLid,
      needs_split: isSplit,
      multi_color_enabled: isMultiColorDesign(params),
      has_floor_text: (params.surfaceText?.floorText?.trim() ?? '') !== '',
    }),
    [params, hasDividers, hasLid]
  );

  /**
   * Fire the failure toast with Retry + Report issue actions, and capture
   * telemetry. Centralized here so both download paths share identical UX.
   */
  const handleExportError = useCallback(
    (
      err: unknown,
      format: ExportFileFormat,
      retry: () => void,
      durationMs: number,
      retryCount: number,
      restartCount: number,
      isSplit: boolean,
      parts: BinExportParts
    ) => {
      const error = err instanceof Error ? err : new Error(String(err));
      const errorCode = getErrorCode(error) ?? 'UNKNOWN';
      if (causeSearchFits(err)) setFailedExport({ params, split: isSplit, format, parts });

      trackBinExportFailure({
        ...buildExportTelemetry(format, durationMs, retryCount, restartCount, isSplit),
        error_code: errorCode,
        error_message: error.message,
        error_stack: error.stack ?? '',
      });

      // Mirror to the existing exception channel so PostHog session-replays
      // still surface the failure with stack context. The rich bin-config
      // payload here used to live in ExportDialog's catch block — it was
      // moved into the hook so it still fires now that the hook owns
      // export-error handling end-to-end (the dialog catch became dead code
      // for WASM errors once downloadBin/Split started returning a boolean
      // instead of re-throwing).
      captureException(error, {
        source: 'bin_export',
        export_format: format,
        // Which kernel was active when the export failed. A worker-reset
        // timeout terminates the worker, so read the durable main-thread
        // selection rather than the dead worker's INIT_READY report.
        kernel: getActiveKernel(),
        is_split_export: isSplit,
        bin_width: params.width,
        bin_depth: params.depth,
        bin_height: params.height,
        bin_style: params.style,
        grid_unit_mm: params.gridUnitMm,
        has_lip: params.base.stackingLip,
        base_style: params.base.style,
        magnet_diameter: params.base.magnetDiameter,
        screw_diameter: params.base.screwDiameter,
        solid_fill: params.base.solid,
        half_sockets: params.base.halfSockets,
        wall_pattern_enabled: params.wallPattern.enabled,
        wall_pattern: params.wallPattern.pattern,
        wall_pattern_scale: params.wallPattern.scale ?? DEFAULT_PATTERN_SCALE,
        handles_enabled: params.handles.enabled,
        cutout_count: params.cutouts.length,
        insert_count: params.inserts.length,
        error_causes: getErrorCauses(error),
        retry_count: retryCount,
        restart_count: restartCount,
      });

      const issueUrl = buildReportIssueUrl(params, error, format);
      const message =
        errorCode === 'TIMEOUT'
          ? t('binDesigner.export.error.timeout')
          : errorCode === 'OUT_OF_MEMORY'
            ? t('binDesigner.export.error.outOfMemory')
            : t('binDesigner.export.error.body');
      addToast({
        message,
        type: 'error',
        duration: 8000,
        action: {
          label: t('binDesigner.export.error.retry'),
          onClick: retry,
        },
        secondaryAction: {
          label: t('binDesigner.export.error.report'),
          onClick: () => {
            window.open(issueUrl, '_blank', 'noopener,noreferrer');
          },
        },
      });
    },
    [buildExportTelemetry, params, addToast, t]
  );

  /**
   * Credit the community parent of a remixed design after a completed export.
   * Attributes to the immediate parent only: the server walks that design's
   * own lineage, so the root is credited transitively. Fire-and-forget, so
   * attribution can never affect the download that already succeeded.
   */
  const attributeExport = useCallback(
    (isSplit: boolean) => {
      if (lineage === null) return;
      void recordCommunityExport(lineage.parentId);
      trackEvent('community_export_attributed', { is_split: isSplit });
    },
    [lineage]
  );

  const deliverHeld = useCallback(
    (held: HeldExport) => {
      setHeldExport(null);
      void deliverExport(held.blob, held.fileName);
      trackBinExportSucceeded(held.telemetry);
      attributeExport(held.split);
      offerPlannerBridge();
    },
    [attributeExport, offerPlannerBridge]
  );

  const holdExport = useCallback(
    (held: HeldExport) => {
      setHeldExport(held);
      if (useDesignerStore.getState().ui.exportDialogOpen) return;
      addToast({
        message: t('binDesigner.export.meshFault.body'),
        type: 'error',
        duration: 10000,
        action: {
          label: t('binDesigner.export.meshFault.downloadAnyway'),
          onClick: () => deliverHeld(held),
        },
      });
    },
    [addToast, deliverHeld, t]
  );

  /**
   * Download bin + dividers (if present) in the specified format.
   *
   * Uses the combined export worker message to get all pieces in one call.
   * Packaging varies by format:
   * - 3MF: multi-object file with named pieces
   * - STEP: compound assembly (single file)
   * - STL + no dividers: plain .stl
   * - STL + dividers: .zip with separate .stl files
   */
  const downloadBin = useCallback(
    async (
      format: ExportFileFormat,
      config: ExportFileNameConfig,
      designName?: string,
      options?: BinExportOptions
    ): Promise<boolean> => {
      if (blockedByDesignPreview()) return false;
      primeExportFolder();
      // Engine not ready: queue the click and bail. The readiness effect above
      // will replay it once `engineReady` flips. Returning `false` lets the
      // caller (ExportDialog) skip its success path; the queued replay will
      // surface its own success/failure when it eventually fires.
      if (!engineReady || !getActiveBridge()) {
        pendingExportRef.current = { kind: 'bin', format, config, designName, options };
        return false;
      }

      setIsExportingBin(true);
      setExportProgress(0);
      setFailedExport(null);
      setHeldExport(null);
      const startTime = performance.now();
      let retryCount = 0;
      let restartCount = 0;

      try {
        const fileName = generateFileName(params, format, config, designName);
        if (hasLabelList(params) && options?.labelList !== false) {
          const controller = new AbortController();
          labelListAbortRef.current = controller;
          const outcome = await labelListExport(
            params,
            format,
            { printBedSize, printBedDepth },
            {
              baseName: fileName.replace(/\.[^.]+$/, ''),
              split: options?.split === true,
              signal: controller.signal,
              onProgress: ({ current, total }) => setExportProgress(current / total),
              onAttempt: (attempts) => {
                retryCount = attempts.retryCount;
                restartCount = attempts.restartCount;
              },
            }
          );
          if (outcome.kind === 'cancelled') return false;
          if (outcome.kind === 'nothing') throw new Error('Every line of the label list failed');
          void deliverExport(outcome.zip, outcome.fileName);
          trackBinExportSucceeded(
            buildExportTelemetry(
              format,
              performance.now() - startTime,
              retryCount,
              restartCount,
              options?.split === true
            )
          );
          attributeExport(options?.split === true);
          offerPlannerBridge();
          return true;
        }
        const parts = options?.parts ?? 'all';
        const exportBin = wholeBinExport(
          params,
          format,
          { printBedSize, printBedDepth },
          { parts }
        );
        const exportResult = await exportWithResilience(
          () => {
            // Reset per attempt so a resilience retry restarts the bar at 0
            // rather than jumping backwards from where the failed attempt left off.
            setExportProgress(0);
            return exportBin(setExportProgress);
          },
          {
            onAttempt: (attempts) => {
              retryCount = attempts.retryCount;
              restartCount = attempts.restartCount;
            },
          }
        );
        retryCount = exportResult.retryCount;
        restartCount = exportResult.restartCount;

        let threeMFContext: {
          modelName: string;
          threeMFPrintSettings: ThreeMFPrintSettings;
        } | null = null;
        if (format === '3mf') {
          threeMFContext = {
            modelName: designName ?? `gridfinity-${params.width}x${params.depth}x${params.height}`,
            threeMFPrintSettings: currentThreeMFPrintSettings(params),
          };
        }

        const { blob, downloadName } = buildBinDownloadPayload(
          format,
          exportResult.result,
          params,
          fileName,
          threeMFContext,
          parts
        );
        const telemetry = buildExportTelemetry(
          format,
          performance.now() - startTime,
          retryCount,
          restartCount,
          false
        );
        if (hasMeshFault(format, selectBinParts(exportResult.result.pieces, parts))) {
          holdExport({
            params,
            extendLipColorAcrossSplits,
            format,
            split: false,
            parts,
            config,
            blob,
            fileName: downloadName,
            telemetry,
          });
          return false;
        }
        void deliverExport(blob, downloadName);

        trackBinExportSucceeded(telemetry);
        attributeExport(false);
        offerPlannerBridge();
        return true;
      } catch (err) {
        handleExportError(
          err,
          format,
          () => {
            void downloadBinRef.current?.(format, config, designName, options);
          },
          performance.now() - startTime,
          retryCount,
          restartCount,
          options?.split === true,
          options?.parts ?? 'all'
        );
        return false;
      } finally {
        labelListAbortRef.current = null;
        setIsExportingBin(false);
      }
    },
    [
      params,
      engineReady,
      printBedSize,
      printBedDepth,
      buildExportTelemetry,
      handleExportError,
      attributeExport,
      offerPlannerBridge,
      holdExport,
      extendLipColorAcrossSplits,
    ]
  );

  /**
   * Download split export as ZIP via worker bridge.
   * Computes cut planes, sends to worker for boolean splitting,
   * then packages results into a ZIP archive.
   * When dividers are present, includes divider pieces in the ZIP.
   * Uses worker pool for parallel export when available.
   * Supports STL, 3MF, and STEP — a STEP piece carries the exact BREP solid
   * rather than a tessellation, so the ZIP holds one .step per piece. A 3MF
   * piece keeps the design's colors (see `buildSplit3MFPieces`).
   */
  const downloadSplit = useCallback(
    async (
      format: ExportFileFormat,
      config: ExportFileNameConfig,
      designName?: string,
      parts: Exclude<BinExportParts, 'lid'> = 'all'
    ): Promise<boolean> => {
      if (blockedByDesignPreview()) return false;
      primeExportFolder();
      if (!engineReady || !getActiveBridge()) {
        pendingExportRef.current = {
          kind: 'split',
          format,
          config,
          designName,
          options: { parts },
        };
        return false;
      }

      setIsExportingBin(true);
      setFailedExport(null);
      setHeldExport(null);
      const startTime = performance.now();
      let retryCount = 0;
      let restartCount = 0;

      try {
        const split = splitBinExport(params, format, { printBedSize, printBedDepth });
        // The pool/bridge fallback is inside `runSplitBinExport`, so resilience
        // retries the whole split as one operation.
        const splitExport = await exportWithResilience(split.pieces, {
          onAttempt: (attempts) => {
            retryCount = attempts.retryCount;
            restartCount = attempts.restartCount;
          },
        });
        retryCount = splitExport.retryCount;
        restartCount = splitExport.restartCount;
        const result = splitExport.result;

        const baseName = generateFileName(params, format, config, designName).replace(
          /\.[^.]+$/,
          ''
        );

        let companionPieces: CombinedExportResult['pieces'] = [];
        let lidFaceGroups: readonly FaceGroupData[] | undefined;
        if (split.companions) {
          // Companion retries roll into the totals, on top of what the split
          // export itself already spent.
          const splitAttempts = { retryCount, restartCount };
          const combined = await exportWithResilience(split.companions, {
            onAttempt: (attempts) => {
              retryCount = splitAttempts.retryCount + attempts.retryCount;
              restartCount = splitAttempts.restartCount + attempts.restartCount;
            },
          });
          retryCount = splitAttempts.retryCount + combined.retryCount;
          restartCount = splitAttempts.restartCount + combined.restartCount;
          companionPieces = selectBinParts(combined.result.pieces, parts);
          lidFaceGroups = combined.result.lidFaceGroups;
        }

        const extendLip = useSettingsStore.getState().settings.extendLipColorAcrossSplits;
        let zip: Blob;
        if (format === '3mf') {
          const convertedPieces = await buildSplit3MFPieces(
            { binPieces: result.pieces, companionPieces, lidFaceGroups },
            params,
            baseName,
            currentThreeMFPrintSettings(params),
            { extendLipColorAcrossCuts: extendLip }
          );

          zip = packagePiecesAsZip(convertedPieces, baseName, '.3mf');
        } else {
          const allPieces = [...result.pieces, ...companionPieces].map((p) => ({
            data: p.data,
            label: p.label,
          }));
          zip = packagePiecesAsZip(allPieces, baseName, format === 'step' ? '.step' : '.stl');
        }
        const zipName = `${baseName}_split.zip`;
        const telemetry = buildExportTelemetry(
          format,
          performance.now() - startTime,
          retryCount,
          restartCount,
          true
        );
        if (hasMeshFault(format, [...result.pieces, ...companionPieces])) {
          holdExport({
            params,
            extendLipColorAcrossSplits: extendLip,
            format,
            split: true,
            parts,
            config,
            blob: zip,
            fileName: zipName,
            telemetry,
          });
          return false;
        }
        void deliverExport(zip, zipName);

        trackBinExportSucceeded(telemetry);
        attributeExport(true);
        offerPlannerBridge();
        return true;
      } catch (err) {
        handleExportError(
          err,
          format,
          () => {
            void downloadSplitRef.current?.(format, config, designName, parts);
          },
          performance.now() - startTime,
          retryCount,
          restartCount,
          true,
          parts
        );
        return false;
      } finally {
        setIsExportingBin(false);
      }
    },
    [
      params,
      printBedSize,
      printBedDepth,
      engineReady,
      buildExportTelemetry,
      handleExportError,
      attributeExport,
      offerPlannerBridge,
      holdExport,
    ]
  );

  // Wire refs so the queued-export effect (and Retry callbacks) can find the
  // latest closures without recreating them on every render. The ref is
  // touched inside an effect because React's `react-hooks/refs` rule forbids
  // writes during render — same end result, lint-clean.
  useEffect(() => {
    downloadBinRef.current = downloadBin;
    downloadSplitRef.current = downloadSplit;
  });

  const findCause = useMemo(
    (): ExportCauseSearch | null =>
      failedExport?.params === params
        ? {
            trial: exportTrial(failedExport, { printBedSize, printBedDepth }),
            format: failedExport.format,
            split: failedExport.split,
            parts: failedExport.parts,
          }
        : null,
    [failedExport, params, printBedSize, printBedDepth]
  );

  const liveHeld =
    heldExport?.params === params &&
    heldExport.extendLipColorAcrossSplits === extendLipColorAcrossSplits
      ? heldExport
      : null;
  const meshFault = useMemo(
    (): HeldMeshFault | null =>
      liveHeld
        ? {
            format: liveHeld.format,
            split: liveHeld.split,
            parts: liveHeld.parts,
            config: liveHeld.config,
          }
        : null,
    [liveHeld]
  );

  const downloadAnyway = useCallback((): boolean => {
    if (!liveHeld) return false;
    deliverHeld(liveHeld);
    return true;
  }, [liveHeld, deliverHeld]);

  const dismissMeshFault = useCallback(() => setHeldExport(null), []);

  return {
    isExporting,
    isExportingBin,
    exportProgress,
    canExport,
    engineReady,
    hasDividers,
    estimates,
    downloadBin,
    needsSplit,
    fitsDiagonally: bedFit.diagonal,
    keptWhole: bedFit.keptWhole,
    splitPieceCount,
    downloadSplit,
    cancelExport,
    findCause,
    meshFault,
    downloadAnyway,
    dismissMeshFault,
  };
}
