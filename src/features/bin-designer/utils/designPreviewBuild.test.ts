import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { buildDesignPreview } from './designPreviewBuild';
import type { DesignPreviewBuildJob } from './designPreviewBuild';
import { tryPreviewBuild } from './findBuildCause';
import { acquireBridgeLease } from './bridgeLease';
import type * as BridgeModule from '@/shared/generation/bridge';

const fake = vi.hoisted(() => {
  const unmute = vi.fn();
  const bridge = {
    kernel: 'occt-wasm',
    init: vi.fn(() => Promise.resolve()),
    isDestroyed: false,
    currentRequestId: null as string | null,
    requestMetrics: { mute: vi.fn(() => unmute) },
    estimateGenerate: vi.fn(() => Promise.resolve(100)),
    generateImmediate: vi.fn(),
    generateSplitPreview: vi.fn(() => Promise.resolve({ pieces: [] })),
    cancel: vi.fn(),
  };
  const draft = {
    ...bridge,
    kernel: 'manifold',
    requestMetrics: { mute: vi.fn(() => unmute) },
    generateImmediate: vi.fn(),
  };
  const acquire = vi.fn(() => Promise.resolve(bridge));
  const acquirePreview = vi.fn((): Promise<typeof draft | null> => Promise.resolve(null));
  return { bridge, draft, unmute, acquire, acquirePreview };
});

vi.mock('@/shared/generation/bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof BridgeModule>()),
  bridgeManager: {
    acquire: () => fake.acquire() as unknown as Promise<GenerationBridge>,
    acquirePreview: () => fake.acquirePreview() as unknown as Promise<GenerationBridge | null>,
    release: vi.fn(),
    releasePreview: vi.fn(),
  },
}));

const meshResult = {
  mesh: {
    vertices: new Float32Array(9),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    triangleCount: 1,
  },
  timingMs: 1,
};

function job(over: Partial<DesignPreviewBuildJob> = {}): DesignPreviewBuildJob {
  return {
    params: DEFAULT_BIN_PARAMS,
    signal: new AbortController().signal,
    onDraft: vi.fn(),
    onBuilt: vi.fn(),
    onError: vi.fn(),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.bridge.generateImmediate.mockResolvedValue(meshResult);
});

describe('buildDesignPreview', () => {
  it('mutes the metrics of an untracked send, and only while it starts', async () => {
    let mutedAtSend = false;
    let finish: (result: typeof meshResult) => void = () => undefined;
    fake.bridge.generateImmediate.mockImplementation(() => {
      mutedAtSend =
        fake.bridge.requestMetrics.mute.mock.calls.length === 1 &&
        fake.unmute.mock.calls.length === 0;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const built = buildDesignPreview(job({ untracked: true }));
    await vi.waitFor(() => expect(fake.bridge.generateImmediate).toHaveBeenCalled());
    expect(mutedAtSend).toBe(true);
    // A live build that supersedes this one now keeps its metrics.
    expect(fake.unmute).toHaveBeenCalledTimes(1);
    finish(meshResult);
    await built;
  });

  it('leaves the metrics alone for a tracked job', async () => {
    await buildDesignPreview(job());
    expect(fake.bridge.requestMetrics.mute).not.toHaveBeenCalled();
  });

  it('gives the kernel error and its kernel with the message', async () => {
    const error = new Error('BRep failed');
    fake.bridge.generateImmediate.mockRejectedValue(error);
    const onError = vi.fn();
    await buildDesignPreview(job({ onError }));
    expect(onError).toHaveBeenCalledWith('BRep failed', {
      error,
      kernel: 'occt-wasm',
      stage: 'exact',
    });
  });

  it('frees the bridge at once when it stops while a new worker starts', async () => {
    fake.bridge.init.mockReturnValueOnce(new Promise<void>(() => undefined));
    const stop = new AbortController();
    const onError = vi.fn();
    const done = buildDesignPreview(job({ signal: stop.signal, onError }));
    await vi.waitFor(() => expect(fake.bridge.init).toHaveBeenCalled());

    stop.abort();
    const next = await acquireBridgeLease('background', undefined, 50);
    expect(next, 'the bridge is free for the next build').not.toBeNull();
    next?.release();
    await done;
    expect(fake.bridge.generateImmediate).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('names the draft kernel for a design that builds as a draft only', async () => {
    const error = new Error('Manifold failed');
    fake.acquirePreview.mockResolvedValueOnce(fake.draft);
    fake.bridge.estimateGenerate.mockResolvedValueOnce(10 * 60_000);
    fake.draft.generateImmediate.mockRejectedValueOnce(error);
    const onError = vi.fn();
    await buildDesignPreview(job({ onError }));
    expect(onError).toHaveBeenCalledWith('Manifold failed', {
      error,
      kernel: 'manifold',
      stage: 'draft',
    });
    expect(fake.bridge.generateImmediate).not.toHaveBeenCalled();
  });

  it('cuts no split pieces when the job turns them off', async () => {
    const wide = { ...DEFAULT_BIN_PARAMS, width: 20, depth: 20 };
    await buildDesignPreview(job({ params: wide }));
    expect(fake.bridge.generateSplitPreview).toHaveBeenCalledTimes(1);
    fake.bridge.generateSplitPreview.mockClear();
    await buildDesignPreview(job({ params: wide, splitPieces: false }));
    expect(fake.bridge.generateSplitPreview).not.toHaveBeenCalled();
  });
});

describe('tryPreviewBuild', () => {
  const signal = (): AbortSignal => new AbortController().signal;

  it('says built when the build lands', async () => {
    expect(await tryPreviewBuild(DEFAULT_BIN_PARAMS, signal())).toEqual({ built: true });
  });

  it('gives the kernel failure of a build that fails', async () => {
    const error = new Error('BRep failed');
    fake.bridge.generateImmediate.mockRejectedValue(error);
    expect(await tryPreviewBuild(DEFAULT_BIN_PARAMS, signal())).toEqual({
      built: false,
      failure: { error, kernel: 'occt-wasm', stage: 'exact' },
    });
  });

  it('fails a design whose compartments do not fit, with no kernel failure', async () => {
    const crowded = {
      ...DEFAULT_BIN_PARAMS,
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 60 },
    };
    expect(await tryPreviewBuild(crowded, signal())).toEqual({ built: false, failure: null });
    expect(fake.bridge.generateImmediate).not.toHaveBeenCalled();
  });

  it('rejects when a worker that a reset replaced cannot start', async () => {
    fake.bridge.init.mockRejectedValueOnce(new Error('Worker failed to initialize: x'));
    await expect(tryPreviewBuild(DEFAULT_BIN_PARAMS, signal())).rejects.toThrow(
      'Worker failed to initialize'
    );
    expect(fake.bridge.generateImmediate).not.toHaveBeenCalled();
  });

  it('rejects when the engine cannot start, since that says nothing of the design', async () => {
    fake.acquire.mockRejectedValueOnce(new Error('Worker failed to start'));
    await expect(tryPreviewBuild(DEFAULT_BIN_PARAMS, signal())).rejects.toThrow(
      'Worker failed to start'
    );
  });
});
