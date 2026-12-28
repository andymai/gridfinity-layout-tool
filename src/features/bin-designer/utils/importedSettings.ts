import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_SPLIT_CONNECTOR_CONFIG,
} from '@/features/bin-designer/constants/defaults';
import { isObj } from '@/features/bin-designer/constants/paramMigrationHelpers';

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

const change = (holder: unknown, key: string, to: (raw: unknown) => unknown): unknown =>
  isObj(holder) && holder[key] !== undefined ? { ...holder, [key]: to(holder[key]) } : holder;

function filled(raw: unknown, required: object): unknown {
  if (!isPlainObject(raw)) return raw;
  const lost = Object.entries(required).filter(([key]) => raw[key] === undefined);
  return { ...raw, ...Object.fromEntries(lost) };
}

/**
 * Drops each `null` and each text that a setting cannot take, so that
 * `migrateParams` reads the setting as absent. For a file only: a newer version
 * of the app can be the writer of a stored design, which must keep its values. A
 * setting that this version does not know stays as it is here too.
 */
export function withImportedTypes(params: object): object {
  const known = withoutWrongTypes(params, DEFAULTS, SAMPLES);
  const withTaper = (sides: unknown) => change(sides, 'taper', (raw) => filled(raw, TAPER));
  return change(known, 'overhang', withTaper) as object;
}
