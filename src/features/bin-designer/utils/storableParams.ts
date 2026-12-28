import designSchema from '../../../../public/schema/bin-design.schema.json';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { migrateParams } from '../constants/paramMigration';
import type { BinParams } from '../types';
import { isRecord } from '@/shared/utils/isRecord';
import { checkLimits } from './designRules';

type Json = Readonly<Record<string, unknown>>;

const DEFS: Readonly<Record<string, Json>> = designSchema.$defs;

function hasType(value: unknown, type: unknown): boolean {
  if (type === 'object') return isRecord(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'null') return value === null;
  if (type === 'integer') return Number.isInteger(value);
  return typeof value === type && (type !== 'number' || Number.isFinite(value));
}

const NUMBER_RULES: Readonly<Record<string, (value: number, limit: number) => boolean>> = {
  minimum: (value, limit) => value >= limit,
  maximum: (value, limit) => value <= limit,
  exclusiveMinimum: (value, limit) => value > limit,
  exclusiveMaximum: (value, limit) => value < limit,
  multipleOf: (value, limit) => Number.isInteger(value / limit),
};

const LENGTH_RULES: Readonly<Record<string, (length: number, limit: number) => boolean>> = {
  minLength: (length, limit) => length >= limit,
  maxLength: (length, limit) => length <= limit,
  minItems: (length, limit) => length >= limit,
  maxItems: (length, limit) => length <= limit,
};

/** One keyword of a schema. The test compares the result with ajv, which is too large to ship. */
function obeys(value: unknown, keyword: string, rule: unknown, schema: Json): boolean {
  const some = (schemas: unknown): number =>
    (schemas as readonly Json[]).filter((option) => matches(value, option)).length;
  if (keyword === '$ref') return matches(value, DEFS[String(rule).split('/').at(-1) ?? '']);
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
    if (keyword in LENGTH_RULES)
      return LENGTH_RULES[keyword](Array.from(value).length, rule as number);
    if (keyword === 'pattern') return new RegExp(rule as string, 'u').test(value as string);
    if (keyword === 'uniqueItems') return new Set(value).size === value.length;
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

/** A mesh kept as a file has no geometry in the design, and its other fields are those of a mesh. */
const withGeometry = (asset: unknown): unknown =>
  isRecord(asset) && 'hash' in asset ? { ...asset, data: '', outlines: [] } : asset;

const isFullGrid = (grid: BinParams['slotConfig']['customGrid']): boolean =>
  grid === undefined || grid.cells.length === grid.cols * grid.rows;

/**
 * Whether each setting of a migrated design has the type and the limits that
 * the published schema states. The app itself writes wider units and finer
 * heights than that schema gives to a file written by hand, so `checkLimits`
 * has those.
 */
export function isStorable(params: BinParams): boolean {
  const { meshAssets, compartments, cellMask, slotConfig } = params;
  const { height, gridUnitMm, heightUnitMm } = DEFAULT_BIN_PARAMS;
  const described = {
    ...params,
    meshAssets: isRecord(meshAssets)
      ? Object.fromEntries(Object.entries(meshAssets).map(([id, a]) => [id, withGeometry(a)]))
      : meshAssets,
    height,
    gridUnitMm,
    gridUnitMmY: undefined,
    heightUnitMm,
  };
  return (
    matches(described, DEFS.BinParams) &&
    checkLimits(params) === null &&
    [compartments, cellMask, slotConfig.customGrid].every(isFullGrid)
  );
}

/** A design from outside as the app stores it, or null when a part of it does not fit. */
export function toStorable(raw: unknown): { readonly params: BinParams } | null {
  if (!isRecord(raw)) return null;
  // With no grid, the migration makes a cell for each old divider, so their number has its limit first.
  const { dividers } = raw as { dividers?: { x: number; y: number } };
  const { MAX_COMPARTMENT_GRID: max } = DESIGNER_CONSTRAINTS;
  const isInGrid = (n: number): boolean => Number.isInteger(n) && n >= 0 && n < max;
  const hasGrid = raw.compartments !== undefined;
  try {
    if (!hasGrid && dividers && !(isInGrid(dividers.x) && isInGrid(dividers.y))) return null;
    const params = migrateParams(raw);
    return isStorable(params) ? { params } : null;
  } catch {
    return null;
  }
}
