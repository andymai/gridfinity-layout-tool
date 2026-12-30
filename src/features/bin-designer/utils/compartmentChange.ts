/**
 * The compartments that a design change asks for, made with the functions of
 * the grid editor: sizes, then merges, then the lists by compartment.
 */

import type { CompartmentRequest } from '@/agent/changes/designChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import type { CompartmentMerge } from '@/agent/contract';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import type { BinParams, CompartmentConfig } from '../types';
import { deriveInteriorCard, hasMovedWalls } from '../types/interior';
import { SLOT_FIELDS } from '@/shared/utils/compartmentRemap';
import { getCompartmentBounds, getCompartmentCount } from '@/shared/utils/compartmentGrid';
import { sameJson } from '@/shared/utils/stableJson';
import {
  compartmentGridBlocker,
  compartmentSizeText,
  planCompartmentSizes,
} from './compartmentSizePlan';
import { mergeCells } from './compartments';

interface Refusal {
  readonly path: string;
  readonly reason: string;
}

interface ChangedCompartments {
  readonly params: Readonly<Record<string, unknown>>;
  /** The rows of the card. */
  readonly changes: readonly SettingDiff[];
  /** The settings that the rows stand for, or that only follow their compartment. */
  readonly covered: ReadonlySet<string>;
}

const TEXTS_PATH = 'compartments.compartmentTexts';
const pathOf = (field: string): string => `compartments.${field}`;

/** The column and row of each cell, as a merge counts them: from 1, from the front left. */
interface Places {
  readonly columns: number;
  readonly rows: number;
  readonly cells: readonly { readonly column: number; readonly row: number }[];
}

function placesOf(grid: CompartmentConfig, sizes: CompartmentRequest['sizes']): Places {
  const columns = sizes ? sizes.columns.length : grid.cols;
  const rows = sizes ? sizes.rows.length : grid.rows;
  // A sized column can take more than one cell of the grid, so there the compartment gives the place.
  const cells = grid.cells.map((id, cell) => {
    const at = sizes ? id : cell;
    return { column: (at % columns) + 1, row: Math.floor(at / columns) + 1 };
  });
  return { columns, rows, cells };
}

const cellsIn = ({ cells }: Places, group: CompartmentMerge): number[] =>
  cells.flatMap(({ column, row }, cell) =>
    column >= group.firstColumn &&
    column <= group.lastColumn &&
    row >= group.firstRow &&
    row <= group.lastRow
      ? [cell]
      : []
  );

/** The smallest group that holds each compartment of `group` whole. */
function wholeGroup(
  grid: CompartmentConfig,
  places: Places,
  group: CompartmentMerge
): CompartmentMerge {
  const ids = new Set(cellsIn(places, group).map((cell) => grid.cells[cell]));
  const held = places.cells.filter((_, cell) => ids.has(grid.cells[cell]));
  const columns = held.map(({ column }) => column);
  const rows = held.map(({ row }) => row);
  const whole = {
    firstColumn: Math.min(...columns),
    lastColumn: Math.max(...columns),
    firstRow: Math.min(...rows),
    lastRow: Math.max(...rows),
  };
  return sameJson(whole, group) ? group : wholeGroup(grid, places, whole);
}

function groupProblem(grid: CompartmentConfig, places: Places, group: CompartmentMerge) {
  const { firstColumn, lastColumn, firstRow, lastRow } = group;
  const { columns, rows } = places;
  if (lastColumn > columns || lastRow > rows) {
    return `The last column here is ${columns} and the last row is ${rows}, and this group goes past them.`;
  }
  if (firstColumn > lastColumn || firstRow > lastRow) {
    return 'The last column and the last row of a group are the same or higher than the first.';
  }
  if (firstColumn === lastColumn && firstRow === lastRow) {
    return 'This group is one compartment. A merge takes two or more.';
  }
  const whole = wholeGroup(grid, places, group);
  return sameJson(whole, group)
    ? null
    : `This group cuts through a compartment that is merged already. The smallest group that holds it whole is columns ${whole.firstColumn} to ${whole.lastColumn} and rows ${whole.firstRow} to ${whole.lastRow}.`;
}

function mergeGroups(
  grid: CompartmentConfig,
  places: Places,
  groups: readonly CompartmentMerge[]
): Result<CompartmentConfig, Refusal> {
  const taken = new Map<number, string>();
  let merged = grid;
  for (const [index, group] of groups.entries()) {
    const path = `compartmentMerges.${index}`;
    const problem = groupProblem(grid, places, group);
    if (problem !== null) return err({ path, reason: problem });
    const cells = cellsIn(places, group);
    const other = cells.map((cell) => taken.get(cell)).find((earlier) => earlier !== undefined);
    if (other !== undefined) {
      return err({
        path,
        reason: `This group shares compartments with ${other}. Give one group for all that become one compartment.`,
      });
    }
    cells.forEach((cell) => taken.set(cell, path));
    const ids = new Set(cells.map((cell) => merged.cells[cell]));
    // Leftover space of a Bento bin becomes a compartment, so it is background no more.
    const backgroundIds = merged.backgroundIds?.filter((id) => !ids.has(id));
    const next = mergeCells({ ...merged, backgroundIds }, cells);
    if (next === null) return err({ path, reason: 'The designer cannot merge this group.' });
    merged = next;
  }
  return ok(merged);
}

