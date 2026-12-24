import type { MeasurePoint } from './measure3d';

/** Which quantity the 3D measuring tool reports. */
export type MeasureMode = 'points' | 'thickness';

export interface MeasureState {
  /** Whether the tool owns pointer picks in the preview. */
  readonly active: boolean;
  readonly mode: MeasureMode;
  /** Placed points, world mm. Empty, one (awaiting the second pick), or two. */
  readonly points: readonly MeasurePoint[];
}

export const NO_MEASURE: MeasureState = { active: false, mode: 'points', points: [] };

export interface MeasureActions {
  /** The state of this moment, for listeners that outlive a render. */
  readonly now: () => MeasureState;
  readonly setActive: (active: boolean) => void;
  readonly setMode: (mode: MeasureMode) => void;
  readonly addPoint: (point: MeasurePoint) => void;
  readonly setPoints: (points: readonly MeasurePoint[]) => void;
  readonly clear: () => void;
}

export interface MeasureControl extends MeasureState {
  /** Has to stay the same object: the tool listens to the pointer with it. */
  readonly actions: MeasureActions;
}

/** A pick past the second starts a new measurement, so the tool needs no action for that. */
export function withPoint(
  points: readonly MeasurePoint[],
  point: MeasurePoint
): readonly MeasurePoint[] {
  return points.length >= 2 ? [point] : [...points, point];
}
