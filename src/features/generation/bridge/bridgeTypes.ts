/**
 * Public type surface for `GenerationBridge` — extracted so the bridge file
 * itself stays focused on the worker-lifecycle state machine.
 */

import type {
  MeshData,
  GenerationStage,
  ExportFormat,
  ExportErrorCode,
  SplitExportPiece,
  FitTestExportPiece,
  SplitPreviewPiece,
  CombinedExportPiece,
  FaceGroupData,
  KernelName,
  LabelTextOverflow,
  PerfSnapshot,
} from './types';
import type { MeshAsset, MeshImportErrorReason } from '@/shared/generation/meshAsset';
import { KERNEL_CRASHED_REFUSAL } from './types';

/** Callback for progress updates during generation */
export type ProgressCallback = (stage: GenerationStage, progress: number) => void;

/** Result from a successful generation */
export interface GenerationResult {
  readonly mesh: MeshData;
  readonly timingMs: number;
  /** Optional fine-grained perf breakdown (present when worker emits one). */
  readonly perfSnapshot?: PerfSnapshot;
  /**
   * A mesh this design uses is not on this device yet, so its pockets are
   * missing from this mesh. Show it, but cache it nowhere: the same params
   * build the full mesh once the file arrives.
   */
  readonly meshesPending?: true;
  readonly pendingCutouts?: readonly string[];
}

/** Result from a successful BREP export */
export interface ExportResult {
  readonly data: ArrayBuffer;
  readonly fileName: string;
  readonly format: ExportFormat;
  readonly faceGroups?: readonly FaceGroupData[];
}

/** Result from a successful dividers export */
export interface DividersExportResult {
  readonly data: ArrayBuffer;
  readonly fileName: string;
}

/**
 * Outcome of a mesh (STL) import. Import failures are expected user-input
 * conditions (broken mesh, wrong format), so they resolve as `ok: false`
 * rather than rejecting — rejection is reserved for worker-lifecycle
 * failures (destroyed/reset mid-request).
 */
export type MeshImportOutcome =
  | {
      readonly ok: true;
      readonly asset: MeshAsset;
      readonly positions: Float32Array;
      readonly indices: Uint32Array;
      readonly suggestedCutDepth: number;
      readonly volumeMm3: number;
    }
  | {
      readonly ok: false;
      readonly reason: MeshImportErrorReason;
      readonly message: string;
    };

/** Result from a combined bin + dividers export */
export interface CombinedExportResult {
  readonly pieces: readonly CombinedExportPiece[];
  readonly format: ExportFormat;
  readonly faceGroups?: readonly FaceGroupData[];
  /**
   * Face groups for the LID piece, when one was exported. Separate from
   * {@link faceGroups} because the lid is its own object with its own triangle
   * list — indices from one cannot address the other.
   */
  readonly lidFaceGroups?: readonly FaceGroupData[];
  readonly labelTextOverflow?: readonly LabelTextOverflow[];
}

/** Result from a successful split export */
export interface SplitExportResult {
  readonly pieces: readonly SplitExportPiece[];
  /** Only from a split on one bridge: the pool gives the pieces alone. */
  readonly labelTextOverflow?: readonly LabelTextOverflow[];
}

/** Result from a successful fit-test card export. */
export interface FitTestExportResult {
  readonly pieces: readonly FitTestExportPiece[];
  readonly fileName: string;
  /** Seams that had to cross an opening; the caller warns when non-zero. */
  readonly blockedSeams: number;
}

/** Result from a successful split preview generation (mesh data per piece) */
export interface SplitPreviewResult {
  readonly pieces: readonly SplitPreviewPiece[];
}

/** Result from a successful baseplate export */
export interface BaseplateExportResult {
  readonly data: ArrayBuffer;
  readonly fileName: string;
  readonly format: ExportFormat;
  /**
   * Face provenance for STL→3MF paint_color mapping. Only label plate
   * exports populate this today (two-color plates).
   */
  readonly faceGroups?: readonly FaceGroupData[];
  readonly textOverflowCount?: number;
}

