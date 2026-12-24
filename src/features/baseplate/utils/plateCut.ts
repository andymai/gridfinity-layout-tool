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
import { magnetPositionsForCell } from '@/shared/generation/magnetPositions';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { EXPLODE_GAP_MM } from '../constants';
import type { BaseplatePiece } from '../types/tiling';
import type { StackPreviewTowerLayout } from './stackPreview';

/** How far the preview lifts a plate off the grid lines under it. */
const PLATE_LIFT_MM = 0.1;

/** Clear of the walls of a pocket whose middle is known only roughly. */
const TOWER_OFF_CENTER_MM = 10;

/** What a cut is measured from, and where it starts. */
export interface PlateCut {
  readonly body: CutBox;
  readonly start: CutStart;
}

/** How far a whole cell's magnet holes are from its middle, along each axis. */
function magnetsAside(params: ResolvedBaseplateParams): { readonly x: number; readonly y: number } {
  const { gridUnitMm, gridUnitMmY = gridUnitMm, magnetHoles, magnetDiameter } = params;
  if (!magnetHoles) return { x: 0, y: 0 };
  const holes = magnetPositionsForCell(
    { widthUnits: 1, depthUnits: 1, centerX: 0, centerY: 0 },
    magnetDiameter / 2,
    gridUnitMm,
    gridUnitMmY,
    params.magnetAnchor
  );
  return {
    x: Math.max(0, ...holes.map(([x]) => x)),
    y: Math.max(0, ...holes.map(([, y]) => y)),
  };
}

interface PlateAxis {
  readonly cells: number;
  readonly pitchMm: number;
  readonly paddingMm: number;
  /** The part of a cell comes before the whole ones. */
  readonly partFirst: boolean;
  readonly magnetsAsideMm: number;
  /** Which of two cells beside the middle to take. */
  readonly prefer: 'near' | 'far';
  /** The exploded view's extra distance for what is at this place on the grid. */
  readonly gapAt: (cell: number) => number;
}

/**
 * Through the pocket nearest the middle. Magnets sit beside the pocket's own
 * middle, so with magnets the cut goes through a row of their holes instead.
 */
function startAlong(axis: PlateAxis): number | undefined {
  const { cells, pitchMm, paddingMm, partFirst, magnetsAsideMm, prefer, gapAt } = axis;
  const whole = Math.floor(cells + 1e-6);
  if (whole === 0) return undefined;
  const lead = partFirst ? cells - whole : 0;
  const middle = cells / 2 - lead - 0.5;
  const nearest = prefer === 'near' ? Math.ceil(middle - 0.5) : Math.floor(middle + 0.5);
  const cell = lead + Math.min(whole - 1, Math.max(0, nearest)) + 0.5;
  return paddingMm + cell * pitchMm - magnetsAsideMm + gapAt(cell);
}

/** `apart` holds the pieces while the exploded view shows them, and is empty otherwise. */
export function plateCut(
  params: ResolvedBaseplateParams,
  apart: readonly BaseplatePiece[] = []
): PlateCut {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const aside = magnetsAside(params);
  const halfW = (width * gridUnitMm) / 2;
  const halfD = (depth * gridUnitMmY) / 2;
  const gap = (steps: readonly number[]): number => Math.max(0, ...steps) * EXPLODE_GAP_MM;
  return {
    body: {
      min: [-halfW - params.paddingLeft, -halfD - params.paddingFront, PLATE_LIFT_MM],
      max: [
        halfW + params.paddingRight + gap(apart.map((p) => p.col)),
        halfD + params.paddingBack + gap(apart.map((p) => p.row)),
        PLATE_LIFT_MM + baseplateTotalHeight(params),
      ],
    },
    start: {
      x: startAlong({
        cells: width,
        pitchMm: gridUnitMm,
        paddingMm: params.paddingLeft,
        partFirst: params.fractionalEdgeX === 'start',
        magnetsAsideMm: aside.x,
        prefer: 'far',
        gapAt: (cell) =>
          gap(
            apart
              .filter((p) => p.gridOffsetX <= cell && cell < p.gridOffsetX + p.widthUnits)
              .map((p) => p.col)
          ),
      }),
      y: startAlong({
        cells: depth,
        pitchMm: gridUnitMmY,
        paddingMm: params.paddingFront,
        partFirst: params.fractionalEdgeY === 'start',
        magnetsAsideMm: aside.y,
        prefer: 'near',
        gapAt: (cell) =>
          gap(
            apart
              .filter((p) => p.gridOffsetY <= cell && cell < p.gridOffsetY + p.depthUnits)
              .map((p) => p.row)
          ),
      }),
    },
  };
}

/** The field of towers that a stack print shows. */
export interface StackField {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly towers: readonly StackPreviewTowerLayout[];
}

/**
 * Through the pocket nearest the middle of the field, in the tower nearest it.
 * A tower can have padding on one side, which moves its pockets off this grid.
 */
function towerStart(centerMm: number, sizeMm: number, pitchMm: number, magnetsMm: number): number {
  const cells = Math.max(1, Math.floor(sizeMm / pitchMm + 1e-3));
  const last = (cells - 1) / 2;
  const step = Math.min(last, Math.max(-last, Math.round(-centerMm / pitchMm - last) + last));
  const onGrid = Math.abs(sizeMm - cells * pitchMm) < 1;
  const aside = onGrid ? magnetsMm : TOWER_OFF_CENTER_MM;
  return centerMm + step * pitchMm - aside;
}

export function stackCut(field: StackField, params: ResolvedBaseplateParams): PlateCut {
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const aside = magnetsAside(params);
  const off = (t: StackPreviewTowerLayout): number => Math.hypot(t.centerX, t.centerY);
  const [tower] = [...field.towers].sort((a, b) => off(a) - off(b));
  const reach = (side: 1 | -1, at: 'centerX' | 'centerY', size: 'widthMm' | 'depthMm'): number =>
    side * Math.max(...field.towers.map((t) => side * t[at] + t[size] / 2));
  const min = [reach(-1, 'centerX', 'widthMm'), reach(-1, 'centerY', 'depthMm'), 0] as const;
  return {
    body: {
      min,
      max: [reach(1, 'centerX', 'widthMm'), reach(1, 'centerY', 'depthMm'), field.heightMm],
    },
    start: {
      x: towerStart(tower.centerX, tower.widthMm, gridUnitMm, aside.x) - min[0],
      y: towerStart(tower.centerY, tower.depthMm, gridUnitMmY, aside.y) - min[1],
    },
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
