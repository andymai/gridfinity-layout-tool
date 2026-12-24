import type { PlateSide } from '../../utils/plateParts';

/** Where a jump into the panel can go. */
export const PLATE_CONTROL = {
  sync: 'bp-sync',
  size: 'bp-size',
  pieces: 'bp-pieces',
} as const;
export const paddingControl = (side: PlateSide): string => `bp-padding-${side}`;
