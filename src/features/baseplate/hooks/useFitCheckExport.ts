import { useCallback } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { effectiveGridUnitMmY } from '@/core/types';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { useSampleExport } from '@/shared/hooks/useSampleExport';
import type { SampleExportContext, UseSampleExportReturn } from '@/shared/hooks/useSampleExport';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { hasEffectivePerimeter } from '@/features/baseplate/utils/buildFullParams';
import { fitCheckAvailable } from '@/features/baseplate/utils/fitCheck';
import { buildFitCheckExport } from '@/features/baseplate/utils/fitCheckExport';
import { usePlateLayout } from '@/features/baseplate/hooks/usePlateLayout';

export const FIT_CHECK_BASE_NAME = 'baseplate-fit-check';

export interface UseFitCheckExportReturn extends UseSampleExportReturn {
  readonly available: boolean;
}

export function useFitCheckExport(): UseFitCheckExportReturn {
  const t = useTranslation();
  const layout = usePlateLayout();

  const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
  const synced = stored.syncWithLayout !== false;
  const width = synced ? layout.drawer.width : (stored.baseplateWidth ?? layout.drawer.width);
  const depth = synced ? layout.drawer.depth : (stored.baseplateDepth ?? layout.drawer.depth);
  const available = fitCheckAvailable(
    width,
    depth,
    hasEffectivePerimeter(
      stored,
      layout.drawer.width,
      layout.drawer.depth,
      layout.gridUnitMm,
      layout.drawer.outline,
      effectiveGridUnitMmY(layout)
    )
  );

  const download = useCallback(
    async ({ bridge, format, baseName, printSettings }: SampleExportContext) => {
      const { splitExport } = useBaseplatePageStore.getState();
      const result = await buildFitCheckExport(bridge, {
        layout,
        format,
        baseName,
        printSettings,
        splitEnabled: splitExport,
      });
      void deliverExport(result.blob, result.fileName);
      trackEvent('baseplate_fit_check_exported', {
        format,
        piece_count: result.pieceCount,
        split: result.split,
      });
    },
    [layout]
  );

  const sample = useSampleExport({
    defaultBaseName: FIT_CHECK_BASE_NAME,
    notReadyMessage: t('baseplate.exportNotReady'),
    failureMessage: t('baseplate.fitCheck.exportFailed'),
    enabled: available,
    download,
  });

  return { ...sample, available };
}
