import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_SPLIT_CONNECTOR_CONFIG,
} from '@/features/bin-designer/constants/defaults';
import { isObj } from '@/features/bin-designer/constants/paramMigrationHelpers';
import { DEFAULT_KNIFE_SPEC } from '@/features/bin-designer/types/cutout';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';
import { EMPTY_WALL_TAPER } from '@/shared/utils/overhang';

const isPlainObject = (raw: unknown): raw is Record<string, unknown> =>
  isObj(raw) && !Array.isArray(raw);

const SWITCH = false;

function hasWrongType(
  key: string,
  value: unknown,
  fallback: unknown,
  kind: unknown,
  isImport: boolean
): boolean {
  const sample = fallback ?? kind;
  // Every other setting that can be null has no sample.
  if (value === null) return sample !== undefined && key !== 'widthMm' && key !== 'depthMm';
  if (isImport) {
    if (kind === SWITCH) return typeof value !== 'boolean';
    if (kind === 'auto') return typeof value !== 'number' && value !== 'auto';
    if (typeof sample === 'number') return typeof value !== 'number';
    if (typeof sample === 'string') return typeof value !== 'string' && typeof value !== 'number';
  }
  if (typeof value !== 'string') return false;
  if (typeof sample === 'number' || isPlainObject(kind)) return true;
  return kind === 'auto' && value !== 'auto';
}

export function withoutWrongTypes<T>(
  raw: T,
  defaults: unknown,
  kinds: unknown,
  isImport = false
): T {
  if (!isPlainObject(raw)) return raw;
  const known = isPlainObject(defaults) ? defaults : {};
  const kindOf = isPlainObject(kinds) ? kinds : {};
  let changed = false;
  const entries: [string, unknown][] = [];
  for (const [key, value] of Object.entries(raw)) {
    const next = hasWrongType(key, value, known[key], kindOf[key], isImport)
      ? undefined
      : withoutWrongTypes(value, known[key], kindOf[key], isImport);
    if (next !== value) changed = true;
    if (next !== undefined) entries.push([key, next]);
  }
  return (changed ? Object.fromEntries(entries) : raw) as T;
}

const settings = (keys: string, sample: unknown = true): Record<string, unknown> =>
  Object.fromEntries(keys.split(' ').map((key) => [key, sample]));

const TEXT_STYLE = { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: true, fontSizeOverride: 0 };

const CUTOUT_NUMBERS = { x: 0, y: 0, width: 20, depth: 20, cutDepth: 5 };

const CUTOUT = {
  ...settings('scoopRadiusW scoopRadiusD zIndex sides taper clearance chamferWidth leanDeg', 0),
  ...settings('textAngle labelPlateWidthU', 0),
  ...settings('name depthMode groupOp scoopEdges locked hidden path array engraveLabel'),
  ...settings('textSide textAnchor color colorScope labelMode labelIcon meshId libraryItemId'),
  textOffset: settings('x y', 0),
  textStyle: TEXT_STYLE,
};

const IMPORTED_CUTOUT = {
  ...CUTOUT,
  ...settings('id shape', ''),
  scoopEdges: settings('left right front back', SWITCH),
  array: {
    ...settings('cols rows pitchX pitchY count radius startAngle', 0),
    ...settings('mode labels'),
    rotateToCenter: SWITCH,
  },
};

const PATH_POINT = { ...settings('x y', 0), symmetric: SWITCH };

const { openEnd: _openEnd, ...KNIFE_SIZES } = DEFAULT_KNIFE_SPEC;
const KNIFE = { ...settings('presetId openEnd', ''), handleDiameterMm: 0 };

const INSERT_DEFAULTS = { rotation: 0, cornerRadius: 0, label: '' };
const INSERT = { ...settings('id shape', ''), ...settings('x y width depth cutDepth', 0) };

const DEFAULTS = { ...DEFAULT_BIN_PARAMS, splitConnectors: DEFAULT_SPLIT_CONNECTOR_CONFIG };

/** A value of the right type for each setting that has no default, or that takes a number or "auto". */
const SAMPLES = {
  ...settings('gridUnitMmY nozzleSizeMm', 0),
  ...settings('magnetAnchor cellMask'),
  base: {
    ...settings('footLatticeX footLatticeY lightweightMode feet magnetCrushRibs magnetChamfer'),
    ...settings('rimFillet lipTip'),
    ...settings('rimFilletRadius magnetClearance feetPinDiameter', 0),
    trayBottom: {
      ...settings('floorAtBed attachment'),
      ...settings('extraHeightMm clickRailCoverage', 0),
      clickRails: settings('front back left right'),
      retentionMagnet: settings('diameter clearance depth edgeMagnets', 0),
    },
  },
  compartments: {
    ...settings('labelPlateWidths labelIcons compartmentColors compartmentColorScopes'),
    ...settings('floorRaises labelTabsOff dividerOverrides'),
    dividerHeight: 'auto',
  },
  scoop: { ...settings('side sides'), radius: 'auto', run: 0 },
  label: {
    ...settings('mode lip socketStyle removalHole followsExtraWallHeight span rowTexts'),
    ...settings('lipHeight plateFitOffset height', 0),
    textStyle: TEXT_STYLE,
  },
  walls: settings('front back left right interior', settings('widthMm depthMm', 0)),
  handles: settings('front back left right', settings('width height cornerRadius', 0)),
  slotConfig: settings('customGrid'),
  dividerPieces: { height: 'auto' },
  splitConnectors: { nozzleSizeMm: 0 },
  overhang: {
    ...settings('enabled customShape'),
    taper: { ...settings('enabled angleDeg'), ...EMPTY_WALL_TAPER },
  },
};

