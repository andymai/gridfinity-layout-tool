/**
 * Shared types for cutout interaction handlers.
 *
 * Each pointer-move handler receives a focused context containing only
 * the state and callbacks it needs, keeping handlers decoupled from the
 * full hook state.
 */

import type { Cutout, CutoutShape } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { CellMask } from '@/shared/utils/cellMask';
import type { AlignmentGuide } from '../geometry';
import type { MaskCellSize } from '../maskFit';
import type { Offset, Rect, ResizeField, SpacingField, SpacingRule } from '../spacingLimit';
import type { InteractionMode } from '../useCutoutInteraction';

// ── Pointer event context shared by all move handlers ────────────────────────

/** Current cursor position and modifier keys, passed to every move handler. */
export interface PointerMoveEvent {
  readonly mmX: number;
  readonly mmY: number;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  /** Ctrl or ⌘ held: this move skips every snap, to the grid and to shapes. */
  readonly noSnap?: boolean;
}

// ── Bin dimensions & snapping ────────────────────────────────────────────────

/** Bin boundary dimensions needed for clamping and constraint. */
export interface BinBounds {
  readonly binWidth: number;
  readonly binDepth: number;
  /** Present only when the bin has a non-rectangular (custom) footprint. */
  readonly cellMask?: CellMask;
  /** Mm per mask cell. Required alongside cellMask; separate X/Y for non-square bins. */
  readonly maskCellSize?: MaskCellSize;
  /** Mesh imprint silhouettes, so `mesh` cutouts validate against their outline
   *  rather than their footprint box on a custom footprint. */
  readonly meshAssets?: Readonly<Record<string, MeshAssetEntry>>;
  /** The keep-apart rule a move stops at; absent where it does not apply, as on a lid. */
  readonly spacing?: SpacingRule;
}

/** Snap function that respects the current snap-enabled state. */
export type SnapFn = (v: number) => number;

export interface GuideOptions {
  /** Screen pixels per mm, so the guide and snap reach stay the same on screen. */
  readonly zoom: number;
  readonly snapToShapes: boolean;
}

// ── Preview / guide setters ──────────────────────────────────────────────────

/** Map of cutout ID to partial updates shown during interaction. */
export type PreviewMap = ReadonlyMap<string, Partial<Cutout>>;

/** Callbacks the handlers use to push visual feedback into React state. */
export interface PreviewSetters {
  readonly setPreview: (preview: PreviewMap) => void;
  readonly setActiveGuides: (guides: AlignmentGuide[]) => void;
  readonly setDrawingPreview: (
    preview: {
      x: number;
      y: number;
      width: number;
      depth: number;
      shape: CutoutShape;
      rotation?: number;
    } | null
  ) => void;
}

// ── Dead-zone ref ────────────────────────────────────────────────────────────

/** Mutable ref tracking whether the dead zone has been exceeded. */
export interface DeadZoneRef {
  current: boolean;
}

/** What limits the drag under way, built on its first move, and where it last let it go. */
export interface SpacingDrag {
  readonly mode: object;
  readonly field: SpacingField | null;
  readonly last: Offset;
}

export interface SpacingDragRef {
  current: SpacingDrag | null;
}

/** What limits the resize under way, built on its first move, and the size it last allowed. */
export interface SpacingResize {
  readonly mode: object;
  readonly field: ResizeField | null;
  readonly last: Rect;
}

export interface SpacingResizeRef {
  current: SpacingResize | null;
}

// ── Mode transition ──────────────────────────────────────────────────────────

export type { InteractionMode } from '../useCutoutInteraction';

/** Callback to transition the interaction state machine. */
export type SetModeFn = (mode: InteractionMode) => void;
