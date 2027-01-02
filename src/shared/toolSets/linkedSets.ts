import { CONSTRAINTS } from '@/core/constants';
import type { Cutout } from '@/shared/types/bin';
import {
  DRIVE_SIZES,
  DRIVE_SOCKET_LENGTHS,
  TOOL_FAMILY_IDS,
  TOOL_SET_LIMITS,
  TOOL_SET_STYLES,
  TOOL_UNITS,
  type ToolSetSpec,
} from '@/shared/types/toolSet';
import { familyOf, setLimitOnBed } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout } from './generateToolSet';
import type { Size } from './uprightLayout';

/**
 * A tool set as a design link holds it: its place, in the stead of its parts.
 * The recipe stays in the design's `cutoutToolSets`, and the reader of the
 * link builds the parts again from the two.
 */
export interface LinkedSet {
  readonly id: string;
  /** Where the parts start in the design's list of cutouts. */
  readonly at: number;
  readonly dx: number;
  readonly dy: number;
  /** The stack rank of the first part, or null for parts with no rank. */
  readonly z: number | null;
  /** The bed limit that the layout of the set used, or null for no limit. */
  readonly bed: number | null;
  /** The name of a pocket, with `{size}` where its size goes. */
  readonly pocket: string;
  readonly channel: string;
  /** The ids of the parts, or null where each is the set id, a dash and its count. */
  readonly ids: readonly string[] | null;
}

type Settings = Record<string, unknown>;

export const MAX_LINKED_SETS = 8;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_NAME = 80;
const MAX_OFFSET_MM = 5000;
const MAX_PARTS = 2 * TOOL_SET_LIMITS.maxSizes + 1;
const SIZE = '{size}';

const isObject = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_NAME;
const round2 = (n: number): number => Math.round(n * 100) / 100;

// A link is input from anyone, and the parts come from the recipe before any
// other check sees it, so the recipe takes the limits of a stored one here.
function specOf(raw: unknown): ToolSetSpec | null {
  if (!isObject(raw)) return null;
  const { family, drive, length, units, sizes, style, clearanceMm, labelSizeMm, fingerChannel } =
    raw;
  const { diametersMm } = raw;
  const { clearanceMm: clearance, labelSizeMm: label, diameterMm: diameter } = TOOL_SET_LIMITS;
  const valid =
    TOOL_FAMILY_IDS.some((id) => id === family) &&
    (family === 'driveSocket'
      ? DRIVE_SIZES.some((id) => id === drive) && DRIVE_SOCKET_LENGTHS.some((id) => id === length)
      : drive === undefined && length === undefined && diametersMm === undefined) &&
    TOOL_UNITS.some((id) => id === units) &&
    TOOL_SET_STYLES.some((id) => id === style) &&
    Array.isArray(sizes) &&
    sizes.length <= TOOL_SET_LIMITS.maxSizes &&
    sizes.every(
      (size) => typeof size === 'string' && size.length <= TOOL_SET_LIMITS.maxSizeKeyLength
    ) &&
    within(clearanceMm, clearance.min, clearance.max) &&
    within(labelSizeMm, label.min, label.max) &&
    (diametersMm === undefined ||
      (isObject(diametersMm) &&
        Object.entries(diametersMm).every(
          ([size, width]) => sizes.includes(size) && within(width, diameter.min, diameter.max)
        ))) &&
    typeof fingerChannel === 'boolean';
  if (!valid) return null;
  // The generator leaves out a size that its catalog does not hold, so the set would lose pockets.
  const spec = raw as unknown as ToolSetSpec;
  const known = new Set(familyOf(spec).table[spec.units].map((entry) => entry.key));
  return spec.sizes.every((size) => known.has(size)) ? spec : null;
}

function linkedSetOf(raw: unknown): LinkedSet | null {
  if (!isObject(raw)) return null;
  const { id, at, dx, dy, z, bed, pocket, channel, ids } = raw;
  const valid =
    typeof id === 'string' &&
    ID.test(id) &&
    Number.isInteger(at) &&
    within(at, 0, Number.MAX_SAFE_INTEGER) &&
    within(dx, -MAX_OFFSET_MM, MAX_OFFSET_MM) &&
    within(dy, -MAX_OFFSET_MM, MAX_OFFSET_MM) &&
    (z === null || (Number.isInteger(z) && within(z, 0, Number.MAX_SAFE_INTEGER))) &&
    (bed === null || within(bed, 1, MAX_OFFSET_MM)) &&
    isName(pocket) &&
    isName(channel) &&
    (ids === null ||
      (Array.isArray(ids) &&
        ids.length <= MAX_PARTS &&
        ids.every((part) => typeof part === 'string' && ID.test(part))));
  return valid ? (raw as unknown as LinkedSet) : null;
}

/** The grid cell of a design, or the standard one where a link gives none that a design can have. */
function cellOf({ gridUnitMm, gridUnitMmY }: Settings): Size {
  const { GRID_UNIT_MM_MIN: min, GRID_UNIT_MM_MAX: max, GRID_UNIT_MM_DEFAULT } = CONSTRAINTS;
  const width = within(gridUnitMm, min, max) ? gridUnitMm : GRID_UNIT_MM_DEFAULT;
  return { width, depth: within(gridUnitMmY, min, max) ? gridUnitMmY : width };
}

