/**
 * The app's whole-layout export: loads the linked designs, runs
 * `exportLayoutFiles` on the worker bridge and pool, and delivers the ZIP.
 *
 * Lives in the shell (not a feature) because it composes three features —
 * design-linking (which bins are linked), bin-designer (loading designs +
 * naming), and baseplate (the baseplate builder) — which a feature may not
 * import.
 */

import { useCallback, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { useToastStore } from '@/core/store/toast';
import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { useTranslation } from '@/i18n';
import { trackEvent, trackToolConverted } from '@/shared/analytics/posthog';
import { getErrorMessage } from '@/shared/utils/errors';
import { bridgeManager, workerPoolManager } from '@/shared/generation/bridge';
import {
  captureExportFailure,
  captureExportFailures,
} from '@/shared/generation/captureExportFailure';
import { TooManyColorsError } from '@/shared/generation/export';
import { resolveMeshAsset } from '@/shared/generation/meshRefs';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import { BaseplateBedOverageError } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { loadDesign } from '@/features/bin-designer';
import { getLinkedDesignIds } from '@/features/design-linking';
import type { LoadedDesign } from './planLayoutBinExport';
import { exportLayoutFiles } from '@/shell/layoutExport/exportLayoutFiles';
import type {
  AcceptedFaults,
  FailedDesign,
  LayoutExportPhase,
} from '@/shell/layoutExport/exportLayoutFiles';

const PROGRESS_KEYS: Record<LayoutExportPhase, string> = {
  bins: 'layoutExport.progress.bins',
  labels: 'layoutExport.progress.labels',
  baseplate: 'layoutExport.progress.baseplate',
};

type Progress = { current: number; total: number; label?: string } | null;

export type LayoutExportOutcome = 'failed' | 'delivered' | 'binsLeftOut' | 'meshFault';

interface UseLayoutExportReturn {
  readonly isExporting: boolean;
  readonly exportProgress: Progress;
  /** The names of the designs with a fault that held back the ZIP of this layout. */
  readonly faultyDesigns: string | null;
  readonly faultyPlates: boolean;
  /** Export the active layout's linked bins + baseplate as a ZIP named `${zipBaseName}.zip`. */
  readonly exportLayout: (
    format: ExportFileFormat,
    zipBaseName: string,
    fileNameConfig: ExportFileNameConfig,
    acceptFaults?: boolean
  ) => Promise<LayoutExportOutcome>;
}

// Nothing else in the app says that a ZIP is not complete, so this message stays.
const LEFT_OUT_TOAST_KEY = 'layout-export-left-out';

/** The files in the ZIP list every one, so the message need not cover the screen. */
const MAX_NAMES = 5;

/** Each name, with its size when another design of the layout has the same name. */
function designNames(designs: readonly FailedDesign[], loaded: readonly LoadedDesign[]): string[] {
  return designs.map(({ designName, widthUnits, depthUnits, heightUnits }) =>
    loaded.filter(({ design }) => design?.name === designName).length > 1
      ? `${designName} (${widthUnits}×${depthUnits}×${heightUnits})`
      : designName
  );
}

function sameExceptPrintBed(a: Layout, b: Layout): boolean {
  const { printBedSize, printBedDepth } = b;
  return a === b || shallow({ ...a, printBedSize, printBedDepth }, { ...b, printBedDepth });
}

export function useLayoutExport(): UseLayoutExportReturn {
  const t = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<Progress>(null);
  const currentLayout = useLayoutStore((s) => s.layout);
  const [fault, setFault] = useState<{
    layout: Layout;
    names: string | null;
    plates: boolean;
  } | null>(null);
  const tested = useRef<{ designs: string; faults?: AcceptedFaults }>({ designs: '' });

  const exportLayout = useCallback(
    async (
      format: ExportFileFormat,
      zipBaseName: string,
      fileNameConfig: ExportFileNameConfig,
      acceptFaults = false
    ): Promise<LayoutExportOutcome> => {
      primeExportFolder();
      const { toasts, removeToast } = useToastStore.getState();
      for (const { key, id } of toasts) {
        if (key === LEFT_OUT_TOAST_KEY) removeToast(id);
      }
      const layout = useLayoutStore.getState().layout;
      const printSettings = useSettingsStore.getState().settings.printSettings;
      const bins = layout.bins;
      const designIds = getLinkedDesignIds(bins);

      if (designIds.length === 0) {
        useToastStore.getState().addToast(t('layoutExport.noLinkedBins'), 'error');
        return 'failed';
      }

      setIsExporting(true);
      setExportProgress(null);
      setFault(null);

      let bridge;
      try {
        bridge = await bridgeManager.acquire();
      } catch (error) {
        captureExportFailure(error, {
          source: 'layout_export_engine_start',
          export_format: format,
        });
        useToastStore.getState().addToast(t('layoutExport.engineNotReady'), 'error');
        setIsExporting(false);
        return 'failed';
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
        // Another tab can save a design after the warning, and nobody accepted that one.
        const designs = loaded.map(({ id, design }) => `${id} ${design?.updatedAt}`).join();
        const acceptedFaults =
          acceptFaults && designs === tested.current.designs ? tested.current.faults : undefined;
        tested.current = { designs };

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
          stopAtFault: true,
          acceptedFaults,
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
        if (result.kind === 'meshFault') {
          const { designs: faulty, labelPlates: plates } = result;
          const designIds = faulty.map((d) => d.designId);
          tested.current = { designs, faults: { designIds, labelPlates: plates } };
          const names = faulty.length > 0 ? designNames(faulty, loaded).join(', ') : null;
          if (useLayoutStore.getState().layout === layout) {
            setFault({ layout, names, plates });
          } else {
            const messages = names === null ? [] : [t('layoutExport.meshFault', { names })];
            if (plates) messages.push(t('binDesigner.plates.meshFault'));
            addToast(messages.join(' '), 'error');
          }
          return 'meshFault';
        }
        const errors = result.errors.filter(
          (e) => !(e instanceof BaseplateBedOverageError || e instanceof TooManyColorsError)
        );
        captureExportFailures(errors, { source: 'layout_export', export_format: format });
        if (result.kind === 'projectFailed') {
          const { projectError } = result;
          addToast(
            projectError instanceof TooManyColorsError
              ? t('layoutExport.tooManyColors')
              : getErrorMessage(projectError, t('layoutExport.failed')),
            'error'
          );
          return 'failed';
        }
        if (result.kind === 'nothing' && result.engineCrashed) {
          addToast(t('layoutExport.nothingCrashed'), 'error');
          return 'failed';
        }
        const shortList = (names: readonly string[]): string => {
          const more = names.length - MAX_NAMES;
          const shown = names.slice(0, MAX_NAMES);
          if (more > 0) shown.push(t('layoutExport.moreDesigns', { count: more }));
          return shown.join(', ');
        };
        const leftOut: string[] = [];
        if (result.failedItems > 0) {
          leftOut.push(t('layoutExport.itemsFailed', { count: result.failedItems }));
        }
        if (result.kind === 'nothing') {
          for (const message of leftOut) addToast(message, 'error');
          addToast(t('layoutExport.nothingToExport'), 'error');
          return 'failed';
        }
        if (result.labelsFailed) leftOut.push(t('layoutExport.labelsFailed'));
        const binsLeftOut = result.crashedDesigns.length > 0;
        if (binsLeftOut) {
          const names = shortList(designNames(result.crashedDesigns, loaded));
          leftOut.push(t('layoutExport.binsCrashed', { names }));
        }
        const type = leftOut.length > 0 ? 'error' : 'info';
        if (result.floorTextOmitted.length > 0) {
          const names = shortList(result.floorTextOmitted);
          leftOut.push(t('layoutExport.floorTextOmitted', { names }));
        }
        // One message: beside two that wait on the user, a second would push the first out.
        if (leftOut.length > 0) {
          addToast({
            message: leftOut.join(' '),
            type,
            duration: 0,
            key: LEFT_OUT_TOAST_KEY,
          });
        }

        void deliverExport(result.zip, result.fileName);
        trackEvent('ui.layoutExported', { format: 'zip', fileFormat: format });
        trackToolConverted('layout', { format, piece_count: result.fileCount });

        // Report what actually made it into the archive.
        if (result.shippedParts === 0) {
          // The other message has said why the bins are not there.
          const explained = leftOut.length > 0;
          addToast(
            t(explained ? 'layoutExport.baseplateOnlyFailed' : 'layoutExport.baseplateOnly'),
            'info'
          );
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
        return binsLeftOut ? 'binsLeftOut' : 'delivered';
      } catch (error: unknown) {
        captureExportFailure(error, { source: 'layout_export', export_format: format });
        useToastStore
          .getState()
          .addToast(getErrorMessage(error, t('layoutExport.failed')), 'error');
        return 'failed';
      } finally {
        if (pool) workerPoolManager.release();
        bridgeManager.release();
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [t]
  );

  const shownFault = fault && sameExceptPrintBed(fault.layout, currentLayout) ? fault : null;
  return {
    isExporting,
    exportProgress,
    faultyDesigns: shownFault?.names ?? null,
    faultyPlates: shownFault?.plates ?? false,
    exportLayout,
  };
}
