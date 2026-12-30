/**
 * A full grid of compartments with exact inside sizes in mm. Each dividing line
 * runs across the whole bin and moves as one, so its pieces meet at every
 * crossing and no connecting walls are needed.
 */

import type { BinParams, CompartmentConfig, DividerOverride } from '../types';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { isPartialMask } from '@/shared/utils/cellMask';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { dividersFit, getCompartmentIds } from '@/shared/utils/compartmentGrid';
import { hasTaper, resolveOverhang } from '@/shared/utils/overhang';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { compartmentCavityExact, formatCompactMm } from './compartmentDimensions';
import { maxCompartmentsForInner } from './validation';

export interface CompartmentSizes {
  /** Inside widths in mm from the left. The null ones share what is left. */
  readonly columns: readonly (number | null)[];
  /** Inside depths in mm from the front. */
  readonly rows: readonly (number | null)[];
}

/** The old column and row that each new one comes from, or null for a new one. */
export interface CompartmentSizeSources {
  readonly columns: readonly (number | null)[];
  readonly rows: readonly (number | null)[];
}

/** Why sizes cannot be built, for a caller that words the reason itself. */
export type CompartmentSizeRefusal =
  /** The bin has no fixed dividers, no inside, or walls that lean. */
  | { readonly kind: 'notDivided' | 'noInside' | 'tapered' }
  | { readonly kind: 'tooSmall' | 'noList' | 'captions' }
  /** The sizes miss the room, or leave too little of it for the open ones. */
  | { readonly kind: 'noRoom'; readonly roomMm: number }
  /** A divider stands too far from every grid line that it could use. */
  | { readonly kind: 'gridLimit' }
  | { readonly kind: 'labelTabs' | 'spanCaptions' | 'notBuilt' };

/** The size list that cannot be built, and why. `reason` is for an AI, in English. */
export interface CompartmentSizeProblem {
  readonly path: string;
  readonly reason: string;
  readonly refusal: CompartmentSizeRefusal;
}

