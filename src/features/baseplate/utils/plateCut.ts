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
import { forEachCell } from '@/shared/generation/cellDecomposition';
import {
  cellHostsAttachmentHoles,
  magnetPositionsForCell,
} from '@/shared/generation/magnetPositions';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { EXPLODE_GAP_MM } from '../constants';
import type { BaseplatePiece } from '../types/tiling';
import type { StackPreviewTower, StackPreviewTowerLayout } from './stackPreview';

/** How far the preview lifts a plate off the grid lines under it. */
export const PLATE_LIFT_MM = 0.1;

/** What a cut is measured from, and where it starts. */
export interface PlateCut {
  readonly body: CutBox;
  readonly start: CutStart;
}

/** The size of a spot in a cell, to ask whether it is inside the outline. */
const SPOT_UNITS = 0.02;

const STEPS = [0, -0.2, 0.2, -0.4, 0.4];

/** Spots all over a cell, from its middle outwards, in parts of its size. */
const SPOTS = STEPS.flatMap((x) => STEPS.map((y) => ({ x, y }))).sort(
  (a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)
);

function cellsOf(params: ResolvedBaseplateParams): CellInfo[] {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const cells: CellInfo[] = [];
  forEachCell(width, depth, (cell) => cells.push(cell), {
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
    gridUnitMm: { x: gridUnitMm, y: gridUnitMmY },
  });
  return cells;
}

const areaOf = (cell: CellInfo): number => cell.widthUnits * cell.depthUnits;

/**
 * Every place where a cut shows a pocket: through the holes of its magnets, or through
 * its middle without them. Takes the largest whole pockets, or on a plate without any
 * the sliced ones, which get no holes. As x, y, z in the frame of the plate's own mesh,
 * so what turns and moves the mesh takes these along.
 */
export function cutPlaces(params: ResolvedBaseplateParams): Float32Array {
  const { gridUnitMm, gridUnitMmY = gridUnitMm, magnetHoles, magnetAnchor } = params;
  const radius = params.magnetDiameter / 2;
  const cells = cellsOf(params);
  const pocketOf = baseplatePocketDecider(params);
  const whole = cells.filter((cell) => pocketOf(cell) === 'full');
  if (whole.length === 0) {
    const classify = baseplateCellClassifier(params);
    const sliced = cells.filter((cell) => pocketOf(cell) === 'clipped');
    return Float32Array.from(
      sliced.flatMap((cell) => {
        const spots = SPOTS.map(({ x, y }) => ({
          centerX: cell.centerX + x * cell.widthUnits * gridUnitMm,
          centerY: cell.centerY + y * cell.depthUnits * gridUnitMmY,
          widthUnits: SPOT_UNITS,
          depthUnits: SPOT_UNITS,
        }));
        const spot = spots.find((at) => classify(at) === 'inside');
        return spot ? [spot.centerX, spot.centerY, 0] : [];
      })
    );
  }
  const largest = Math.max(...whole.map(areaOf));
  return Float32Array.from(
    whole
      .filter((cell) => areaOf(cell) === largest)
      .flatMap((cell) => {
        const holes =
          magnetHoles && cellHostsAttachmentHoles(cell, radius, gridUnitMm, gridUnitMmY)
            ? magnetPositionsForCell(cell, radius, gridUnitMm, gridUnitMmY, magnetAnchor)
            : [];
        return holes.length > 0
          ? holes.flatMap(([x, y]) => [x, y, 0])
          : [cell.centerX, cell.centerY, 0];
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
  readonly prints: readonly StackPreviewTower[];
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

/**
 * How high a cut from above is, or null for another one. Goes by the design, since the
 * box of what is on screen is still the old one when a stack moves apart.
 */
export function topCutHeight(cut: CutPlacement, plate: PlateCut): number | null {
  return cut.axis === 'z' ? cutFocus(cut, plate)[2] : null;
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
