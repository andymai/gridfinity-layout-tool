import type { Camera } from 'three';
import type { CameraDirection, CameraView } from '@/shared/utils/cameraPresets';
import { CAMERA_PRESETS } from '@/shared/utils/cameraPresets';
import { isParallel } from '@/shared/utils/cameraProjection';

export type CutAxis = 'x' | 'y' | 'z';

export const CUT_AXES: readonly CutAxis[] = ['x', 'y', 'z'];

export interface CutPlacement {
  readonly axis: CutAxis;
  /** Millimeters from the body's left, front or bottom. Null leaves the choice to the design. */
  readonly offsetMm: number | null;
  /** Shows the half that the cut hides at first. */
  readonly flipped: boolean;
}

export const DEFAULT_CUT: CutPlacement = { axis: 'y', offsetMm: null, flipped: false };

type Point = readonly [number, number, number];

export interface CutBox {
  readonly min: Point;
  readonly max: Point;
}

export interface CutRange {
  readonly min: number;
  readonly max: number;
}

export interface CutPlaneEquation {
  readonly normal: { readonly x: number; readonly y: number; readonly z: number };
  readonly constant: number;
}

const INDEX: Readonly<Record<CutAxis, 0 | 1 | 2>> = { x: 0, y: 1, z: 2 };

/** Keeps the plane off the outer faces, where there is nothing left to cut. */
const EDGE_INSET_MM = 0.2;

/**
 * Offsets land on round numbers, and so do walls and floors. A plane that lies
 * in a face flickers between cut and uncut, so it is drawn a hair further on.
 */
const FACE_NUDGE_MM = 0.0137;

/** The offsets that still cut something, for a model that can reach past its body. */
export function cutRange(axis: CutAxis, body: CutBox, model: CutBox): CutRange {
  const i = INDEX[axis];
  const from = body.min[i];
  const round = (mm: number): number => Math.round(mm * 10) / 10;
  return {
    min: round(model.min[i] - from + EDGE_INSET_MM),
    max: round(model.max[i] - from - EDGE_INSET_MM),
  };
}

export function cutCenter(axis: CutAxis, body: CutBox): number {
  const i = INDEX[axis];
  return (body.max[i] - body.min[i]) / 2;
}

/** Where a cut goes until someone moves it. An axis left out gets the middle. */
export type CutStart = Partial<Record<CutAxis, number>>;

/** What a cut is measured from, and where it starts. */
export interface CutFrame {
  readonly body: CutBox;
  readonly start: CutStart;
}

export function cutOffset(
  cut: CutPlacement,
  body: CutBox,
  range: CutRange,
  start: CutStart = {}
): number {
  const wanted = cut.offsetMm ?? start[cut.axis] ?? cutCenter(cut.axis, body);
  return Math.min(range.max, Math.max(range.min, wanted));
}

const keepsGreater = (cut: CutPlacement): boolean => (cut.axis === 'y') !== cut.flipped;

/**
 * The least that a cut face has to turn to the eye: about 15 degrees. With less, a
 * camera that frames all of a model can still have a cut at its far end behind it.
 */
const FACING_MIN = 0.26;

/**
 * The view that shows the face of a cut, or null when `eye`, the direction from
 * the model to the camera, sees it already.
 */
export function viewOfCut(cut: CutPlacement, eye: CameraDirection): CameraView | null {
  const i = INDEX[cut.axis];
  const open = keepsGreater(cut) ? -1 : 1;
  if (eye[i] * open > FACING_MIN * Math.hypot(...eye)) return null;
  if (!cut.flipped) return 'isometric';
  const [x, y, z] = CAMERA_PRESETS.isometric;
  return [i === 0 ? -x : x, i === 1 ? -y : y, i === 2 ? -z : z];
}

/**
 * The normal points at the half that stays. Unflipped, the half on the starting
 * camera's side goes: the right, the front and the top.
 */
export function cutPlane(cut: CutPlacement, body: CutBox, offsetMm: number): CutPlaneEquation {
  const i = INDEX[cut.axis];
  const at = body.min[i] + offsetMm + FACE_NUDGE_MM;
  const greater = keepsGreater(cut);
  const sign = greater ? 1 : -1;
  return {
    normal: {
      x: cut.axis === 'x' ? sign : 0,
      y: cut.axis === 'y' ? sign : 0,
      z: cut.axis === 'z' ? sign : 0,
    },
    constant: greater ? -at : at,
  };
}

export function sideOfCut(
  plane: CutPlaneEquation,
  p: { readonly x: number; readonly y: number; readonly z: number }
): number {
  return plane.normal.x * p.x + plane.normal.y * p.y + plane.normal.z * p.z + plane.constant;
}

/**
 * Whether a camera has the face of a cut behind it. `reach` is the box of what the cut
 * can go through. A parallel view also shows what is behind its camera.
 */
export function isPastCut(
  camera: Camera,
  cut: CutPlacement,
  { body, start }: CutFrame,
  reach: CutBox
): boolean {
  if (isParallel(camera)) return false;
  const offset = cutOffset(cut, body, cutRange(cut.axis, body, reach), start);
  return sideOfCut(cutPlane(cut, body, offset), camera.position) >= 0;
}
