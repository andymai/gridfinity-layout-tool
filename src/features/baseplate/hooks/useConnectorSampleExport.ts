/**
 * Hook for exporting the connector fit-sample tray (a calibration card sweeping
 * all three connector styles across a fit-offset ladder) as STL, STEP, or 3MF.
 *
 * Single-file export: the worker compounds every coupon + shared loose part into
 * one ready-to-slice tray. The coupons stand as tall as the real plate, which
 * decides whether a snap clip has room, so they build from the plate's params.
 */

import { useCallback } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useTranslation } from '@/i18n';
import { downloadWorkerSample, useSampleExport } from '@/shared/hooks/useSampleExport';
import type { SampleExportContext, UseSampleExportReturn } from '@/shared/hooks/useSampleExport';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { layoutGenerationInput } from '../utils/layoutGenerationInput';
import { exportedParams } from '../utils/plateWarnings';
import { usePlateLayout } from './usePlateLayout';

/** Default download name when the dialog isn't given a custom one. */
export const CONNECTOR_SAMPLE_BASE_NAME = 'connector-fit-sample';

export function useConnectorSampleExport(): UseSampleExportReturn {
  const t = useTranslation();

  const layout = usePlateLayout();

  const download = useCallback(
    (context: SampleExportContext) => {
      const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
      const { exportFileNameConfig, splitExport } = useBaseplatePageStore.getState();
      const { params } = layoutGenerationInput(
        layout,
        // The plate's format, not the sample's: STEP turns stacking off.
        exportedParams(stored, exportFileNameConfig.format),
        context.printSettings.nozzleSizeMm,
        null,
        null,
        splitExport
      );
      return downloadWorkerSample(context, (format) =>
        context.bridge.exportConnectorSample(params, format)
      );
    },
    [layout]
  );

  return useSampleExport({
    defaultBaseName: CONNECTOR_SAMPLE_BASE_NAME,
    notReadyMessage: t('baseplate.exportNotReady'),
    failureMessage: t('baseplate.connectorSample.exportFailed'),
    download,
  });
}
