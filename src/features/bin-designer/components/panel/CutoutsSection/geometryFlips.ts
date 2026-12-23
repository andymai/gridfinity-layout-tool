/**
 * Horizontal and vertical flip helpers for individual cutouts and
 * cutout selections.
 *
 * Path-shape cutouts mirror each anchor's coordinate around the
 * appropriate axis center and translate the resulting path so the new
 * AABB matches the group-mirrored position. Rectangle/ellipse cutouts
 * just adjust their rotation.
 */

import type { Cutout, CutoutSplit, PathPoint } from '@/features/bin-designer/types';
import { getPathBounds } from './pathGeometry';
import { mapPathRings, translatePathPoints } from '@/features/bin-designer/utils/pathTransforms';
import { cutoutPatternBounds, selectionVisualBounds } from './cutoutGroups';

/**
 * Mirror a path point's X coordinate around a center, negating X handle components.
 * Handles are NOT swapped because the point array order is preserved.
 */
function mirrorPathPointX(pt: PathPoint, centerX: number): PathPoint {
  return {
    x: 2 * centerX - pt.x,
    y: pt.y,
    handleIn: pt.handleIn ? { dx: -pt.handleIn.dx, dy: pt.handleIn.dy } : null,
    handleOut: pt.handleOut ? { dx: -pt.handleOut.dx, dy: pt.handleOut.dy } : null,
    symmetric: pt.symmetric,
  };
}

/**
 * Mirror a path point's Y coordinate around a center, negating Y handle components.
 * Handles are NOT swapped because the point array order is preserved.
 */
function mirrorPathPointY(pt: PathPoint, centerY: number): PathPoint {
  return {
    x: pt.x,
    y: 2 * centerY - pt.y,
    handleIn: pt.handleIn ? { dx: pt.handleIn.dx, dy: -pt.handleIn.dy } : null,
    handleOut: pt.handleOut ? { dx: pt.handleOut.dx, dy: -pt.handleOut.dy } : null,
    symmetric: pt.symmetric,
  };
}

/**
 * A split line mirrored in the cutout's own frame. A mirror turns left into
 * right, so the ends swap to keep each depth on the half it was cut to.
 */
function mirroredSplit(split: CutoutSplit, axis: 'x' | 'y'): CutoutSplit {
  const m = (p: CutoutSplit['a']) => (axis === 'x' ? { x: -p.x, y: p.y } : { x: p.x, y: -p.y });
  return { ...split, a: m(split.b), b: m(split.a) };
}

const withSplit = (cutout: Cutout, axis: 'x' | 'y'): Partial<Cutout> =>
  cutout.split ? { split: mirroredSplit(cutout.split, axis) } : {};

const MIRRORED_WALL = {
  x: { left: 'right', right: 'left', front: 'front', back: 'back' },
  y: { left: 'left', right: 'right', front: 'back', back: 'front' },
} as const;

/** The bin walls that the pocket opens through, which are named in the bin's frame. */
const withOpenSides = (cutout: Cutout, axis: 'x' | 'y'): Partial<Cutout> =>
  cutout.openSides
    ? {
        openSides: cutout.openSides.map((open) => ({
          ...open,
          side: MIRRORED_WALL[axis][open.side],
        })),
      }
    : {};

/** Scoop edges are in the cutout's own frame, whose x both flips of a non-path shape mirror. */
const withScoopEdges = ({ scoopEdges }: Cutout): Partial<Cutout> =>
  scoopEdges
    ? { scoopEdges: { ...scoopEdges, left: scoopEdges.right, right: scoopEdges.left } }
    : {};

/** Path points are stored before the turn, so a mirror across the bin also turns the other way. */
const mirroredTurn = (cutout: Cutout): Partial<Cutout> =>
  cutout.rotation ? { rotation: (360 - cutout.rotation) % 360 } : {};

/**
 * Flip a cutout horizontally (mirror left↔right).
 *
 * - Rectangle/Circle: `rotation = (360 - rotation) % 360`
 * - Path: Mirror each point's X around bezier-accurate bounding box center,
 *   then recompute `x, y, width, depth` from the new path bounds.
 */
export function flipCutoutHorizontal(cutout: Cutout): Partial<Cutout> {
  if (cutout.shape === 'path' && cutout.path) {
    const bounds = getPathBounds(cutout.path);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const flipped = mapPathRings(cutout, (ring) => ring.map((pt) => mirrorPathPointX(pt, cx)));
    const newBounds = getPathBounds(flipped.path ?? []);
    return {
      ...flipped,
      x: newBounds.minX,
      y: newBounds.minY,
      width: newBounds.maxX - newBounds.minX,
      depth: newBounds.maxY - newBounds.minY,
      ...mirroredTurn(cutout),
      ...withSplit(cutout, 'x'),
      ...withOpenSides(cutout, 'x'),
    };
  }
  return {
    rotation: (360 - cutout.rotation) % 360,
    ...withSplit(cutout, 'x'),
    ...withOpenSides(cutout, 'x'),
    ...withScoopEdges(cutout),
  };
}

