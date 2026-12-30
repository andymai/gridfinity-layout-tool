/**
 * Ephemeral page state for the standalone baseplate page.
 *
 * Tracks WASM worker status, generation progress, the current mesh result,
 * and split tiling state for multi-piece baseplates.
 * This store is NOT persisted - it resets when the page unmounts.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { BaseplateTiling, DedupStats } from '../types/tiling';
import type { ExportFileNameConfig, MarginPiece } from '@/shared/types/bin';
import type { StoredBaseplateParams } from '@/core/types';
import type { WasmStatus } from '@/shared/generation/engineIssue';
import type { PlatePartKey, PlateZoneKey } from '../utils/plateParts';
import { pieceKey, pieceLabelOf, zoneOf } from '../utils/plateParts';

type GenerationStatus = 'idle' | 'generating' | 'complete' | 'error';

export type MeshSource = 'preview' | 'live';

const hasMesh = (state: {
  readonly pieceMeshes: readonly unknown[];
  readonly generation: { readonly mesh: MeshResult | null };
}): boolean => state.pieceMeshes.length > 0 || (state.generation.mesh?.vertices ?? null) !== null;

/** View mode for split baseplates: assembled (no gaps) or exploded (gaps between pieces). */
export type SplitViewMode = 'assembled' | 'exploded';

interface MeshResult {
  readonly vertices: Float32Array | null;
  readonly normals: Float32Array | null;
  readonly indices: Uint32Array | null;
  readonly edgeVertices: Float32Array | null;
  readonly error: string | null;
  readonly timingMs: number;
}

/**
 * Seated snap-clip connector mesh, generated once by the worker (the exact
 * socket-relieved part) and seated at every seam junction by the preview.
 */
export interface ConnectorKeyMesh {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly triangleCount: number;
}

/** A generated mesh for a single piece in a split baseplate. */
export interface PieceMeshEntry {
  readonly label: string;
  readonly col: number;
  readonly row: number;
  readonly mesh: MeshResult;
  /** Grid offset in units from left edge */
  readonly offsetX: number;
  /** Grid offset in units from front edge */
  readonly offsetY: number;
  /** Piece width in grid units */
  readonly widthUnits: number;
  /** Piece depth in grid units */
  readonly depthUnits: number;
  /**
   * Rotation (0 or 180 degrees) applied around the piece center when placing
   * the mesh. Always 0 unless `preferIdenticalPieces` is on and this piece
   * shares its canonical mesh with another (180°-rotated) piece in the tiling.
   */
  readonly placementRotationDeg: 0 | 180;
}

/**
 * A generated detached margin rail. The mesh is centered at the
 * origin; the preview positions it by `worldOffsetMm` (mm, plate-centered frame)
 * — unlike `PieceMeshEntry`, which positions by grid-unit offsets.
 */
export interface MarginMeshEntry {
  readonly id: string;
  readonly side: MarginPiece['side'];
  readonly mesh: MeshResult;
  readonly worldOffsetMm: { readonly x: number; readonly y: number };
  readonly lengthMm: number;
  readonly bandThicknessMm: number;
  /** Adjacent body piece col/row — drives exploded-view offset (matches pieces). */
  readonly col: number;
  readonly row: number;
}

interface BaseplatePageState {
  generation: {
    status: GenerationStatus;
    mesh: MeshResult | null;
    epoch: number;
  };
  wasmStatus: WasmStatus;

  /** Split tiling plan (null if not yet computed) */
  tiling: BaseplateTiling | null;
  /** Generated meshes for each piece when split */
  pieceMeshes: readonly PieceMeshEntry[];
  /** Generated meshes for detached margin rails (empty unless detachMargins) */
  marginMeshes: readonly MarginMeshEntry[];
  /** The mesh on screen leaves out detail that the draft kernel would draw. */
  showsStandIn: boolean;
  /** The plate on screen was drawn with pop-out holes, whatever the settings say now. */
  showsPopOutHoles: boolean;
  connectorKeyMesh: ConnectorKeyMesh | null;
  /** View mode for split preview */
  splitViewMode: SplitViewMode;
  /** Progress for multi-piece generation: null when not splitting */
  splitProgress: { current: number; total: number } | null;
  /** Deduplication statistics for current split generation */
  dedupStats: DedupStats | null;

