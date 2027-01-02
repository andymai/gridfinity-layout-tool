/**
 * The recipe of each tool set in a design (`cutoutToolSets`). Editor metadata
 * the generator never reads, but a crafted payload can carry any keys it
 * likes, so both the map and each spec are bounded.
 */
import { inRange, isNumber, isObject, isString } from './validationUtils.js';

// oxlint-disable-next-line no-control-regex -- reject control chars in user-supplied keys and sizes
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

/** MIRROR: `TOOL_FAMILY_IDS`, `TOOL_UNITS`, `TOOL_SET_STYLES` and `TOOL_SET_LIMITS` in `src/shared/types/toolSet.ts`. */
export const TOOL_SET_CONSTRAINTS = {
  FAMILIES: ['combinationWrench', 'hexKey', 'roundCell', 'drillBit', 'driveSocket'],
  DRIVES: ['1/4', '3/8', '1/2'],
  LENGTHS: ['standard', 'deep'],
  UNITS: ['metric', 'sae'],
  STYLES: ['flat'],
  MAX_SIZES: 100,
  MAX_SIZE_KEY_LENGTH: 12,
  MAX_PART_LENGTH: 32,
  MIN_CLEARANCE_MM: 0,
  MAX_CLEARANCE_MM: 2,
  MIN_LABEL_MM: 0,
  MAX_LABEL_MM: 12,
  MIN_DIAMETER_MM: 5,
  MAX_DIAMETER_MM: 60,
  /** MIRROR: `MAX_CUTOUT_TOOL_SETS` in `src/features/bin-designer/constants/paramMigrationToolSets.ts`. */
  MAX_SETS: 1000,
  MAX_ID_LENGTH: 64,
} as const;

const SPEC_KEYS = new Set([
  'family',
  'units',
  'sizes',
  'style',
  'clearanceMm',
  'labelSizeMm',
  'fingerChannel',
]);
const DRIVE_SOCKET_KEYS = new Set(['drive', 'length', 'diametersMm']);

function inList(list: readonly string[], value: unknown): boolean {
  return isString(value) && list.includes(value);
}

function isCleanString(value: unknown, maxLength: number): boolean {
  return (
    isString(value) && value !== '' && value.length <= maxLength && !CONTROL_CHARS_REGEX.test(value)
  );
}

function specError(id: string, spec: unknown): string | null {
  const at = `cutoutToolSets.${id}`;
  if (!isObject(spec)) return `${at} must be an object`;
  const isDriveSocket = spec.family === 'driveSocket';
  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.has(key) && !(isDriveSocket && DRIVE_SOCKET_KEYS.has(key))) {
      return `${at}.${key} is not a known field`;
    }
  }
  const c = TOOL_SET_CONSTRAINTS;
  if (!inList(c.FAMILIES, spec.family)) return `${at}.family is not a known tool family`;
  if (isDriveSocket && !inList(c.DRIVES, spec.drive)) {
    return `${at}.drive must be one of ${c.DRIVES.join(', ')}`;
  }
  if (isDriveSocket && !inList(c.LENGTHS, spec.length)) {
    return `${at}.length must be one of ${c.LENGTHS.join(', ')}`;
  }
  if (!inList(c.UNITS, spec.units)) return `${at}.units must be one of ${c.UNITS.join(', ')}`;
  if (!inList(c.STYLES, spec.style)) return `${at}.style must be one of ${c.STYLES.join(', ')}`;
  const sizes = spec.sizes;
  if (!Array.isArray(sizes) || sizes.length === 0 || sizes.length > c.MAX_SIZES) {
    return `${at}.sizes must be a list of 1 to ${c.MAX_SIZES} sizes`;
  }
  if (!sizes.every((size) => isCleanString(size, c.MAX_SIZE_KEY_LENGTH))) {
    return `${at}.sizes must hold clean strings (max ${c.MAX_SIZE_KEY_LENGTH} chars)`;
  }
  const clearance = spec.clearanceMm;
  if (!isNumber(clearance) || !inRange(clearance, c.MIN_CLEARANCE_MM, c.MAX_CLEARANCE_MM)) {
    return `${at}.clearanceMm must be ${c.MIN_CLEARANCE_MM} to ${c.MAX_CLEARANCE_MM}`;
  }
  const label = spec.labelSizeMm;
  if (!isNumber(label) || !inRange(label, c.MIN_LABEL_MM, c.MAX_LABEL_MM)) {
    return `${at}.labelSizeMm must be ${c.MIN_LABEL_MM} to ${c.MAX_LABEL_MM}`;
  }
  if (spec.fingerChannel !== undefined && typeof spec.fingerChannel !== 'boolean') {
    return `${at}.fingerChannel must be a boolean`;
  }
  return diametersError(`${at}.diametersMm`, spec.diametersMm, sizes);
}

function diametersError(at: string, value: unknown, sizes: readonly unknown[]): string | null {
  if (value === undefined) return null;
  if (!isObject(value)) return `${at} must be an object`;
  const { MIN_DIAMETER_MM: min, MAX_DIAMETER_MM: max } = TOOL_SET_CONSTRAINTS;
  for (const [size, width] of Object.entries(value)) {
    if (!sizes.includes(size)) return `${at} must name only sizes of the set`;
    if (!isNumber(width) || !inRange(width, min, max)) {
      return `${at} must hold widths of ${min} to ${max}`;
    }
  }
  return null;
}

export function validateCutoutToolSets(value: unknown): string | null {
  if (value === undefined) return null;
  if (!isObject(value)) return 'cutoutToolSets must be an object';
  const entries = Object.entries(value);
  if (entries.length > TOOL_SET_CONSTRAINTS.MAX_SETS) {
    return `cutoutToolSets must have at most ${TOOL_SET_CONSTRAINTS.MAX_SETS} entries`;
  }
  for (const [id, spec] of entries) {
    if (!isCleanString(id, TOOL_SET_CONSTRAINTS.MAX_ID_LENGTH)) {
      return `cutoutToolSets keys must be clean strings (max ${TOOL_SET_CONSTRAINTS.MAX_ID_LENGTH} chars)`;
    }
    const err = specError(id, spec);
    if (err) return err;
  }
  return null;
}

/** A cutout's `toolSetPart`: editor metadata, bounded like every user-reachable string. */
export function toolSetPartError(value: unknown): string | null {
  if (value === undefined || isCleanString(value, TOOL_SET_CONSTRAINTS.MAX_PART_LENGTH)) {
    return null;
  }
  return `toolSetPart must be a clean string (max ${TOOL_SET_CONSTRAINTS.MAX_PART_LENGTH} chars)`;
}
