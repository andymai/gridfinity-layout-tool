/**
 * Resize-handle math for the cutout editor.
 *
 * `calculateCutoutResize` is the core: it transforms the cursor into the
 * cutout's local axes (so handles rotate with the shape), applies edge
 * direction logic for the dragged handle, supports Shift (aspect lock)
 * and Alt (mirror around center), then clamps to bin bounds while
 * keeping the rotated AABB inside the bin.
 *
 * `constrainGroupDrag` is the simpler multi-cutout drag clamp.
 */

import type { Cutout, CutoutShape, PathPoint } from '@/features/bin-designer/types';
import type { ResizeHandle } from './useCutoutInteraction';
import {
  clampToBoardAxis,
  computeRotatedBounds,
  getRotatedBounds,
  rotatePoint,
} from './geometryCore';
import { scalePathPoints, translatePathPoints } from '../../../utils/pathTransforms';

/** Minimum cutout dimension in mm */
export const MIN_CUTOUT_SIZE = 2;

const FIT_EPS_MM = 1e-9;
const FIT_STEPS = 40;

/** Starting rectangle for resize operations */
export interface StartRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

// Where an edge sits once a side takes a new size: the dragged edge moves,
// the far one stays, and an Alt resize or a centred Shift side grows both.
const keepEdge = (
  lo: number,
  size: number,
  next: number,
  low: boolean,
  high: boolean,
  mirrored: boolean
): number => (mirrored || low === high ? lo + (size - next) / 2 : low ? lo + size - next : lo);

/**
 * The box a handle gives a shape at each size. A shape turns about its own
 * centre, so a new size moves its edges unless the centre moves with it: the
 * edges are sized in the turned frame, and turning the new centre back keeps
 * the edge that does not move still.
 */
export function resizeAnchor(
  start: StartRect,
  handle: ResizeHandle,
  rotation = 0,
  mirrored = false
): (width: number, depth: number) => StartRect {
  const cx = start.x + start.width / 2;
  const cy = start.y + start.depth / 2;
  const [w, e, s, n] = ['w', 'e', 's', 'n'].map((side) => handle.includes(side));
  return (width, depth) => {
    const lx = keepEdge(start.x, start.width, width, w, e, mirrored);
    const ly = keepEdge(start.y, start.depth, depth, s, n, mirrored);
    if (rotation % 360 === 0) return { x: lx, y: ly, width, depth };
    const centre = rotatePoint(lx + width / 2, ly + depth / 2, cx, cy, -rotation);
    return { x: centre.x - width / 2, y: centre.y - depth / 2, width, depth };
  };
}

/**
 * Calculate new cutout dimensions from a resize handle drag.
 *
 * Resizes along the cutout's local axes (handles rotate with the shape).
 * When `shiftConstrain` is true, the aspect ratio from `start` is preserved.
 */
