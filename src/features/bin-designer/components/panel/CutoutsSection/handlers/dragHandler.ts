/**
 * Handler for the 'dragging' interaction mode.
 *
 * Manages dead-zone detection, axis-locking (shift), group constraint,
 * snap-to-grid, snap onto other shapes and the bin, clamping to bin bounds,
 * and alignment guide computation.
 */

import type { Cutout } from '@/features/bin-designer/types';
import {
  GUIDE_NEAR_PX,
  GUIDE_SNAP_PX,
  alignmentTargets,
  boardPositionRange,
  clampToBoardAxis,
  constrainGroupDrag,
  computeRotatedBounds,
  findAlignmentGuides,
  findGapGuides,
  gapPull,
  snapToTargets,
  spacingOf,
} from '../geometry';
import { applyCutoutPreview } from '../cutoutHelpers';
import { cutoutFitsInMask } from '../maskFit';
import { limitMove, spacingField, type Offset } from '../spacingLimit';
import type { InteractionMode } from '../useCutoutInteraction';
import type {
  PointerMoveEvent,
  BinBounds,
  SnapFn,
  PreviewSetters,
  DeadZoneRef,
  GuideOptions,
  SpacingDragRef,
} from './types';

/** Dead zone in mm before drag starts updating preview. */
const DEAD_ZONE_MM = 0.5;

/** Mode state for dragging, derived from the global InteractionMode union. */
type DraggingMode = Extract<InteractionMode, { type: 'dragging' }>;

const closer = (line: number | null, gap: number | null): number | null =>
  gap === null || (line !== null && Math.abs(line) <= Math.abs(gap)) ? line : gap;

/**
 * Where the keep-apart rule lets the selection go this move. Ctrl or ⌘ frees
 * the drag; the rule then takes the selection on from wherever it lands.
 */
function limitBySpacing(
  mode: DraggingMode,
  event: PointerMoveEvent,
  cutouts: readonly Cutout[],
  bounds: BinBounds,
  ref: SpacingDragRef | undefined,
  to: Offset
): Offset {
  if (!ref || !bounds.spacing) return to;
  if (ref.current?.mode !== mode) {
    const moving = new Set(mode.offsets.keys());
    const field = spacingField(cutouts, moving, bounds.spacing);
    ref.current = { mode, field, last: { dx: 0, dy: 0 } };
  }
  const { field, last } = ref.current;
  return field && event.noSnap !== true ? limitMove(field, last, to) : to;
}

/**
 * Compute drag preview positions for all selected cutouts.
 */