const isPoint = (raw: unknown): boolean =>
  isObj(raw) && typeof raw.x === 'number' && typeof raw.y === 'number';

const isGrid = (raw: unknown): boolean =>
  isObj(raw) &&
  typeof raw.cols === 'number' &&
  typeof raw.rows === 'number' &&
  Array.isArray(raw.cells);

function dropUnless(isWhole: (raw: unknown) => boolean, holder: unknown, key: string): unknown {
  if (!isObj(holder) || holder[key] === undefined || isWhole(holder[key])) return holder;
  const { [key]: _broken, ...rest } = holder;
  return rest;
}

const change = (holder: unknown, key: string, to: (raw: unknown) => unknown): unknown =>
  isObj(holder) && holder[key] !== undefined ? { ...holder, [key]: to(holder[key]) } : holder;

function filled(raw: unknown, required: object): unknown {
  if (!isPlainObject(raw)) return raw;
  const lost = Object.entries(required).filter(([key]) => raw[key] === undefined);
  return { ...raw, ...Object.fromEntries(lost) };
}

const each =
  (to: (raw: unknown) => unknown) =>
  (raw: unknown): unknown =>
    Array.isArray(raw) ? raw.map(to) : raw;

function withDefaultForWrong(raw: unknown, defaults: object, kinds: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const present = Object.entries(defaults).filter(([key]) => raw[key] !== undefined);
  return filled(withoutWrongTypes(raw, defaults, kinds, true), Object.fromEntries(present));
}

function usableHandle(raw: unknown): unknown {
  if (!isPlainObject(raw)) return null;
  const isUsable = [raw.dx, raw.dy].every((one) => one === undefined || typeof one === 'number');
  return isUsable ? raw : null;
}

const usablePathPoint = (raw: unknown): unknown => {
  const point = withoutWrongTypes(raw, undefined, PATH_POINT, true);
  return change(change(point, 'handleIn', usableHandle), 'handleOut', usableHandle);
};

function usableKnife(raw: unknown): unknown {
  if (!isPlainObject(raw) || raw.handleDiameterMm === undefined) {
    return withDefaultForWrong(raw, KNIFE_SIZES, KNIFE);
  }
  const diameter = raw.handleDiameterMm;
  const handle = { handleWidthMm: diameter, handleHeightMm: diameter };
  const sizes = typeof diameter === 'number' ? { ...KNIFE_SIZES, ...handle } : KNIFE_SIZES;
  return withDefaultForWrong({ ...handle, ...raw }, sizes, KNIFE);
}

const usableInsert = (raw: unknown): unknown => withDefaultForWrong(raw, INSERT_DEFAULTS, INSERT);

function withUsableTypes(params: object, isImport: boolean): object {
  const readOffset = (raw: unknown): unknown => (isImport ? raw : filled(raw, { x: 0, y: 0 }));
  const withOffset = (holder: unknown, key: string): unknown =>
    dropUnless(isPoint, change(holder, key, readOffset), key);
  const usableStyle = (raw: unknown): unknown => withOffset(raw, 'offset');
  const usableCutout = (raw: unknown): unknown => {
    if (!isObj(raw)) return raw;
    const kinds = isImport ? IMPORTED_CUTOUT : CUTOUT;
    let whole = filled(withoutWrongTypes(raw, CUTOUT_NUMBERS, kinds, isImport), CUTOUT_NUMBERS);
    if (isImport) {
      whole = change(change(whole, 'path', each(usablePathPoint)), 'knife', usableKnife);
    }
    return withOffset(change(whole, 'textStyle', usableStyle), 'textOffset');
  };
  const usableCutouts = each(usableCutout);

  const known = withoutWrongTypes(params, DEFAULTS, SAMPLES, isImport);
  let next = dropUnless(isGrid, known, 'cellMask');
  next = change(next, 'slotConfig', (slots) => dropUnless(isGrid, slots, 'customGrid'));
  next = change(next, 'label', (label) => change(label, 'textStyle', usableStyle));
  next = change(next, 'overhang', (sides) =>
    change(sides, 'taper', (raw) => filled(raw, EMPTY_WALL_TAPER))
  );
  next = change(next, 'lid', (lid) => change(lid, 'cutouts', usableCutouts));
  next = change(change(next, 'cutouts', usableCutouts), 'raisedShapes', usableCutouts);
  if (isImport) next = change(next, 'inserts', each(usableInsert));
  return next as object;
}

export const withImportedTypes = (params: object): object => withUsableTypes(params, true);

export const withStoredTypes = (params: object): object => withUsableTypes(params, false);