export function calculateCutoutResize(
  start: StartRect,
  handle: ResizeHandle,
  cursorMmX: number,
  cursorMmY: number,
  binWidth: number,
  binDepth: number,
  shape: CutoutShape,
  rotation: number = 0,
  shiftConstrain: boolean = false,
  altConstrain: boolean = false,
  snapSize?: (mm: number) => number,
  path?: readonly PathPoint[]
): { x: number; y: number; width: number; depth: number } {
  // The editor draws a turn clockwise-positive, `rotatePoint(…, -rotation)`
  // from the shape's own frame, so the cursor goes back by `+rotation`.
  const cx = start.x + start.width / 2;
  const cy = start.y + start.depth / 2;
  const local = rotatePoint(cursorMmX, cursorMmY, cx, cy, rotation);
  const localX = local.x;
  const localY = local.y;

  let { x, y, width, depth } = start;
  const right = x + width;
  const top = y + depth;

  // Resize: adjust edges based on handle direction (in local space)
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');
  const hasE = handle.includes('e');
  const hasW = handle.includes('w');

  if (altConstrain) {
    // Alt+resize: mirror around the original center
    if (hasE || hasW) {
      const halfW = Math.max(MIN_CUTOUT_SIZE / 2, Math.abs(localX - cx));
      width = halfW * 2;
      x = cx - halfW;
    }
    if (hasN || hasS) {
      const halfD = Math.max(MIN_CUTOUT_SIZE / 2, Math.abs(localY - cy));
      depth = halfD * 2;
      y = cy - halfD;
    }
  } else {
    if (hasE) {
      width = Math.max(MIN_CUTOUT_SIZE, localX - x);
    }
    if (hasW) {
      const newX = Math.min(localX, right - MIN_CUTOUT_SIZE);
      width = right - newX;
      x = newX;
    }
    if (hasN) {
      depth = Math.max(MIN_CUTOUT_SIZE, localY - y);
    }
    if (hasS) {
      const newY = Math.min(localY, top - MIN_CUTOUT_SIZE);
      depth = top - newY;
      y = newY;
    }
  }

  // Shift-constrain: preserve aspect ratio
  const aspect = start.width / start.depth;
  let drives: 'width' | 'depth' | null = null;
  if (shiftConstrain && start.width > 0 && start.depth > 0) {
    const isCorner = (hasN || hasS) && (hasE || hasW);
    const isVertical = hasN || hasS;

    if (isCorner) {
      // Use the axis with more change
      const dw = Math.abs(width - start.width);
      const dd = Math.abs(depth - start.depth);
      drives = dw > dd ? 'width' : 'depth';
      if (dw > dd) {
        const newDepth = width / aspect;
        if (hasS) {
          y = top - newDepth;
        }
        depth = newDepth;
      } else {
        const newWidth = depth * aspect;
        if (hasW) {
          x = right - newWidth;
        }
        width = newWidth;
      }
    } else if (isVertical) {
      drives = 'depth';
      const newWidth = depth * aspect;
      x = cx - newWidth / 2;
      width = newWidth;
    } else {
      drives = 'width';
      const newDepth = width / aspect;
      y = cy - newDepth / 2;
      depth = newDepth;
    }
  }

  const keep = (lo: number, size: number, next: number, low: boolean, high: boolean) =>
    keepEdge(lo, size, next, low, high, altConstrain);

  if (snapSize) {
    let w = Math.max(MIN_CUTOUT_SIZE, snapSize(width));
    let d = Math.max(MIN_CUTOUT_SIZE, snapSize(depth));
    // Snapped on its own, the side Shift derives would leave the ratio.
    if (drives === 'width') d = Math.max(MIN_CUTOUT_SIZE, w / aspect);
    if (drives === 'depth') w = Math.max(MIN_CUTOUT_SIZE, d * aspect);
    x = keep(x, width, w, hasW, hasE);
    y = keep(y, depth, d, hasS, hasN);
    width = w;
    depth = d;
  }

  width = Math.max(MIN_CUTOUT_SIZE, width);
  depth = Math.max(MIN_CUTOUT_SIZE, depth);

  if (rotation % 360 !== 0) {
    const place = resizeAnchor(start, handle, rotation, altConstrain);
    // A path is measured by its outline, which a resize scales with its box.
    // The curve itself is scaled at each step: the committed path flattens
    // after its scale, and a curve flattened first samples other points.
    const scalable = path && path.length > 0 && start.width > 0 && start.depth > 0;
    const outlineBounds = (box: StartRect) => {
      const points = scalable
        ? translatePathPoints(
            scalePathPoints(
              path,
              box.width / start.width,
              box.depth / start.depth,
              start.x,
              start.y
            ),
            box.x - start.x,
            box.y - start.y
          )
        : undefined;
      return getRotatedBounds({
        ...box,
        rotation,
        shape,
        ...(points ? { path: points } : {}),
      } as Cutout);
    };
    const inBin = (box: StartRect): boolean => {
      const b = outlineBounds(box);
      return (
        b.minX >= -FIT_EPS_MM &&
        b.minY >= -FIT_EPS_MM &&
        b.maxX <= binWidth + FIT_EPS_MM &&
        b.maxY <= binDepth + FIT_EPS_MM
      );
    };
    const target = place(width, depth);
    if (inBin(target) || !inBin(start))
      return shiftIntoBin(target, outlineBounds(target), binWidth, binDepth);
    // The far edge holds, so a wall stops the growth rather than pushing the
    // shape off it; both sides stop together, which keeps Shift's ratio.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < FIT_STEPS; i++) {
      const mid = (lo + hi) / 2;
      const box = place(
        start.width + mid * (width - start.width),
        start.depth + mid * (depth - start.depth)
      );
      if (inBin(box)) lo = mid;
      else hi = mid;
    }
    return place(
      start.width + lo * (width - start.width),
      start.depth + lo * (depth - start.depth)
    );
  }

  if (x < 0) {
    width += x;
    x = 0;
  }
  if (y < 0) {
    depth += y;
    y = 0;
  }
  if (x + width > binWidth) width = binWidth - x;
  if (y + depth > binDepth) depth = binDepth - y;

  width = Math.max(MIN_CUTOUT_SIZE, width);
  depth = Math.max(MIN_CUTOUT_SIZE, depth);

  return { x, y, width, depth };
}

/** Slide a turned box whose outline (bounded by `b`) crosses a wall back inside the bin. */
function shiftIntoBin(
  box: StartRect,
  b: ReturnType<typeof getRotatedBounds>,
  binWidth: number,
  binDepth: number
): StartRect {
  let { x, y } = box;
  if (b.minX < 0) x -= b.minX;
  if (b.minY < 0) y -= b.minY;
  if (b.maxX > binWidth) x -= b.maxX - binWidth;
  if (b.maxY > binDepth) y -= b.maxY - binDepth;
  return { ...box, x, y };
}

/**
 * Clamp a group drag delta so all cutouts remain within bin bounds.
 */
export function constrainGroupDrag(
  cutouts: readonly Cutout[],
  dx: number,
  dy: number,
  binWidth: number,
  binDepth: number
): { dx: number; dy: number } {
  const bounds = computeRotatedBounds(cutouts);
  return {
    dx: clampToBoardAxis(dx, -bounds.minX, binWidth - bounds.maxX),
    dy: clampToBoardAxis(dy, -bounds.minY, binDepth - bounds.maxY),
  };
}

/**
 * Clamp corner radius to at most half the smaller dimension.
 */
export function clampCornerRadius(radius: number, width: number, depth: number): number {
  return Math.min(radius, Math.min(width, depth) / 2);
}

/** CSS cursor for each resize handle direction */
const RESIZE_CURSORS: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

/**
 * Get the CSS cursor string for a resize handle direction.
 */
export function getResizeCursor(handle: ResizeHandle): string {
  return RESIZE_CURSORS[handle];
}
