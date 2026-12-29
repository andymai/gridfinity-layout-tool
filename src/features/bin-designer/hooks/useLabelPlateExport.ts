/**
 * Export + preview for swappable label plates.
 *
 * Derives the plate set from the design's socket plan (same math that cut
 * the sockets), snaps the text depth to a whole layer-height multiple so a
 * single filament swap yields clean two-color text, and downloads STL /
 * STEP / 3MF via the worker. `fetchPreviewStl` reuses the STL export path
 * for the pre-export 3D preview — no separate worker message needed.
 */

import { exportWithResilience } from '../utils/exportWithResilience';
import { useEngineReady } from '@/shared/hooks/useEngineReady';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store/settings';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { getActiveBridge, type ExportFormat } from '@/shared/generation/bridge';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { getErrorMessage } from '@/shared/utils/errors';
import { getUserMessage, isErr } from '@/core/result';
import { trackToolConverted } from '@/shared/analytics/posthog';
import { FORMAT_MIME_TYPES, FORMAT_EXTENSIONS } from '@/shared/generation/exportUtils';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { buildLabelPlates3MF } from '@/features/bin-designer/utils/labelPlateColors';
import { labelPlateExportOptions } from '@/shared/generation/labelPlateExportOptions';

export { snapTextDepthToLayers } from '@/shared/constants/labelPlates';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { LabelPlatePlanEntry } from '@/shared/utils/labelSocketPlan';
import type { LabelPlateExportOptions, LabelPlateExportSpec } from '@/shared/generation/bridge';
import type { ExportFileFormat } from '@/shared/types/bin';

export const LABEL_PLATES_BASE_NAME = 'label-plates';

interface UseLabelPlateExportReturn {
  readonly plates: readonly LabelPlatePlanEntry[];
  readonly isExporting: boolean;
  readonly canExport: boolean;
  readonly downloadPlates: (format: ExportFileFormat, baseName?: string) => Promise<boolean>;
  readonly fetchPreviewStl: () => Promise<ArrayBuffer | null>;
  readonly meshFault: boolean;
  readonly downloadAnyway: (download: () => unknown) => void;
}

export function useLabelPlateExport(
  windowIsOpen: () => boolean = () => false
): UseLabelPlateExportReturn {
  const t = useTranslation();
  const { params, textDefaults } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      textDefaults: s.params.textDefaults,
    }))
  );

  const [isExporting, setIsExporting] = useState(false);
  const canExport = useEngineReady();
  const [faultyParams, setFaultyParams] = useState<typeof params | null>(null);
  const acceptsFault = useRef(false);
  const downloadAnyway = useCallback((download: () => unknown): void => {
    acceptsFault.current = true;
    void download();
    acceptsFault.current = false;
  }, []);

  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);

  const plates = useMemo(() => designLabelPlates(params, nozzleSizeMm), [params, nozzleSizeMm]);

  const buildRequest = useCallback((): {
    specs: LabelPlateExportSpec[];
    options: LabelPlateExportOptions;
  } => {
    const layerHeightMm = useSettingsStore.getState().settings.printSettings.layerHeightMm;
    return {
      specs: plates.map((p) => ({ widthU: p.widthU, text: p.text, icon: p.icon })),
      options: labelPlateExportOptions(textDefaults, layerHeightMm),
    };
  }, [plates, textDefaults]);

  const downloadPlates = useCallback(
    async function download(
      format: ExportFileFormat,
      baseName: string = LABEL_PLATES_BASE_NAME
    ): Promise<boolean> {
      const acceptFault = acceptsFault.current;
      primeExportFolder();
      const bridge = getActiveBridge();
      if (!bridge || plates.length === 0) return false;

      setIsExporting(true);
      setFaultyParams(null);
      try {
        const { specs, options } = buildRequest();
        // Same retry + worker-restart path as the main export; the operation
        // re-acquires the bridge so a restarted worker is picked up.
        const runExport = async (fmt: ExportFormat) => {
          const { result } = await exportWithResilience(() => {
            const liveBridge = getActiveBridge();
            if (!liveBridge) throw new Error('Bridge not available');
            return liveBridge.exportLabelPlates(specs, options, fmt);
          });
          if (acceptFault || fmt === 'step' || !hasMeshFault(result.data)) return result;
          setFaultyParams(params);
          if (windowIsOpen() && useDesignerStore.getState().params === params) return null;
          useToastStore.getState().addToast({
            message: t('binDesigner.plates.meshFault'),
            type: 'error',
            duration: 8000,
            action: {
              label: t('export.downloadAnyway'),
              onClick: () => downloadAnyway(() => download(format, baseName)),
            },
          });
          return null;
        };
        if (format === '3mf') {
          const stlResult = await runExport('stl');
          if (!stlResult) return false;
          const printSettings = useSettingsStore.getState().settings.printSettings;
          const built = buildLabelPlates3MF(
            stlResult,
            params.featureColors,
            baseName,
            buildThreeMFPrintSettings(printSettings)
          );
          if (isErr(built)) {
            useToastStore.getState().addToast(getUserMessage(built.error), 'error');
            return false;
          }
          if (!(await deliverExport(built.value, `${baseName}${FORMAT_EXTENSIONS['3mf']}`)))
            return false;
        } else {
          const result = await runExport(format);
          if (!result) return false;
          const blob = new Blob([result.data], { type: FORMAT_MIME_TYPES[format] });
          if (!(await deliverExport(blob, `${baseName}${FORMAT_EXTENSIONS[format]}`))) return false;
        }
        // Plates are printable files: count the conversion, as the bin and
        // layout exports do.
        trackToolConverted('designer', { format });
        return true;
      } catch (error: unknown) {
        useToastStore
          .getState()
          .addToast(getErrorMessage(error, t('binDesigner.plates.exportFailed')), 'error');
        return false;
      } finally {
        setIsExporting(false);
      }
    },
    [plates, buildRequest, params, t, windowIsOpen, downloadAnyway]
  );

  const fetchPreviewStl = useCallback(async (): Promise<ArrayBuffer | null> => {
    const bridge = getActiveBridge();
    if (!bridge || plates.length === 0) return null;
    const { specs, options } = buildRequest();
    const result = await bridge.exportLabelPlates(specs, options, 'stl');
    return result.data;
  }, [plates, buildRequest]);

  return {
    plates,
    isExporting,
    canExport,
    downloadPlates,
    fetchPreviewStl,
    meshFault: faultyParams === params,
    downloadAnyway,
  };
}
