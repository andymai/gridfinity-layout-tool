/**
 * Compartment ID remapping.
 *
 * Every mutation that rebuilds `cells` gives its compartments new ids, and each
 * field that names compartments by id must follow. A field that stays behind
 * puts its labels, colours and tilts on the wrong pockets, or makes the server
 * refuse the design. `NAMES_COMPARTMENTS` says which fields those are.
 */

import type { CompartmentColorScope, CompartmentConfig, DividerOverride } from '@/shared/types/bin';
import {
  compartmentsAreAdjacent,
  isRectangularCompartment,
  getCompartmentIds,
} from './compartmentGrid';
import { buildOverrideLookup, overrideKey } from './dividerOverrides';
import { isSameValue } from './isSameValue';

/**
 * How a field names compartments: `slots` has one entry for each, by id, and
 * `ids` holds ids. A new field does not compile until it is listed here, and
 * then in `renumberCompartments`.
 */
const NAMES_COMPARTMENTS = {
  cols: false,
  rows: false,
  thickness: false,
  cells: false,
  stash: false,
  dividerHeight: false,
  mergeBackground: false,
  compartmentTexts: 'slots',
  labelPlateWidths: 'slots',
  labelIcons: 'slots',
  compartmentColors: 'slots',
  compartmentColorScopes: 'slots',
  floorRaises: 'slots',
  labelTabsOff: 'slots',
  dividerOverrides: 'ids',
  drawnUnitCells: 'ids',
  backgroundIds: 'ids',
} as const satisfies Record<keyof CompartmentConfig, 'slots' | 'ids' | false>;

type FieldsOf<Kind> = {
  [K in keyof CompartmentConfig]-?: (typeof NAMES_COMPARTMENTS)[K] extends Kind ? K : never;
}[keyof CompartmentConfig];
type CompartmentDataField = FieldsOf<'slots' | 'ids'>;

const FIELDS = Object.keys(NAMES_COMPARTMENTS) as (keyof CompartmentConfig)[];

const DATA_FIELDS = FIELDS.filter(
  (key): key is CompartmentDataField => NAMES_COMPARTMENTS[key] !== false
);

const IS_DATA_FIELD: ReadonlySet<string> = new Set(DATA_FIELDS);

export const SLOT_FIELDS = FIELDS.filter(
  (key): key is FieldsOf<'slots'> => NAMES_COMPARTMENTS[key] === 'slots'
);

const SLOT_FIELD_SET: ReadonlySet<string> = new Set(SLOT_FIELDS);

export function hasCompartmentData(config: CompartmentConfig): boolean {
  return DATA_FIELDS.some((field) => config[field] !== undefined);
}

/** The grid and its settings, without what the fields say about single compartments. */
export function withoutCompartmentData(
  config: CompartmentConfig
): Omit<CompartmentConfig, CompartmentDataField> {
  const settings = Object.entries(config).filter(([field]) => !IS_DATA_FIELD.has(field));
  return Object.fromEntries(settings) as Omit<CompartmentConfig, CompartmentDataField>;
}

/** `slots` with one entry set. Undefined once every entry is null, so the field leaves the saved JSON. */
export function withSlot<T>(
  slots: readonly (T | null)[] | undefined,
  id: number,
  value: T | null
): (T | null)[] | undefined {
  const next = slots?.slice() ?? [];
  while (next.length <= id) next.push(null);
  next[id] = value;
  while (next.length > 0 && next[next.length - 1] === null) next.pop();
  return next.length > 0 ? next : undefined;
}

/**
 * Normalize compartment IDs to be contiguous starting from 0.
 * Preserves spatial ordering (top-left to bottom-right first occurrence).
 */
export function normalizeIds(cells: number[]): number[] {
  return normalizeIdsWithRemap(cells).cells;
}

/**
 * Variant of `normalizeIds` that also returns the `oldId → newId` remap so
 * callers can keep parallel per-compartment arrays (e.g. `compartmentTexts`)
 * in lockstep with `cells`. Use this for any mutation that may renumber IDs.
 */