  /** Currently hovered piece label (e.g. "A1"), synced between panel and 3D */
  hoveredPieceLabel: string | null;
  /** Currently selected (sticky) piece label */
  selectedPieceLabel: string | null;
  /** The part under the pointer or selected, where that is not a piece. Use `hoveredPart` and `selectedPart`. */
  hoveredZone: PlateZoneKey | null;
  selectedZone: PlateZoneKey | null;
  /** The parts of the settings that the mouse rests on in the panel. */
  litParts: readonly PlatePartKey[];

  /** Whether the export dialog is open */
  exportDialogOpen: boolean;
  /** Export filename configuration */
  exportFileNameConfig: ExportFileNameConfig;
  /** Whether a plate larger than the bed exports as pieces. */
  splitExport: boolean;
  /** Whether a split plate exports as one project file where the format allows it. */
  projectExport: boolean;
  /** Progress for multi-piece export: null when not exporting */
  exportProgress: { current: number; total: number } | null;
  /**
   * Settings that Ask AI proposes and the reader has not applied yet. While
   * set, the plate builds and the panel reads from them, the layout keeps its
   * own, and export waits: nothing that the reader saves may come from them.
   */
  previewParams: StoredBaseplateParams | null;
  /**
   * A proposed grid shift (mm), under the same rules as `previewParams`. The
   * live shift lives on the layout's drawer, which keeps its own.
   */
  previewGridShift: PreviewGridShift | null;
  previewLowProfile: boolean | null;
  /** The proposal gives the drawer another size, so it holds only for the drawer as it is. */
  previewResizesDrawer: boolean;
  /**
   * Which settings built the mesh on screen. A build that fails keeps the last
   * mesh, so after a preview the plate can still show it: a thumbnail capture
   * runs only on a mesh of the layout's own settings.
   */
  meshSource: MeshSource | null;
  /** The settings that the build running now reads. */
  buildSource: MeshSource;
  /**
   * The message of the last build when it failed but the page kept the plate
   * that was on screen. The status then reads complete, so only this says that
   * the plate is not of the current settings.
   */
  keptFailure: string | null;

  setGenerationStatus: (status: GenerationStatus) => void;
  setGenerationResult: (result: MeshResult) => void;
  /** A build failed, and the plate that was on screen stays: the status reads complete. */
  keepPlateAfterFailure: (message: string) => void;
  setWasmStatus: (status: WasmStatus) => void;
  bumpEpoch: () => void;
  setTiling: (tiling: BaseplateTiling | null) => void;
  setPieceMeshes: (meshes: readonly PieceMeshEntry[]) => void;
  setMarginMeshes: (meshes: readonly MarginMeshEntry[]) => void;
  setConnectorKeyMesh: (mesh: ConnectorKeyMesh | null) => void;
  setSplitViewMode: (mode: SplitViewMode) => void;
  setSplitProgress: (progress: { current: number; total: number } | null) => void;
  setHoveredPieceLabel: (label: string | null) => void;
  setSelectedPieceLabel: (label: string | null) => void;
  setHoveredPart: (key: PlatePartKey | null) => void;
  setSelectedPart: (key: PlatePartKey | null) => void;
  setLitParts: (keys: readonly PlatePartKey[]) => void;
  setExportDialogOpen: (open: boolean) => void;
  setExportFileNameConfig: (config: ExportFileNameConfig) => void;
  setSplitExport: (split: boolean) => void;
  setProjectExport: (project: boolean) => void;
  setExportProgress: (progress: { current: number; total: number } | null) => void;
  setDedupStats: (stats: DedupStats | null) => void;
  setPreviewParams: (params: StoredBaseplateParams | null) => void;
  setPreview: (
    params: StoredBaseplateParams | null,
    gridShift: PreviewGridShift | null,
    lowProfile?: boolean | null,
    resizesDrawer?: boolean
  ) => void;
  clearPreview: () => void;
}

