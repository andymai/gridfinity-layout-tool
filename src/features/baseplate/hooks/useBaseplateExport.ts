/**
 * Hook for exporting the baseplate as STL, STEP, or 3MF.
 *
 * Thin wrapper over the pure `buildBaseplateExportPieces` builder: reads the
 * layout/settings/page stores, builds the export pieces, then packages them as a
 * single download (one un-split plate, or a split one as a 3MF project) or a ZIP
 * with a print guide.
 */

import { useEngineReady } from '@/shared/hooks/useEngineReady';
import { useCallback, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { effectiveGridUnitMmY } from '@/core/types';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { getActiveBridge, withCrashRetry, workerPoolManager } from '@/shared/generation/bridge';
import { engineIssue } from '@/shared/generation/engineIssue';
import type { EngineIssue } from '@/shared/generation/engineIssue';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { useToastStore } from '@/core/store/toast';
import { trackToolConverted } from '@/shared/analytics/posthog';
import { getErrorMessage } from '@/shared/utils/errors';
import { isErr } from '@/core/result';
import { useTranslation } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';
import { isPreviewShowing, useBaseplatePageStore } from '../store/baseplatePageStore';
import { buildBaseplateExportPieces } from '../utils/buildBaseplateExportPieces';
import { baseplateDownload } from '../utils/layoutBaseplateExport';
import { plateProjectDownload } from '../utils/plateProjectDownload';

export type BaseplateExportBlock = EngineIssue | 'preview' | 'overBed' | 'buildFailed' | 'building';

export interface DownloadBaseplateOptions {
  /** Split the plate for the print bed. Default true. */
  readonly splitEnabled?: boolean;
  readonly marginsOnly?: boolean;
  /** Put all parts of a split plate in one 3MF project. */
  readonly oneProject?: boolean;
}

export interface UseBaseplateExportReturn {
  readonly isExporting: boolean;
  readonly canExport: boolean;
  readonly blockedBy: BaseplateExportBlock | null;
  /** Ask AI shows proposed settings that the reader has not applied, so export waits. */
  readonly previewShowing: boolean;
  readonly exportProgress: { current: number; total: number } | null;
  readonly downloadBaseplate: (
    format: ExportFileFormat,
    options?: DownloadBaseplateOptions
  ) => Promise<boolean>;
}

function exportBlock(state: {
  readonly previewShowing: boolean;
  readonly engine: EngineIssue | null;
  readonly overBed: boolean;
  readonly buildFailed: boolean;
}): BaseplateExportBlock {
  if (state.previewShowing) return 'preview';
  if (state.engine !== null && state.engine !== 'loading') return state.engine;
  if (state.overBed) return 'overBed';
  if (state.buildFailed) return 'buildFailed';
  return state.engine ?? 'building';
}

export function useBaseplateExport(): UseBaseplateExportReturn {
  const t = useTranslation();

  const {
    drawerWidth,
    drawerDepth,
    drawerOutline,
    gridUnitMm,
    gridUnitMmY,
    magnetAnchor,
    lowProfileBase,
    fractionalEdgeX,
    fractionalEdgeY,
    gridShiftX,
    gridShiftY,
    baseplateParams,
    printBedSize,
    printBedDepth,
  } = useLayoutStore(
    useShallow((state) => ({
      drawerWidth: state.layout.drawer.width,
      drawerDepth: state.layout.drawer.depth,
      drawerOutline: state.layout.drawer.outline,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
      magnetAnchor: state.layout.magnetAnchor,
      lowProfileBase: state.layout.lowProfileBase,
      fractionalEdgeX: state.layout.drawer.fractionalEdgeX ?? 'end',
      fractionalEdgeY: state.layout.drawer.fractionalEdgeY ?? 'end',
      gridShiftX: state.layout.drawer.gridShiftX ?? 0,
      gridShiftY: state.layout.drawer.gridShiftY ?? 0,
      baseplateParams: state.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      printBedSize: state.layout.printBedSize,
      printBedDepth: state.layout.printBedDepth,
    }))
  );

  const mesh = useBaseplatePageStore((s) => s.generation.mesh);
  const pieceMeshes = useBaseplatePageStore((s) => s.pieceMeshes);
  const tiling = useBaseplatePageStore((s) => s.tiling);
  const exportFileNameConfig = useBaseplatePageStore((s) => s.exportFileNameConfig);
  const exportProgress = useBaseplatePageStore((s) => s.exportProgress);
  const setExportProgress = useBaseplatePageStore((s) => s.setExportProgress);
  const [isExporting, setIsExporting] = useState(false);

  const hasSingleMesh = mesh !== null && mesh.vertices !== null && mesh.error === null;
  const hasSplitMeshes = pieceMeshes.length > 0;
  // A user-drawn split can place a seam that leaves a piece larger than
  // the bed. The preview still renders it — mid-edit feedback is the point — but
  // exporting would ship an STL the slicer refuses, so the button goes dead
  // until the plan is fixed or reset. Automatic plans never populate this except
  // when the bed cannot hold a single grid unit at all.
  const overBedPieceCount = tiling?.bedOverages.length ?? 0;
  const engineReady = useEngineReady();
  // A preview shows settings the reader has not applied, so nothing exports from it.
  const previewShowing = useBaseplatePageStore(isPreviewShowing);
  const canExport =
    (hasSingleMesh || hasSplitMeshes) && engineReady && overBedPieceCount === 0 && !previewShowing;
  const wasmStatus = useBaseplatePageStore((s) => s.wasmStatus);
  const buildFailed = useBaseplatePageStore((s) => s.generation.status === 'error');
  const blockedBy = canExport
    ? null
    : exportBlock({
        previewShowing,
        engine: engineIssue(wasmStatus, engineReady),
        overBed: overBedPieceCount > 0,
        buildFailed,
      });

  const downloadBaseplate = useCallback(
    async (format: ExportFileFormat, options: DownloadBaseplateOptions = {}) => {
      const { splitEnabled = true, marginsOnly = false, oneProject = false } = options;
      primeExportFolder();
      const bridge = getActiveBridge();
      if (!bridge) {
        useToastStore.getState().addToast(t('baseplate.exportNotReady'), 'error');
        return false;
      }

      setIsExporting(true);

      try {
        const printSettings = useSettingsStore.getState().settings.printSettings;
        const printBedDepthMm = printBedDepth ?? printBedSize;
        const exported = await buildBaseplateExportPieces(
          withCrashRetry(bridge),
          workerPoolManager.get(),
          {
            baseplateParams,
            drawerWidth,
            drawerDepth,
            drawerOutline,
            gridUnitMm,
            gridUnitMmY,
            magnetAnchor,
            lowProfileBase,
            fractionalEdgeX,
            fractionalEdgeY,
            gridShiftX,
            gridShiftY,
            printBedWidthMm: printBedSize,
            printBedDepthMm,
            format: oneProject ? 'stl' : format,
            splitEnabled,
            marginsOnly,
            fileNameConfig: exportFileNameConfig,
            printSettings: {
              nozzleSizeMm: printSettings.nozzleSizeMm,
              layerHeightMm: printSettings.layerHeightMm,
              infillPercent: printSettings.infillPercent,
              maxPrintHeightMm: printSettings.maxPrintHeightMm,
            },
            onProgress: setExportProgress,
          }
        );

        const { pieces, splitStats } = exported;
        const packed = oneProject
          ? await plateProjectDownload(exported, {
              bedWidthMm: printBedSize,
              bedDepthMm: printBedDepthMm,
              printSettings,
            })
          : null;
        if (packed !== null && isErr(packed)) {
          useToastStore.getState().addToast(t('binDesigner.importedMesh.exportFailed'), 'error');
          return false;
        }
        const project = packed?.value;
        const download = project ?? baseplateDownload(exported, format);
        void deliverExport(download.blob, download.fileName);
        if (project && project.oversizeNames.length > 0) {
          const names = project.oversizeNames.join(', ');
          useToastStore
            .getState()
            .addToast(t('binDesigner.batchExport.oversize', { names }), 'info');
        }

        trackToolConverted('baseplate', {
          format,
          split: splitEnabled && tiling?.isSplit === true,
          piece_count: pieces.length,
        });

        if (splitStats) {
          // The unstacked ZIP holds one file per slot (full set), so report the
          // piece count plainly. Stacking collapses identical slots into shared
          // towers, where the unique-vs-total split is the informative number.
          if (splitStats.stackEnabled && splitStats.uniqueCount < splitStats.totalPieces) {
            useToastStore.getState().addToast(
              t('baseplate.export.dedupSuccess', {
                unique: splitStats.uniqueCount,
                total: splitStats.totalPieces,
              }),
              'success'
            );
          } else {
            useToastStore
              .getState()
              .addToast(
                t('baseplate.export.splitSuccess', { count: splitStats.totalPieces }),
                'success'
              );
          }
        }

        return true;
      } catch (error: unknown) {
        useToastStore.getState().addToast(getErrorMessage(error, 'Export failed'), 'error');
        return false;
      } finally {
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [
      t,
      drawerWidth,
      drawerDepth,
      drawerOutline,
      gridUnitMm,
      gridUnitMmY,
      magnetAnchor,
      lowProfileBase,
      fractionalEdgeX,
      fractionalEdgeY,
      gridShiftX,
      gridShiftY,
      baseplateParams,
      printBedSize,
      printBedDepth,
      tiling,
      exportFileNameConfig,
      setExportProgress,
    ]
  );

  return {
    isExporting,
    canExport,
    blockedBy,
    previewShowing,
    exportProgress,
    downloadBaseplate,
  };
}