export function normalizeIdsWithRemap(cells: number[]): {
  cells: number[];
  remap: Map<number, number>;
} {
  const remap = new Map<number, number>();
  let nextId = 0;

  const normalized = cells.map((id) => {
    let normalizedId = remap.get(id);
    if (normalizedId === undefined) {
      normalizedId = nextId++;
      remap.set(id, normalizedId);
    }
    return normalizedId;
  });

  return { cells: normalized, remap };
}

/**
 * Reindex a parallel per-compartment texts array through an `oldId → newId`
 * map (from `normalizeIdsWithRemap`).
 *
 * The remap is always one-to-one — IDs that disappeared from `cells` before
 * normalize ran (e.g. a merge stomped `1,2 → 0`) are absent from the remap
 * and their text drops. New IDs not in `oldTexts` (e.g. from a split) get
 * an empty string in the output slot.
 */
export function remapCompartmentTexts(
  oldTexts: readonly string[] | undefined,
  remap: ReadonlyMap<number, number>
): string[] {
  if (!oldTexts || oldTexts.length === 0) return [];
  let maxNewId = -1;
  for (const newId of remap.values()) {
    if (newId > maxNewId) maxNewId = newId;
  }
  const out: string[] = new Array<string>(maxNewId + 1).fill('');
  for (const [oldId, newId] of remap) {
    const t = oldTexts[oldId];
    if (typeof t === 'string') out[newId] = t;
  }
  return out;
}

/**
 * Reindex entries that are null where a compartment has none. An entry whose
 * compartment is gone drops, and a new id starts at null. Undefined when no
 * entry is left, as the saved form is.
 *
 * `isSet` gets `unknown` because an imported file can hold any value here, and
 * the server refuses the design for one of the wrong type.
 */
export function remapSlots<T>(
  oldSlots: readonly (T | null)[] | undefined,
  remap: ReadonlyMap<number, number>,
  isSet: (value: unknown) => value is T
): (T | null)[] | undefined {
  let out: (T | null)[] | undefined;
  for (const [oldId, newId] of remap) {
    const value: unknown = oldSlots?.[oldId];
    if (!isSet(value)) continue;
    out ??= new Array<T | null>(Math.max(...remap.values()) + 1).fill(null);
    out[newId] = value;
  }
  return out;
}

/**
 * Best-effort carry of per-compartment label text across a grid-DIMENSION
 * change. `setCompartmentGrid` regenerates a fresh uniform grid, so the new
 * IDs can't be remapped from the old ones (there is no
 * `oldId → newId` correspondence). Instead we anchor each old compartment at its
 * first cell, the leftmost of its lowest row, and carry its label to the new
 * uniform cell at that same position. The anchor is a cell that the compartment
 * owns, not the corner of its bounds: an L shares that corner with the
 * compartment it wraps round. (Display numbering instead anchors at the visual
 * TOP — see `getCompartmentReadingOrder`.)
 *
 * Labels whose anchor falls outside the new (smaller) grid have nowhere to land
 * and are dropped; `droppedCount` reports how many non-empty labels were lost so
 * the caller can warn instead of discarding them silently.
 *
 * Returns `texts` indexed by new compartment ID (`row * newCols + col`).
 */
export function carryCompartmentTextsByPosition(
  oldConfig: CompartmentConfig,
  newCols: number,
  newRows: number
): { texts: string[]; droppedCount: number } {
  const oldTexts = oldConfig.compartmentTexts;
  if (!oldTexts || oldTexts.length === 0) return { texts: [], droppedCount: 0 };

  const texts = new Array<string>(newCols * newRows).fill('');
  let droppedCount = 0;
  for (const id of getCompartmentIds(oldConfig)) {
    const label = oldTexts[id];
    if (typeof label !== 'string' || label.length === 0) continue;
    const anchor = oldConfig.cells.indexOf(id);
    const col = anchor % oldConfig.cols;
    const row = Math.floor(anchor / oldConfig.cols);
    if (col < newCols && row < newRows) {
      texts[row * newCols + col] = label;
    } else {
      droppedCount++;
    }
  }
  return { texts, droppedCount };
}

