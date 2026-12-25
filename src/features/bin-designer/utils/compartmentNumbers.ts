import type { Result } from '@/core/result';
import { err, isErr, ok } from '@/core/result';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import { getDrawnCompartmentIds } from '@/features/bin-designer/utils/bentoDraw';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import type { ResizeAxis } from '@/features/bin-designer/utils/compartmentResize';
import {
  planCompartmentResize,
  resizedDividerOverrides,
} from '@/features/bin-designer/utils/compartmentResize';
import type { CompartmentSizeRefusal } from '@/features/bin-designer/utils/compartmentSizePlan';
import {
  compartmentSizeBlocker,
  compartmentSizeTable,
} from '@/features/bin-designer/utils/compartmentSizePlan';
import { compartmentKey } from '@/features/bin-designer/utils/partRegions';
import type { SizeLock } from '@/features/bin-designer/utils/partSize';
import { partSize } from '@/features/bin-designer/utils/partSize';

const { MIN_COMPARTMENT_SIZE } = DESIGNER_CONSTRAINTS;
const AXES: readonly ResizeAxis[] = ['width', 'depth'];

export interface CompartmentNumber {
  readonly axis: ResizeAxis;
  readonly mm: number;
  readonly size: { readonly minMm: number; readonly maxMm: number } | { readonly lock: SizeLock };
}

interface PlaceInTable {
  readonly list: readonly number[];
  readonly index: number;
  /** The neighbor that takes what is left. */
  readonly rest: number;
}

/** A Bento board with room to draw in. A table of sizes would make compartments of that room. */
function hasFreeSpace(config: CompartmentConfig): boolean {
  const { cells, drawnUnitCells, backgroundIds, mergeBackground } = config;
  const isBento = mergeBackground === true || !!drawnUnitCells?.length || !!backgroundIds?.length;
  return isBento && getDrawnCompartmentIds(config).size < new Set(cells).size;
}

/** Where it is in a full grid, whose sizes go for a whole column or row. */
function placeInTable(
  params: BinParams,
  id: number
): Readonly<Record<ResizeAxis, PlaceInTable>> | null {
  const table = hasFreeSpace(params.compartments) ? null : compartmentSizeTable(params);
  const at = table?.ids.indexOf(id) ?? -1;
  if (!table || at === -1) return null;
  const place = (list: readonly number[], index: number): PlaceInTable => ({
    ...{ list, index },
    rest: index + 1 < list.length ? index + 1 : index - 1,
  });
  const count = table.columns.length;
  return {
    width: place(table.columns, at % count),
    depth: place(table.rows, Math.floor(at / count)),
  };
}

const up = (mm: number): number => Math.ceil(mm * 100) / 100;
const down = (mm: number): number => Math.floor(mm * 100) / 100;

/** The inside sizes of a compartment. None where it has no single width and depth. */
export function compartmentNumbers(params: BinParams, id: number): readonly CompartmentNumber[] {
  if (compartmentSizeBlocker(params)) return [];
  const place = placeInTable(params, id);
  if (place) {
    return AXES.map((axis) => {
      const { list, index, rest } = place[axis];
      const mm = list[index];
      if (list.length < 2) return { axis, mm, size: { lock: 'noNeighbor' } };
      if (axis === 'depth' && params.label.enabled)
        return { axis, mm, size: { lock: 'labelTabs' } };
      const maxMm = down(mm + list[rest] - MIN_COMPARTMENT_SIZE);
      return maxMm > MIN_COMPARTMENT_SIZE
        ? { axis, mm, size: { minMm: MIN_COMPARTMENT_SIZE, maxMm } }
        : { axis, mm, size: { lock: 'dividers' } };
    });
  }
  const own = partSize(params, compartmentKey(id));
  const interior = dividedInterior(params);
  const cavity = compartmentCavityExact(params.compartments, id, interior);
  if (!own || !cavity) return [];
  return AXES.map((axis) => {
    const plan = planCompartmentResize(params.compartments, id, axis, interior, own.walls);
    const size = plan
      ? { minMm: up(plan.minMm), maxMm: down(plan.maxMm) }
      : { lock: own.locks[axis] };
    return { axis, mm: cavity[axis], size };
  });
}

type SizeStore = Pick<DesignerState, 'params' | 'setCompartmentSizes' | 'setDividerOverrides'>;

export function resizeCompartment(
  { params, setCompartmentSizes, setDividerOverrides }: SizeStore,
  id: number,
  axis: ResizeAxis,
  mm: number
): Result<void, CompartmentSizeRefusal> {
  const place = placeInTable(params, id);
  if (place) {
    const kept = (own: ResizeAxis): readonly (number | null)[] => {
      const { list, index, rest } = place[own];
      if (own === axis) return list.map((old, i) => (i === rest ? null : i === index ? mm : old));
      return list.map((old, i) => (i === list.length - 1 ? null : old));
    };
    const sizes = { columns: kept('width'), rows: kept('depth') };
    const result = setCompartmentSizes(sizes, {
      columns: sizes.columns.map((_, i) => i),
      rows: sizes.rows.map((_, i) => i),
    });
    return isErr(result) ? err(result.error.refusal) : ok(undefined);
  }
  const { compartments } = params;
  const own = partSize(params, compartmentKey(id));
  const plan =
    own && planCompartmentResize(compartments, id, axis, dividedInterior(params), own.walls);
  if (!plan) return err({ kind: 'notBuilt' });
  const sizeOf = (next: CompartmentConfig): number =>
    compartmentCavityExact(next, id, dividedInterior({ ...params, compartments: next }))?.[axis] ??
    mm;
  setDividerOverrides(resizedDividerOverrides(compartments, plan, mm, sizeOf));
  return ok(undefined);
}
