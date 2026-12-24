/** No three import: the thumbnail regenerator reads this before three loads. */

export type CameraPreset = 'front' | 'side' | 'top' | 'isometric';

/** The direction from the target to the eye, not normalized. */
export const CAMERA_PRESETS: Readonly<Record<CameraPreset, readonly [number, number, number]>> = {
  front: [0, -1, 0.3],
  side: [1, 0, 0.3],
  // A hair off vertical, so that "up" stays defined.
  top: [0, -0.01, 1],
  isometric: [0.6, -0.6, 0.5],
};

export type CameraDirection = readonly [number, number, number];

/** A preset, or any direction from the target to the eye. */
export type CameraView = CameraPreset | CameraDirection;

export function viewDirection(view: CameraView): CameraDirection {
  return typeof view === 'string' ? CAMERA_PRESETS[view] : view;
}

/** Right above or below its target a camera has no heading left. Both views stay this far off. */
export const ORBIT_LIMITS = {
  minPolarAngle: Math.PI * 0.05,
  maxPolarAngle: Math.PI * 0.95,
} as const;

/** How much of the viewport a framed object fills. */
export const FRAME_FILL = 0.65;

export function sphereFramingDistance(radius: number, fovDegrees: number): number {
  const halfFovRad = (fovDegrees / 2) * (Math.PI / 180);
  return radius / Math.sin(halfFovRad) / FRAME_FILL;
}
