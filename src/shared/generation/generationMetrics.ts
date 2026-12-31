/**
 * PostHog metrics for geometry generation, recorded on the main thread. The
 * bridge loads this module lazily, and only while analytics is on.
 *
 * Every attribute value comes from a closed set, because each distinct
 * combination is its own series. Never add an id, a name, a URL or a raw size.
 */

import type { BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import { hasDetachableFeet } from '@/shared/types/bin';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { resolveLidTexture } from '@/shared/utils/lidTexturePlan';
import { resolveFloorTexture } from '@/shared/utils/textureShape';
import { resolveWallTexture } from '@/shared/utils/wallTexturePlan';
import { engravedCaptions } from '@/shared/utils/placedCaption';
import type { KernelName } from '@/shared/generation/bridge';
import { recordMetric } from '@/shared/analytics/posthog/recordMetric';

export type GenerationMetricKind =
  | 'bin'
  | 'baseplate'
  | 'item'
  | 'divider'
  | 'connector'
  | 'label_plate'
  | 'fit_sample';

export type GenerationMetricStage = 'draft' | 'exact' | 'export' | 'split';

export type GenerationOutcome = 'ok' | 'error' | 'timeout' | 'oom' | 'cancelled';

export type GenerationFailureClass =
  | 'oom'
  | 'timeout'
  | 'kernel'
  | 'worker_crash'
  | 'unserializable'
  | 'invalid_params'
  | 'init'
  | 'mesh_unavailable';

export type WorkerResetReason =
  | 'timeout'
  | 'kernel_crash'
  | 'oom'
  | 'worker_error'
  // A combined export replaced the worker on purpose, to build its next part on a new kernel.
  | 'fresh_kernel';

export interface GenerationTags {
  readonly kind: GenerationMetricKind;
  readonly stage: GenerationMetricStage;
  readonly kernel: 'occt' | 'manifold' | 'brepkit';
  readonly size: string;
  readonly complexity: string;
}

// Edges from the bridge's own thresholds: BURST_EXACT_SKIP_MS (300),
// EXACT_IMMEDIATE_MAX_MS (600), FAST_EXACT_SKIP_MS (1 s), BASE_TIMEOUT_MS
// (30 s), MAX_TIMEOUT_MS (3 min) and EXPORT_MAX_TIMEOUT_MS (20 min).
const DURATION_BOUNDS_MS = [
  50, 100, 300, 600, 1_000, 2_500, 5_000, 10_000, 30_000, 60_000, 180_000, 600_000, 1_200_000,
] as const;

const QUEUE_WAIT_BOUNDS_MS = [
  5, 25, 100, 300, 1_000, 2_500, 5_000, 10_000, 30_000, 60_000, 120_000,
] as const;

const MIB = 1024 * 1024;
// The last edge is occt-wasm's heap cap (4 GiB minus one 64 KiB page).
const HEAP_BOUNDS_BYTES = [
  64 * MIB,
  128 * MIB,
  256 * MIB,
  512 * MIB,
  1024 * MIB,
  2048 * MIB,
  3072 * MIB,
  4096 * MIB - 64 * 1024,
] as const;

// 16 cells is the 4x4 floor of the hex-pattern timeout bonus; 36 is the 6x6
// footprint of the heaviest measured honeycomb export.
const AREA_EDGES = [1, 4, 16, 36, 64, 144] as const;
const COMPLEXITY_EDGES = [0, 2, 5, 10] as const;
// The worker pool stops growing at MAX_POOL_SIZE (4).
const CORE_EDGES = [2, 4, 8] as const;

function rangeBucket(value: number, edges: readonly number[], min: number): string {
  let lower = min;
  for (const edge of edges) {
    if (value <= edge) return lower === edge ? `${edge}` : `${lower}-${edge}`;
    lower = edge + 1;
  }
  return `${lower}+`;
}

/** Grid cells in a footprint, rounded up per axis like the timeout model. */
export function areaBucket(width: number, depth: number): string {
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(depth) && depth > 0)) {
    return 'none';
  }
  return rangeBucket(Math.ceil(width) * Math.ceil(depth), AREA_EDGES, 1);
}

export function complexityBucket(count: number): string {
  return rangeBucket(Math.max(0, Math.floor(count)), COMPLEXITY_EDGES, 0);
}

export function coreBucket(cores: number | undefined): string {
  return cores !== undefined && Number.isFinite(cores) && cores >= 1
    ? rangeBucket(Math.floor(cores), CORE_EDGES, 1)
    : 'unknown';
}

