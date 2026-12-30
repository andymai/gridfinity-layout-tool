import type { StoredBaseplateParams } from '@/core/types';
import type { PlatePartKey, PlateSide } from '../../utils/plateParts';
import { SIDES } from '../../utils/plateParts';

export const PLATE_CONTROL = {
  sync: 'bp-sync',
  size: 'bp-size',
  padding: 'bp-padding',
  pieces: 'bp-pieces',
  connectors: 'bp-connectors',
  eco: 'bp-eco-plate',
  magnets: 'bp-magnet-holes',
  floor: 'bp-solid-floor',
  screws: 'bp-screws',
  mountMagnets: 'bp-mount-magnets',
  stack: 'bp-stack',
  cornerRadius: 'bp-corner-radius',
} as const;
/** The size cannot change while it follows the layout. */
export const sizeControl = ({ syncWithLayout }: StoredBaseplateParams): string =>
  syncWithLayout === false ? PLATE_CONTROL.size : PLATE_CONTROL.sync;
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
