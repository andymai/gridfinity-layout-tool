import type {
  FaceGroupData,
  CoarseLODData,
  PerfSnapshot,
  StackPlateMeshData,
  SlideTrayMeshData,
  LabelPlatesMeshData,
  LabelTextOverflow,
  TypeStem,
} from '@/shared/types/generation';
import type { BinParams } from './binParams';
import type { BodyTypeMemory } from './bodyTypeMemory';
import type { ItemEnvelope, ItemKind, ItemStructure } from '@/shared/types/item';

/**
 * Lid mesh data as stored in the designer store. Mirrors the shared
 * `LidMeshData` shape but with a mutable `faceGroups` array so the
 * Immer-backed store can ingest it. The bridge converts the worker's
 * readonly payload into this shape via spread in `useGeneration`.
 */
export interface LidMeshDataState {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly edgeVertices: Float32Array;
  readonly triangleCount: number;
  readonly faceGroups?: FaceGroupData[];
}

/** Current status of the generation engine */
export type GenerationStatus = 'idle' | 'generating' | 'complete' | 'error';

/**
 * WASM/Worker initialization status.
 *
 * 'unsupported' is terminal in a way 'error' is not: the browser cannot compile
 * the kernel at all, so neither a retry nor a reload changes the outcome.
 */
export type { WasmStatus } from '@/shared/generation/engineIssue';

/** Result of mesh generation */
export interface GenerationResult {
  readonly vertices: Float32Array | null;
  readonly normals: Float32Array | null;
  readonly indices: Uint32Array | null;
  readonly edgeVertices: Float32Array | null;
  readonly error: string | null;
  /** Set when the engine named the failure, so the UI can give its own text for it. */
  readonly errorCode?: string;
  readonly timingMs: number;
  /** Optional per-face feature groups for provenance-based coloring. */
  readonly faceGroups?: FaceGroupData[];
  /** Coarse LOD mesh for distance-based rendering (preview only) */
  readonly coarseLOD?: CoarseLODData;
  /** Optional companion lid mesh, present only when the bin has a lid enabled. */
  readonly lidMesh?: LidMeshDataState;
  /** Optional separate stack-grid baseplate mesh (glue-on companion), present
   *  only when the lid uses `separateStackPlate`. No face groups, so the shared
   *  readonly shape is ingested directly. */
  readonly stackPlateMesh?: StackPlateMeshData;
  /**
   * Optional detachable feet, assembled under the bin. No face groups: the feet
   * are one part in one colour, so the shared readonly shape is ingested as is.
   */
  readonly detachableFeetMesh?: StackPlateMeshData;
  /**
   * Optional knife-block handle rest, present only when the design's rest is a
   * companion block. One part in one colour, so no face groups.
   */
  readonly knifeRestMesh?: StackPlateMeshData;
  /** Optional end support for a slanted bin. One part in one colour, so no face groups. */
  readonly slantSupportMesh?: StackPlateMeshData;
  /** Optional sliding-tray mesh — the companion part that rides the bin's rail. */
  readonly slideTrayMesh?: SlideTrayMeshData;
  /** Swappable label plates with their seated poses (socket mode, preview only). */
  readonly labelPlates?: LabelPlatesMeshData;
  /** Captions the build dropped because they overflow their host. Reported by
   *  the worker because the drop leaves no trace in the mesh to observe. */
  readonly labelTextOverflow?: LabelTextOverflow[];
  readonly typeStem?: TypeStem;
  readonly floorTextOmitted?: true;
  /** The ids of the STL imprint pockets that this build leaves out, because their files are not on this device yet. */
  readonly pendingCutouts?: string[];
  /** The nozzle that its label pockets fit, where that changes them. See `withSocketNozzle`. */
  readonly nozzleSizeMm?: number;
}

/** A bin with the model that was built of it. */
export interface GoodBuild {
  readonly params: BinParams;
  readonly mesh: GenerationResult;
  /** For a bin whose exact shape takes too long to build. */
  readonly isDraft: boolean;
  /** The `designSession` it belongs to. */
  readonly session: number;
}

/** Generation state tracked in the store */
export interface GenerationState {
  readonly status: GenerationStatus;
  readonly mesh: GenerationResult | null;
  /**
   * True when `mesh` is a fast draft from the Manifold preview kernel and the
   * exact occt-wasm geometry is still computing. Drives the "sharpening…" hint.
   * Always false once the exact result lands (or when preview is off).
   */
  readonly isDraft: boolean;
  readonly progress: number;
  /** Increments on changes needing regeneration; cache hits leave epoch unchanged */
  readonly epoch: number;
  /**
   * The epoch whose build last finished, as the final mesh or as an error. A
   * draft counts only on the draft-only path, where it is the final mesh. -1
   * until the first build finishes.
   */
  readonly builtEpoch: number;
  /** Counts the meshes that undo and redo brought back in place of a build. */
  readonly meshRestores: number;
  /** The last bin that built, to keep in sight when a later one fails. */
  readonly lastGood: GoodBuild | null;
  /**
   * Rolling buffer of recent generation timing snapshots (most recent
   * last, capped at PERF_HISTORY_LIMIT). Powers the dev PerfOverlay.
   */
  readonly perfHistory: readonly PerfSnapshot[];
}

/** Cap for `generation.perfHistory`. Tiny payloads; safe to keep many. */
export const PERF_HISTORY_LIMIT = 50;

/** Cached mesh data for undo/redo history entries */
export interface CachedMesh {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  readonly edgeVertices: Float32Array;
  readonly triangleCount: number;
  readonly byteSize: number;
  /** The whole generation, so a restore brings back the companion parts and colour groups too. */
  readonly result?: GenerationResult;
}

/** History entry pairing params with optional cached mesh */
export interface HistoryEntry {
  readonly params: BinParams;
  readonly mesh: CachedMesh | null;
  /**
   * Non-bin snapshot. History is cleared on every kind switch, so all
   * entries in one stack share the design's kind; entries captured while
   * designing a bin omit these.
   */
  readonly itemKind?: ItemKind;
  readonly structure?: ItemStructure | null;
  readonly envelope?: ItemEnvelope | null;
  /**
   * Captured with the params so undo puts back what the next body-type switch
   * can give back. Absent on entries from before the field existed.
   */
  readonly bodyTypeMemory?: BodyTypeMemory | null;
  readonly step?: number;
}

// Designer UI State Types

/** Mesh data for a single split bin piece, used for Three.js rendering */
export interface SplitPieceMeshEntry {
  readonly label: string;
  /** Counted from 1, as in the label. */
  readonly col: number;
  /** Counted from 1, as in the label. */
  readonly row: number;
  readonly widthUnits: number;
  readonly depthUnits: number;
  /** X offset in grid units from bin origin (left edge) */
  readonly offsetX: number;
  /** Y offset in grid units from bin origin (bottom edge) */
  readonly offsetY: number;
  /** An edit changes the design at once, and these pieces stay until it is cut again. */
  readonly builtFrom: BinParams;
  /** Centred on the piece's own footprint, not on the bin. */
  readonly mesh: {
    readonly vertices: Float32Array | null;
    readonly normals: Float32Array | null;
    readonly indices: Uint32Array | null;
    readonly edgeVertices: Float32Array | null;
    readonly faceGroups?: readonly FaceGroupData[];
  };
}
