import { plateSplitOf } from '@/agent/contract';
import type { PlateSplit } from '@/agent/contract';
import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { useSettingsStore } from '@/core/store/settings';
import type { Layout } from '@/core/types';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

/** The split of the layout's own plate, with the reader's nozzle, as the baseplate page plans it. */
export function plateSplit(layout: Layout): PlateSplit {
  const input = layoutGenerationInput(
    layout,
    migrateBaseplateParams(layout.baseplateParams),
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm
  );
  return plateSplitOf(computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm));
}
