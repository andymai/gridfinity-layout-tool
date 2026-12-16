/**
 * Times each build request on the bridge: when it leaves the debounce or the
 * export call starts, when the worker gets it, and when its promise settles.
 * The work of turning that into metrics lives in `requestMetricsSink.ts`,
 * which loads only while analytics is on.
 */

import { isAnalyticsActive } from '@/shared/analytics/posthog/init';
import { recordMeshCache } from '@/shared/generation/meshCacheMetric';
import type { MeshCacheKind } from '@/shared/generation/meshCacheMetric';
import type { WorkerResetReason } from '@/shared/generation/generationMetrics';
import type * as SinkModule from './requestMetricsSink';
import type { KernelName, WorkerMessage } from './types';
import { WorkerRequestError } from './bridgeTypes';

let sink: Promise<typeof SinkModule> | null = null;

function report(use: (loaded: typeof SinkModule) => void): void {
  try {
    if (!isAnalyticsActive()) return;
    sink ??= import('./requestMetricsSink');
    sink.then(use).catch(() => {});
  } catch {
    // Telemetry never breaks generation.
  }
}

/** A combined export that ran out of memory on a part resolves with the parts it did not build. */
function ranOutOfMemoryOnAPart(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || !('unfinished' in value)) return false;
  const { unfinished } = value;
  return Array.isArray(unfinished) && unfinished.length > 0;
}

function cacheKind(message: WorkerMessage): MeshCacheKind | null {
  switch (message.type) {
    case 'GENERATE':
      return 'bin';
    case 'GENERATE_BASEPLATE':
      return 'baseplate';
    case 'GENERATE_ITEM':
      return 'item';
    default:
      return null;
  }
}

/** One build request, from the call to the settled promise. */
export class RequestRun {
  private readonly message: WorkerMessage;
  private readonly kernel: KernelName;
  private readonly inflight: Map<string, RequestRun>;
  private readonly now: () => number;
  private startedAt: number | null = null;
  private postedAt: number | null = null;
  private requestId: string | null = null;
  private heapBytes: number | null = null;
  private settled = false;

  constructor(
    message: WorkerMessage,
    kernel: KernelName,
    inflight: Map<string, RequestRun>,
    now: () => number
  ) {
    this.message = message;
    this.kernel = kernel;
    this.inflight = inflight;
    this.now = now;
  }

  sent(): void {
    this.startedAt ??= this.now();
  }

  /** Registers the worker request id, so the worker's heap reading finds this run. */
  bind(requestId: string): void {
    if (this.requestId !== null && this.inflight.get(this.requestId) === this) {
      this.inflight.delete(this.requestId);
    }
    this.requestId = requestId;
    this.inflight.set(requestId, this);
  }

  /** A held preview posts again, so the build is timed from the last post. */
  posted(): void {
    this.postedAt = this.now();
  }

  noteHeap(heapBytes: number): void {
    if (heapBytes > 0) this.heapBytes = heapBytes;
  }

  /** Returns a promise with the same result, which settles this run on the way. */
  track<T>(promise: Promise<T>): Promise<T> {
    return promise.then(
      (value) => {
        if (ranOutOfMemoryOnAPart(value)) {
          this.finish(true, new WorkerRequestError('A part ran out of memory', 'OUT_OF_MEMORY'));
        } else {
          this.finish(false, undefined);
        }
        return value;
      },
      (error: unknown) => {
        this.finish(true, error);
        throw error;
      }
    );
  }

  private finish(failed: boolean, error: unknown): void {
    if (this.settled) return;
    this.settled = true;
    try {
      if (this.requestId !== null && this.inflight.get(this.requestId) === this) {
        this.inflight.delete(this.requestId);
      }
      if (this.startedAt === null) return;
      const run: SinkModule.FinishedRun = {
        message: this.message,
        kernel: this.kernel,
        startedAt: this.startedAt,
        postedAt: this.postedAt,
        settledAt: this.now(),
        heapBytes: this.heapBytes,
        failed,
        error,
      };
      report((loaded) => loaded.recordRun(run));
    } catch {
      // Telemetry never changes what the caller's promise settles with.
    }
  }
}

/** A diagnosis's build of the failing design, with what it found; the sink words the sample. */
export function recordBuildDiagnosis(run: SinkModule.DiagnosedRun): void {
  report((loaded) => loaded.recordDiagnosis(run));
}

/** One per bridge, so request ids from two pool workers never meet. */
export class RequestMetrics {
  private readonly inflight = new Map<string, RequestRun>();
  private readonly kernel: KernelName;
  private readonly now: () => number;
  private muted = 0;

  constructor(kernel: KernelName, now: () => number = () => performance.now()) {
    this.kernel = kernel;
    this.now = now;
  }

  /**
   * Leaves each request out until the returned function runs: a diagnosis
   * builds a failing design many times, and those builds are not the reader's.
   */
  mute(): () => void {
    this.muted++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.muted--;
    };
  }

  /** Null while analytics is off, so an opted-out session times nothing. */
  begin(message: WorkerMessage): RequestRun | null {
    try {
      return this.muted === 0 && isAnalyticsActive()
        ? new RequestRun(message, this.kernel, this.inflight, this.now)
        : null;
    } catch {
      return null;
    }
  }

  /** Times `request` from now; it gets the run to mark its request id and its post. */
  track<T>(message: WorkerMessage, request: (run: RequestRun | null) => Promise<T>): Promise<T> {
    const run = this.begin(message);
    run?.sent();
    const settled = request(run);
    return run ? run.track(settled) : settled;
  }

  /** A lookup in the bridge's in-memory result cache. */
  cacheLookup(message: WorkerMessage, hit: boolean): void {
    if (this.muted > 0) return;
    const kind = cacheKind(message);
    if (kind !== null) recordMeshCache(kind, 'memory', hit);
  }

  noteHeap(requestId: string, heapBytes: number): void {
    this.inflight.get(requestId)?.noteHeap(heapBytes);
  }

  workerReset(reason: WorkerResetReason): void {
    report((loaded) => loaded.recordWorkerReset(reason));
  }
}