/**
 * What each cell counts for in a merge. A divider that stands off the grid
 * leaves compartments of several cells that nobody merged, so there only the
 * cells where a column and a row of compartments start count.
 */
function cellWeights(grid: CompartmentConfig, isByLines: boolean): number[] {
  const bounds = [...new Set(grid.cells)].map((id) => getCompartmentBounds(grid, id));
  const columns = new Set(bounds.map((at) => at?.minCol));
  const rows = new Set(bounds.map((at) => at?.minRow));
  return grid.cells.map((id, cell) => {
    if (grid.backgroundIds?.includes(id)) return grid.cells.indexOf(id) === cell ? 1 : 0;
    const starts = columns.has(cell % grid.cols) && rows.has(Math.floor(cell / grid.cols));
    return !isByLines || starts ? 1 : 0;
  });
}

/** How many parts are merged, and into how many compartments, or null for none. */
function mergedParts(
  weights: readonly number[],
  { cells }: CompartmentConfig
): { readonly parts: number; readonly into: number } | null {
  const made = new Map<number, number>();
  cells.forEach((id, cell) => made.set(id, (made.get(id) ?? 0) + weights[cell]));
  const merged = [...made.values()].filter((parts) => parts > 1);
  if (merged.length === 0) return null;
  return { parts: merged.reduce((sum, parts) => sum + parts, 0), into: merged.length };
}

function sizeRows(before: BinParams, sized: BinParams, next: BinParams): SettingDiff[] {
  const rows = (digits: 1 | 2) =>
    [compartmentSizeText(before, digits), compartmentSizeText(sized, digits)] as const;
  const coarse = rows(1);
  // A move under 0.1 mm must still count as a change.
  const [from, to] = sameJson(coarse[0], coarse[1]) ? rows(2) : coarse;
  const cardOf = (params: BinParams): string =>
    deriveInteriorCard(params.style, params.compartments);
  return [
    // A grid with merged compartments has no one list of sizes.
    { path: pathOf('columnSizes'), from: from?.columns ?? '–', to: to?.columns ?? '–' },
    { path: pathOf('rowSizes'), from: from?.rows ?? '–', to: to?.rows ?? '–' },
    { path: pathOf('interiorCard'), from: cardOf(before), to: cardOf(next) },
  ];
}

function withLists(
  grid: CompartmentConfig,
  lists: CompartmentRequest['lists']
): Result<CompartmentConfig, Refusal> {
  const count = getCompartmentCount(grid);
  for (const [path, value] of lists) {
    if (Array.isArray(value) && value.length > count) {
      const reason = `Give one entry for each compartment that this call leaves, so ${count} at most.`;
      return err({ path, reason });
    }
  }
  const kept = Object.entries(grid).filter(([field]) => !lists.has(pathOf(field)));
  const set = [...lists].flatMap(([path, value]) =>
    Array.isArray(value) && value.some(Boolean) ? [[path.split('.')[1], value]] : []
  );
  return ok(Object.fromEntries([...kept, ...set]) as CompartmentConfig);
}

const entriesOf = (slots: readonly unknown[] | undefined): unknown[] =>
  (slots ?? []).filter(Boolean);

export function changeCompartments(
  before: BinParams,
  params: BinParams,
  { sizes, merges, lists }: CompartmentRequest
): Result<ChangedCompartments, Refusal> {
  const blocker = merges ? compartmentGridBlocker(params, 'compartmentMerges') : null;
  if (blocker) return err({ path: blocker.path, reason: blocker.reason });
  const texts = lists.has(TEXTS_PATH) ? [] : undefined;
  const plan = sizes ? planCompartmentSizes(params, sizes, texts) : ok(params.compartments);
  if (isErr(plan)) return err({ path: plan.error.path, reason: plan.error.reason });
  const grid = plan.value;
  const merged = merges ? mergeGroups(grid, placesOf(grid, sizes), merges) : ok(grid);
  if (isErr(merged)) return merged;
  const listed = withLists(merged.value, lists);
  if (isErr(listed)) return listed;
  const next: BinParams = { ...params, compartments: listed.value };

  const old = before.compartments;
  // The size rows show a full grid that sizes replace, and it has no merges.
  const isFullGrid = sizes !== undefined && compartmentSizeText(before) !== null;
  const changes: SettingDiff[] = [
    ...(sizes ? sizeRows(before, { ...params, compartments: grid }, next) : []),
    ...(merges
      ? [
          {
            path: pathOf('count'),
            from: getCompartmentCount(old),
            to: getCompartmentCount(next.compartments),
          },
        ]
      : []),
    {
      path: pathOf('merged'),
      from: isFullGrid ? null : mergedParts(cellWeights(old, hasMovedWalls(old)), old),
      to: mergedParts(
        cellWeights(grid, sizes !== undefined || hasMovedWalls(grid)),
        next.compartments
      ),
    },
  ];
  const follows = SLOT_FIELDS.filter(
    (field) =>
      !lists.has(pathOf(field)) &&
      sameJson(entriesOf(old[field]), entriesOf(next.compartments[field]))
  );
  const covered = [
    ...['cells', 'drawnUnitCells', 'backgroundIds', ...follows],
    ...(sizes || merges ? ['cols', 'rows', 'dividerOverrides'] : []),
  ];
  return ok({ params: { ...next }, changes, covered: new Set(covered.map(pathOf)) });
}
