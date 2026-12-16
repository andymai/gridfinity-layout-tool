/**
 * Turns a finished build request into generation metrics. `requestMetrics.ts`
 * loads this module only while analytics is on, so the tags, buckets and
 * error classes stay out of the startup bundle.
 */

import type { BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import type { GridfinityItem } from '@/shared/types/item';
import { getErrorCode } from '@/shared/utils/errors';
import {
  areaBucket,
  baseplateComplexity,
  binComplexity,
  complexityBucket,
  kernelTag,
  recordGenerationDuration,
  recordGenerationFailure,
  recordHeapPeak,
  recordQueueWait,
} from '@/shared/generation/generationMetrics';
import type {
  GenerationFailureClass,
  GenerationMetricKind,
  GenerationMetricStage,
  GenerationOutcome,
  GenerationTags,
} from '@/shared/generation/generationMetrics';
import type { KernelName, WorkerMessage } from './types';
import { ExportTimeoutError, WorkerRequestError } from './bridgeTypes';
import { MeshUnavailableError } from './meshDelivery';

const CANCELLED_MESSAGES = new Set([
  'Generation cancelled',
  'Export superseded',
  'Bridge destroyed',
  'Bridge has been destroyed',
]);
const GENERATION_TIMEOUT = /^Generation timed out/;
// brepjs's *_EXPORT_UNSERIALIZABLE probe failure.
const UNSERIALIZABLE = /cannot serialize|bounding-box evaluation failed|_EXPORT_UNSERIALIZABLE/i;

type KernelTag = GenerationTags['kernel'];

function binTags(
  params: BinParams,
  stage: GenerationMetricStage,
  kernel: KernelTag
): GenerationTags {
  return {
    kind: 'bin',
    stage,
    kernel,
    size: areaBucket(params.width, params.depth),
    complexity: complexityBucket(binComplexity(params)),
  };
}

function baseplateTags(
  params: ResolvedBaseplateParams,
  stage: GenerationMetricStage,
  kernel: KernelTag
): GenerationTags {
  return {
    kind: 'baseplate',
    stage,
    kernel,
    size: areaBucket(params.width, params.depth),
    complexity: complexityBucket(baseplateComplexity(params)),
  };
}

function itemTags(
  item: GridfinityItem,
  stage: GenerationMetricStage,
  kernel: KernelTag
): GenerationTags {
  return {
    kind: 'item',
    stage,
    kernel,
    size: areaBucket(item.envelope.width, item.envelope.depth),
    complexity: 'none',
  };
}

function partTags(kind: GenerationMetricKind, kernel: KernelTag): GenerationTags {
  return { kind, stage: 'export', kernel, size: 'none', complexity: 'none' };
}

/** Tags for a build request, or null for a message that builds nothing. */
export function describeRequest(message: WorkerMessage, kernel: KernelName): GenerationTags | null {
  const build: GenerationMetricStage = kernel === 'manifold' ? 'draft' : 'exact';
  const tag = kernelTag(kernel);
  switch (message.type) {
    case 'GENERATE':
      return binTags(message.payload.params, build, tag);
    case 'GENERATE_BASEPLATE':
    case 'GENERATE_BASEPLATE_MARGIN':
      return baseplateTags(message.payload.params, build, tag);
    case 'GENERATE_ITEM':
      return itemTags(message.payload.item, build, tag);
    case 'EXPORT':
    case 'EXPORT_COMBINED':
      return binTags(message.payload.params, 'export', tag);
    case 'EXPORT_DIVIDERS':
      return { ...binTags(message.payload.params, 'export', tag), kind: 'divider' };
    case 'EXPORT_SPLIT':
    case 'EXPORT_SPLIT_RANGE':
    case 'GENERATE_SPLIT_PREVIEW':
    case 'GENERATE_SPLIT_PREVIEW_RANGE':
      return binTags(message.payload.params, 'split', tag);
    case 'EXPORT_BASEPLATE':
    case 'EXPORT_BASEPLATE_MARGIN':
      return baseplateTags(message.payload.params, 'export', tag);
    case 'EXPORT_ITEM':
      return itemTags(message.payload.item, 'export', tag);
    case 'EXPORT_CONNECTOR_KEY':
      return partTags('connector', tag);
    case 'EXPORT_LABEL_PLATES':
      return partTags('label_plate', tag);
    case 'EXPORT_CONNECTOR_SAMPLE':
    case 'EXPORT_LABEL_FIT_SAMPLE':
    case 'EXPORT_SLIDE_FIT_SAMPLE':
    case 'EXPORT_DIVIDER_FIT_SAMPLE':
    case 'EXPORT_FIT_TEST':
      return partTags('fit_sample', tag);
    default:
      return null;
  }
}

export interface FailureClassification {
  readonly outcome: GenerationOutcome;
  readonly errorClass: GenerationFailureClass | null;
}

/** `posted` says whether the worker was sent the build before it failed. */
export function classifyFailure(error: unknown, posted: boolean): FailureClassification {
  const message = error instanceof Error ? error.message : String(error);
  const failed = (errorClass: GenerationFailureClass): FailureClassification => ({
    outcome: 'error',
    errorClass,
  });

  if (CANCELLED_MESSAGES.has(message)) return { outcome: 'cancelled', errorClass: null };
  const code = getErrorCode(error);
  if (code === 'TIMEOUT' || GENERATION_TIMEOUT.test(message)) {
    return { outcome: 'timeout', errorClass: 'timeout' };
  }
  if (code === 'OUT_OF_MEMORY') return { outcome: 'oom', errorClass: 'oom' };
  if (error instanceof MeshUnavailableError) return failed('mesh_unavailable');
  if (!posted) return failed('init');
  if (error instanceof WorkerRequestError) {
    if (UNSERIALIZABLE.test(message) || error.causes.some((cause) => UNSERIALIZABLE.test(cause))) {
      return failed('unserializable');
    }
    if (code === 'INVALID_PARAMS' || code === 'EMPTY_GEOMETRY') return failed('invalid_params');
    return failed('kernel');
  }
  // The worker died, or a reset for another request replaced it.
  return failed('worker_crash');
}

/** Only the bridge's own errors: their codes come from a fixed set, where any other error's could hold anything. */
function bridgeErrorCode(error: unknown): string | undefined {
  return error instanceof WorkerRequestError || error instanceof ExportTimeoutError
    ? error.code
    : undefined;
}

export { recordWorkerReset } from '@/shared/generation/generationMetrics';

/** Main-thread times from `performance.now()`. */
export interface FinishedRun {
  readonly message: WorkerMessage;
  readonly kernel: KernelName;
  /** The request left the debounce, or the export call started. */
  readonly startedAt: number;
  /** The worker was sent the build; null when it never was. */
  readonly postedAt: number | null;
  readonly settledAt: number;
  readonly heapBytes: number | null;
  readonly failed: boolean;
  readonly error: unknown;
}

export function recordRun(run: FinishedRun): void {
  const tags = describeRequest(run.message, run.kernel);
  if (tags === null) return;
  const posted = run.postedAt !== null;
  const { outcome, errorClass } = run.failed
    ? classifyFailure(run.error, posted)
    : { outcome: 'ok' as const, errorClass: null };
  if (run.postedAt !== null) {
    recordQueueWait(tags, run.postedAt - run.startedAt);
    recordGenerationDuration(tags, outcome, run.settledAt - run.postedAt);
  }
  if (run.heapBytes !== null) recordHeapPeak(tags, run.heapBytes);
  if (errorClass !== null) {
    recordGenerationFailure(tags, errorClass, { errorCode: bridgeErrorCode(run.error) });
  }
}

export interface DiagnosedRun {
  readonly params: BinParams;
  readonly kernel: KernelName;
  readonly draft: boolean;
  /** The error of the diagnosis's own build of `params`. */
  readonly error: unknown;
  readonly cause: string;
}

export function recordDiagnosis(run: DiagnosedRun): void {
  const tags = binTags(run.params, run.draft ? 'draft' : 'exact', kernelTag(run.kernel));
  const { errorClass } = classifyFailure(run.error, true);
  if (errorClass === null) return;
  recordGenerationFailure(tags, errorClass, {
    errorCode: bridgeErrorCode(run.error),
    cause: run.cause,
  });
}
