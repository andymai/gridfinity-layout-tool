/**
 * Public facade for cutout geometry utilities.
 *
 * The implementation is split across focused modules:
 *   - `geometryCore`       — dependency-free primitives (bounds, rotation, snap)
 *   - `geometryResize`     — resize-handle math + cursor lookup
 *   - `geometryAlignment`  — distribute/center
 *   - `alignmentSnap`      — smart guides and the snap onto them
 *   - `geometryFlips`      — horizontal/vertical flip helpers
 *
 * The siblings import only from `geometryCore` so the facade stays free
 * of circular dependencies — call sites can safely import any symbol
 * from `./geometry` without ESM initialization-order surprises.
 */

export {
  type Bounds,
  SNAP_GRID_SIZE,
  snapToGrid,
  rotatePoint,
  getRotatedBounds,
  clampRotationToBounds,
  getEffectiveBounds,
  computeBounds,
  computeRotatedBounds,
  boardPositionRange,
  clampToBoardAxis,
  clampPosition,
  getEffectiveWidth,
  getEffectiveDepth,
} from './geometryCore';
export {
  MIN_CUTOUT_SIZE,
  calculateCutoutResize,
  constrainGroupDrag,
  resizeAnchor,
  clampCornerRadius,
  getResizeCursor,
  type StartRect,
} from './geometryResize';
export {
  distributeHorizontally,
  distributeVertically,
  centerInBin,
  centerSelectionInBin,
  CENTER_ACTIONS,
  type CenterAxis,
} from './geometryAlignment';
export {
  GUIDE_NEAR_PX,
  GUIDE_SNAP_PX,
  alignmentTargets,
  snapToTargets,
  findAlignmentGuides,
  guidesAt,
  nearestTarget,
  type AlignmentGuide,
  type AlignmentTargets,
  type GuideState,
  type LineGuide,
} from './alignmentSnap';
export { findGapGuides, gapPull, spacingOf, type GapGuide, type Spacing } from './equalGaps';
export {
  flipCutoutHorizontal,
  flipCutoutVertical,
  flipSelectionHorizontal,
  flipSelectionVertical,
} from './geometryFlips';
