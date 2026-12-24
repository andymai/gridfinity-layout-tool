import type {
  CutAxis,
  CutBox,
  CutPlacement,
  CutStart,
} from '@/shared/components/preview/cutView/cutPlacement';
import {
  CUT_AXES,
  cutCenter,
  cutOffset,
  cutRange,
} from '@/shared/components/preview/cutView/cutPlacement';
import {
  baseplateCellClassifier,
  baseplatePocketDecider,
} from '@/shared/generation/baseplateFrame';
import type { CellInfo } from '@/shared/generation/cellDecomposition';
import {
  cellHostsAttachmentHoles,
  magnetPositionsForCell,
} from '@/shared/generation/magnetPositions';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { EXPLODE_GAP_MM } from '../constants';
import type { BaseplatePiece } from '../types/tiling';
import type { StackPreviewTowerLayout } from './stackPreview';

/** How far the preview lifts a plate off the grid lines under it. */
const PLATE_LIFT_MM = 0.1;

/** What a cut is measured from, and where it starts. */
export interface PlateCut {
  readonly body: CutBox;
  readonly start: CutStart;
}

interface CellSpan {
  /** From the start of the grid to the cell's middle, in cells. */
  readonly middle: number;
  readonly units: number;
}

/** The whole cells along one axis, or the part of one that is all there is. */
function cellsAlong(count: number, partFirst: boolean): CellSpan[] {
  const whole = Math.floor(count + 1e-6);
  if (whole === 0) return [{ middle: count / 2, units: count }];
  const lead = partFirst ? count - whole : 0;
  return Array.from({ length: whole }, (_, i) => ({ middle: lead + i + 0.5, units: 1 }));
}

/** The size of the middle of a cell, to ask whether it is inside the outline. */
const MIDDLE_UNITS = 0.02;

function cellsOf(params: ResolvedBaseplateParams): CellInfo[] {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  return cellsAlong(depth, params.fractionalEdgeY === 'start').flatMap((row) =>
    cellsAlong(width, params.fractionalEdgeX === 'start').map((col) => ({
      centerX: (col.middle - width / 2) * gridUnitMm,
      centerY: (row.middle - depth / 2) * gridUnitMmY,
      widthUnits: col.units,
      depthUnits: row.units,
    }))
  );
}

/**
 * Every place where a cut shows a pocket: through the holes of its magnets, or through
 * its middle without them. Only a plate without a whole pocket offers sliced ones,
 * which get no holes. As x, y, z in the frame of the plate's own mesh, so what turns
 * and moves the mesh takes these along.
 */
export function cutPlaces(params: ResolvedBaseplateParams): Float32Array {
  const { gridUnitMm, gridUnitMmY = gridUnitMm, magnetHoles, magnetAnchor } = params;
  const radius = params.magnetDiameter / 2;
  const cells = cellsOf(params);
  const pocketOf = baseplatePocketDecider(params);
  const whole = cells.filter((cell) => pocketOf(cell) === 'full');
  const middle = ({ centerX, centerY }: CellInfo): number[] => [centerX, centerY, 0];
  if (whole.length === 0) {
    const classify = baseplateCellClassifier(params);
    const middleStays = (cell: CellInfo): boolean =>
      classify({ ...cell, widthUnits: MIDDLE_UNITS, depthUnits: MIDDLE_UNITS }) !== 'outside';
    const sliced = cells.filter((cell) => pocketOf(cell) === 'clipped' && middleStays(cell));
    return Float32Array.from(sliced.flatMap(middle));
  }
  return Float32Array.from(
    whole.flatMap((cell) => {
      const holes =
        magnetHoles && cellHostsAttachmentHoles(cell, radius, gridUnitMm, gridUnitMmY)
          ? magnetPositionsForCell(cell, radius, gridUnitMm, gridUnitMmY, magnetAnchor)
          : [];
      return holes.length > 0 ? holes.flatMap(([x, y]) => [x, y, 0]) : middle(cell);
    })
  );
}

