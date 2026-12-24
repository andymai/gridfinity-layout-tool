import type { CutBox } from '@/shared/components/preview/cutView/cutPlacement';
import type { CameraDirection } from '@/shared/utils/cameraPresets';
import { FRAME_FILL, sphereFramingDistance } from '@/shared/utils/cameraPresets';

/** The perspective camera's vertical field of view, in degrees. */
export const CAMERA_FOV = 45;

/** Animation duration for camera preset transitions (ms) */
export const TRANSITION_DURATION = 500;
/** The same for a move that keeps the angle (ms) */
export const REFRAME_DURATION = 300;

/** Headroom multiplier on top of the framing distance when capping zoom-out. */
export const MAX_DISTANCE_FACTOR = 3;

/** Floor for max orbit distance so small baseplates still feel zoomable. */
export const MAX_DISTANCE_FLOOR = 800;

/**
 * Calculate ideal camera distance to frame the baseplate including padding.
 *
 * Uses per-axis projection framing (not bounding sphere) so the camera
 * accounts for the viewport aspect ratio — preventing wide plates from
 * appearing as a thin letterboxed strip in landscape viewports.
 *
 * `aspect` defaults to 1 when called outside the Canvas context (e.g. for
 * orbit-distance caps where the exact aspect doesn't matter).
 */
export function calculateIdealDistance(
  width: number,
  depth: number,
  gridUnitMm: number,
  paddingLeft: number,
  paddingRight: number,
  paddingFront: number,
  paddingBack: number,
  fov: number,
  aspect = 1,
  // Depth-axis pitch for a non-square grid; defaults to the square X pitch.
  gridUnitMmY = gridUnitMm
): number {
  const outerW = width * gridUnitMm + paddingLeft + paddingRight;
  const outerD = depth * gridUnitMmY + paddingFront + paddingBack;

  const halfFovTan = Math.tan((fov / 2) * (Math.PI / 180));
  const dForWidth = outerW / 2 / (halfFovTan * aspect * FRAME_FILL);
  const dForDepth = outerD / 2 / (halfFovTan * FRAME_FILL);
  return Math.max(dForWidth, dForDepth);
}

/** How much of the window a plate may fill when it is not turned as it is framed from above. */
const TURNED_FILL = 0.9;

/**
 * The distance from which a flat plate shows whole to `eye`. In perspective its near
 * corners show larger, by how much nearer they are. It is 0 straight from above or
 * below, where a view has no turn of its own.
 */
export function distanceToShowPlate(
  widthMm: number,
  depthMm: number,
  eye: CameraDirection,
  fov: number,
  aspect: number
): number {
  const [x, y, z] = eye;
  const length = Math.hypot(x, y, z);
  const aside = Math.hypot(x, y);
  if (aside === 0) return 0;
  const upReach = Math.tan((fov / 2) * (Math.PI / 180)) * TURNED_FILL;
  const distances = [1, -1].map((side) => {
    const [cornerX, cornerY] = [widthMm / 2, (side * depthMm) / 2];
    const across = Math.abs(cornerY * x - cornerX * y) / aside;
    const away = Math.abs(cornerX * x + cornerY * y);
    const up = (away * Math.abs(z)) / (aside * length);
    return Math.max(across / (upReach * aspect), up / upReach) + away / length;
  });
  return Math.max(...distances);
}

/** What shows a whole flat plate, from above or to `eye`. Padding and gaps put its middle off the grid's. */
export function wholePlateFrame(
  { min, max }: CutBox,
  centerZ: number,
  fov: number,
  aspect: number,
  eye?: CameraDirection
): { readonly center: CameraDirection; readonly distance: number } {
  const [widthMm, depthMm] = [max[0] - min[0], max[1] - min[1]];
  const fromAbove = calculateIdealDistance(widthMm, depthMm, 1, 0, 0, 0, 0, fov, aspect);
  const turned = eye ? distanceToShowPlate(widthMm, depthMm, eye, fov, aspect) : 0;
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, centerZ],
    distance: Math.max(fromAbove, turned),
  };
}

/**
 * Ideal camera distance for a 3D stack-print tower layout using bounding-sphere
 * framing. Appropriate for 3D geometry (unlike the top-down plate framing above).
 */
export function calculateStackIdealDistance(
  widthMm: number,
  depthMm: number,
  heightMm: number,
  fov: number,
  aspect = 1
): number {
  const halfFovTan = Math.tan((fov / 2) * (Math.PI / 180));
  // The sphere has to fit in the shorter side of the window.
  const narrowFov = 2 * Math.atan(halfFovTan * Math.min(1, aspect)) * (180 / Math.PI);
  return sphereFramingDistance(
    Math.hypot(widthMm, depthMm, heightMm) / 2,
    aspect < 1 ? narrowFov : fov
  );
}

/**
 * Cap on how far the user can orbit out from the baseplate.
 *
 * Why: A static cap (we used to ship 800mm) clamped before the framing
 * distance for any baseplate larger than ~10×10 grid units, so users
 * physically could not pull back far enough to see the whole part.
 */
export function calculateMaxOrbitDistance(idealDistance: number): number {
  return Math.max(MAX_DISTANCE_FLOOR, idealDistance * MAX_DISTANCE_FACTOR);
}

/** Floor for the camera far plane so tiny baseplates still look right. */
export const FAR_PLANE_FLOOR = 2000;

/**
 * Camera far-plane distance that comfortably contains the geometry at any
 * allowed zoom-out level. The 1.5× factor is the buffer for the baseplate's
 * own bounding radius — when the camera is at `maxOrbitDistance`, the far
 * corner of the slab still sits ahead of it.
 */
export function calculateFarPlane(maxOrbitDistance: number): number {
  return Math.max(FAR_PLANE_FLOOR, maxOrbitDistance * 1.5);
}
