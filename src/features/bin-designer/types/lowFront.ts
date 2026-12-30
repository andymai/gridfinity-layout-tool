export const LOW_FRONT_SIDES = ['front', 'back', 'left', 'right'] as const;
export type LowFrontSide = (typeof LOW_FRONT_SIDES)[number];

export const LOW_FRONT_MIN_HEIGHT_MM = 3;
export const LOW_FRONT_MAX_HEIGHT_MM = 100;
export const LOW_FRONT_MIN_ANGLE_DEG = 30;
export const LOW_FRONT_MAX_ANGLE_DEG = 80;
/** Lowest front that holds a label plate: the plate, the gap above it and the floor below. */
export const LOW_FRONT_LABEL_MIN_HEIGHT_MM = 12;

export const LOW_FRONT_LABEL_PLATES = ['wide', 'cells'] as const;
export type LowFrontLabelPlates = (typeof LOW_FRONT_LABEL_PLATES)[number];

/** Swappable label plates that stand in the low wall. */
export interface LowFrontLabelConfig {
  /** One plate as wide as the front, or a 1u plate on each cell. */
  readonly plates: LowFrontLabelPlates;
  /** Text of the wide plate. Absent, it shows the first compartment label behind the front. */
  readonly text?: string;
}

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
  /** Absent on a front without a label. */
  readonly label?: LowFrontLabelConfig;
}