type PickedPart = Pick<
  BaseplatePageState,
  'hoveredPieceLabel' | 'hoveredZone' | 'selectedPieceLabel' | 'selectedZone'
>;

export const hoveredPart = (state: PickedPart): PlatePartKey | null =>
  state.hoveredPieceLabel === null ? state.hoveredZone : pieceKey(state.hoveredPieceLabel);
export const selectedPart = (state: PickedPart): PlatePartKey | null =>
  state.selectedPieceLabel === null ? state.selectedZone : pieceKey(state.selectedPieceLabel);

const pieceOrZone = (
  key: PlatePartKey | null
): { readonly label: string | null; readonly zone: PlateZoneKey | null } => ({
  label: key && pieceLabelOf(key),
  zone: key && zoneOf(key),
});

const splitPieces = (tiling: BaseplateTiling | null) => (tiling?.isSplit ? tiling.pieces : []);

/** A rebuild has the same pieces, mostly, so only a piece that is gone is let go. */
function keepPicksOn(state: PickedPart, pieces: readonly { readonly label: string }[]): void {
  const has = (label: string | null): boolean => pieces.some((piece) => piece.label === label);
  if (!has(state.hoveredPieceLabel)) state.hoveredPieceLabel = null;
  if (!has(state.selectedPieceLabel)) state.selectedPieceLabel = null;
}

export interface PreviewGridShift {
  readonly x: number;
  readonly y: number;
}

export const isPreviewShowing = (state: {
  readonly previewParams: StoredBaseplateParams | null;
  readonly previewGridShift: PreviewGridShift | null;
  readonly previewLowProfile: boolean | null;
}): boolean =>
  state.previewParams !== null ||
  state.previewGridShift !== null ||
  state.previewLowProfile !== null;

