import { CONSTRAINTS } from '@/core/constants';
import { isNonNegative } from './binFit';
import { isRecord } from './isRecord';

type Checks = Readonly<Record<string, (value: unknown) => boolean>>;

const { MEASURED_MM_MIN, MEASURED_MM_MAX, PRINT_BED_MM_MIN, PRINT_BED_MM_MAX } = CONSTRAINTS;

const inRange =
  (min: number, max: number) =>
  (value: unknown): boolean =>
    typeof value === 'number' && value >= min && value <= max;
const oneOf =
  (...allowed: readonly unknown[]) =>
  (value: unknown): boolean =>
    allowed.includes(value);
const isEdge = oneOf('start', 'end');
const isFlag = oneOf(true, false);
const isId = (value: unknown): boolean => value === null || typeof value === 'string';
const isMeasure = inRange(MEASURED_MM_MIN, MEASURED_MM_MAX);

/** The optional fields of a layout that its readers use as they are, by path. */
const LAYOUT_CHECKS: Checks = {
  printBedDepth: inRange(PRINT_BED_MM_MIN, PRINT_BED_MM_MAX),
  magnetAnchor: oneOf('edge', 'center'),
  lowProfileBase: isFlag,
  purpose: (value) => typeof value === 'string',
  // The layout store holds each setting to its range when it loads a layout.
  baseplateParams: isRecord,
  activeBaseplateId: isId,
  folderId: isId,
  'drawer.fractionalEdgeX': isEdge,
  'drawer.fractionalEdgeY': isEdge,
  'drawer.gridShiftX': Number.isFinite,
  'drawer.gridShiftY': Number.isFinite,
  'drawer.measuredMm': (value) =>
    isRecord(value) && isMeasure(value.width) && isMeasure(value.depth),
  'drawer.measuredMm.height': isMeasure,
};

const CUT_SIZES = new Map<unknown, readonly string[]>([
  ['none', []],
  ['chamfer', ['size']],
  ['radius', ['r']],
  ['notch', ['w', 'd']],
]);
const isCut = (cut: unknown): boolean =>
  isRecord(cut) && (CUT_SIZES.get(cut.kind)?.every((size) => isNonNegative(cut[size])) ?? false);

/** Which editor drew the outline, and with which cuts. The outline is complete without them. */
const OUTLINE_NOTE_CHECKS: Checks = {
  'drawer.outline.authoring': (value) =>
    isRecord(value) && oneOf('cells', 'corners', 'trace', 'pen')(value.kind),
  'drawer.outline.authoring.corners': (value) =>
    isRecord(value) && ['tl', 'tr', 'bl', 'br'].every((corner) => isCut(value[corner])),
};

const BIN_CHECKS: Checks = {
  clearanceHeight: isNonNegative,
  extendToMargin: isFlag,
  halfTurned: isFlag,
  locked: isFlag,
  printed: isFlag,
};

const read = (from: unknown, keys: readonly string[]): unknown =>
  keys.reduce((value, key) => (isRecord(value) ? value[key] : undefined), from);

/** The path of each optional field with a value that its readers cannot use. */
export function badOptionalFields(from: unknown, checks = LAYOUT_CHECKS): string[] {
  const bad = Object.keys(checks).filter((path) => {
    const value = read(from, path.split('.'));
    return value !== undefined && !checks[path](value);
  });
  return bad.filter((path) => !bad.some((outer) => path.startsWith(`${outer}.`)));
}

function withoutField(from: unknown, [key, ...inner]: readonly string[]): unknown {
  if (!isRecord(from)) return from;
  if (inner.length > 0) return { ...from, [key]: withoutField(from[key], inner) };
  const { [key]: _, ...rest } = from;
  return rest;
}

export const withoutFields = <T>(from: T, paths: readonly string[]): T =>
  paths.reduce<unknown>((kept, path) => withoutField(kept, path.split('.')), from) as T;

export const withoutBadBinFields = (bin: unknown): unknown =>
  withoutFields(bin, badOptionalFields(bin, BIN_CHECKS));

export const withoutBadOutlineNotes = <T>(layout: T): T =>
  withoutFields(layout, badOptionalFields(layout, OUTLINE_NOTE_CHECKS));
