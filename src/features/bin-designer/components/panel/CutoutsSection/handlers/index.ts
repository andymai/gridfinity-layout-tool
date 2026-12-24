/**
 * Barrel export for cutout interaction handlers.
 *
 * Each handler manages pointer-move logic for a single interaction mode,
 * keeping the main hook focused on orchestration.
 */

export { handlePendingPlaceMove } from './pendingPlaceHandler';
export { handleDragMove } from './dragHandler';
export { handleResizeMove } from './resizeHandler';
export { handleRotateMove } from './rotateHandler';
export { handleGroupRotateMove } from './groupRotateHandler';
export { handleGroupScaleMove } from './groupScaleHandler';
export { handleDrawMove } from './drawHandler';
export { cutoutEditorOwnsKey, focusOwnsKeys, handleCutoutKeyDown } from './keyboardHandler';
export type { KeyboardHandlerContext } from './keyboardHandler';
export {
  handlePathDrawingPointerDown,
  handlePathDrawingPointerMove,
  handlePathDrawingPointerUp,
  handlePathDrawingVertexDown,
} from './pathDrawingHandler';
export type {
  PathDrawingMode,
  PathDrawingPreviewState,
  PathDrawingSetters,
} from './pathDrawingHandler';
export {
  handleVertexEditPointerDown,
  handleVertexEditPointerMove,
  handleVertexEditPointerUp,
  handleTransformDown,
  handleVertexDotDown,
  dragSource,
  nearestPoint,
  vertexEditingMode,
} from './pathEditHandler';
export { handleVertexEditKeyDown, pointKindUpdate } from './vertexEditKeys';
export { loadFalloffMm } from './falloffRadiusStorage';
export { countPointEdit, reportPointEdits } from './pointEditStats';
export type { VertexEditMode, VertexEditSetters, SegmentHoverInfo } from './pathEditHandler';

export type {
  PointerMoveEvent,
  BinBounds,
  SnapFn,
  PreviewMap,
  PreviewSetters,
  DeadZoneRef,
} from './types';
