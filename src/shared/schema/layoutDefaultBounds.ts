import { CONSTRAINTS } from '@/core/constants';

export interface NumberBounds {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

const DRAWER_SIDE: NumberBounds = {
  min: CONSTRAINTS.GRID_MIN,
  max: CONSTRAINTS.GRID_MAX,
  step: 0.5,
};
const PRINT_BED: NumberBounds = {
  min: CONSTRAINTS.PRINT_BED_MM_MIN,
  max: CONSTRAINTS.PRINT_BED_MM_MAX,
  step: 1,
};

/** The values that the Defaults tab and Ask AI accept for the settings a new layout starts from. */
export const LAYOUT_DEFAULT_BOUNDS = {
  defaultDrawerWidth: DRAWER_SIDE,
  defaultDrawerDepth: DRAWER_SIDE,
  defaultDrawerHeight: { min: CONSTRAINTS.MIN_LAYER_HEIGHT, max: CONSTRAINTS.GRID_MAX, step: 1 },
  defaultLayerHeight: { min: CONSTRAINTS.MIN_LAYER_HEIGHT, max: CONSTRAINTS.GRID_MAX, step: 1 },
  defaultGridUnitMm: {
    min: CONSTRAINTS.GRID_UNIT_MM_MIN,
    max: CONSTRAINTS.GRID_UNIT_MM_MAX,
    step: 0.1,
  },
  defaultPrintBedSize: PRINT_BED,
  defaultPrintBedDepth: PRINT_BED,
} as const satisfies Readonly<Record<string, NumberBounds>>;

export type LayoutDefaultSetting = keyof typeof LAYOUT_DEFAULT_BOUNDS;

/** Clamps only, without snapping to the step: the tab keeps a typed value such as 41.8. */
export const clampLayoutDefault = (key: LayoutDefaultSetting, value: number): number => {
  const { min, max } = LAYOUT_DEFAULT_BOUNDS[key];
  return Math.min(max, Math.max(min, value));
};
