/**
 * WebGL canvas for rendering cutout shapes via Three.js + R3F.
 *
 * Replaces the SVG CutoutCanvas. Receives all data and callbacks as props —
 * no store access. Used by both the sidebar CutoutEditor and the full CutoutWorkspace.
 *
 * World coordinates: mm, Y-up. No SVG Y-inversion needed.
 */

import { useCallback, useMemo, type ReactNode, type RefObject } from 'react';
import { useCutoutSelection } from '@/features/bin-designer/store';
import { Canvas } from '@react-three/fiber';
import type { RootState } from '@react-three/fiber';
// Side-effect: must run before any <Text> mounts under this Canvas.
import '@/shared/webgl/configureTroikaText';
import { detectWebGL, WebGLErrorBoundary, WebGLFallback } from '@/shared/webgl';
import type {
  Cutout,
  CutoutShape as CutoutShapeType,
  CutoutTarget,
  PathPoint,
} from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';
import type { LidCutoutWindow } from '@/shared/utils/lidCutoutPlan';
import type { TaperBandSides } from '@/shared/utils/binDimensions';
import type { CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import type { ResizeHandle, InteractionMode, PreviewMap } from '../useCutoutInteraction';
import type { FitCue } from '../cutoutSectionVisibility';
import type { SegmentHoverInfo } from '../handlers';
import type { RulerMeasurement } from '../handlers/rulerHandler';
import type { Rect } from '../handlers/pointEdits';
import type { TransformHandle } from '../handlers/pointTransform';
import type { AlignmentGuide } from '../geometry';
import { selectionVisualBounds } from '../cutoutGroups';
import { usePreviewColor } from '@/features/bin-designer/hooks/usePreviewColor';
import { SceneContent } from './SceneContent';
import { GhostPockets3D } from './GhostPockets3D';
import type { GhostMarks } from './ghostPocketMarks';
import { ShapeToneContext } from './shapeInteraction';

interface DrawingPreview {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly shape: CutoutShapeType;
  readonly rotation?: number;
}

export interface CutoutCanvas3DProps {
  readonly cutouts: readonly Cutout[];
  readonly binWidth: number;
  readonly binDepth: number;
  /** Non-rectangular footprint mask — when present the background renders the polygon shape. */
  readonly cellMask?: CellMask;
  /** Per-side strip a full-depth cutout is trimmed out of; null when untapered. */
  readonly taperBand?: TaperBandSides | null;
  /** The bin's fill, which sets how deep a pocket cuts and so where it opens; absent on the lid. */
  readonly depthFrame?: CutoutDepthFrame;
  /**
   * Another part's footprint, drawn faintly under the board purely so the user can
   * line shapes up with it. Set when the editor is on the LID, whose window is a
   * different frame from the bin's interior. Absent on the bin's own board.
   */
  readonly referenceOutline?: { readonly width: number; readonly depth: number } | null;
  /** The lid's board, when that is what is being drawn on: rounded, with magnet keep-outs. */
  readonly lidWindow?: LidCutoutWindow | null;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly selection: ReadonlySet<string>;
  /** Cutouts stranded past the board edge — framed with a red warning outline. */
  readonly offBoardIds?: ReadonlySet<string>;
  /** Placed copies a pocket check names, framed dashed. */
  readonly issueInstanceIds?: ReadonlySet<string>;
  readonly preview: PreviewMap;
  readonly mode: InteractionMode;
  readonly drawingPreview: DrawingPreview | null;
  readonly pathDrawingPreview: {
    readonly points: readonly PathPoint[];
    readonly cursorX: number;
    readonly cursorY: number;
    readonly canClose: boolean;
  } | null;
  readonly activeGuides: readonly AlignmentGuide[];
  readonly marquee: { x: number; y: number; w: number; h: number } | null;
  // Interaction callbacks — receive world-space mm coordinates directly
  readonly onBackgroundPointerDown: (
    worldX: number,
    worldY: number,
    nativeEvent: PointerEvent
  ) => void;
  readonly onPointerMove: (worldX: number, worldY: number, nativeEvent: PointerEvent) => void;
  readonly onPointerUp: () => void;
  // Shape callbacks
  readonly onSelectCutout: (id: string, additive: boolean) => void;
  readonly onDoubleClickCutout: (id: string) => void;
  readonly onDragStart?: (id: string, mmX: number, mmY: number, altKey?: boolean) => void;
  readonly onLabelDragStart?: (id: string, mmX: number, mmY: number) => void;
  readonly onResizeStart: (id: string, handle: ResizeHandle, mmX: number, mmY: number) => void;
  readonly onRotateStart: (id: string, startAngle: number) => void;
  readonly onGroupRotateStart: (startAngle: number) => void;
  readonly onGroupScaleStart: (mmX: number, mmY: number) => void;
  readonly segmentHover?: SegmentHoverInfo | null;
  readonly onPathDrawingVertexDown?: (index: number, mmX: number, mmY: number) => void;
  readonly onVertexPointDown?: (
    index: number,
    mmX: number,
    mmY: number,
    ring?: number,
    shiftKey?: boolean
  ) => void;
  /** A press on a corner or the turn dot of the box around several selected points. */
  readonly onVertexTransformDown?: (
    handle: TransformHandle,
    box: Rect,
    mmX: number,
    mmY: number,
    shiftKey: boolean
  ) => void;
  readonly onVertexHandleDown?: (
    index: number,
    handleType: 'in' | 'out',
    mmX: number,
    mmY: number,
    ring?: number
  ) => void;
  /** Externally-managed camera zoom (workspace mode). When provided, the R3F camera syncs to this value. */
  readonly externalZoom?: number;
  /** Externally-managed camera center (workspace mode). When provided, the R3F camera syncs to this position. */
  readonly externalCameraCenter?: { x: number; y: number };
  /** Active ruler measurement to render */
  readonly rulerMeasurement?: RulerMeasurement | null;
  /** Kept at the camera zoom, for the snap reaches of the ruler and the guides. */
  readonly zoomRef?: RefObject<number>;
  /** Drawn inside the scene, above the board: the library ghost while an item is placed. */
  readonly sceneOverlay?: ReactNode;
  /** Active insertion-fit cue to draw on the single-selected cutout. */
  readonly fitCue?: FitCue;
  /** A proposed change's pockets, drawn over the board without touching the design. */
  readonly ghostMarks?: GhostMarks | null;
  /** The board on screen, so the ghosts of one never fade out over the other. */
  readonly board?: CutoutTarget;
  readonly onWebGLUnavailable?: () => void;
}

export function CutoutCanvas3D({
  cutouts,
  binWidth,
  binDepth,
  cellMask,
  taperBand,
  depthFrame,
  referenceOutline,
  lidWindow,
  canvasWidth,
  canvasHeight,
  selection,
  offBoardIds,
  issueInstanceIds,
  preview,
  mode,
  drawingPreview,
  fitCue,
  pathDrawingPreview,
  activeGuides,
  marquee,
  onBackgroundPointerDown,
  onPointerMove,
  onPointerUp,
  onSelectCutout,
  onDoubleClickCutout,
  onDragStart,
  onLabelDragStart,
  onResizeStart,
  onRotateStart,
  onGroupRotateStart,
  onGroupScaleStart,
  segmentHover,
  onPathDrawingVertexDown,
  onVertexPointDown,
  onVertexHandleDown,
  onVertexTransformDown,
  externalZoom,
  externalCameraCenter,
  rulerMeasurement,
  zoomRef,
  sceneOverlay,
  ghostMarks = null,
  board = 'bin',
  onWebGLUnavailable,
}: CutoutCanvas3DProps) {
  const groupContext = useCutoutSelection((state) => state.groupContext);
  const binColor = usePreviewColor();
  const isDragging = mode.type === 'dragging';
  const isResizing = mode.type === 'resizing';
  const isInteracting =
    isDragging ||
    isResizing ||
    mode.type === 'rotating' ||
    mode.type === 'group-rotating' ||
    mode.type === 'group-scaling';

  // Determine cursor style based on interaction mode
  const cursorStyle = useMemo(() => {
    if (
      mode.type === 'placing' ||
      mode.type === 'pending-place' ||
      mode.type === 'drawing' ||
      mode.type === 'path-drawing' ||
      mode.type === 'ruler-ready' ||
      mode.type === 'measuring'
    ) {
      return 'crosshair';
    }
    if (mode.type === 'dragging') {
      return 'move';
    }
    if (mode.type === 'resizing') {
      const handle = mode.handle;
      if (handle === 'nw' || handle === 'se') return 'nwse-resize';
      if (handle === 'ne' || handle === 'sw') return 'nesw-resize';
      if (handle === 'n' || handle === 's') return 'ns-resize';
      // Remaining handles are 'e' or 'w'
      return 'ew-resize';
    }
    if (mode.type === 'rotating' || mode.type === 'group-rotating') {
      return 'grabbing';
    }
    if (mode.type === 'group-scaling') {
      return 'nwse-resize';
    }
    if (mode.type === 'vertex-editing' && segmentHover) {
      return 'copy'; // Plus cursor indicating "add point here"
    }
    return 'default';
  }, [mode, segmentHover]);

  // Memoize dragStart ref so CutoutShapeMesh (React.memo) doesn't re-render on mode changes
  const memoizedDragStart = useMemo(
    () => (mode.type === 'idle' ? onDragStart : undefined),
    [mode.type, onDragStart]
  );

  // Labels are grabbable only from idle, mirroring body-drag gating above.
  const memoizedLabelDragStart = useMemo(
    () => (mode.type === 'idle' ? onLabelDragStart : undefined),
    [mode.type, onLabelDragStart]
  );

  const selectedCutout =
    selection.size === 1 ? (cutouts.find((c) => selection.has(c.id)) ?? null) : null;

  // Tooltip info from mode and preview
  const tooltipInfo = useMemo(() => {
    if (mode.type === 'dragging' && preview.size > 0) {
      const [firstId, firstUpdates] = [...preview.entries()][0];
      const orig = cutouts.find((c) => c.id === firstId);
      if (!orig) return null;
      const effective = { ...orig, ...firstUpdates };
      return {
        type: 'drag' as const,
        x: effective.x,
        y: effective.y,
        worldX: effective.x + 3,
        worldY: effective.y + 3,
      };
    }
    if (mode.type === 'resizing' && preview.size > 0) {
      const [id, updates] = [...preview.entries()][0];
      const orig = cutouts.find((c) => c.id === id);
      if (!orig) return null;
      const effective = { ...orig, ...updates };
      return {
        type: 'resize' as const,
        width: effective.width,
        depth: effective.depth,
        worldX: effective.x + effective.width + 2,
        worldY: effective.y + effective.depth,
      };
    }
    return null;
  }, [mode, preview, cutouts]);

  // Group bounding box for multi-selection
  const groupBounds = useMemo(() => {
    if (selection.size < 2 || isDragging || isResizing || mode.type === 'rotating') return null;
    const selectedCutouts = cutouts.filter((c) => selection.has(c.id));
    if (selectedCutouts.length < 2) return null;
    const bounds = selectionVisualBounds(selectedCutouts);
    return {
      id: '__group__' as const,
      shape: 'rectangle' as const,
      x: bounds.minX,
      y: bounds.minY,
      width: bounds.maxX - bounds.minX,
      depth: bounds.maxY - bounds.minY,
      cutDepth: 0,
      topOffset: 0,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
  }, [selection, cutouts, isDragging, isResizing, mode.type]);

  // Marquee in mm world coords
  const marqueeWorld = useMemo(() => {
    if (!marquee || Math.abs(marquee.w) + Math.abs(marquee.h) <= 2) return null;
    return { x: marquee.x, y: marquee.y, width: marquee.w, depth: marquee.h };
  }, [marquee]);

  // Compute camera zoom to fit bin in canvas (default for sidebar mode)
  const defaultZoom = Math.min(canvasWidth / binWidth, canvasHeight / binDepth) * 0.84;

  // Set camera lookAt straight down on creation so the view isn't tilted
  const handleCreated = useCallback(
    (state: RootState) => {
      const cam = state.camera;
      cam.lookAt(binWidth / 2, binDepth / 2, 0);
      cam.updateProjectionMatrix();
      state.invalidate();
      // The browser clears the board when it gives a lost context back.
      state.gl.domElement.addEventListener('webglcontextrestored', () => state.invalidate());
    },
    [binWidth, binDepth]
  );

  if (!detectWebGL().available) {
    return (
      <div style={{ width: canvasWidth, height: canvasHeight }}>
        <WebGLFallback />
      </div>
    );
  }

  return (
    <WebGLErrorBoundary onFallback={onWebGLUnavailable}>
      <Canvas
        orthographic
        frameloop="demand"
        style={{ width: canvasWidth, height: canvasHeight, cursor: cursorStyle }}
        camera={{
          position: [binWidth / 2, binDepth / 2, 100],
          zoom: defaultZoom,
          near: 0.1,
          far: 1000,
        }}
        gl={{ antialias: true, stencil: true }}
        onCreated={handleCreated}
        onContextMenu={(e) => e.preventDefault()}
      >
        <ShapeToneContext.Provider value={board === 'raised' ? 'raised' : 'cut'}>
          <SceneContent
            cutouts={cutouts}
            binWidth={binWidth}
            binDepth={binDepth}
            cellMask={cellMask}
            taperBand={taperBand}
            depthFrame={depthFrame}
            referenceOutline={referenceOutline}
            lidWindow={lidWindow}
            binColor={binColor}
            groupContext={groupContext}
            selection={selection}
            offBoardIds={offBoardIds}
            issueInstanceIds={issueInstanceIds}
            preview={preview}
            mode={mode}
            isDragging={isDragging}
            isInteracting={isInteracting}
            memoizedDragStart={memoizedDragStart}
            onLabelDragStart={memoizedLabelDragStart}
            selectedCutout={selectedCutout}
            tooltipInfo={tooltipInfo}
            groupBounds={groupBounds}
            drawingPreview={drawingPreview}
            fitCue={fitCue}
            pathDrawingPreview={pathDrawingPreview}
            activeGuides={activeGuides}
            marqueeWorld={marqueeWorld}
            onBackgroundPointerDown={onBackgroundPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onSelectCutout={onSelectCutout}
            onDoubleClickCutout={onDoubleClickCutout}
            onResizeStart={onResizeStart}
            onRotateStart={onRotateStart}
            onGroupRotateStart={onGroupRotateStart}
            onGroupScaleStart={onGroupScaleStart}
            segmentHover={segmentHover}
            onPathDrawingVertexDown={onPathDrawingVertexDown}
            onVertexPointDown={onVertexPointDown}
            onVertexHandleDown={onVertexHandleDown}
            onVertexTransformDown={onVertexTransformDown}
            externalZoom={externalZoom}
            externalCameraCenter={externalCameraCenter}
            rulerMeasurement={rulerMeasurement}
            zoomRef={zoomRef}
          />
          <GhostPockets3D marks={ghostMarks} board={board} boardColour={binColor} />
          {sceneOverlay}
        </ShapeToneContext.Provider>
      </Canvas>
    </WebGLErrorBoundary>
  );
}
