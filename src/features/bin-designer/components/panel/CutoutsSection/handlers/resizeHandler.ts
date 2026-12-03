/**
 * Handler for the 'resizing' interaction mode.
 *
 * Manages dead-zone detection, delegating to the geometry-level
 * resize calculation, snapping to the grid and onto other shapes and the bin,
 * clamping to bin bounds, and the guides for the edges that move.
 */

import type { Cutout } from '@/features/bin-designer/types';
import {
  GUIDE_NEAR_PX,
  GUIDE_SNAP_PX,
  alignmentTargets,
  calculateCutoutResize,
  guidesAt,
  resizeAnchor,
  nearestTarget,
  MIN_CUTOUT_SIZE,
} from '../geometry';
import { applyCutoutPreview } from '../cutoutHelpers';
import { cutoutFitsInMask } from '../maskFit';
import { limitResize, resizeField, type Rect } from '../spacingLimit';
import type { InteractionMode } from '../useCutoutInteraction';
import type {
  PointerMoveEvent,
  BinBounds,
  SnapFn,
  PreviewSetters,
  DeadZoneRef,
  GuideOptions,
  SpacingResizeRef,
} from './types';

/** Dead zone in mm before resize starts updating preview. */
const DEAD_ZONE_MM = 0.5;

/** Mode state for resizing, derived from the global InteractionMode union. */
type ResizingMode = Extract<InteractionMode, { type: 'resizing' }>;

const sameRatio = (a: Rect, b: Rect): boolean =>
  Math.abs(a.width * b.depth - a.depth * b.width) <= 1e-6 * a.width * b.depth;

/** The size the keep-apart rule allows this move. Ctrl or ⌘ frees the resize. */
function limitBySpacing(
  mode: ResizingMode,
  event: PointerMoveEvent,
  cutout: Cutout,
  cutouts: readonly Cutout[],
  bounds: BinBounds,
  ref: SpacingResizeRef | undefined,
  to: Rect
): Rect {
  if (!ref || !bounds.spacing) return to;
  if (ref.current?.mode !== mode) {
    const field = resizeField(cutouts, mode.cutoutId, bounds.spacing);
    ref.current = { mode, field, last: mode.startRect };
  }
  const { field, last } = ref.current;
  if (!field || event.noSnap === true) return to;
  const keepAspect = event.shiftKey === true;
  const place = resizeAnchor(mode.startRect, mode.handle, cutout.rotation, event.altKey === true);
  // A side that stopped alone leaves the start's ratio, which Shift holds.
  const from = keepAspect && !sameRatio(last, mode.startRect) ? mode.startRect : last;
  return limitResize(field, from, to, place, keepAspect);
}

/**
 * Compute resize preview for the target cutout.
 */