const { MIN_COMPARTMENT_SIZE, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;

/** What the listed sizes can miss the room by, since a reader rounds to 0.1 mm. */
const FILL_TOLERANCE_MM = 0.1;
/** Below this a line stands on the grid, so no wall moves. */
const ON_GRID_MM = 0.005;
const SIZE_ERROR_MM = 0.01;
const TOO_SMALL = `A compartment is at least ${MIN_COMPARTMENT_SIZE} mm.`;

interface AxisGrid {
  readonly count: number;
  /** The grid lines that bound the compartments, from 0 to `count`. */
  readonly lines: readonly number[];
  /** How far each inner dividing line stands off its grid line. */
  readonly offsets: readonly number[];
}

/** The size of each compartment on one axis, or why they do not fit. */
function resolveSizes(
  sizes: readonly (number | null)[],
  innerMm: number,
  thickness: number
): Result<readonly number[], Omit<CompartmentSizeProblem, 'path'>> {
  const tooSmall = { reason: TOO_SMALL, refusal: { kind: 'tooSmall' } } as const;
  const room = innerMm - (sizes.length - 1) * thickness;
  const set = sizes.reduce<number>((sum, mm) => sum + (mm ?? 0), 0);
  const open = sizes.filter((mm) => mm === null).length;
  const fits = `The compartments have ${room.toFixed(1)} mm together here, without the dividers between them`;
  if (open === 0) {
    if (Math.abs(room - set) > FILL_TOLERANCE_MM) {
      return err({
        reason: `${fits}, and these sizes add up to ${set.toFixed(1)} mm. Give null for the compartment that takes the rest.`,
        refusal: { kind: 'noRoom', roomMm: room },
      });
    }
    const filled = sizes.map((mm) => mm ?? 0);
    // The largest one takes the rounding, so that none falls under the minimum for it.
    const largest = filled.indexOf(Math.max(...filled));
    filled[largest] += room - set;
    return filled[largest] < MIN_COMPARTMENT_SIZE ? err(tooSmall) : ok(filled);
  }
  const share = (room - set) / open;
  if (share < MIN_COMPARTMENT_SIZE) {
    return err({
      reason: `${fits}, and these sizes leave ${Math.max(0, share).toFixed(1)} mm for each null one. ${TOO_SMALL}`,
      refusal: { kind: 'noRoom', roomMm: room },
    });
  }
  return ok(sizes.map((mm) => mm ?? share));
}

/** Every way to put `walls` dividing lines on the inner lines of a grid, in order. */
function* lineChoices(count: number, walls: number, from = 1): Generator<readonly number[]> {
  if (walls === 0) {
    yield [];
    return;
  }
  for (let line = from; line <= count - walls; line++) {
    for (const rest of lineChoices(count, walls - 1, line + 1)) yield [line, ...rest];
  }
}

/** The grid of `count` cells whose lines need the smallest moves to reach the walls, if any can. */
function gridOf(count: number, walls: readonly number[], innerMm: number): AxisGrid | null {
  const pitch = innerMm / count;
  let best: AxisGrid | null = null;
  let least = Infinity;
  for (const inner of lineChoices(count, walls.length)) {
    const lines = [0, ...inner, count];
    const offsets = walls.map((at, i) => {
      const offset = at - inner[i] * pitch;
      return Math.abs(offset) < ON_GRID_MM ? 0 : Math.round(offset * 1000) / 1000;
    });
    // The same limits as the divider controls, so each wall can still move by hand.
    const within = offsets.every((offset, i) => {
      const before = (lines[i + 1] - lines[i]) * pitch - MIN_COMPARTMENT_SIZE;
      const after = (lines[i + 2] - lines[i + 1]) * pitch - MIN_COMPARTMENT_SIZE;
      return offset >= -Math.max(0, before) && offset <= Math.max(0, after);
    });
    const moves = offsets.reduce((sum, offset) => sum + Math.abs(offset), 0);
    if (within && moves < least) {
      least = moves;
      best = { count, lines, offsets };
    }
  }
  return best;
}

/** The most cells on one axis whose dividers the generator still builds. */
function finestGrid(innerMm: number, thickness: number): number {
  const most = Math.min(MAX_COMPARTMENT_GRID, maxCompartmentsForInner(innerMm, thickness));
  for (let count = most; count > 1; count--) {
    if (dividersFit({ cols: count, rows: 1, thickness }, innerMm, Infinity)) return count;
  }
  return 1;
}

export function gridsForWalls(
  walls: readonly number[],
  innerMm: number,
  thickness: number
): readonly AxisGrid[] {
  const grids: AxisGrid[] = [];
  const most = finestGrid(innerMm, thickness);
  for (let count = walls.length + 1; count <= most; count++) {
    const grid = gridOf(count, walls, innerMm);
    if (grid) grids.push(grid);
  }
  return grids;
}

/** The coarsest grid whose lines already stand at the walls, or else the coarsest that can reach them. */
function axisGrid(sizes: readonly number[], innerMm: number, thickness: number): AxisGrid | null {
  let edge = 0;
  const walls = sizes.slice(0, -1).map((mm) => {
    const at = edge + mm + thickness / 2;
    edge += mm + thickness;
    return at;
  });
  const grids = gridsForWalls(walls, innerMm, thickness);
  return grids.find((grid) => grid.offsets.every((offset) => offset === 0)) ?? grids.at(0) ?? null;
}

/** Which compartment of the axis holds each grid cell. */
const spans = ({ count, lines }: AxisGrid): number[] =>
  Array.from({ length: count }, (_, cell) => lines.filter((line) => line <= cell).length - 1);

/** The old captions by the column and row that their compartments start in. */
function carriedTexts(old: CompartmentConfig, columns: number, rows: number): string[] | undefined {
  // The first cell that a compartment owns: an L shares the corner of its bounds with a neighbor.
  const starts = getCompartmentIds(old).map((id) => {
    const cell = old.cells.indexOf(id);
    return { id, col: cell % old.cols, row: Math.floor(cell / old.cols) };
  });
  const order = (values: readonly number[]): number[] => [...new Set(values)].sort((a, b) => a - b);
  const cols = order(starts.map(({ col }) => col));
  const lines = order(starts.map(({ row }) => row));
  const texts = new Array<string>(columns * rows).fill('');
  for (const { id, col, row } of starts) {
    const [c, r] = [cols.indexOf(col), lines.indexOf(row)];
    if (c < columns && r < rows) texts[r * columns + c] = old.compartmentTexts?.[id] ?? '';
  }
  return texts.some((text) => text.length > 0) ? texts : undefined;
}

function sizedGrid(
  old: CompartmentConfig,
  x: AxisGrid,
  y: AxisGrid,
  texts: readonly string[] | undefined
): CompartmentConfig {
  const columns = x.lines.length - 1;
  const rows = y.lines.length - 1;
  const [colOf, rowOf] = [spans(x), spans(y)];
  const cells = rowOf.flatMap((r) => colOf.map((c) => r * columns + c));
  const overrides: DividerOverride[] = [];
  const move = (compartmentA: number, compartmentB: number, offset: number): void => {
    if (offset === 0) return;
    overrides.push({ compartmentA, compartmentB, offsetStart: offset, offsetEnd: offset });
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const id = r * columns + c;
      if (c + 1 < columns) move(id, id + 1, x.offsets[c]);
      if (r + 1 < rows) move(id, id + columns, y.offsets[r]);
    }
  }
  const { compartmentTexts: _texts, ...fresh } = regridCompartments(
    old,
    x.count,
    y.count
  ).compartments;
  const single = [...new Set(cells)].filter((id) => cells.indexOf(id) === cells.lastIndexOf(id));
  const kept = texts ?? carriedTexts(old, columns, rows);
  return {
    ...fresh,
    cells,
    ...(kept?.some((text) => text.length > 0) ? { compartmentTexts: [...kept] } : {}),
    ...(overrides.length > 0 ? { dividerOverrides: overrides } : {}),
    // Unmarked, a compartment of one cell is leftover space, which Bento merges on a later edit.
    ...(old.mergeBackground === true ? { mergeBackground: true } : {}),
    ...(single.length > 0 && (overrides.length > 0 || old.mergeBackground === true)
      ? { drawnUnitCells: single }
      : {}),
  };
}

