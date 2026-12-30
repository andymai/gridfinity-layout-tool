export const LOW_FRONT_SIDES = ['front', 'back', 'left', 'right'] as const;
export type LowFrontSide = (typeof LOW_FRONT_SIDES)[number];

export const LOW_FRONT_MIN_HEIGHT_MM = 3;
export const LOW_FRONT_MAX_HEIGHT_MM = 100;
export const LOW_FRONT_MIN_ANGLE_DEG = 30;
export const LOW_FRONT_MAX_ANGLE_DEG = 80;

/**
 * Lowers one wall of the bin to a short front, with the two walls beside it and
 * every divider sloping up to the rim, so a hand reaches the parts from there.
 *
 * Absent on a bin without one, so its params serialize byte-identically.
 */
export interface LowFrontConfig {
  readonly side: LowFrontSide;
  /** Top of the low wall above the cavity floor. */
  readonly heightMm: number;
  /** Rise of the sloping walls from horizontal. A shallow bin gets a steeper one. */
  readonly angleDeg: number;
}
