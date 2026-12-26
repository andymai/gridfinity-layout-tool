import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { MetricSample } from '@/shared/analytics/posthog/recordMetric';

const recordMetric = vi.hoisted(() => vi.fn<(sample: MetricSample) => void>());
vi.mock('@/shared/analytics/posthog/recordMetric', () => ({ recordMetric }));

import { ExportTimeoutError, GenerationTimeoutError, WorkerRequestError } from './bridgeTypes';
import { MeshUnavailableError } from './meshDelivery';
import { classifyFailure, describeRequest, recordDiagnosis, recordRun } from './requestMetricsSink';
import type { FinishedRun } from './requestMetricsSink';

const GENERATE = {
  type: 'GENERATE',
  payload: { params: DEFAULT_BIN_PARAMS, requestId: 'x', withLabelPlates: false },
} as const;

function names(): string[] {
  return recordMetric.mock.calls.map(([sample]) => sample.name);
}

describe('recordRun', () => {
  const run = (overrides: Partial<FinishedRun>): FinishedRun => ({
    message: GENERATE,
    kernel: 'occt-wasm',
    startedAt: 100,
    postedAt: 150,
    settledAt: 1_150,
    heapBytes: null,
    failed: false,
    error: undefined,
    ...overrides,
  });

  beforeEach(() => {
    recordMetric.mockReset();
  });

  it('records the wait from the request to the post, and the build from the post', () => {
    recordRun(run({}));

    expect(recordMetric.mock.calls.map(([sample]) => [sample.name, sample.value])).toEqual([
      ['generation.queue.wait', 50],
      ['generation.duration', 1_000],
    ]);
  });

  it('counts a failure before the post as init, with no duration', () => {
    recordRun(run({ postedAt: null, failed: true, error: new Error('Worker failed to start') }));

    expect(names()).toEqual(['generation.failures']);
    expect(recordMetric.mock.calls[0]?.[0].attributes).toMatchObject({ error_class: 'init' });
  });

  it('names the error code of a failure', () => {
    const error = new WorkerRequestError('failed', 'BREP_BOOLEAN_FAILED', []);
    recordRun(run({ failed: true, error }));

    expect(recordMetric.mock.calls.at(-1)?.[0].attributes).toMatchObject({
      error_class: 'kernel',
      error_code: 'BREP_BOOLEAN_FAILED',
    });
  });

  it('names no code for an error that the bridge did not make', () => {
    const error = Object.assign(new Error('Worker failed to start'), { code: 'my-bin-name' });
    recordRun(run({ postedAt: null, failed: true, error }));

    expect(recordMetric.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty('error_code');
  });

  it.each([new ExportTimeoutError(), new GenerationTimeoutError()])(
    'names the code of $name',
    (error) => {
      recordRun(run({ failed: true, error }));

      expect(recordMetric.mock.calls.at(-1)?.[0].attributes).toMatchObject({
        error_code: 'TIMEOUT',
      });
    }
  );

  it('records the heap when the worker reported one', () => {
    recordRun(run({ heapBytes: 64 * 1024 * 1024 }));

    expect(names()).toContain('generation.heap.peak');
  });
});

describe('recordDiagnosis', () => {
  beforeEach(() => {
    recordMetric.mockReset();
  });

  it('counts the failure of the search with its cause, tagged as the build that failed', () => {
    const error = new WorkerRequestError('failed', 'BREP_BOOLEAN_FAILED', []);
    recordDiagnosis({
      params: DEFAULT_BIN_PARAMS,
      kernel: 'manifold',
      stage: 'draft',
      error,
      cause: 'handles',
    });

    expect(names()).toEqual(['generation.failures']);
    expect(recordMetric.mock.calls[0]?.[0].attributes).toMatchObject({
      kind: 'bin',
      stage: 'draft',
      kernel: 'manifold',
      error_class: 'kernel',
      error_code: 'BREP_BOOLEAN_FAILED',
      cause: 'handles',
    });
  });

  it('tags the diagnosis of a failed split export with the split stage', () => {
    recordDiagnosis({
      params: DEFAULT_BIN_PARAMS,
      kernel: 'occt-wasm',
      stage: 'split',
      error: new WorkerRequestError('Split export failed', undefined, []),
      cause: 'stacking_lip',
    });

    expect(recordMetric.mock.calls[0]?.[0].attributes).toMatchObject({
      stage: 'split',
      error_class: 'kernel',
      cause: 'stacking_lip',
    });
  });

  it('counts nothing for a cancelled build', () => {
    recordDiagnosis({
      params: DEFAULT_BIN_PARAMS,
      kernel: 'occt-wasm',
      stage: 'exact',
      error: new Error('Generation cancelled'),
      cause: 'none',
    });

    expect(names()).toEqual([]);
  });
});

describe('describeRequest', () => {
  it('returns null for a message that builds nothing', () => {
    expect(describeRequest({ type: 'CANCEL', requestId: 'x' }, 'occt-wasm')).toBeNull();
  });

  it('tags a split preview with the split stage', () => {
    const tags = describeRequest(
      {
        type: 'GENERATE_SPLIT_PREVIEW',
        payload: { params: DEFAULT_BIN_PARAMS, requestId: 'x', cutPlanesX: [], cutPlanesY: [] },
      },
      'occt-wasm'
    );
    expect(tags).toMatchObject({ kind: 'bin', stage: 'split', kernel: 'occt' });
  });

  it('tags a label plate export without a size', () => {
    const tags = describeRequest(
      {
        type: 'EXPORT_LABEL_PLATES',
        payload: { requestId: 'x', plates: [], options: {} as never, format: 'stl' },
      },
      'brepkit'
    );
    expect(tags).toEqual({
      kind: 'label_plate',
      stage: 'export',
      kernel: 'brepkit',
      size: 'none',
      complexity: 'none',
    });
  });
});

describe('classifyFailure', () => {
  const worker = (code?: ConstructorParameters<typeof WorkerRequestError>[1], causes?: string[]) =>
    new WorkerRequestError('failed', code, causes);

  it.each([
    [new Error('Generation cancelled'), true, 'cancelled', null],
    [new Error('Export superseded'), false, 'cancelled', null],
    [new ExportTimeoutError(), true, 'timeout', 'timeout'],
    [new GenerationTimeoutError(), true, 'timeout', 'timeout'],
    [worker('OUT_OF_MEMORY'), true, 'oom', 'oom'],
    [new MeshUnavailableError(), false, 'error', 'mesh_unavailable'],
    [new Error('Worker failed to initialize: x'), false, 'error', 'init'],
    [worker('KERNEL_CRASHED'), true, 'error', 'kernel'],
    [worker('BREP_BOOLEAN_FAILED'), true, 'error', 'kernel'],
    [worker(), true, 'error', 'kernel'],
    [worker('INVALID_PARAMS'), true, 'error', 'invalid_params'],
    [worker('EMPTY_GEOMETRY'), true, 'error', 'invalid_params'],
    [
      worker('UNKNOWN', [
        'STL export failed',
        'degenerate geometry the STL writer cannot serialize',
      ]),
      true,
      'error',
      'unserializable',
    ],
    [new Error('Worker was reset after a geometry kernel crash'), true, 'error', 'worker_crash'],
  ] as const)('classifies %s', (error, posted, outcome, errorClass) => {
    expect(classifyFailure(error, posted)).toEqual({ outcome, errorClass });
  });
});