/** Why this bin has no compartment grid to edit, or null where it has one. */
export function compartmentGridBlocker(
  params: BinParams,
  path: string
): CompartmentSizeProblem | null {
  if (params.style !== 'standard' || isPartialMask(params.cellMask)) {
    return {
      path,
      reason:
        'Only a rectangular bin with style standard has fixed dividers, so this bin has no compartments to size or merge.',
      refusal: { kind: 'notDivided' },
    };
  }
  if (params.base.tile === true) {
    return {
      path,
      reason:
        'This design is only a base, so it has no inside to divide. Turn base.tile off first.',
      refusal: { kind: 'noInside' },
    };
  }
  if (params.base.spacer) {
    return {
      path,
      reason: 'A spacer has no floor, so it takes no compartments. Turn base.spacer off first.',
      refusal: { kind: 'noInside' },
    };
  }
  return null;
}

/** Why this bin takes no compartment sizes at all, or null where it does. */
export function compartmentSizeBlocker(params: BinParams): CompartmentSizeProblem | null {
  const path = 'compartmentSizes';
  const blocker = compartmentGridBlocker(params, path);
  if (blocker) return blocker;
  if (hasTaper(resolveOverhang(params.overhang))) {
    return {
      path,
      reason:
        'The outside walls of this bin taper, so its compartments get narrower toward the floor and have no one size. Use straight walls, or set compartments.cols and compartments.rows.',
      refusal: { kind: 'tapered' },
    };
  }
  return null;
}

/**
 * The compartments of a bin with these inside sizes. `texts` holds the captions
 * by the new ids, which count from the front left, row by row; without it, the
 * old captions move by position.
 */
export function planCompartmentSizes(
  params: BinParams,
  sizes: CompartmentSizes,
  texts?: readonly string[]
): Result<CompartmentConfig, CompartmentSizeProblem> {
  const refuse = (
    path: string,
    reason: string,
    refusal: CompartmentSizeRefusal
  ): Result<never, CompartmentSizeProblem> => err({ path, reason, refusal });
  const blocker = compartmentSizeBlocker(params);
  if (blocker) return err(blocker);
  const total = sizes.columns.length * sizes.rows.length;
  if (texts !== undefined && texts.length > total) {
    return refuse(
      'compartments.compartmentTexts',
      `These sizes make ${total} compartments, so give at most ${total} captions.`,
      { kind: 'captions' }
    );
  }
  const { innerW, innerD } = dividedInterior(params);
  const { thickness } = params.compartments;
  const axes = { columns: innerW, rows: innerD };
  const found: { [K in keyof typeof axes]?: { grid: AxisGrid; mm: readonly number[] } } = {};
  for (const axis of ['columns', 'rows'] as const) {
    const path = `compartmentSizes.${axis}`;
    const small = sizes[axis].find((mm) => mm !== null && !(mm >= MIN_COMPARTMENT_SIZE));
    if (small !== undefined || sizes[axis].length === 0) {
      return refuse(path, TOO_SMALL, { kind: 'tooSmall' });
    }
    const resolved = resolveSizes(sizes[axis], axes[axis], thickness);
    if (isErr(resolved)) return err({ path, ...resolved.error });
    const mm = resolved.value;
    const grid = axisGrid(mm, axes[axis], thickness);
    if (!grid) {
      return refuse(
        path,
        `Dividers at these sizes need a finer compartment grid than this bin takes, which is at most ${finestGrid(axes[axis], thickness)} ${axis}. Use fewer or larger compartments, or thinner dividers.`,
        { kind: 'gridLimit' }
      );
    }
    if (axis === 'rows' && params.label.enabled && grid.offsets.some((offset) => offset !== 0)) {
      return refuse(
        path,
        'A label tab cannot hang on a divider that stands off the grid, so these rows would lose their label tabs. Use even rows, or turn label.enabled off.',
        { kind: 'labelTabs' }
      );
    }
    if (
      axis === 'rows' &&
      params.label.enabled &&
      params.label.span === true &&
      grid.count !== mm.length &&
      params.label.rowTexts?.some((text) => text.trim() !== '') === true
    ) {
      return refuse(
        path,
        'These depths need more than one grid row for a compartment, and the captions of full-width label tabs count by grid row, so they would leave their tabs. Use even rows, clear label.rowTexts, or turn label.span off.',
        { kind: 'spanCaptions' }
      );
    }
    found[axis] = { grid, mm };
  }
  const { columns, rows } = found;
  if (!columns || !rows) {
    return refuse('compartmentSizes', 'Give the columns and the rows.', { kind: 'noList' });
  }
  const compartments = sizedGrid(params.compartments, columns.grid, rows.grid, texts);
  const interior = dividedInterior({ ...params, compartments });
  const exact = getCompartmentIds(compartments).every((id) => {
    const cavity = compartmentCavityExact(compartments, id, interior);
    const width = columns.mm[id % columns.mm.length];
    const depth = rows.mm[Math.floor(id / columns.mm.length)];
    return (
      cavity !== null &&
      Math.abs(cavity.width - width) < SIZE_ERROR_MM &&
      Math.abs(cavity.depth - depth) < SIZE_ERROR_MM
    );
  });
  return exact
    ? ok(compartments)
    : refuse('compartmentSizes', 'The bin designer cannot build dividers at these sizes.', {
        kind: 'notBuilt',
      });
}