/** The parts of a set at its place, as Add a tool set writes them. */
function partsOf(spec: ToolSetSpec, set: LinkedSet, cellMm: Size): Cutout[] | null {
  let count = 0;
  const made = generateToolSet(spec, familyOf(spec), {
    setId: set.id,
    idFor: () => {
      count += 1;
      return set.ids === null ? `${set.id}-${count}` : (set.ids[count - 1] ?? '');
    },
    names: { pocket: (size) => set.pocket.replace(SIZE, size), channel: set.channel },
    ...(set.bed === null ? {} : { maxWidthMm: set.bed }),
    cellMm,
  });
  if (!made || (set.ids !== null && set.ids.length !== made.cutouts.length)) return null;
  let rank = set.z;
  return made.cutouts.map((part) => {
    const placed = shiftCutout(part, set.dx, set.dy);
    if (placed.zIndex !== undefined || rank === null) return placed;
    rank += 1;
    return { ...placed, zIndex: rank - 1 };
  });
}

/**
 * The design of a link with the parts of each linked set back in its list of
 * cutouts, or null for sets that the design's recipes do not make.
 */
export function expandLinkedSets(params: unknown, sets: unknown): Settings | null {
  if (!isObject(params) || !Array.isArray(sets) || sets.length > MAX_LINKED_SETS) return null;
  if (sets.length === 0) return params;
  const recipes = isObject(params.cutoutToolSets) ? params.cutoutToolSets : {};
  const cutouts: unknown[] = Array.isArray(params.cutouts)
    ? [...(params.cutouts as unknown[])]
    : [];
  const linked = sets.map(linkedSetOf);
  const cellMm = cellOf(params);
  if (new Set(linked.map((set) => set?.id)).size !== linked.length) return null;
  const ids = new Set(cutouts.map((cutout) => (isObject(cutout) ? cutout.id : undefined)));
  for (const set of [...linked].sort((a, b) => (a?.at ?? 0) - (b?.at ?? 0))) {
    const spec = set && Object.hasOwn(recipes, set.id) ? specOf(recipes[set.id]) : null;
    const parts = set && spec ? partsOf(spec, set, cellMm) : null;
    if (!set || !parts || set.at > cutouts.length) return null;
    for (const part of parts) {
      if (ids.has(part.id)) return null;
      ids.add(part.id);
    }
    cutouts.splice(set.at, 0, ...parts);
  }
  return { ...params, cutouts };
}

const partOf = (cutout: unknown, id: string): Cutout | null =>
  isObject(cutout) &&
  typeof cutout.toolSetPart === 'string' &&
  Array.isArray(cutout.parentGroups) &&
  cutout.parentGroups.includes(id)
    ? (cutout as unknown as Cutout)
    : null;

/** The place of a set whose parts are still as its recipe makes them, or null. */
function linkedSetIn(
  cutouts: readonly unknown[],
  id: string,
  spec: ToolSetSpec,
  cellMm: Size
): LinkedSet | null {
  const at = cutouts.findIndex((cutout) => partOf(cutout, id) !== null);
  if (at < 0) return null;
  const stored: Cutout[] = [];
  for (const cutout of cutouts.slice(at)) {
    const part = partOf(cutout, id);
    if (part === null) break;
    stored.push(part);
  }
  const first = stored.at(0);
  if (first === undefined || cutouts.filter((c) => partOf(c, id) !== null).length !== stored.length)
    return null;
  const pocket = stored.find((part) => part.toolSetPart?.startsWith('pocket:') === true);
  const size = pocket?.toolSetPart?.slice('pocket:'.length) ?? '';
  const derived = stored.every((part, i) => part.id === `${id}-${i + 1}`);
  const base = {
    id,
    at,
    z: first.zIndex ?? null,
    pocket: size === '' ? '' : (pocket?.name ?? '').replace(size, SIZE),
    channel: stored.find((part) => part.toolSetPart === 'channel')?.name ?? '',
    ids: derived ? null : stored.map((part) => part.id),
  };
  const wanted = JSON.stringify(stored);
  for (const bed of [setLimitOnBed(CONSTRAINTS.PRINT_BED_MM_DEFAULT), null]) {
    const origin = partsOf(spec, { ...base, bed, dx: 0, dy: 0 }, cellMm)?.[0];
    if (origin === undefined) continue;
    const set = { ...base, bed, dx: round2(first.x - origin.x), dy: round2(first.y - origin.y) };
    if (linkedSetOf(set) !== null && JSON.stringify(partsOf(spec, set, cellMm)) === wanted)
      return set;
  }
  return null;
}

/**
 * The design with each tool set that its recipe still makes taken out of the
 * list of cutouts, and the place of each such set. Null when no set is that
 * way, or when the link form would not give the same design back.
 */
export function compactToolSets(
  params: object
): { readonly params: Settings; readonly sets: readonly LinkedSet[] } | null {
  const design = params as Settings;
  const recipes = isObject(design.cutoutToolSets) ? design.cutoutToolSets : {};
  const all: unknown[] = Array.isArray(design.cutouts) ? (design.cutouts as unknown[]) : [];
  const sets: LinkedSet[] = [];
  for (const [id, raw] of Object.entries(recipes)) {
    const spec = sets.length < MAX_LINKED_SETS && ID.test(id) ? specOf(raw) : null;
    const set = spec ? linkedSetIn(all, id, spec, cellOf(design)) : null;
    if (set) sets.push(set);
  }
  if (sets.length === 0) return null;
  const linked = new Set(sets.map((set) => set.id));
  const cutouts = all.filter((cutout) => ![...linked].some((id) => partOf(cutout, id) !== null));
  const compact = { ...design, cutouts };
  const back = expandLinkedSets(compact, sets);
  return back !== null && JSON.stringify(back.cutouts) === JSON.stringify(all)
    ? { params: compact, sets }
    : null;
}
