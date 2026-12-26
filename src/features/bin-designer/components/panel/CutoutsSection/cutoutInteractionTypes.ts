/**
 * Type definitions and shared constants for the cutout interaction state machine.
 *
 * The `InteractionMode` discriminated union drives every pointer/keyboard
 * handler — a single `mode.type` switch produces the entire UX behavior.
 */

import type { RefObject } from 'react';
import type { Cutout, CutoutShape } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MaskCellSize } from './maskFit';
import type { PathDrawingMode, VertexEditMode } from './handlers';
import type { StartRect } from './geometry';
import type { RulerMeasurement } from './handlers/rulerHandler';
import type { SpacingRule } from './spacingLimit';

/** Direction for resize handles */
export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/** Default sizes for click-to-place (mm) */
export const DEFAULT_RECT_SIZE = 20;
export const DEFAULT_CIRCLE_SIZE = 15;
/** Across-flats for a click-placed polygon (≈ a chunky 1/2" socket / large hex bit). */
export const DEFAULT_POLYGON_ACROSS_FLATS = 14;
/** Click-placed slot is an oblong capsule, not a square (which would render round). */
export const DEFAULT_SLOT_WIDTH = 30;
export const DEFAULT_SLOT_DEPTH = 12;
/** Click-placed trapezoid: a short chisel blade, longer than it is wide. */
export const DEFAULT_TRAPEZOID_WIDTH = 20;
export const DEFAULT_TRAPEZOID_DEPTH = 40;

/** Paste offset in mm — each successive paste shifts by this amount */
export const PASTE_OFFSET = 2;

export type InteractionMode =
  | { readonly type: 'idle' }
  | { readonly type: 'placing'; readonly shape: CutoutShape }
  | {
      readonly type: 'pending-place';
      readonly shape: CutoutShape;
      readonly startMmX: number;
      readonly startMmY: number;
    }
  | {
      readonly type: 'drawing';
      readonly shape: CutoutShape;
      readonly startMmX: number;
      readonly startMmY: number;
    }
  | {
      readonly type: 'dragging';
      readonly startX: number;
      readonly startY: number;
      /** The pressed cutout, or its Alt-drag clone: the one the drag snaps to the grid. */
      readonly anchorId: string;
      readonly offsets: ReadonlyMap<string, { readonly dx: number; readonly dy: number }>;
    }
  | {
      readonly type: 'dragging-label';
      readonly cutoutId: string;
      readonly startMmX: number;
      readonly startMmY: number;
      readonly startOffsetX: number;
      readonly startOffsetY: number;
    }
  | {
      readonly type: 'resizing';
      readonly cutoutId: string;
      readonly handle: ResizeHandle;
      readonly startRect: StartRect;
    }
  | {
      readonly type: 'rotating';
      readonly cutoutId: string;
      readonly startAngle: number;
      readonly initialRotation: number;
    }
  | {
      readonly type: 'group-rotating';
      readonly startAngle: number;
      readonly center: { readonly x: number; readonly y: number };
      readonly initialStates: ReadonlyMap<
        string,
        { readonly x: number; readonly y: number; readonly rotation: number }
      >;
    }
  | {
      readonly type: 'group-scaling';
      readonly startDist: number;
      readonly center: { readonly x: number; readonly y: number };
      readonly initialStates: ReadonlyMap<
        string,
        {
          readonly x: number;
          readonly y: number;
          readonly width: number;
          readonly depth: number;
        }
      >;
    }
  | { readonly type: 'marquee'; readonly startX: number; readonly startY: number }
  | PathDrawingMode
  | VertexEditMode
  | {
      readonly type: 'ruler-ready';
      /** Set while drawing the line that splits this cutout, rather than measuring. */
      readonly splitId?: string;
    }
  | {
      readonly type: 'measuring';
      readonly startX: number;
      readonly startY: number;
      /** When true, return to ruler-ready on pointer up; otherwise return to idle (Shift+drag) */
      readonly sticky: boolean;
      readonly splitId?: string;
    };

/** Preview overrides applied during drag/resize for visual feedback */
export type PreviewMap = ReadonlyMap<string, Partial<Cutout>>;

export interface UseCutoutInteractionOptions {
  readonly cutouts: readonly Cutout[];
  readonly onUpdate: (id: string, updates: Partial<Cutout>) => void;
  readonly onRemove: (id: string) => void;
  readonly onAdd: (cutout: Cutout) => boolean;
  /** The board refused a shape the user placed or drew, so it can say why. */
  readonly onAddRefused?: () => void;
  /** Makes the copies of one duplicate or paste one undo step. */
  readonly transaction?: { readonly start: () => void; readonly commit: () => void };
  readonly onGroup?: (cutoutIds: readonly string[]) => void;
  readonly onUngroup?: (cutoutIds: readonly string[]) => void;
  /** Ctrl+Shift+D: create a repeat from the selection, or merge a pattern. */
  readonly onMakeRepeat?: () => void;
  readonly onUpdateBatch?: (updates: ReadonlyMap<string, Partial<Cutout>>) => void;
  readonly onRemoveBatch?: (ids: readonly string[]) => void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly onLock?: (ids: readonly string[]) => void;
  readonly onUnlock?: (ids: readonly string[]) => void;
  /** A line drawn across the cutout `splitId` names, as world points (mm). */
  readonly onSplitLine?: (cutoutId: string, line: RulerMeasurement) => void;
  readonly onImportSvg?: () => void;
  readonly onImportStl?: () => void;
  /** The shapes this board takes, for its tool keys. Every shape when absent. */
  readonly shapes?: readonly CutoutShape[];
  /** The board, whose keys are off while it is locked. */
  readonly scope?: RefObject<HTMLElement | null>;
  readonly binWidth: number;
  readonly binDepth: number;
  readonly gridSize?: number;
  /** Non-rectangular footprint mask — when present, rejects placements outside the polygon. */
  readonly cellMask?: CellMask;
  /** Mm per mask cell. Required alongside cellMask; X/Y differ on non-square bins. */
  readonly maskCellSize?: MaskCellSize;
  /** Mesh imprint silhouettes, so `mesh` cutouts validate against their outline
   *  rather than their footprint box on a custom footprint. */
  readonly meshAssets?: Readonly<Record<string, MeshAssetEntry>>;
  /** The keep-apart rule a drag or nudge stops at; absent on a lid. */
  readonly spacing?: SpacingRule;
}