/** The compartments of a full grid by column and row, with their inside sizes. */
export interface CompartmentSizeTable {
  /** Inside widths in mm from the left. */
  readonly columns: readonly number[];
  /** Inside depths in mm from the front. */
  readonly rows: readonly number[];
  /** The compartment ids from the front left, row by row. */
  readonly ids: readonly number[];
}

/**
 * The sizes of a full grid. Null for merged, tilted or leaning compartments,
 * whose sizes no single list of columns gives. `same` turns a size into what
 * two compartments of one column must share.
 */
function readSizeTable(
  params: BinParams,
  same: (mm: number) => string
): CompartmentSizeTable | null {
  const { compartments } = params;
  if (compartments.dividerOverrides?.some(({ rakeDeg }) => (rakeDeg ?? 0) !== 0)) return null;
  const interior = dividedInterior(params);
  const cavities = getCompartmentIds(compartments).map((id) =>
    compartmentCavityExact(compartments, id, interior)
  );
  const byStart = (
    start: 'minCol' | 'minRow',
    size: 'width' | 'depth'
  ): readonly number[] | null => {
    const found = new Map<number, number>();
    for (const cavity of cavities) {
      if (!cavity) return null;
      const mm = found.get(cavity[start]) ?? cavity[size];
      if (same(mm) !== same(cavity[size])) return null;
      found.set(cavity[start], mm);
    }
    return [...found].sort(([a], [b]) => a - b).map(([, mm]) => mm);
  };
  const columns = byStart('minCol', 'width');
  const rows = byStart('minRow', 'depth');
  if (!columns || !rows || columns.length * rows.length !== cavities.length) return null;
  const ids = cavities
    .flatMap((cavity) => (cavity ? [cavity] : []))
    .sort((a, b) => a.minRow - b.minRow || a.minCol - b.minCol)
    .map(({ id }) => id);
  return { columns, rows, ids };
}

const sizeText = (mm: number, digits: 1 | 2): string =>
  digits === 1 ? formatCompactMm(mm) : String(Number(mm.toFixed(digits)));

/** The sizes to edit. An angled divider has none, because a typed size would straighten it. */
export function compartmentSizeTable(params: BinParams): CompartmentSizeTable | null {
  const angled = params.compartments.dividerOverrides?.some(
    ({ offsetStart, offsetEnd }) => offsetStart !== offsetEnd
  );
  return angled ? null : readSizeTable(params, (mm) => sizeText(mm, 2));
}

/** The inside widths and depths of a full grid, as a card lists them. */
export function compartmentSizeText(
  params: BinParams,
  digits: 1 | 2 = 1
): { readonly columns: string; readonly rows: string } | null {
  const text = (mm: number): string => sizeText(mm, digits);
  const table = readSizeTable(params, text);
  if (!table) return null;
  return { columns: table.columns.map(text).join(' | '), rows: table.rows.map(text).join(' | ') };
}
