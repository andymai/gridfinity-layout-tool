import type { PlatePartKey, PlateSide } from '../../utils/plateParts';
import { SIDES } from '../../utils/plateParts';

export const PLATE_CONTROL = {
  sync: 'bp-sync',
  size: 'bp-size',
  padding: 'bp-padding',
  pieces: 'bp-pieces',
} as const;
export const paddingControl = (side: PlateSide): string => `bp-padding-${side}`;

const paddingOf = (side: PlateSide): PlatePartKey => `padding:${side}`;
const NONE: readonly PlatePartKey[] = [];
const LIT: Readonly<Partial<Record<string, readonly PlatePartKey[]>>> = {
  [PLATE_CONTROL.sync]: ['grid'],
  [PLATE_CONTROL.size]: ['grid'],
  [PLATE_CONTROL.padding]: SIDES.map(paddingOf),
  ...Object.fromEntries(SIDES.map((side) => [paddingControl(side), [paddingOf(side)]])),
};

/** What to light up for a place in the panel, given from the control out to its section. */
export function partsOfSettings(path: readonly string[]): readonly PlatePartKey[] {
  return path.map((id) => LIT[id]).find((parts) => parts !== undefined) ?? NONE;
}
