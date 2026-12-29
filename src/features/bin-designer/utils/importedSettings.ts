import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_SPLIT_CONNECTOR_CONFIG,
} from '@/features/bin-designer/constants/defaults';
import { isObj } from '@/features/bin-designer/constants/paramMigrationHelpers';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';

const isPlainObject = (raw: unknown): raw is Record<string, unknown> =>
  isObj(raw) && !Array.isArray(raw);

function hasWrongType(key: string, value: unknown, fallback: unknown, kind: unknown): boolean {
  const sample = fallback ?? kind;
  // Every other setting that can be null has no sample.
  if (value === null) return sample !== undefined && key !== 'widthMm' && key !== 'depthMm';
  if (typeof value !== 'string') return false;
  if (typeof sample === 'number' || isPlainObject(kind)) return true;
  return kind === 'auto' && value !== 'auto';
}

export function withoutWrongTypes<T>(raw: T, defaults: unknown, kinds: unknown): T {
  if (!isPlainObject(raw)) return raw;
  const known = isPlainObject(defaults) ? defaults : {};
  const kindOf = isPlainObject(kinds) ? kinds : {};
  let changed = false;
  const entries: [string, unknown][] = [];
  for (const [key, value] of Object.entries(raw)) {
    const next = hasWrongType(key, value, known[key], kindOf[key])
      ? undefined
      : withoutWrongTypes(value, known[key], kindOf[key]);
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

const TAPER = { profile: 'chamfer', bandHeight: 0, left: 0, right: 0, front: 0, back: 0 };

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
    taper: { ...settings('enabled angleDeg'), ...TAPER },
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

function withUsableTypes(params: object, readOffset: (raw: unknown) => unknown): object {
  const withOffset = (holder: unknown, key: string): unknown =>
    dropUnless(isPoint, change(holder, key, readOffset), key);
  const usableStyle = (raw: unknown): unknown => withOffset(raw, 'offset');
  const usableCutout = (raw: unknown): unknown => {
    if (!isObj(raw)) return raw;
    const whole = filled(withoutWrongTypes(raw, CUTOUT_NUMBERS, CUTOUT), CUTOUT_NUMBERS);
    return withOffset(change(whole, 'textStyle', usableStyle), 'textOffset');
  };
  const usableCutouts = (raw: unknown): unknown =>
    Array.isArray(raw) ? raw.map(usableCutout) : raw;

  let next = dropUnless(isGrid, withoutWrongTypes(params, DEFAULTS, SAMPLES), 'cellMask');
  next = change(next, 'slotConfig', (slots) => dropUnless(isGrid, slots, 'customGrid'));
  next = change(next, 'label', (label) => change(label, 'textStyle', usableStyle));
  next = change(next, 'overhang', (sides) => change(sides, 'taper', (raw) => filled(raw, TAPER)));
  next = change(next, 'lid', (lid) => change(lid, 'cutouts', usableCutouts));
  next = change(change(next, 'cutouts', usableCutouts), 'raisedShapes', usableCutouts);
  return next as object;
}

export const withImportedTypes = (params: object): object =>
  withUsableTypes(params, (offset) => offset);

export const withStoredTypes = (params: object): object =>
  withUsableTypes(params, (offset) => filled(offset, { x: 0, y: 0 }));