export function handleResizeMove(
  mode: ResizingMode,
  event: PointerMoveEvent,
  cutouts: readonly Cutout[],
  bounds: BinBounds,
  snap: SnapFn,
  deadZoneRef: DeadZoneRef,
  setters: Pick<PreviewSetters, 'setPreview' | 'setActiveGuides'>,
  guides: GuideOptions,
  spacingRef?: SpacingResizeRef
): void {
  // Dead zone check
  if (!deadZoneRef.current) {
    const cutout = cutouts.find((c) => c.id === mode.cutoutId);
    if (!cutout) return;
    // Use start center as reference
    const cx = mode.startRect.x + mode.startRect.width / 2;
    const cy = mode.startRect.y + mode.startRect.depth / 2;
    const startDist = Math.sqrt(
      (mode.startRect.x + mode.startRect.width - cx) ** 2 +
        (mode.startRect.y + mode.startRect.depth - cy) ** 2
    );
    const curDist = Math.sqrt((event.mmX - cx) ** 2 + (event.mmY - cy) ** 2);
    if (Math.abs(curDist - startDist) < DEAD_ZONE_MM) return;
    deadZoneRef.current = true;
  }

  const cutout = cutouts.find((c) => c.id === mode.cutoutId);
  if (!cutout) return;

  // A handle puts the edge it moves on the cursor, so pulling the cursor onto
  // a target pulls the edge. Only an upright shape's edges run along the
  // board's axes, and Shift's aspect lock moves the other edge too.
  const targets = alignmentTargets(
    cutouts.filter((c) => c.id !== mode.cutoutId),
    bounds.binWidth,
    bounds.binDepth
  );
  const upright = ((cutout.rotation % 360) + 360) % 360 === 0;
  const movesX = mode.handle.includes('e') || mode.handle.includes('w');
  const movesY = mode.handle.includes('n') || mode.handle.includes('s');
  const pulls = guides.snapToShapes && event.noSnap !== true && upright && event.shiftKey !== true;
  const reach = GUIDE_SNAP_PX / guides.zoom;
  const onX = pulls && movesX ? nearestTarget(event.mmX, targets.x, reach) : null;
  const onY = pulls && movesY ? nearestTarget(event.mmY, targets.y, reach) : null;
  // An edge on a target stays there: the grid would pull it off again.
  const snapX = onX === null ? snap : (v: number) => v;
  const snapY = onY === null ? snap : (v: number) => v;

  const resized = calculateCutoutResize(
    mode.startRect,
    mode.handle,
    onX ?? event.mmX,
    onY ?? event.mmY,
    bounds.binWidth,
    bounds.binDepth,
    cutout.shape,
    cutout.rotation,
    event.shiftKey,
    event.altKey,
    // A turned shape's stored box is not where it shows, so its size snaps
    // inside the resize, which keeps the far edge still and the outline in
    // the bin.
    upright ? undefined : snap,
    cutout.path
  );

  // Snap x/y first, then constrain w/d to fit — otherwise snappedW > binWidth
  // (small bins, big snap step) leaves x clamped at 0 with the original
  // snappedW, producing a cutout whose AABB exits the bin.
  const snappedX = Math.max(0, Math.min(snapX(resized.x), bounds.binWidth - MIN_CUTOUT_SIZE));
  const snappedY = Math.max(0, Math.min(snapY(resized.y), bounds.binDepth - MIN_CUTOUT_SIZE));
  const sized = upright
    ? {
        x: snappedX,
        y: snappedY,
        width: Math.max(
          MIN_CUTOUT_SIZE,
          Math.min(snapX(resized.width), bounds.binWidth - snappedX)
        ),
        depth: Math.max(
          MIN_CUTOUT_SIZE,
          Math.min(snapY(resized.depth), bounds.binDepth - snappedY)
        ),
      }
    : resized;
  const nextPatch = limitBySpacing(mode, event, cutout, cutouts, bounds, spacingRef, sized);

  // Polygon mask: hard-reject resizes that would overhang the polygon.
  if (bounds.cellMask && bounds.maskCellSize) {
    const candidate = applyCutoutPreview(cutout, nextPatch);
    if (!cutoutFitsInMask(candidate, bounds.cellMask, bounds.maskCellSize, bounds.meshAssets)) {
      return;
    }
  }

  if (spacingRef?.current) spacingRef.current = { ...spacingRef.current, last: nextPatch };
  setters.setPreview(new Map([[mode.cutoutId, nextPatch]]));

  if (!upright) {
    setters.setActiveGuides([]);
    return;
  }
  const { x, y, width, depth } = nextPatch;
  const moving = (lo: number, hi: number, low: boolean, high: boolean): number[] => {
    if (!low && !high) return [];
    if (event.altKey === true) return [lo, hi];
    return [...(low ? [lo] : []), ...(high ? [hi] : [])];
  };
  setters.setActiveGuides(
    guidesAt(
      {
        x: moving(x, x + width, mode.handle.includes('w'), mode.handle.includes('e')),
        y: moving(y, y + depth, mode.handle.includes('s'), mode.handle.includes('n')),
      },
      targets,
      GUIDE_NEAR_PX / guides.zoom
    )
  );
}
