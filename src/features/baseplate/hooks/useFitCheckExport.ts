import { useCallback } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { effectiveGridUnitMmY } from '@/core/types';
import { isErr } from '@/core/result';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { getErrorMessage } from '@/shared/utils/errors';
import { trackEvent } from '@/shared/analytics/posthog';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { useSampleExport } from '@/shared/hooks/useSampleExport';
import type { SampleExportContext, UseSampleExportReturn } from '@/shared/hooks/useSampleExport';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { hasEffectivePerimeter } from '@/features/baseplate/utils/buildFullParams';
import { fitCheckAvailable } from '@/features/baseplate/utils/fitCheck';
import { buildFitCheckExport } from '@/features/baseplate/utils/fitCheckExport';
import type { FitCheckExportError } from '@/features/baseplate/utils/fitCheckExport';
import { usePlateLayout } from '@/features/baseplate/hooks/usePlateLayout';

export const FIT_CHECK_BASE_NAME = 'baseplate-fit-check';

function fitCheckErrorMessage(error: FitCheckExportError, t: TFunction): string {
  switch (error.kind) {
    case 'bedOverage':
      return t('baseplate.splitOverBed', {
        pieces: error.overages.map((o) => o.label).join(', '),
        mm: Math.ceil(
          Math.max(...error.overages.map((o) => Math.max(o.overWidthMm, o.overDepthMm)))
        ),
      });
    case 'noGeometry':
      return t('baseplate.fitCheck.exportFailed');
    case 'generationFailed':
      return getErrorMessage(error.cause, t('baseplate.fitCheck.exportFailed'));
  }
}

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
      const built = await buildFitCheckExport(bridge, {
        layout,
        format,
        baseName,
        printSettings,
        splitEnabled: splitExport,
      });
      if (isErr(built)) throw new Error(fitCheckErrorMessage(built.error, t));
      const result = built.value;
      void deliverExport(result.blob, result.fileName);
      trackEvent('baseplate_fit_check_exported', {
        format,
        piece_count: result.pieceCount,
        split: result.split,
      });
    },
    [layout, t]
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