export const useBaseplatePageStore = create<BaseplatePageState>()(
  immer((set) => ({
    generation: {
      status: 'idle',
      mesh: null,
      epoch: 0,
    },
    wasmStatus: 'unloaded',
    tiling: null,
    pieceMeshes: [],
    marginMeshes: [],
    showsStandIn: false,
    showsPopOutHoles: false,
    connectorKeyMesh: null,
    splitViewMode: 'exploded',
    splitProgress: null,
    dedupStats: null,
    hoveredPieceLabel: null,
    selectedPieceLabel: null,
    hoveredZone: null,
    selectedZone: null,
    litParts: [],
    exportDialogOpen: false,
    exportFileNameConfig: { style: 'descriptive', customName: '', format: 'stl' },
    splitExport: true,
    projectExport: true,
    exportProgress: null,
    previewParams: null,
    previewGridShift: null,
    previewLowProfile: null,
    previewResizesDrawer: false,
    meshSource: null,
    buildSource: 'live',
    keptFailure: null,

    setGenerationStatus: (status) => {
      set((state) => {
        state.generation.status = status;
        if (status === 'generating') {
          state.buildSource = isPreviewShowing(state) ? 'preview' : 'live';
          state.keptFailure = null;
        }
      });
    },

    setGenerationResult: (result) => {
      set((state) => {
        state.generation.mesh = result;
        if (result.vertices !== null) state.meshSource = state.buildSource;
        else if (!hasMesh(state)) state.meshSource = null;
      });
    },

    keepPlateAfterFailure: (message) => {
      set((state) => {
        state.generation.status = 'complete';
        state.keptFailure = message;
      });
    },

    setWasmStatus: (status) => {
      set((state) => {
        state.wasmStatus = status;
      });
    },

    bumpEpoch: () => {
      set((state) => {
        state.generation.epoch += 1;
      });
    },

    setTiling: (tiling) => {
      set((state) => {
        // Cast needed: immer wraps readonly arrays in BaseplateTiling.pieces
        state.tiling = tiling as typeof state.tiling;
        keepPicksOn(state, splitPieces(tiling));
        if (tiling?.isSplit) {
          if (state.hoveredZone === 'grid') state.hoveredZone = null;
          if (state.selectedZone === 'grid') state.selectedZone = null;
        }
      });
    },

    setPieceMeshes: (meshes) => {
      set((state) => {
        // Cast needed: immer wraps readonly arrays
        state.pieceMeshes = meshes as PieceMeshEntry[];
        if (meshes.length > 0) state.meshSource = state.buildSource;
        else if (!hasMesh(state)) state.meshSource = null;
        // Between two builds there can be no meshes for a moment.
        keepPicksOn(state, meshes.length > 0 ? meshes : splitPieces(state.tiling));
      });
    },

    setMarginMeshes: (meshes) => {
      set((state) => {
        // Cast needed: immer wraps readonly arrays
        state.marginMeshes = meshes as MarginMeshEntry[];
      });
    },

    setConnectorKeyMesh: (mesh) => {
      set((state) => {
        state.connectorKeyMesh = mesh;
      });
    },

    setSplitViewMode: (mode) => {
      set((state) => {
        state.splitViewMode = mode;
      });
    },

    setSplitProgress: (progress) => {
      set((state) => {
        state.splitProgress = progress;
      });
    },

    setHoveredPieceLabel: (label) => {
      set((state) => {
        state.hoveredPieceLabel = label;
        state.hoveredZone = null;
      });
    },

    setSelectedPieceLabel: (label) => {
      set((state) => {
        state.selectedPieceLabel = label;
        state.selectedZone = null;
      });
    },

    setLitParts: (keys) => set({ litParts: keys }),

    setHoveredPart: (key) => {
      const { label, zone } = pieceOrZone(key);
      set((state) => {
        state.hoveredPieceLabel = label;
        state.hoveredZone = zone;
      });
    },

    setSelectedPart: (key) => {
      const { label, zone } = pieceOrZone(key);
      set((state) => {
        state.selectedPieceLabel = label;
        state.selectedZone = zone;
      });
    },

    setExportDialogOpen: (open) => {
      set((state) => {
        state.exportDialogOpen = open;
      });
    },

    setExportFileNameConfig: (config) => {
      set((state) => {
        state.exportFileNameConfig = config;
      });
    },

    setSplitExport: (split) => {
      set((state) => {
        state.splitExport = split;
      });
    },

    setProjectExport: (project) => {
      set((state) => {
        state.projectExport = project;
      });
    },

    setExportProgress: (progress) => {
      set((state) => {
        state.exportProgress = progress;
      });
    },

    setDedupStats: (stats) => {
      set((state) => {
        state.dedupStats = stats;
      });
    },

    setPreviewParams: (params) => {
      set({ previewParams: params });
    },

    setPreview: (params, gridShift, lowProfile = null, resizesDrawer = false) => {
      set({
        previewParams: params,
        previewGridShift: gridShift,
        previewLowProfile: lowProfile,
        previewResizesDrawer: resizesDrawer,
      });
    },

    clearPreview: () => {
      set({
        previewParams: null,
        previewGridShift: null,
        previewLowProfile: null,
        previewResizesDrawer: false,
      });
    },
  }))
);

export function setBaseplatePreview(
  params: StoredBaseplateParams | null,
  gridShift: PreviewGridShift | null = null,
  lowProfile: boolean | null = null,
  resizesDrawer = false
): void {
  useBaseplatePageStore.getState().setPreview(params, gridShift, lowProfile, resizesDrawer);
}