/** The place nearest to a point. Of equal ones, that whose cuts leave more of the plate. */
function nearestPlace(
  places: Float32Array,
  x: number,
  y: number
): { readonly x: number; readonly y: number } | null {
  let best: { readonly x: number; readonly y: number; readonly away: number } | null = null;
  for (let i = 0; i + 2 < places.length; i += 3) {
    const place = { x: places[i], y: places[i + 1] };
    const away = Math.hypot(place.x - x, place.y - y);
    const closer = best ? best.away - away : Infinity;
    const tie = best !== null && Math.abs(closer) < 0.01;
    if (tie ? place.x - place.y > (best?.x ?? 0) - (best?.y ?? 0) : closer > 0) {
      best = { ...place, away };
    }
  }
  return best;
}

/** `apart` holds the pieces while the exploded view shows them, and is empty otherwise. */
export function plateCut(
  params: ResolvedBaseplateParams,
  apart: readonly BaseplatePiece[] = []
): PlateCut {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const halfW = (width * gridUnitMm) / 2;
  const halfD = (depth * gridUnitMmY) / 2;
  const gap = (steps: readonly number[]): number => Math.max(0, ...steps) * EXPLODE_GAP_MM;
  const min = [-halfW - params.paddingLeft, -halfD - params.paddingFront, PLATE_LIFT_MM] as const;
  const place = nearestPlace(cutPlaces(params), 0, 0);
  const col = place ? (place.x + halfW) / gridUnitMm : 0;
  const row = place ? (place.y + halfD) / gridUnitMmY : 0;
  return {
    body: {
      min,
      max: [
        halfW + params.paddingRight + gap(apart.map((p) => p.col)),
        halfD + params.paddingBack + gap(apart.map((p) => p.row)),
        PLATE_LIFT_MM + baseplateTotalHeight(params),
      ],
    },
    start: place
      ? {
          x:
            place.x -
            min[0] +
            gap(
              apart
                .filter((p) => p.gridOffsetX <= col && col < p.gridOffsetX + p.widthUnits)
                .map((p) => p.col)
            ),
          y:
            place.y -
            min[1] +
            gap(
              apart
                .filter((p) => p.gridOffsetY <= row && row < p.gridOffsetY + p.depthUnits)
                .map((p) => p.row)
            ),
        }
      : {},
  };
}

/** The field of towers that a stack print shows. */
export interface StackField {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly towers: readonly StackPreviewTowerLayout[];
}

/** Through the pocket nearest the middle of the field, in the tower nearest it. */
export function stackCut(field: StackField): PlateCut {
  const off = (t: StackPreviewTowerLayout): number => Math.hypot(t.centerX, t.centerY);
  const [tower] = [...field.towers].sort((a, b) => off(a) - off(b));
  const reach = (side: 1 | -1, at: 'centerX' | 'centerY', size: 'widthMm' | 'depthMm'): number =>
    side * Math.max(...field.towers.map((t) => side * t[at] + t[size] / 2));
  const min = [reach(-1, 'centerX', 'widthMm'), reach(-1, 'centerY', 'depthMm'), 0] as const;
  const place = nearestPlace(tower.places, 0, 0) ?? { x: tower.centerX, y: tower.centerY };
  return {
    body: {
      min,
      max: [reach(1, 'centerX', 'widthMm'), reach(1, 'centerY', 'depthMm'), field.heightMm],
    },
    start: { x: place.x - min[0], y: place.y - min[1], z: tower.plateMiddleMm },
  };
}

/**
 * The place on a cut to look at: where the other two cuts would start. `reach` is
 * the box of what the cut can go through.
 */
export function cutFocus(
  cut: CutPlacement,
  { body, start }: PlateCut,
  reach: CutBox = body
): CameraDirection {
  const at = (axis: CutAxis, i: 0 | 1 | 2): number =>
    body.min[i] +
    (axis === cut.axis
      ? cutOffset(cut, body, cutRange(axis, body, reach), start)
      : (start[axis] ?? cutCenter(axis, body)));
  return [at('x', 0), at('y', 1), at('z', 2)];
}

/** How far a point is from the face of a cut. */
export function distanceToCut(
  point: CameraDirection,
  cut: CutPlacement,
  plate: PlateCut,
  reach?: CutBox
): number {
  const { min, max } = plate.body;
  const focus = cutFocus(cut, plate, reach);
  const off = CUT_AXES.map((axis, i) =>
    axis === cut.axis
      ? point[i] - focus[i]
      : point[i] - Math.min(max[i], Math.max(min[i], point[i]))
  );
  return Math.hypot(...off);
}
