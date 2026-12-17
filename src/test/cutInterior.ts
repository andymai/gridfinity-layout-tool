import type { CompartmentConfig } from '@/shared/types/bin';
import { fourSidedCavities } from '@/shared/utils/cavityCorners';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';

/** The interior of a bin whose grid is cut from its body, as full-height dividers leave it. */
export function cutInterior(
  config: CompartmentConfig,
  innerW: number,
  innerD: number
): DividedInterior {
  return { innerW, innerD, cavities: fourSidedCavities(config, innerW, innerD) };
}