/**
 * Flip a cutout vertically (mirror top↔bottom).
 *
 * - Rectangle/Circle: `rotation = (180 - rotation + 360) % 360`
 * - Path: Mirror each point's Y around bezier-accurate bounding box center,
 *   then recompute `x, y, width, depth` from the new path bounds.
 */
export function flipCutoutVertical(cutout: Cutout): Partial<Cutout> {
  if (cutout.shape === 'path' && cutout.path) {
    const bounds = getPathBounds(cutout.path);
    const cy = (bounds.minY + bounds.maxY) / 2;
    const flipped = mapPathRings(cutout, (ring) => ring.map((pt) => mirrorPathPointY(pt, cy)));
    const newBounds = getPathBounds(flipped.path ?? []);
    return {
      ...flipped,
      x: newBounds.minX,
      y: newBounds.minY,
      width: newBounds.maxX - newBounds.minX,
      depth: newBounds.maxY - newBounds.minY,
      ...mirroredTurn(cutout),
      // The lean runs along the pocket's own depth, which this mirror turns over.
      ...(cutout.leanDeg ? { leanDeg: -cutout.leanDeg } : {}),
      ...withSplit(cutout, 'y'),
      ...withOpenSides(cutout, 'y'),
    };
  }
  // On a shape symmetric about its own axes, turning to 180 - θ mirrors its own x.
  return {
    rotation: (180 - cutout.rotation + 360) % 360,
    ...withSplit(cutout, 'x'),
    ...withOpenSides(cutout, 'y'),
    ...withScoopEdges(cutout),
  };
}

/**
 * Compute flip-horizontal updates for a selection of cutouts.
 *
 * For multi-selection, mirrors each cutout's X position around the group center.
 * For single selection, only flips the shape geometry (rotation or path).
 */
export function flipSelectionHorizontal(
  cutouts: readonly Cutout[]
): ReadonlyMap<string, Partial<Cutout>> {
  const updates = new Map<string, Partial<Cutout>>();
  if (cutouts.length > 1) {
    // Mirror each cutout's VISUAL box (rotated silhouette, repeat instances
    // included) about the selection's visual center — the unrotated x/width
    // box drifts a rotated member and parks a repeat's pattern unmirrored.
    const bounds = selectionVisualBounds(cutouts);
    const cx = (bounds.minX + bounds.maxX) / 2;
    for (const cutout of cutouts) {
      const patch = flipCutoutHorizontal(cutout);
      const b = cutoutPatternBounds(cutout);
      const after = cutoutPatternBounds({ ...cutout, ...patch });
      // From the box after the flip: a turned path with no symmetry changes its box.
      const mirroredX = (patch.x ?? cutout.x) + (2 * cx - b.maxX - after.minX);
      if (cutout.shape === 'path' && patch.path) {
        // Path points are absolute — translate them to match the group-mirrored position
        const dx = mirroredX - (patch.x ?? cutout.x);
        updates.set(cutout.id, {
          ...patch,
          x: mirroredX,
          ...mapPathRings(patch, (ring) => translatePathPoints(ring, dx, 0)),
        });
      } else {
        updates.set(cutout.id, { ...patch, x: mirroredX });
      }
    }
  } else {
    for (const cutout of cutouts) {
      updates.set(cutout.id, flipCutoutHorizontal(cutout));
    }
  }
  return updates;
}

/**
 * Compute flip-vertical updates for a selection of cutouts.
 *
 * For multi-selection, mirrors each cutout's Y position around the group center.
 * For single selection, only flips the shape geometry (rotation or path).
 */
export function flipSelectionVertical(
  cutouts: readonly Cutout[]
): ReadonlyMap<string, Partial<Cutout>> {
  const updates = new Map<string, Partial<Cutout>>();
  if (cutouts.length > 1) {
    // Same visual-box mirroring as the horizontal flip, on the Y axis.
    const bounds = selectionVisualBounds(cutouts);
    const cy = (bounds.minY + bounds.maxY) / 2;
    for (const cutout of cutouts) {
      const patch = flipCutoutVertical(cutout);
      const b = cutoutPatternBounds(cutout);
      const after = cutoutPatternBounds({ ...cutout, ...patch });
      const mirroredY = (patch.y ?? cutout.y) + (2 * cy - b.maxY - after.minY);
      if (cutout.shape === 'path' && patch.path) {
        // Path points are absolute — translate them to match the group-mirrored position
        const dy = mirroredY - (patch.y ?? cutout.y);
        updates.set(cutout.id, {
          ...patch,
          y: mirroredY,
          ...mapPathRings(patch, (ring) => translatePathPoints(ring, 0, dy)),
        });
      } else {
        updates.set(cutout.id, { ...patch, y: mirroredY });
      }
    }
  } else {
    for (const cutout of cutouts) {
      updates.set(cutout.id, flipCutoutVertical(cutout));
    }
  }
  return updates;
}
