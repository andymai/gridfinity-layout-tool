import { DEFAULT_BASEPLATE_PARAMS, migrateBaseplateParams } from '@/core/baseplateDefaults';
import type { Layout } from '@/core/types';
import { buildFullParams } from './utils/buildFullParams';
import { layoutGenerationInput } from './utils/layoutGenerationInput';
import { computeBaseplateTiling } from './utils/splitPlanner';
import type { BaseplateTiling } from './types/tiling';

export type { BaseplatePiece, BaseplateTiling } from './types/tiling';
export { lowProfileConnectorsFit } from './utils/lowProfileFit';

/**
 * The React-free entry of this feature for the agent tools, which run in a
 * Vercel function. The default baseplate for a grid, split for a print bed
 * the way the baseplate generator splits it.
 */
export function splitDefaultBaseplate(
  grid: { readonly width: number; readonly depth: number },
  bedMm: { readonly width: number; readonly depth: number },
  gridUnitMm = 42
): BaseplateTiling {
  const full = buildFullParams(
    DEFAULT_BASEPLATE_PARAMS,
    grid.width,
    grid.depth,
    gridUnitMm,
    'end',
    'end'
  );
  return computeBaseplateTiling(full, bedMm.width, bedMm.depth);
}

/** The plate of a layout with its own settings and print bed, split as the baseplate page splits it. */
export function splitLayoutBaseplate(layout: Layout): BaseplateTiling {
  const input = layoutGenerationInput(layout, migrateBaseplateParams(layout.baseplateParams));
  return computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
}