/**
 * A fresh uniform grid of `cols × rows`, as the grid buttons make it. Labels
 * carry by position where they fit; everything else about the old compartments
 * drops.
 */
export function regridCompartments(
  compartments: CompartmentConfig,
  cols: number,
  rows: number
): { readonly compartments: CompartmentConfig; readonly droppedCount: number } {
  const carried = carryCompartmentTextsByPosition(compartments, cols, rows);
  const hasCarried = carried.texts.some((text) => text.length > 0);
  return {
    compartments: {
      ...withoutCompartmentData(compartments),
      cols,
      rows,
      cells: Array.from({ length: rows * cols }, (_, i) => i),
      ...(hasCarried ? { compartmentTexts: carried.texts } : {}),
    },
    droppedCount: carried.droppedCount,
  };
}

/**
 * An even grid in place of a lone compartment. Each new one has its floor and
 * color, and the first has what goes on its one label.
 */
export function divideEvenly(
  compartments: CompartmentConfig,
  cols: number,
  rows: number
): CompartmentConfig {
  const { cells, backgroundIds, drawnUnitCells, floorRaises } = compartments;
  const { compartmentColors, compartmentColorScopes } = compartments;
  const { labelPlateWidths, labelIcons, labelTabsOff } = compartments;
  const ids = Array.from({ length: cols * rows }, (_, id) => id);
  const onAll = <T>(slots: readonly T[]): T[] => ids.map(() => slots[0]);
  const wasDrawn = cells.length > 1 ? !backgroundIds?.length : Boolean(drawnUnitCells?.length);
  return {
    ...regridCompartments(compartments, cols, rows).compartments,
    ...(labelPlateWidths && { labelPlateWidths }),
    ...(labelIcons && { labelIcons }),
    ...(floorRaises && { floorRaises: onAll(floorRaises) }),
    ...(labelTabsOff && { labelTabsOff: onAll(labelTabsOff) }),
    ...(compartmentColors && { compartmentColors: onAll(compartmentColors) }),
    ...(compartmentColorScopes && { compartmentColorScopes: onAll(compartmentColorScopes) }),
    ...(wasDrawn && { drawnUnitCells: ids }),
  };
}

/**
 * Reindex the drawn-unit-cell markers through an `oldId → newId` remap,
 * mirroring `remapCompartmentTexts`. An ID that disappeared drops its marker;
 * an ID whose compartment is no longer 1×1 in `newCells` drops it too (a
 * multi-cell compartment is intrinsically drawn, so keeping the marker would
 * only leave a stale entry to resurface on a later split). Returns
 * `undefined` when nothing survives — the compact-storage convention every
 * optional compartment field follows.
 */
export function remapDrawnUnitCells(
  oldIds: readonly number[] | undefined,
  remap: ReadonlyMap<number, number>,
  newCells: readonly number[]
): number[] | undefined {
  if (!oldIds || oldIds.length === 0) return undefined;
  const counts = new Map<number, number>();
  for (const id of newCells) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const out: number[] = [];
  const seen = new Set<number>();
  for (const oldId of oldIds) {
    const newId = remap.get(oldId);
    if (newId === undefined || seen.has(newId)) continue;
    if (counts.get(newId) !== 1) continue;
    seen.add(newId);
    out.push(newId);
  }
  return out.length > 0 ? out.sort((a, b) => a - b) : undefined;
}

/**
 * Reindex the merged-background markers through an `oldId → newId` remap.
 * IDs that no longer exist drop out; `undefined` when nothing survives, per
 * the compact-storage convention the other optional arrays follow.
 */