/** Rendering engine family: the kernel's speed follows the engine, not the brand. */
export function browserFamily(userAgent: string): 'chromium' | 'firefox' | 'safari' | 'other' {
  // Every iOS browser runs WebKit, whatever its name says.
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'safari';
  if (/Firefox\//.test(userAgent)) return 'firefox';
  if (/Chrome\/|Chromium\//.test(userAgent)) return 'chromium';
  if (/Safari\//.test(userAgent)) return 'safari';
  return 'other';
}

function captionCount(params: BinParams): number {
  const text = params.surfaceText;
  const captions = [
    text?.floorText,
    params.lid.enabled ? text?.lidText : undefined,
    ...Object.values(text?.walls ?? {}),
    ...engravedCaptions(params),
    params.lowFront?.label?.text,
  ];
  return captions.filter((caption) => (caption?.trim() ?? '') !== '').length;
}

/**
 * Cutouts (the lid's too, when it is on), inserts, captions, and each optional
 * feature that is on. Only a count: no text or size leaves this function.
 */
export function binComplexity(params: BinParams): number {
  const lidCutouts = params.lid.enabled ? (params.lid.cutouts?.length ?? 0) : 0;
  const features = [
    params.wallPattern.enabled,
    params.floorPattern?.enabled,
    resolveFloorTexture(params) !== null,
    resolveWallTexture(params) !== null,
    resolveLidTexture(params) !== null,
    params.scoop.enabled,
    params.walls.enabled,
    params.handles.enabled,
    params.label.enabled,
    params.lid.enabled,
    params.slide.enabled,
    params.pullTab?.enabled,
    params.knifeRest?.enabled,
    params.wallLabelSlots?.enabled,
    hasDetachableFeet(params.base),
    params.base.lightweight,
    interiorFilletRadiusMm(params) > 0,
    resolveSlant(params) !== null,
    resolveLowFront(params) !== null,
    params.lowFront?.label !== undefined,
    new Set(params.compartments.cells).size > 1,
  ];
  return (
    params.cutouts.length +
    lidCutouts +
    params.inserts.length +
    captionCount(params) +
    features.filter(Boolean).length
  );
}

export function baseplateComplexity(params: ResolvedBaseplateParams): number {
  const features = [
    params.magnetHoles,
    params.connectorNubs,
    params.outline !== undefined,
    params.screwHoles?.enabled,
    params.mountMagnets?.enabled,
    params.ecoPlate,
    params.solidFloor,
    params.stackPrint?.enabled,
    params.detachMargins,
    // The generator cuts the lightweight floor unless it is turned off.
    params.lightweight !== false && params.solidFloor !== true,
  ];
  return features.filter(Boolean).length;
}

export function kernelTag(kernel: KernelName): GenerationTags['kernel'] {
  return kernel === 'occt-wasm' ? 'occt' : kernel;
}

let device: { readonly browser: string; readonly cores: string } | null = null;

function deviceTags(): { readonly browser: string; readonly cores: string } {
  if (device === null) {
    const nav = typeof navigator === 'undefined' ? undefined : navigator;
    device = {
      browser: browserFamily(nav?.userAgent ?? ''),
      cores: coreBucket(nav?.hardwareConcurrency),
    };
  }
  return device;
}

/** From the post to the worker until the request settles, on the main thread. */
export function recordGenerationDuration(
  tags: GenerationTags,
  outcome: GenerationOutcome,
  durationMs: number
): void {
  const { browser, cores } = deviceTags();
  recordMetric({
    type: 'histogram',
    name: 'generation.duration',
    value: durationMs,
    unit: 'ms',
    bounds: DURATION_BOUNDS_MS,
    attributes: { ...tags, outcome, browser, cores },
  });
}

export interface FailureDetail {
  /** The worker error's code, from a bounded set. */
  readonly errorCode?: string;
  /** A diagnosis's finding: a feature id, `pocket`, or how it ended. Never a design's own data. */
  readonly cause?: string;
}

export function recordGenerationFailure(
  tags: GenerationTags,
  errorClass: GenerationFailureClass,
  detail: FailureDetail = {}
): void {
  recordMetric({
    type: 'count',
    name: 'generation.failures',
    value: 1,
    attributes: {
      kind: tags.kind,
      stage: tags.stage,
      kernel: tags.kernel,
      error_class: errorClass,
      browser: deviceTags().browser,
      ...(detail.errorCode === undefined ? {} : { error_code: detail.errorCode }),
      ...(detail.cause === undefined ? {} : { cause: detail.cause }),
    },
  });
}

/** From the request (after any debounce) until the worker is sent the build. */
export function recordQueueWait(tags: GenerationTags, waitMs: number): void {
  recordMetric({
    type: 'histogram',
    name: 'generation.queue.wait',
    value: waitMs,
    unit: 'ms',
    bounds: QUEUE_WAIT_BOUNDS_MS,
    attributes: { kind: tags.kind, stage: tags.stage },
  });
}

/** The WASM heap when the worker answered. It never shrinks, so it is the worker's peak. */
export function recordHeapPeak(tags: GenerationTags, heapBytes: number): void {
  recordMetric({
    type: 'histogram',
    name: 'generation.heap.peak',
    value: heapBytes,
    unit: 'bytes',
    bounds: HEAP_BOUNDS_BYTES,
    attributes: { kind: tags.kind, stage: tags.stage },
  });
}

export function recordWorkerReset(reason: WorkerResetReason): void {
  recordMetric({
    type: 'count',
    name: 'generation.worker.resets',
    value: 1,
    attributes: { reason },
  });
}
