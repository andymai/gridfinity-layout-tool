import { useMemo } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { estimatePrint, formatPrintTime } from '@/features/bin-designer/utils/printEstimates';
import { useTranslation } from '@/i18n';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';

/** Follows the settings, so it is ahead of a model that is still being built. */
export function PrintEstimateLine() {
  const t = useTranslation();
  const params = useDisplayedDesigner((s) => s.params);
  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const values = useMemo(() => {
    const { printTimeMinutes, gramsFilament } = estimatePrint(params, printSettings);
    return { time: formatPrintTime(printTimeMinutes), weight: Math.round(gramsFilament) };
  }, [params, printSettings]);
  return (
    <p
      data-at-bottom=""
      className="rounded-md bg-surface-elevated/80 px-2 py-1 text-label tabular-nums text-content-secondary"
    >
      {shouldGenerateLid(params)
        ? t('binDesigner.estimate.withoutLid', values)
        : t('binDesigner.estimate.glance', values)}
    </p>
  );
}
