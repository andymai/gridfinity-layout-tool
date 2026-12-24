import { useMemo } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { EstimateLine } from '@/shared/components/preview/bars/EstimateLine';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';

/** Follows the settings, so it is ahead of a model that is still being built. */
export function PrintEstimateLine() {
  const params = useDisplayedDesigner((s) => s.params);
  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const estimate = useMemo(() => estimatePrint(params, printSettings), [params, printSettings]);
  return <EstimateLine estimate={estimate} withoutLid={shouldGenerateLid(params)} />;
}
