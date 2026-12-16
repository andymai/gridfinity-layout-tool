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
import { layoutGenerationInput } from '../utils/layoutGenerationInput';
import { usePlateLayout } from './usePlateLayout';

/** Default download name when the dialog isn't given a custom one. */
export const CONNECTOR_SAMPLE_BASE_NAME = 'connector-fit-sample';

export function useConnectorSampleExport(): UseSampleExportReturn {
  const t = useTranslation();

  const layout = usePlateLayout();

  const download = useCallback(
    (context: SampleExportContext) => {
      const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
      const { params } = layoutGenerationInput(layout, stored, context.printSettings.nozzleSizeMm);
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