export function handleDragMove(
  mode: DraggingMode,
  event: PointerMoveEvent,
  cutouts: readonly Cutout[],
  bounds: BinBounds,
  snap: SnapFn,
  deadZoneRef: DeadZoneRef,
  setters: Pick<PreviewSetters, 'setPreview' | 'setActiveGuides'>,
  guides: GuideOptions,
  spacingRef?: SpacingDragRef
): void {
  // Dead zone check
  if (!deadZoneRef.current) {
    const dist = Math.sqrt((event.mmX - mode.startX) ** 2 + (event.mmY - mode.startY) ** 2);
    if (dist < DEAD_ZONE_MM) return;
    deadZoneRef.current = true;
  }

  // Compute raw deltas
  const rawDx = event.mmX - mode.startX;
  const rawDy = event.mmY - mode.startY;

  // Shift: axis-lock — constrain to dominant axis (Figma-style)
  const lockX = event.shiftKey === true && Math.abs(rawDx) < Math.abs(rawDy);
  const lockY = event.shiftKey === true && !lockX;
  const constrainedDx = lockX ? 0 : rawDx;
  const constrainedDy = lockY ? 0 : rawDy;

  // Snap where the pressed cutout lands and move every member by that same
  // amount. Snapping each member on its own shifts members whose positions sit
  // off the grid differently, so the selection would change shape.
  const anchor = mode.offsets.get(mode.anchorId) ?? { dx: 0, dy: 0 };
  const anchorX = mode.startX + anchor.dx;
  const anchorY = mode.startY + anchor.dy;
  const selectedCutouts = cutouts.filter((c) => mode.offsets.has(c.id));
  const toGrid = event.noSnap === true ? (v: number) => v : snap;
  // A locked axis stays exactly where it is, even off the grid.
  let snappedDx = lockX ? 0 : toGrid(anchorX + constrainedDx) - anchorX;
  let snappedDy = lockY ? 0 : toGrid(anchorY + constrainedDy) - anchorY;

  const stationary = cutouts.filter((c) => !mode.offsets.has(c.id));
  const targets = alignmentTargets(stationary, bounds.binWidth, bounds.binDepth);
  const spacing = spacingOf(stationary, bounds.binWidth, bounds.binDepth);
  // A shape edge or centre, or an equal gap, in reach of the cursor wins over
  // the grid on its axis. Reach is measured before the grid rounds, so a
  // coarse grid cannot step past a target.
  if (guides.snapToShapes && event.noSnap !== true) {
    const start = computeRotatedBounds(selectedCutouts);
    const raw = {
      minX: start.minX + constrainedDx,
      minY: start.minY + constrainedDy,
      maxX: start.maxX + constrainedDx,
      maxY: start.maxY + constrainedDy,
    };
    const reach = GUIDE_SNAP_PX / guides.zoom;
    const pull = snapToTargets(raw, targets, reach, { x: lockX, y: lockY });
    const pullX = closer(pull.dx, lockX ? null : gapPull(raw, spacing, 'x', reach));
    const pullY = closer(pull.dy, lockY ? null : gapPull(raw, spacing, 'y', reach));
    if (pullX !== null) snappedDx = constrainedDx + pullX;
    if (pullY !== null) snappedDy = constrainedDy + pullY;
  }

  const { dx, dy } = limitBySpacing(
    mode,
    event,
    cutouts,
    bounds,
    spacingRef,
    constrainGroupDrag(selectedCutouts, snappedDx, snappedDy, bounds.binWidth, bounds.binDepth)
  );

  const nextPreview = new Map<string, Partial<Cutout>>();
  for (const [id, offset] of mode.offsets) {
    const cutout = cutouts.find((c) => c.id === id);
    if (!cutout) continue;
    const range = boardPositionRange(cutout, bounds.binWidth, bounds.binDepth);
    nextPreview.set(id, {
      x: clampToBoardAxis(mode.startX + dx + offset.dx, range.minX, range.maxX),
      y: clampToBoardAxis(mode.startY + dy + offset.dy, range.minY, range.maxY),
    });
  }

  // Polygon mask: hard-reject moves that would overhang the polygon — preview
  // stays at its last valid state so the drag "sticks" like the bin-bounds clamp.
  if (bounds.cellMask && bounds.maskCellSize) {
    for (const [id, updates] of nextPreview) {
      const orig = cutouts.find((c) => c.id === id);
      if (!orig) continue;
      // Path vertices are absolute and get translated on commit
      // (`commitTransformPreview`), so the candidate has to move them too —
      // otherwise the outline is validated at the position the drag left.
      const candidate = applyCutoutPreview(orig, updates);
      if (!cutoutFitsInMask(candidate, bounds.cellMask, bounds.maskCellSize, bounds.meshAssets)) {
        return;
      }
    }
  }

  if (spacingRef?.current) spacingRef.current = { ...spacingRef.current, last: { dx, dy } };
  setters.setPreview(nextPreview);

  // A path is measured by its points, so they move with the preview's box.
  const movingCutouts = [...nextPreview.entries()]
    .map(([id, updates]) => {
      const orig = cutouts.find((c) => c.id === id);
      return orig ? applyCutoutPreview(orig, updates) : null;
    })
    .filter((c): c is Cutout => c !== null);

  const movingBounds = computeRotatedBounds(movingCutouts);
  setters.setActiveGuides([
    ...findAlignmentGuides(movingBounds, targets, GUIDE_NEAR_PX / guides.zoom),
    ...findGapGuides(movingBounds, spacing),
  ]);
}