export function remapBackgroundIds(
  oldIds: readonly number[] | undefined,
  remap: ReadonlyMap<number, number>
): number[] | undefined {
  if (!oldIds || oldIds.length === 0) return undefined;
  const out = new Set<number>();
  for (const oldId of oldIds) {
    const newId = remap.get(oldId);
    if (newId !== undefined) out.add(newId);
  }
  return out.size > 0 ? [...out].sort((a, b) => a - b) : undefined;
}

/**
 * Reindex divider overrides through an `oldId → newId` remap.
 *
 * Drops any override whose endpoint compartment disappeared (cells stomped
 * before normalize ran) OR whose two endpoints collapsed to the same ID
 * (their boundary no longer exists). Surviving overrides keep canonical
 * `compartmentA < compartmentB` ordering.
 */
export function remapDividerOverrides(
  oldOverrides: readonly DividerOverride[] | undefined,
  remap: ReadonlyMap<number, number>
): DividerOverride[] {
  if (!oldOverrides || oldOverrides.length === 0) return [];
  const out: DividerOverride[] = [];
  // Deduplicate by canonical pair: a merge can collapse two old overrides
  // onto the same new (compartmentA, compartmentB) pair. Keep the first
  // occurrence — without this, the worker's lookup map silently last-write-
  // wins, the validator rejects the design on next save, and the schema's
  // "no duplicate pairs" invariant breaks.
  const seenPairs = new Set<string>();
  for (const o of oldOverrides) {
    const newA = remap.get(o.compartmentA);
    const newB = remap.get(o.compartmentB);
    if (newA === undefined || newB === undefined) continue;
    if (newA === newB) continue;
    const [a, b] = newA < newB ? [newA, newB] : [newB, newA];
    const key = `${a}|${b}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    out.push({
      compartmentA: a,
      compartmentB: b,
      offsetStart: o.offsetStart,
      offsetEnd: o.offsetEnd,
      ...(o.rakeDeg ? { rakeDeg: o.rakeDeg } : {}),
    });
  }
  return out;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';
const isRaise = (value: unknown): value is number => isNumber(value) && value > 0;
const isIcon = (value: unknown): value is string => typeof value === 'string';
const isColor = (value: unknown): value is string => isIcon(value) && value !== '';
const isColorScope = (value: unknown): value is CompartmentColorScope =>
  value === 'floor' || value === 'floorAndWalls';
const isTabOff = (value: unknown): value is true => value === true;

/** What `config` says of each compartment by slot, under the new ids of `remap`. */
function remapSlotFields(
  config: CompartmentConfig,
  remap: ReadonlyMap<number, number>
): { [K in FieldsOf<'slots'>]: CompartmentConfig[K] } {
  return {
    compartmentTexts:
      config.compartmentTexts && remapCompartmentTexts(config.compartmentTexts, remap),
    labelPlateWidths: remapSlots(config.labelPlateWidths, remap, isNumber),
    labelIcons: remapSlots(config.labelIcons, remap, isIcon),
    compartmentColors: remapSlots(config.compartmentColors, remap, isColor),
    compartmentColorScopes: remapSlots(config.compartmentColorScopes, remap, isColorScope),
    floorRaises: remapSlots(config.floorRaises, remap, isRaise),
    labelTabsOff: remapSlots(config.labelTabsOff, remap, isTabOff),
  };
}

/** `to` with the labels, colors and floors of `from`, where `remap` gives the new id of each old one. */
export function carrySlotFields(
  from: CompartmentConfig,
  to: CompartmentConfig,
  remap: ReadonlyMap<number, number>
): CompartmentConfig {
  const { compartmentTexts, ...slots } = remapSlotFields(from, remap);
  const texts = compartmentTexts?.some((text) => text !== '') ? compartmentTexts : undefined;
  const kept = Object.entries(to).filter(([field]) => !SLOT_FIELD_SET.has(field));
  const carried = Object.entries({ ...slots, compartmentTexts: texts });
  return Object.fromEntries([
    ...kept,
    ...carried.filter(([, value]) => value !== undefined),
  ]) as unknown as CompartmentConfig;
}

/**
 * Renumber `cells` contiguously and carry every field that names compartments
 * across. Every mutation that rebuilds `cells` ends here.
 */
export function renumberCompartments(
  config: CompartmentConfig,
  newCells: number[],
  backgroundIds: readonly number[] | undefined = config.backgroundIds
): { config: CompartmentConfig; remap: Map<number, number> } {
  const { cells, remap } = normalizeIdsWithRemap(newCells);
  return renumberWith(
    config,
    { cells, remap },
    backgroundIds,
    remapDividerOverrides(config.dividerOverrides, remap)
  );
}

export function renumberMergedCompartments(
  config: CompartmentConfig,
  newCells: number[],
  backgroundIds: readonly number[] | undefined = config.backgroundIds
): { config: CompartmentConfig; remap: Map<number, number> } {
  const { cells, remap } = normalizeIdsWithRemap(newCells);
  return renumberWith(
    config,
    { cells, remap },
    backgroundIds,
    mergedDividerOverrides(config, cells)
  );
}

function mergedDividerOverrides(
  { cols, cells: oldCells, dividerOverrides }: CompartmentConfig,
  cells: readonly number[]
): DividerOverride[] {
  if (!dividerOverrides?.length) return [];
  const oldWalls = buildOverrideLookup(dividerOverrides);
  const walls = new Map<string, DividerOverride | null>();
  const addPiece = (cell: number, next: number): void => {
    if (cells[cell] === cells[next]) return;
    const old = oldWalls.get(overrideKey(oldCells[cell], oldCells[next]));
    const piece: DividerOverride = {
      compartmentA: Math.min(cells[cell], cells[next]),
      compartmentB: Math.max(cells[cell], cells[next]),
      offsetStart: old?.offsetStart ?? 0,
      offsetEnd: old?.offsetEnd ?? 0,
      ...(old?.rakeDeg ? { rakeDeg: old.rakeDeg } : {}),
    };
    const key = overrideKey(cells[cell], cells[next]);
    const known = walls.get(key);
    walls.set(key, known === undefined || isSameValue(known, piece) ? piece : null);
  };
  cells.forEach((_, i) => {
    if ((i + 1) % cols !== 0) addPiece(i, i + 1);
    if (i + cols < cells.length) addPiece(i, i + cols);
  });
  return [...walls.values()].filter(
    (wall): wall is DividerOverride =>
      wall !== null && Boolean(wall.offsetStart || wall.offsetEnd || wall.rakeDeg)
  );
}

function renumberWith(
  config: CompartmentConfig,
  { cells, remap }: ReturnType<typeof normalizeIdsWithRemap>,
  backgroundIds: readonly number[] | undefined,
  dividerOverrides: readonly DividerOverride[]
): { config: CompartmentConfig; remap: Map<number, number> } {
  const grid = { ...withoutCompartmentData(config), cells };
  const tilts = dividerOverrides.filter(
    ({ compartmentA: a, compartmentB: b }) =>
      compartmentsAreAdjacent(grid, a, b) &&
      // An L can meet its neighbour on two walls, and the tilt would go to both.
      isRectangularCompartment(grid, a) &&
      isRectangularCompartment(grid, b)
  );
  const carried: { [K in CompartmentDataField]: CompartmentConfig[K] } = {
    ...remapSlotFields(config, remap),
    dividerOverrides: tilts.length > 0 ? tilts : undefined,
    drawnUnitCells: remapDrawnUnitCells(config.drawnUnitCells, remap, cells),
    backgroundIds: remapBackgroundIds(backgroundIds, remap),
  };
  const next: Record<string, unknown> = { ...grid };
  for (const field of DATA_FIELDS) {
    const value = carried[field];
    if (value !== undefined) next[field] = value;
  }
  return { remap, config: next as unknown as CompartmentConfig };
}
