/**
 * Ties the generation metrics to the bridge's request lifecycle: one run per
 * build request, from the request to the worker post to the settled promise.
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
  recordMeshCache,
  recordQueueWait,
  recordWorkerReset,
} from '@/shared/generation/generationMetrics';
import type {
  GenerationFailureClass,
  GenerationMetricKind,
  GenerationMetricStage,
  GenerationOutcome,
  GenerationTags,
  WorkerResetReason,
} from '@/shared/generation/generationMetrics';
import type { KernelName, WorkerMessage } from './types';
import { WorkerRequestError } from './bridgeTypes';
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

/** One build request, from the call to the settled promise. */
export class RequestRun {
  readonly tags: GenerationTags;
  private readonly inflight: Map<string, RequestRun>;
  private readonly now: () => number;
  private startedAt: number | null = null;
  private postedAt: number | null = null;
  private requestId: string | null = null;
  private heapNoted = false;
  private settled = false;

  constructor(tags: GenerationTags, inflight: Map<string, RequestRun>, now: () => number) {
    this.tags = tags;
    this.inflight = inflight;
    this.now = now;
  }

  /** The request leaves the debounce, or the export call starts. */
  sent(): void {
    this.startedAt ??= this.now();
  }

  /** Registers the worker request id, so the worker's heap reading finds this run. */
  bind(requestId: string): void {
    this.requestId = requestId;
    this.inflight.set(requestId, this);
  }

  /** The build message went to the worker. */
  posted(): void {
    if (this.postedAt !== null) return;
    this.postedAt = this.now();
    if (this.startedAt !== null) recordQueueWait(this.tags, this.postedAt - this.startedAt);
  }

  noteHeap(heapBytes: number): void {
    if (this.heapNoted || !(heapBytes > 0)) return;
    this.heapNoted = true;
    recordHeapPeak(this.tags, heapBytes);
  }

  /** Returns a promise with the same result, which settles this run on the way. */
  track<T>(promise: Promise<T>): Promise<T> {
    return promise.then(
      (value) => {
        this.finish(() => ({ outcome: 'ok', errorClass: null }));
        return value;
      },
      (error: unknown) => {
        this.finish(() => classifyFailure(error, this.postedAt !== null));
        throw error;
      }
    );
  }

  private finish(classify: () => FailureClassification): void {
    if (this.settled) return;
    this.settled = true;
    try {
      if (this.requestId !== null && this.inflight.get(this.requestId) === this) {
        this.inflight.delete(this.requestId);
      }
      const { outcome, errorClass } = classify();
      if (this.postedAt !== null) {
        recordGenerationDuration(this.tags, outcome, this.now() - this.postedAt);
      }
      if (errorClass !== null) recordGenerationFailure(this.tags, errorClass);
    } catch {
      // Telemetry never changes what the caller's promise settles with.
    }
  }
}

/** One per bridge, so request ids from two pool workers never meet. */
export class RequestMetrics {
  private readonly inflight = new Map<string, RequestRun>();
  private readonly kernel: KernelName;
  private readonly now: () => number;

  constructor(kernel: KernelName, now: () => number = () => performance.now()) {
    this.kernel = kernel;
    this.now = now;
  }

  /** Null for a message that builds nothing, or params too malformed to read. */
  describe(message: WorkerMessage): GenerationTags | null {
    try {
      return describeRequest(message, this.kernel);
    } catch {
      return null;
    }
  }

  begin(tags: GenerationTags | null): RequestRun | null {
    return tags === null ? null : new RequestRun(tags, this.inflight, this.now);
  }

  /** A lookup in the bridge's in-memory result cache. */
  cacheLookup(tags: GenerationTags | null, hit: boolean): void {
    if (tags !== null) recordMeshCache(tags.kind, 'memory', hit);
  }

  noteHeap(requestId: string, heapBytes: number): void {
    this.inflight.get(requestId)?.noteHeap(heapBytes);
  }

  workerReset(reason: WorkerResetReason): void {
    recordWorkerReset(reason);
  }
}
