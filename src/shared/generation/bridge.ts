/**
 * Re-exports generation bridge API for cross-feature consumption.
 *
 * The canonical implementation lives in features/generation/bridge.
 * This barrel allows other features (e.g., bin-designer) to use
 * the bridge without a cross-feature import violation.
 */
export { GenerationBridge } from '@/features/generation/bridge';
export { getActiveBridge, bridgeManager, getActiveKernel } from '@/features/generation/bridge';
export { WorkerPool, workerPoolManager } from '@/features/generation/bridge';
export { defaultPoolSize } from '@/features/generation/bridge/WorkerPool';
export {
  FAST_EXACT_SKIP_MS,
  EDIT_BURST_WINDOW_MS,
  BURST_EXACT_SKIP_MS,
  EXACT_IMMEDIATE_MAX_MS,
  FORCE_DRAFT_AFTER_EXACT_MS,
} from '@/features/generation/bridge/types';
export { createDraftSkipGate } from '@/features/generation/bridge/draftPolicy';
export { recordBuildDiagnosis } from '@/features/generation/bridge/requestMetrics';
export { isWorkerRefusal } from '@/features/generation/bridge/bridgeTypes';
export { withCrashRetry } from '@/features/generation/bridge/crashRetry';
export { computeItemTimeoutMs } from '@/features/generation/bridge/bridgeGeneration';
export {
  computeGenerationTimeoutMs,
  MAX_TIMEOUT_MS,
  PREVIEW_TIMEOUT_SAFETY,
} from '@/features/generation/bridge/generationTimeout';
export {
  awaitPoolWithin,
  poolIsUsable,
  shouldWaitForPool,
  POOL_WAIT_MS,
} from '@/features/generation/bridge/poolReadiness';
export type {
  WorkerResponse,
  MeshData,
  PerfSnapshot,
  PerfStageEntry,
  PerfSubstepEntry,
} from '@/features/generation/bridge/types';
export type {
  SplitExportResult,
  SplitPreviewResult,
  GenerationResult,
  BaseplateExportResult,
  CombinedExportResult,
  ExportFormat,
  ExportErrorCode,
} from '@/features/generation/bridge';
export type {
  LabelPlateExportOptions,
  LabelPlateExportSpec,
} from '@/features/generation/bridge/types';
export type { MeshImportOutcome } from '@/features/generation/bridge/bridgeTypes';
export type { KernelName } from '@/features/generation/bridge/types';
