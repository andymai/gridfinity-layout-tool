/**
 * The app's whole-layout export: loads the linked designs, runs
 * `exportLayoutFiles` on the worker bridge and pool, and delivers the ZIP.
 *
 * Lives in the shell (not a feature) because it composes three features —
 * design-linking (which bins are linked), bin-designer (loading designs +
 * naming), and baseplate (the baseplate builder) — which a feature may not
 * import.
 */

import { useCallback, useMemo, useState } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { UserSettings } from '@/core/store/settings';
import type { Layout } from '@/core/types';
import { useToastStore } from '@/core/store/toast';
import { isOk } from '@/core/result';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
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
import type {
  CrashedDesign,
  LayoutExportPhase,
  LayoutExportResult,
} from '@/shell/layoutExport/exportLayoutFiles';

const PROGRESS_KEYS: Record<LayoutExportPhase, string> = {
  bins: 'layoutExport.progress.bins',
  labels: 'layoutExport.progress.labels',
  baseplate: 'layoutExport.progress.baseplate',
};

type Progress = { current: number; total: number; label?: string } | null;

export type LayoutExportOutcome = 'failed' | 'delivered' | 'binsLeftOut' | 'meshFault';

export interface LayoutMeshFault {
  readonly format: ExportFileFormat;
  readonly names: string;
  readonly config: ExportFileNameConfig;
}

interface UseLayoutExportReturn {
  readonly isExporting: boolean;
  readonly exportProgress: Progress;
  /** Export the active layout's linked bins + baseplate as a ZIP named `${zipBaseName}.zip`. */
  readonly exportLayout: (
    format: ExportFileFormat,
    zipBaseName: string,
    fileNameConfig: ExportFileNameConfig
  ) => Promise<LayoutExportOutcome>;
  readonly meshFault: LayoutMeshFault | null;
  readonly downloadAnyway: () => LayoutExportOutcome;
  readonly dismissMeshFault: () => void;
}

interface HeldZip {
  readonly result: Extract<LayoutExportResult, { kind: 'zip' }>;
  readonly loaded: readonly LoadedDesign[];
  readonly format: ExportFileFormat;
  readonly layout: Layout;
  readonly settings: UserSettings;
  readonly config: ExportFileNameConfig;
}

// Nothing else in the app says that a ZIP is not complete, so this message stays.
const LEFT_OUT_TOAST_KEY = 'layout-export-left-out';

/** The manifest lists every one, so the message need not cover the screen. */
const MAX_CRASHED_NAMES = 5;

/** Each name, with its size when another design of the layout has the same name. */
function crashedNames(
  designs: readonly CrashedDesign[],
  loaded: readonly LoadedDesign[]
): string[] {
  return designs.map(({ designName, widthUnits, depthUnits, heightUnits }) =>
    loaded.filter(({ design }) => design?.name === designName).length > 1
      ? `${designName} (${widthUnits}×${depthUnits}×${heightUnits})`
      : designName
  );
}

function shownNames(
  designs: readonly CrashedDesign[],
  loaded: readonly LoadedDesign[],
  t: TFunction
): string {
  const names = crashedNames(designs, loaded);
  const more = names.length - MAX_CRASHED_NAMES;
  const shown = names.slice(0, MAX_CRASHED_NAMES);
  if (more > 0) shown.push(t('layoutExport.moreDesigns', { count: more }));
  return shown.join(', ');
}

export function useLayoutExport(): UseLayoutExportReturn {
  const t = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<Progress>(null);
  const [held, setHeld] = useState<HeldZip | null>(null);

  const exportLayout = useCallback(
    async (
      format: ExportFileFormat,
      zipBaseName: string,
      fileNameConfig: ExportFileNameConfig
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
      setHeld(null);

      let bridge;
      try {
        bridge = await bridgeManager.acquire();
      } catch {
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

        const settings = useSettingsStore.getState().settings;
        const result = await exportLayoutFiles({
          layout,
          loaded,
          printSettings,
          splitMode: settings.splitMode,
          labelSheets: settings.labelSheets,
          extendLipColorAcrossSplits: settings.extendLipColorAcrossSplits,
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
        if (result.kind === 'nothing' && result.engineCrashed) {
          addToast(t('layoutExport.nothingCrashed'), 'error');
          return 'failed';
        }
        if (result.kind === 'nothing') {
          if (result.failedItems > 0) {
            addToast(t('layoutExport.itemsFailed', { count: result.failedItems }), 'error');
          }
          addToast(t('layoutExport.nothingToExport'), 'error');
          return 'failed';
        }
        if (result.faultyDesigns.length > 0) {
          setHeld({ result, loaded, format, layout, settings, config: fileNameConfig });
          return 'meshFault';
        }
        return deliverLayoutZip({ result, loaded, format }, t);
      } catch (error: unknown) {
        useToastStore.getState().addToast(getErrorMessage(error, 'Export failed'), 'error');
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

  const liveLayout = useLayoutStore((s) => s.layout);
  const liveSettings = useSettingsStore((s) => s.settings);
  const liveHeld = held?.layout === liveLayout && held.settings === liveSettings ? held : null;

  const meshFault = useMemo(
    (): LayoutMeshFault | null =>
      liveHeld
        ? {
            format: liveHeld.format,
            names: shownNames(liveHeld.result.faultyDesigns, liveHeld.loaded, t),
            config: liveHeld.config,
          }
        : null,
    [liveHeld, t]
  );

  const downloadAnyway = useCallback((): LayoutExportOutcome => {
    if (!liveHeld) return 'failed';
    setHeld(null);
    return deliverLayoutZip(liveHeld, t);
  }, [liveHeld, t]);

  const dismissMeshFault = useCallback(() => setHeld(null), []);

  return { isExporting, exportProgress, exportLayout, meshFault, downloadAnyway, dismissMeshFault };
}

function deliverLayoutZip(
  { result, loaded, format }: Pick<HeldZip, 'result' | 'loaded' | 'format'>,
  t: TFunction
): Exclude<LayoutExportOutcome, 'failed' | 'meshFault'> {
  const addToast = useToastStore.getState().addToast;
  const leftOut: string[] = [];
  if (result.failedItems > 0) {
    leftOut.push(t('layoutExport.itemsFailed', { count: result.failedItems }));
  }
  const binsLeftOut = result.crashedDesigns.length > 0;
  if (binsLeftOut) {
    const names = shownNames(result.crashedDesigns, loaded, t);
    leftOut.push(t('layoutExport.binsCrashed', { names }));
  }
  if (leftOut.length > 0) {
    addToast({
      message: leftOut.join(' '),
      type: 'error',
      duration: 0,
      key: LEFT_OUT_TOAST_KEY,
    });
  }

  void deliverExport(result.zip, result.fileName);
  trackEvent('ui.layoutExported', { format: 'zip', fileFormat: format });
  trackToolConverted('layout', { format, piece_count: result.fileCount });

  if (result.shippedParts === 0) {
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
}
