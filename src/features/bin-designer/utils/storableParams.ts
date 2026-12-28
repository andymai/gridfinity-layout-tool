import designSchema from '../../../../public/schema/bin-design.schema.json';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { migrateParams } from '../constants/paramMigration';
import type { BinParams, SavedDesign } from '../types';
import { isBinDesign } from './designKind';
import * as units from '@/shared/utils/drawerOutline';
import { isRecord } from '@/shared/utils/isRecord';

type Json = Readonly<Record<string, unknown>>;

const C = DESIGNER_CONSTRAINTS;
const range = (atLeast: number, maximum: number, type = 'number'): Json => ({
  type,
  atLeast,
  maximum,
});
const PITCH = range(units.GRID_PITCH_MM_MIN, units.GRID_PITCH_MM_MAX);
const SIDE = range(C.MIN_DIMENSION, C.MAX_DIMENSION);
const RIM = range(0, C.MAX_OVERHANG + C.MAX_TAPER);
const CELLS = range(1, C.MAX_COMPARTMENT_GRID, 'integer');
// The app numbers the compartments of a grid from 0, without a gap.
const CELL_IDS: Json = { type: 'array', items: { type: 'integer', maximum: 9_999 } };
const LONGEST_MM = C.MAX_DIMENSION * units.GRID_PITCH_MM_MAX;
const ALONG_WALL = range(-LONGEST_MM, LONGEST_MM);
const UP_WALL = range(0, C.MAX_HEIGHT * units.HEIGHT_UNIT_MM_MAX + C.MAX_EXTRA_WALL_HEIGHT);

const { MeshAsset, LabelTabConfig } = designSchema.$defs;
const MESH_FILE: Json = {
  ...MeshAsset,
  required: ['name', 'hash', 'bytes', 'triangleCount', 'sizeMm'],
  properties: {
    ...MeshAsset.properties,
    hash: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    bytes: { type: 'integer', minimum: 0 },
  },
};

/**
 * Where the app reads or writes other values than the schema, which is for a
 * file written by hand. A size that a loop divides by, or counts to, has a
 * strict lower limit here.
 */
const LIMITS: Readonly<Record<string, Json>> = {
  BinParams: {
    width: SIDE,
    depth: SIDE,
    // More than 0: a bin of a layout can have a part of a unit.
    height: range(Number.MIN_VALUE, C.MAX_HEIGHT),
    gridUnitMm: PITCH,
    gridUnitMmY: PITCH,
    heightUnitMm: range(units.HEIGHT_UNIT_MM_MIN, units.HEIGHT_UNIT_MM_MAX),
    // The last three are from older versions of the app, which read them as standard.
    style: {
      enum: [...designSchema.$defs.BinParams.properties.style.enum, 'lite', 'rugged', 'vase'],
    },
    meshAssets: { type: 'object', additionalProperties: { anyOf: [MeshAsset, MESH_FILE] } },
  },
  OverhangConfig: { left: RIM, right: RIM, front: RIM, back: RIM },
  TextOffset: { x: ALONG_WALL, y: ALONG_WALL },
  DividerOverride: { offsetStart: ALONG_WALL, offsetEnd: ALONG_WALL },
  LabelTabConfig: { height: UP_WALL, width: { type: 'number' }, depth: { type: 'number' } },
  WallTaperConfig: { bandHeight: UP_WALL },
  AccentBandConfig: { heightMm: UP_WALL },
  AxisSlotConfig: { pitch: range(C.MIN_SLOT_PITCH, C.MAX_SLOT_PITCH) },
  CompartmentGrid: { cols: CELLS, rows: CELLS, cells: CELL_IDS },
  CompartmentConfig: {
    cols: CELLS,
    rows: CELLS,
    cells: CELL_IDS,
    dividerHeight: { anyOf: [UP_WALL, { const: 'auto' }] },
  },
};

const DEFS: Readonly<Record<string, Json>> = Object.fromEntries(
  Object.entries<Json>(designSchema.$defs).map(([name, def]) => [
    name,
    { ...def, properties: { ...(def.properties as Json), ...LIMITS[name] } },
  ])
);

/** A label that is off keeps a size over its limit, and the app refuses that size when the label is on. */
const LABEL_SIZE: Json = {
  properties: {
    width: LabelTabConfig.properties.width,
    depth: LabelTabConfig.properties.depth,
  },
};

const defOf = (ref: unknown): Json => DEFS[String(ref).split('/').at(-1) ?? ''];

function hasType(value: unknown, type: unknown): boolean {
  if (type === 'object') return isRecord(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'null') return value === null;
  if (type === 'integer') return Number.isInteger(value);
  return typeof value === type && (type !== 'number' || Number.isFinite(value));
}

const NUMBER_RULES: Readonly<Record<string, (value: number, limit: number) => boolean>> = {
  minimum: (value, limit) => value >= Math.min(limit, 0),
  exclusiveMinimum: (value, limit) => value >= Math.min(limit, 0),
  atLeast: (value, limit) => value >= limit,
  maximum: (value, limit) => value <= limit,
};

/**
 * One keyword of a schema. A lower limit, a step and a shortest length are for a
 * person who writes a file. A tool of the app can write less, such as a cutout
 * with a depth of 0, and each reader accepts it. So they do not count here.
 */
