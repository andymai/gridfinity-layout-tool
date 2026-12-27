/**
 * The app's whole-layout export: loads the linked designs, runs
 * `exportLayoutFiles` on the worker bridge and pool, and delivers the ZIP.
 *
 * Lives in the shell (not a feature) because it composes three features —
 * design-linking (which bins are linked), bin-designer (loading designs +
 * naming), and baseplate (the baseplate builder) — which a feature may not
 * import.
 */

import { useCallback, useState } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { useToastStore } from '@/core/store/toast';
import { isOk } from '@/core/result';
import { useTranslation } from '@/i18n';
import { trackEvent, trackToolConverted } from '@/shared/analytics/posthog';
import { getErrorMessage } from '@/shared/utils/errors';
import { bridgeManager, workerPoolManager } from '@/shared/generation/bridge';
import { resolveMeshAsset } from '@/shared/generation/meshRefs';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import { BaseplateBedOverageError } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { loadDesign } from '@/features/bin-designer';
import { getLinkedDesignIds } from '@/features/design-linking';
import type { LoadedDesign } from './planLayoutBinExport';
import { exportLayoutFiles } from './exportLayoutFiles';
import type { LayoutExportPhase } from './exportLayoutFiles';

const PROGRESS_KEYS: Record<LayoutExportPhase, string> = {
  bins: 'layoutExport.progress.bins',
  labels: 'layoutExport.progress.labels',
  baseplate: 'layoutExport.progress.baseplate',
};

type Progress = { current: number; total: number; label?: string } | null;

interface UseLayoutExportReturn {
  readonly isExporting: boolean;
  readonly exportProgress: Progress;
  /** Export the active layout's linked bins + baseplate as a ZIP named `${zipBaseName}.zip`. */
  readonly exportLayout: (
    format: ExportFileFormat,
    zipBaseName: string,
    fileNameConfig: ExportFileNameConfig
  ) => Promise<boolean>;
}

export function useLayoutExport(): UseLayoutExportReturn {
  const t = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<Progress>(null);

  const exportLayout = useCallback(
    async (
      format: ExportFileFormat,
      zipBaseName: string,
      fileNameConfig: ExportFileNameConfig
    ): Promise<boolean> => {
      primeExportFolder();
      const layout = useLayoutStore.getState().layout;
      const printSettings = useSettingsStore.getState().settings.printSettings;
      const bins = layout.bins;
      const designIds = getLinkedDesignIds(bins);

      if (designIds.length === 0) {
        useToastStore.getState().addToast(t('layoutExport.noLinkedBins'), 'error');
        return false;
      }

      setIsExporting(true);
      setExportProgress(null);

      let bridge;
      try {
        bridge = await bridgeManager.acquire();
      } catch {
        useToastStore.getState().addToast(t('layoutExport.engineNotReady'), 'error');
        setIsExporting(false);
        return false;
      }

      let pool = null;
      try {
        try {
          pool = await workerPoolManager.acquire();
        } catch {
          pool = null;
        }

        // Resolve linked designs; failures become "missing" in the plan.
        const loaded: LoadedDesign[] = [];
        for (const id of designIds) {
          const res = await loadDesign(id);
          loaded.push({ id, design: isOk(res) ? res.value : null });
        }

        const result = await exportLayoutFiles({
          layout,
          loaded,
          printSettings,
          splitMode: useSettingsStore.getState().settings.splitMode,
          labelSheets: useSettingsStore.getState().settings.labelSheets,
          extendLipColorAcrossSplits:
            useSettingsStore.getState().settings.extendLipColorAcrossSplits,
          format,
          zipBaseName,
          fileNameConfig,
          bridge,
          pool,
          resolveMeshAsset,
          onProgress: (p) =>
            setExportProgress(
              p
                ? {
                    current: p.current,
                    total: p.total,
                    label: t(PROGRESS_KEYS[p.phase], { current: p.current, total: p.total }),
                  }
                : null
            ),
        });

        const addToast = useToastStore.getState().addToast;
        if (result.failedItems > 0) {
          addToast(t('layoutExport.itemsFailed', { count: result.failedItems }), 'error');
        }
        if (result.crashedDesigns.length > 0) {
          const names = result.crashedDesigns.join(', ');
          addToast(t('layoutExport.binsCrashed', { names }), 'error');
        }
        if (result.kind === 'nothing') {
          addToast(t('layoutExport.nothingToExport'), 'error');
          return false;
        }

        void deliverExport(result.zip, result.fileName);
        trackEvent('ui.layoutExported', { format: 'zip', fileFormat: format });
        trackToolConverted('layout', { format, piece_count: result.fileCount });

        // Report what actually made it into the archive.
        if (result.shippedParts === 0) {
          addToast(t('layoutExport.baseplateOnly'), 'info');
        } else if (!result.baseplate) {
          addToast(
            result.baseplateError instanceof BaseplateBedOverageError
              ? t('layoutExport.baseplateOverBed', {
                  pieces: result.baseplateError.pieceLabels.join(', '),
                })
              : t('layoutExport.binsOnly'),
            'info'
          );
        } else {
          addToast(t('layoutExport.success'), 'success');
        }
        return true;
      } catch (error: unknown) {
        useToastStore.getState().addToast(getErrorMessage(error, 'Export failed'), 'error');
        return false;
      } finally {
        if (pool) workerPoolManager.release();
        bridgeManager.release();
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [t]
  );

  return { isExporting, exportProgress, exportLayout };
}
