import { plateSplitOf } from '@/agent/contract';
import type { PlateSplit } from '@/agent/contract';
import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { useSettingsStore } from '@/core/store/settings';
import { STACK_PRINT_DEFAULT_COPIES } from '@/core/types';
import type { Layout } from '@/core/types';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import {
  planStackPrint,
  stackHeightCap,
  stackedPlateHeightMm,
} from '@/features/baseplate/utils/stackPrint';

/**
 * The split of the layout's own plate, with the reader's nozzle, as the
 * baseplate page plans it, and the towers that its STL or 3MF export stacks.
 */
export function plateSplit(layout: Layout): PlateSplit {
  const { nozzleSizeMm, maxPrintHeightMm } = useSettingsStore.getState().settings.printSettings;
  const stored = migrateBaseplateParams(layout.baseplateParams);
  const input = layoutGenerationInput(layout, stored, nozzleSizeMm);
  const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
  const stack = stored.stackPrint;
  if (stack?.enabled !== true) return plateSplitOf(tiling);
  const sets = Math.max(1, Math.floor(stack.copies ?? STACK_PRINT_DEFAULT_COPIES));
  const cap = stackHeightCap(
    maxPrintHeightMm,
    stackedPlateHeightMm(layout.lowProfileBase),
    stack.gapMm
  );
  return plateSplitOf(tiling, {
    sets,
    towers: planStackPrint(tiling, input.params, sets, cap, stack.mixedSizes === true),
  });
}