function obeys(value: unknown, keyword: string, rule: unknown, schema: Json): boolean {
  const some = (schemas: unknown): number =>
    (schemas as readonly Json[]).filter((option) => matches(value, option)).length;
  if (keyword === '$ref') return matches(value, defOf(rule));
  if (keyword === 'type') return [rule].flat().some((type) => hasType(value, type));
  if (keyword === 'const') return value === rule;
  if (keyword === 'enum') return (rule as readonly unknown[]).includes(value);
  if (keyword === 'anyOf') return some(rule) > 0;
  if (keyword === 'oneOf') return some(rule) === 1;
  if (typeof value === 'number' && keyword in NUMBER_RULES) {
    return NUMBER_RULES[keyword](value, rule as number);
  }
  if (typeof value === 'string' || Array.isArray(value)) {
    // Not value.length: the schema counts whole characters.
    if (keyword === 'maxLength' || keyword === 'maxItems') {
      return Array.from(value).length <= (rule as number);
    }
    if (keyword === 'pattern') {
      // The app also reads a short colour, such as #222.
      const text = String(value).replace(/^#([\da-f])([\da-f])([\da-f])$/i, '#$1$1$2$2$3$3');
      return new RegExp(rule as string, 'u').test(text);
    }
    if (keyword === 'items') {
      return (value as readonly unknown[]).every((item) => matches(item, rule as Json));
    }
  }
  if (!isRecord(value)) return true;
  // A key that holds undefined is absent, as in the JSON of the design.
  const keys = Object.keys(value).filter((key) => value[key] !== undefined);
  if (keyword === 'required') return (rule as readonly string[]).every((key) => keys.includes(key));
  if (keyword === 'propertyNames') return keys.every((key) => matches(key, rule as Json));
  const named = isRecord(schema.properties) ? schema.properties : {};
  if (keyword === 'properties') {
    return keys.every(
      (key) => !Object.hasOwn(named, key) || matches(value[key], named[key] as Json)
    );
  }
  if (keyword === 'additionalProperties') {
    return keys.every(
      (key) => Object.hasOwn(named, key) || (rule !== false && matches(value[key], rule as Json))
    );
  }
  return true;
}

function matches(value: unknown, schema: Json): boolean {
  return Object.entries(schema).every(([keyword, rule]) => obeys(value, keyword, rule, schema));
}

/** The path of each part of a value that does not match, as deep as the schema names its parts. */
function wrongParts(value: unknown, schema: Json, path = ''): string[] {
  if (matches(value, schema)) return [];
  const { properties, required, items } = (schema.$ref ? defOf(schema.$ref) : schema) as {
    readonly properties?: Readonly<Record<string, Json>>;
    readonly required?: readonly string[];
    readonly items?: Json;
  };
  let parts: (readonly [key: string, part: unknown, rule: Json])[] = [];
  if (Array.isArray(value) && items) {
    parts = value.map((item: unknown, i) => [String(i), item, items]);
  } else if (isRecord(value) && properties) {
    parts = Object.entries(properties)
      .filter(([key]) => value[key] !== undefined || required?.includes(key))
      .map(([key, rule]) => [key, value[key], rule]);
  }
  const wrong = parts.flatMap(([key, part, rule]) =>
    wrongParts(part, rule, path === '' ? key : `${path}.${key}`)
  );
  return wrong.length > 0 ? wrong : [path];
}

/**
 * The path of each setting of a migrated design that does not have the type
 * and the limits that the app gives it.
 */
export function wrongSettings(params: BinParams): string[] {
  const wrong = wrongParts(params, DEFS.BinParams);
  if (wrong.length > 0) return wrong;
  const { label, compartments, cellMask, slotConfig } = params;
  const grids = { compartments, cellMask, 'slotConfig.customGrid': slotConfig.customGrid };
  return [
    ...(label.enabled ? wrongParts(label, LABEL_SIZE, 'label') : []),
    ...Object.entries(grids)
      .filter(([, grid]) => grid && grid.cells.length !== grid.cols * grid.rows)
      .map(([path]) => `${path}.cells`),
  ];
}

export const isStorable = (params: BinParams): boolean => wrongSettings(params).length === 0;

/** Whether the designer can show a stored design. The settings of a design that is not a bin have their own check. */
export const canOpenDesign = (design: SavedDesign): boolean =>
  !isBinDesign(design) || isStorable(design.params);

/** A design from outside as the app stores it, or null when a part of it does not fit. */
export function toStorable(raw: unknown): { readonly params: BinParams } | null {
  if (!isRecord(raw)) return null;
  // With no grid, the migration makes a cell for each old divider, so their number has its limit first.
  const { dividers } = raw as { dividers?: { x: number; y: number } };
  const isInGrid = (n: number): boolean => Number.isInteger(n) && n >= 0 && matches(n + 1, CELLS);
  const hasGrid = raw.compartments !== undefined;
  try {
    if (!hasGrid && dividers && !(isInGrid(dividers.x) && isInGrid(dividers.y))) return null;
    const params = migrateParams(raw);
    return isStorable(params) ? { params } : null;
  } catch {
    return null;
  }
}