/** Information about the WASM threading capabilities */
export interface ThreadingInfo {
  /** Whether multi-threaded WASM is being used */
  readonly isThreaded: boolean;
  /** Number of CPU cores available */
  readonly hardwareConcurrency: number;
  /** Which geometry kernel was loaded */
  readonly kernel: KernelName;
}

/** Keys for the pending export request slots */
export type ExportSlot = 'export' | 'dividers' | 'combined' | 'split' | 'splitPreview' | 'fitTest';

/** A pending export request: resolve/reject callbacks + request ID + timeout timer */
export interface PendingExport<T> {
  readonly resolve: (result: T) => void;
  readonly reject: (error: Error) => void;
  readonly requestId: string;
  /** Optional 0–1 progress callback, invoked as the worker reports PROGRESS. */
  readonly onProgress?: (progress: number) => void;
  /**
   * Timeout handle that cancels the export and rejects the promise if the
   * worker becomes unresponsive. Cleared whenever the request resolves,
   * rejects, or the bridge is torn down.
   */
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Pending export requests keyed by slot — at most one per slot at a time.
 * Each slot resolves a different result type, so the stored `PendingExport<T>`
 * is heterogeneous; per-slot type safety is enforced at each call site.
 */
// oxlint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous T per slot; type safety enforced at each call site
export type PendingExportMap = Map<ExportSlot, PendingExport<any>>;

/**
 * Custom error thrown when an export request hits its timeout budget.
 * The error message also passes the `/timeout/` regex used by the worker
 * classifier so any downstream wrappers map it to {@link ExportErrorCode}
 * `TIMEOUT` consistently.
 */
export class ExportTimeoutError extends Error {
  readonly code: ExportErrorCode = 'TIMEOUT';
  constructor(message = 'Export timed out — the geometry engine became unresponsive.') {
    super(message);
    this.name = 'ExportTimeoutError';
  }
}

/** A preview build that ran past its budget. The UI shows its own text for the code. */
export class GenerationTimeoutError extends Error {
  readonly code: ExportErrorCode = 'TIMEOUT';
  constructor() {
    super(
      'Generation timed out: this design may be too complex. Try reducing grid size or disabling features like magnets, compartments, or wall patterns.'
    );
    this.name = 'GenerationTimeoutError';
  }
}

/**
 * Rejection of an export because the bridge reset its worker for another
 * cause: a timeout, or another request's crash. Its name stays `Error`, so
 * error tracking groups it by message as before.
 */
export class WorkerResetError extends Error {}

/**
 * Rejection of an export whose worker died with no reply, which the browser
 * reports as an `error` event. Its name stays `Error`, like the one above.
 */
export class WorkerCrashedError extends Error {}

/**
 * Rejection built from a worker `ERROR` response. Carries the worker's
 * {@link ExportErrorCode} as `code`, the same field {@link ExportTimeoutError}
 * uses, so `getErrorCode()` reads both alike.
 */
export class WorkerRequestError extends Error {
  readonly code: ExportErrorCode | undefined;
  readonly causes: readonly string[];
  constructor(message: string, code?: ExportErrorCode, causes: readonly string[] = []) {
    super(message);
    this.name = 'WorkerRequestError';
    this.code = code;
    this.causes = causes;
  }
}

/**
 * The worker ran the request and the design failed there, refused or out of
 * time. Any other rejection, such as a superseded request or a worker that did
 * not start, says nothing about the design.
 */
export function isWorkerRefusal(error: unknown): boolean {
  return error instanceof WorkerRequestError || error instanceof ExportTimeoutError;
}

/**
 * A combined export that can run again on the worker that the bridge already
 * started in place of the old one: the kernel ran out of memory, it had
 * trapped on an earlier request and refused this one, or another request's
 * crash or timeout reset the worker under this one.
 */
export function canRunAgain(error: unknown): boolean {
  if (error instanceof WorkerResetError) return true;
  if (!(error instanceof WorkerRequestError)) return false;
  return (
    error.code === 'OUT_OF_MEMORY' ||
    (error.code === 'KERNEL_CRASHED' && error.message === KERNEL_CRASHED_REFUSAL)
  );
}
