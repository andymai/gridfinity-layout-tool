import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useGeneration } from './useGeneration';
import { useDesignerStore } from '../store';
import {
  INITIAL_LABEL_LIST_PREVIEW_STATE,
  recordLabelListReport,
  useLabelListPreviewStore,
} from '../store/labelListPreview';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_GENERATION_STATE } from '../constants';
import { buildsHosted } from '../utils/buildHost';
import type { GenerationBridge, KernelName } from '@/shared/generation/bridge';
import type { MeshData } from '@/shared/types/generation';

// Mock bridgeManager to isolate tests from the singleton
const mockBridge = {
  isDestroyed: false,
  init: vi.fn(),
  generate: vi.fn(),
  generateImmediate: vi.fn(),
  generateItem: vi.fn(),
  estimateGenerate: vi.fn(),
  destroy: vi.fn(),
  cancel: vi.fn(),
} as unknown as GenerationBridge;

const mockAcquire = vi.fn<() => Promise<GenerationBridge>>();
const mockRelease = vi.fn();
const mockGet = vi.fn<() => GenerationBridge | null>();
const mockAcquirePreview = vi.fn<() => Promise<GenerationBridge | null>>();
const mockReleasePreview = vi.fn();
let mockActiveKernel: KernelName = 'occt-wasm';

vi.mock('@/shared/generation/bridge', () => ({
  bridgeManager: {
    acquire: () => mockAcquire(),
    release: () => mockRelease(),
    get: () => mockGet(),
    acquirePreview: () => mockAcquirePreview(),
    releasePreview: () => mockReleasePreview(),
  },
  GenerationBridge: vi.fn(),
  getActiveBridge: vi.fn(),
  getActiveKernel: () => mockActiveKernel,
  FAST_EXACT_SKIP_MS: 1000,
  EXACT_IMMEDIATE_MAX_MS: 600,
  FORCE_DRAFT_AFTER_EXACT_MS: 1000,
  MAX_TIMEOUT_MS: 180_000,
  PREVIEW_TIMEOUT_SAFETY: 1.5,
  // Stable threshold — burst behavior is covered by draftPolicy's own tests.
  createDraftSkipGate: () => () => ({ skipBelowMs: 1000, scrubbing: false }),
}));

// Mock the cross-session mesh cache so pre-draft/persist behavior is
// deterministic (real IndexedDB round-trips are covered in meshPersistence.test).
const mockLoadPersisted = vi.fn<() => Promise<MeshData | null>>();
const mockSavePersisted = vi.fn<(key: string, mesh: MeshData) => void>();

vi.mock('@/shared/generation/meshPersistence', () => ({
  // Param- and kernel-sensitive, so both the stale-params guard in the mount
  // pre-draft and the per-kernel namespacing are testable.
  binMeshCacheKey: (p: { width: number }, kernel: KernelName) => `test-key-${kernel}-${p.width}`,
  loadPersistedBinMesh: () => mockLoadPersisted(),
  savePersistedBinMesh: (key: string, mesh: MeshData) => mockSavePersisted(key, mesh),
}));

const arrivalListeners = new Set<(hash: string) => void>();
vi.mock('@/shared/generation/meshStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  subscribeMeshFileArrivals: (listener: (hash: string) => void) => {
    arrivalListeners.add(listener);
    return () => arrivalListeners.delete(listener);
  },
}));

// Pristine default params, captured before any test mutates the store singleton.
// Tests that toggle a feature (e.g. scoop, to force a fallback path) must not
// leak it into the next test, so beforeEach restores this.
const PRISTINE_PARAMS = useDesignerStore.getState().params;

describe('useGeneration', () => {
  beforeEach(() => {
    vi.useFakeTimers();

    (mockBridge as { isDestroyed: boolean }).isDestroyed = false;
    const defaultExactResult = {
      mesh: {
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs: 5,
    };
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockResolvedValue(defaultExactResult);
    // A cheap exact fires through generateImmediate (see EXACT_IMMEDIATE_MAX_MS);
    // both paths yield the same mesh.
    (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mockResolvedValue(
      defaultExactResult
    );

    mockAcquire.mockReset();
    mockAcquire.mockResolvedValue(mockBridge);
    mockRelease.mockReset();
    mockGet.mockReset();
    mockGet.mockReturnValue(mockBridge);
    mockAcquirePreview.mockReset();
    mockAcquirePreview.mockResolvedValue(null); // preview off by default
    mockReleasePreview.mockReset();
    mockLoadPersisted.mockReset();
    mockLoadPersisted.mockResolvedValue(null); // no persisted mesh by default
    mockSavePersisted.mockReset();
    mockActiveKernel = 'occt-wasm';
    // Unknown estimate = slow → the draft path stays active unless a test
    // explicitly predicts a fast exact.
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockReset();
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    // Full store reset — including params, so a feature toggled by one test
    // (forcing a fallback) can't change the next test's direct-mesh eligibility.
    useDesignerStore.setState({
      wasmStatus: 'unloaded',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        isDraft: false,
        progress: 0,
      },
      params: PRISTINE_PARAMS,
      itemKind: 'bin',
      envelope: null,
      structure: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('hosts the builds of the store while it is mounted', () => {
    const { unmount } = renderHook(() => useGeneration());
    expect(buildsHosted()).toBe(true);
    unmount();
    expect(buildsHosted()).toBe(false);
  });

  it('initializes the worker on mount', async () => {
    renderHook(() => useGeneration());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockAcquire).toHaveBeenCalledTimes(1);
    expect(useDesignerStore.getState().wasmStatus).toBe('ready');
  });

  it('sets wasmStatus to loading then ready', async () => {
    expect(useDesignerStore.getState().wasmStatus).toBe('unloaded');

    renderHook(() => useGeneration());

    // Immediately after mount, should be loading
    expect(useDesignerStore.getState().wasmStatus).toBe('loading');

    // After init completes
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(useDesignerStore.getState().wasmStatus).toBe('ready');
  });

  it('triggers initial generation after init', async () => {
    renderHook(() => useGeneration());

    // acquire() resolves + initial generation triggers
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Wait for the generate call (which goes through the bridge, not Worker directly)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(201);
    });

    const state = useDesignerStore.getState();
    expect(state.generation.status).toBe('complete');
    expect(state.generation.mesh).not.toBeNull();
    expect(state.generation.mesh?.vertices).not.toBeNull();
  });

  it('regenerates when params change', async () => {
    renderHook(() => useGeneration());

    // Complete initial generation
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(useDesignerStore.getState().generation.status).toBe('complete');

    // Change params
    act(() => {
      useDesignerStore.getState().setParam('width', 4);
    });

    // Wait for re-generation
    await act(async () => {
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(useDesignerStore.getState().generation.status).toBe('complete');
  });

  it('releases bridge on unmount', async () => {
    const { unmount } = renderHook(() => useGeneration());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mockAcquire).toHaveBeenCalledTimes(1);

    unmount();

    // Should call release() to decrement ref count
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it('releases once when the page closes while the engine loads', async () => {
    let landEngine: (bridge: GenerationBridge) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise((resolve) => {
        landEngine = resolve;
      })
    );
    const { unmount } = renderHook(() => useGeneration());
    unmount();
    expect(mockRelease).not.toHaveBeenCalled();

    await act(async () => {
      landEngine(mockBridge);
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it('does not release when the page closes after a failed load', async () => {
    mockAcquire.mockRejectedValue(new Error('Engine load failed'));
    const { unmount } = renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(useDesignerStore.getState().wasmStatus).toBe('error');

    unmount();

    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('does not release when the load fails after the page closed', async () => {
    let failLoad: (error: Error) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise((_resolve, reject) => {
        failLoad = reject;
      })
    );
    const { unmount } = renderHook(() => useGeneration());
    unmount();

    await act(async () => {
      failLoad(new Error('Engine load failed'));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('leaves no engine status of a closed page', async () => {
    const { unmount } = renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(useDesignerStore.getState().wasmStatus).toBe('ready');

    unmount();

    expect(useDesignerStore.getState().wasmStatus).toBe('unloaded');
  });

  it('does not leave the status at generating when it unmounts mid-build', async () => {
    const { unmount } = renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    act(() => useDesignerStore.getState().setGenerationStatus('generating'));

    unmount();

    expect(useDesignerStore.getState().generation.status).toBe('idle');
  });

  it('handles generation error', async () => {
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Generation failed')
    );

    renderHook(() => useGeneration());

    // acquire() resolves
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Wait for generation attempt
    await act(async () => {
      await vi.advanceTimersByTimeAsync(201);
    });

    const state = useDesignerStore.getState();
    expect(state.generation.status).toBe('error');
    expect(state.generation.mesh?.error).toBe('Generation failed');
    expect(state.generation.mesh?.errorCode).toBeUndefined();
  });

  it('keeps the code of a build that ran out of time', async () => {
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockRejectedValue(
      Object.assign(new Error('Generation timed out'), { code: 'TIMEOUT' })
    );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(201);
    });

    const { generation } = useDesignerStore.getState();
    expect(generation.status).toBe('error');
    expect(generation.mesh?.errorCode).toBe('TIMEOUT');
  });

  it('renders the draft first, then the exact result supersedes it', async () => {
    const draftVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const exactVerts = new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    const meshOf = (vertices: Float32Array, timingMs = 1) => ({
      mesh: {
        vertices,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs,
    });

    const previewBridge = {
      isDestroyed: false,
      generateImmediate: vi.fn().mockResolvedValue(meshOf(draftVerts)),
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);

    // The initial render runs exact-only (preview bridge isn't acquired until
    // after the first generation). Its SLOW timing (>= FAST_EXACT_SKIP_MS)
    // keeps the draft path active for the edit, whose exact is held open so
    // the draft is guaranteed to apply first.
    let resolveExact: (v: unknown) => void = () => {};
    (mockBridge.generate as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(meshOf(exactVerts, 5000))
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveExact = r;
        })
      );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Initial generation is exact-only — no draft, preview now acquired.
    expect(useDesignerStore.getState().generation.isDraft).toBe(false);

    // Edit now that the preview bridge is live → draft on the leading edge.
    // Enable a scoop so the bin is NOT direct-mesh-eligible: that forces the
    // async Manifold draft path this test exercises (a simple bin would instead
    // paint the synchronous direct mesh — covered separately below).
    await act(async () => {
      useDesignerStore.setState((s) => ({
        params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
        generation: { ...s.generation, epoch: 1 },
      }));
      await vi.advanceTimersByTimeAsync(1);
    });

    // Draft on screen; status stays 'generating' (exact still computing).
    let gen = useDesignerStore.getState().generation;
    expect(gen.isDraft).toBe(true);
    expect(gen.mesh?.vertices).toBe(draftVerts);
    expect(gen.status).toBe('generating');

    // Exact lands and supersedes the draft.
    await act(async () => {
      resolveExact(meshOf(exactVerts));
      await vi.advanceTimersByTimeAsync(1);
    });

    gen = useDesignerStore.getState().generation;
    expect(gen.isDraft).toBe(false);
    expect(gen.mesh?.vertices).toBe(exactVerts);
    expect(gen.status).toBe('complete');
  });

  it('paints a synchronous direct-mesh draft for a simple bin, suppressing the Manifold draft', async () => {
    const draftVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const exactVerts = new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    const meshOf = (vertices: Float32Array, timingMs = 1) => ({
      mesh: {
        vertices,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs,
    });

    const generateImmediate = vi.fn().mockResolvedValue(meshOf(draftVerts));
    const previewBridge = {
      isDestroyed: false,
      generateImmediate,
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);

    let resolveExact: (v: unknown) => void = () => {};
    (mockBridge.generate as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(meshOf(exactVerts, 5000))
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveExact = r;
        })
      );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Edit on the default (direct-mesh-eligible) bin. The procedural mesh paints
    // synchronously before the worker runs and the slower Manifold draft is
    // suppressed, so a detailed draft — not the single-triangle Manifold mock —
    // is on screen while the exact result is held open.
    generateImmediate.mockClear();
    await act(async () => {
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: 1 } }));
      await vi.advanceTimersByTimeAsync(1);
    });

    let gen = useDesignerStore.getState().generation;
    expect(gen.isDraft).toBe(true);
    expect(gen.status).toBe('generating');
    // The detailed direct mesh is on screen (hundreds of vertices) — never the
    // 3-vertex Manifold draft, which is suppressed once the direct mesh paints,
    // so the user sees a single draft→exact swap, not draft→draft→exact.
    expect(gen.mesh?.vertices).not.toBe(draftVerts);
    expect(gen.mesh?.vertices?.length ?? 0).toBeGreaterThan(100);

    // The Manifold draft stays suppressed even after timers flush — it must
    // never overwrite the direct mesh with its own (draftVerts) result.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(useDesignerStore.getState().generation.mesh?.vertices).not.toBe(draftVerts);

    // Exact lands and supersedes the direct-mesh draft.
    await act(async () => {
      resolveExact(meshOf(exactVerts));
      await vi.advanceTimersByTimeAsync(1);
    });
    gen = useDesignerStore.getState().generation;
    expect(gen.isDraft).toBe(false);
    expect(gen.mesh?.vertices).toBe(exactVerts);
    expect(gen.status).toBe('complete');
  });

  it('renders a Manifold pre-draft while the exact worker is still loading (cold start)', async () => {
    const draftVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const previewBridge = {
      isDestroyed: false,
      generateImmediate: vi.fn().mockResolvedValue({
        mesh: {
          vertices: draftVerts,
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          triangleCount: 1,
        },
        timingMs: 1,
      }),
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);

    // Hold the exact bridge open — the Manifold worker's WASM is far smaller,
    // so on a real cold start it resolves seconds earlier.
    let resolveAcquire: (bridge: GenerationBridge) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise<GenerationBridge>((r) => {
        resolveAcquire = r;
      })
    );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Pre-draft on screen while the exact worker is still initializing.
    let state = useDesignerStore.getState();
    expect(state.wasmStatus).toBe('loading');
    expect(state.generation.isDraft).toBe(true);
    expect(state.generation.mesh?.vertices).toBe(draftVerts);

    // Exact bridge arrives → initial generation supersedes the pre-draft.
    await act(async () => {
      resolveAcquire(mockBridge);
      await vi.advanceTimersByTimeAsync(1);
    });

    state = useDesignerStore.getState();
    expect(state.wasmStatus).toBe('ready');
    expect(state.generation.isDraft).toBe(false);
    expect(state.generation.status).toBe('complete');
    expect(state.generation.mesh?.vertices).not.toBe(draftVerts);
  });

  it('skips the draft when the last exact was fast — no flicker', async () => {
    const previewBridge = {
      isDestroyed: false,
      // Resolves defensively so a wrongly-dispatched draft fails the assertion
      // below rather than crashing on `.then` of undefined.
      generateImmediate: vi.fn().mockResolvedValue({
        mesh: {
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          triangleCount: 1,
        },
        timingMs: 1,
      }),
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);
    // The exact worker's cache-aware estimate predicts a fast build — well
    // under FAST_EXACT_SKIP_MS — so the draft must not be dispatched.
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200);

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Edit after a fast exact → straight to exact, no draft.
    await act(async () => {
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: 1 } }));
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(previewBridge.generateImmediate).not.toHaveBeenCalled();
    const gen = useDesignerStore.getState().generation;
    expect(gen.isDraft).toBe(false);
    expect(gen.status).toBe('complete');
  });

  it('fires the exact immediately (skips the debounce) when the estimate is cheap', async () => {
    // Cheap prediction, worker idle (non-null) → the exact takes the immediate
    // path instead of the adaptive debounce.
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockClear();
    (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mockClear();
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200);

    renderHook(() => useGeneration());
    await act(async () => {
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: 1 } }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockBridge.generateImmediate).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      true,
      expect.any(Number)
    );
    expect(mockBridge.generate).not.toHaveBeenCalled();
    expect(useDesignerStore.getState().generation.status).toBe('complete');
  });

  it('keeps the debounced exact when the estimate says the build is not cheap', async () => {
    // A prediction at/above the immediate ceiling → the worker is busy enough
    // that firing early could wedge it, so the debounced path stays in charge.
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockClear();
    (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mockClear();
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(5000);

    renderHook(() => useGeneration());
    await act(async () => {
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: 1 } }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(mockBridge.generate).toHaveBeenCalled();
    expect(mockBridge.generateImmediate).not.toHaveBeenCalled();
  });

  it('forces the draft after a slow exact even when the next estimate predicts fast', async () => {
    const draftVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const exactVerts = new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    const meshOf = (vertices: Float32Array, timingMs = 1) => ({
      mesh: {
        vertices,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs,
    });

    const previewGenerate = vi.fn().mockResolvedValue(meshOf(draftVerts));
    const previewBridge = {
      isDestroyed: false,
      generateImmediate: previewGenerate,
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);

    // The initial exact is slow (>= FORCE_DRAFT_AFTER_EXACT_MS), marking the
    // design as slow. The preview bridge is only acquired after that first
    // generation, so the initial render is exact-only.
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockResolvedValue(meshOf(exactVerts, 5000));

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(useDesignerStore.getState().generation.isDraft).toBe(false);

    // The next estimate predicts a fast build, which alone would skip the draft.
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200);
    previewGenerate.mockClear();

    // Enable a scoop so the bin is not direct-mesh-eligible: that forces the
    // async Manifold draft path rather than the synchronous direct mesh.
    await act(async () => {
      useDesignerStore.setState((s) => ({
        params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
        generation: { ...s.generation, epoch: 1 },
      }));
      await vi.advanceTimersByTimeAsync(201);
    });

    // The slow last exact forced the draft despite the fast estimate.
    expect(previewGenerate).toHaveBeenCalled();
  });

  it('shows a draft-only preview and skips the exact when the estimate exceeds the ceiling', async () => {
    const draftVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const meshOf = (vertices: Float32Array, timingMs = 1) => ({
      mesh: {
        vertices,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs,
    });
    const previewGenerate = vi.fn().mockResolvedValue(meshOf(draftVerts));
    const previewBridge = {
      isDestroyed: false,
      generateImmediate: previewGenerate,
      destroy: vi.fn(),
    } as unknown as GenerationBridge;
    mockAcquirePreview.mockResolvedValue(previewBridge);

    // The device-aware estimate says the exact would exceed the 180s preview
    // ceiling on this device, so the exact is skipped and the draft is final.
    (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200_000);

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Isolate the edit from whatever the initial (pre-preview) generation did.
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockClear();
    (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mockClear();
    previewGenerate.mockClear();

    // Scoop so the bin is not direct-mesh-eligible (forces the async path).
    await act(async () => {
      useDesignerStore.setState((s) => ({
        params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
        generation: { ...s.generation, epoch: 1 },
      }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(previewGenerate, 'the draft is shown as the final preview').toHaveBeenCalled();
    expect(mockBridge.generate, 'the exact is skipped').not.toHaveBeenCalled();
    expect(mockBridge.generateImmediate, 'the exact is skipped').not.toHaveBeenCalled();
    expect(useDesignerStore.getState().generation.status).toBe('complete');
  });

  it('persists the exact preview mesh after generation completes', async () => {
    renderHook(() => useGeneration());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(useDesignerStore.getState().generation.status).toBe('complete');
    expect(mockSavePersisted).toHaveBeenCalledTimes(1);
    const [key, mesh] = mockSavePersisted.mock.calls[0];
    expect(key).toMatch(/^test-key-/);
    // The raw bridge mesh (not the store payload) is what gets persisted.
    expect(mesh.vertices).toEqual(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]));
  });

  it('shows but never persists a mesh built while a mesh file was missing', async () => {
    const pendingResult = {
      mesh: {
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs: 5,
      meshesPending: true as const,
      pendingCutouts: ['m1'],
    };
    (mockBridge.generate as ReturnType<typeof vi.fn>).mockResolvedValue(pendingResult);
    (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mockResolvedValue(pendingResult);
    renderHook(() => useGeneration());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(useDesignerStore.getState().generation.status).toBe('complete');
    // The design read names the pockets that this mesh leaves out.
    expect(useDesignerStore.getState().generation.mesh?.pendingCutouts).toEqual(['m1']);
    expect(mockSavePersisted).not.toHaveBeenCalled();
  });

  it('builds again when a mesh file the design was missing arrives', async () => {
    const hash = 'a'.repeat(64);
    useDesignerStore.setState({
      params: {
        ...PRISTINE_PARAMS,
        meshAssets: {
          m1: { name: 'wrench', hash, triangleCount: 1, sizeMm: { x: 1, y: 1, z: 1 }, bytes: 10 },
        },
      },
    });
    const builds = (): number =>
      (mockBridge.generate as ReturnType<typeof vi.fn>).mock.calls.length +
      (mockBridge.generateImmediate as ReturnType<typeof vi.fn>).mock.calls.length;
    const arrive = async (arrived: string): Promise<void> => {
      await act(async () => {
        for (const listener of arrivalListeners) listener(arrived);
        await vi.advanceTimersByTimeAsync(201);
      });
    };
    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });
    const before = builds();

    await arrive('b'.repeat(64));
    expect(builds()).toBe(before);

    await arrive(hash);
    expect(builds()).toBe(before + 1);
  });

  it('builds an imported mesh again when its missing file arrives', async () => {
    const hash = 'c'.repeat(64);
    const generateItem = mockBridge.generateItem as ReturnType<typeof vi.fn>;
    generateItem.mockRejectedValue(new Error('mesh file missing'));
    useDesignerStore.setState({
      itemKind: 'importedMesh',
      envelope: { width: 1, depth: 1 } as never,
      structure: {
        kind: 'importedMesh',
        asset: { name: 'wrench', hash, triangleCount: 1, sizeMm: { x: 1, y: 1, z: 1 }, bytes: 10 },
      } as never,
    });
    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });
    const before = generateItem.mock.calls.length;

    await act(async () => {
      for (const listener of arrivalListeners) listener(hash);
      await vi.advanceTimersByTimeAsync(201);
    });

    expect(generateItem.mock.calls.length).toBe(before + 1);
  });

  // The persisted entry must be namespaced by the kernel that built it,
  // or a Labs engine switch serves the other engine's mesh for unchanged params.
  it('persists under a key namespaced by the active kernel', async () => {
    mockActiveKernel = 'brepkit';
    renderHook(() => useGeneration());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });

    const [key] = mockSavePersisted.mock.calls[0];
    expect(key).toContain('brepkit');
  });

  it('paints a persisted mesh as a pre-draft while the exact worker loads', async () => {
    const cachedVerts = new Float32Array([0, 0, 0, 3, 0, 0, 0, 3, 0]);
    mockLoadPersisted.mockResolvedValue({
      vertices: cachedVerts,
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      edgeVertices: new Float32Array(0),
      triangleCount: 1,
    });

    // Hold the exact bridge open so the persisted mesh is the only thing that
    // can paint (preview bridge is off by default).
    let resolveAcquire: (bridge: GenerationBridge) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise<GenerationBridge>((r) => {
        resolveAcquire = r;
      })
    );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // Persisted pre-draft on screen while the exact worker is still loading.
    let state = useDesignerStore.getState();
    expect(state.wasmStatus).toBe('loading');
    expect(state.generation.isDraft).toBe(true);
    expect(state.generation.mesh?.vertices).toBe(cachedVerts);

    // Exact bridge arrives → initial generation supersedes the pre-draft.
    await act(async () => {
      resolveAcquire(mockBridge);
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(201);
    });

    state = useDesignerStore.getState();
    expect(state.wasmStatus).toBe('ready');
    expect(state.generation.isDraft).toBe(false);
    expect(state.generation.status).toBe('complete');
    expect(state.generation.mesh?.vertices).not.toBe(cachedVerts);
  });

  it('does NOT paint a persisted pre-draft when params changed during WASM load', async () => {
    const cachedVerts = new Float32Array([0, 0, 0, 3, 0, 0, 0, 3, 0]);
    // Hold the persisted load open so we can change params before it resolves.
    let resolveLoad: (mesh: MeshData) => void = () => {};
    mockLoadPersisted.mockReturnValue(
      new Promise<MeshData>((r) => {
        resolveLoad = r;
      })
    );

    // Hold the exact bridge open too — keeps the token at 0 (edits don't
    // regenerate until the bridge is ready), which is exactly the window the
    // guard protects.
    let resolveAcquire: (bridge: GenerationBridge) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise<GenerationBridge>((r) => {
        resolveAcquire = r;
      })
    );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    // User edits width while WASM is still loading, then the stale cache resolves.
    await act(async () => {
      useDesignerStore.setState((s) => ({ params: { ...s.params, width: s.params.width + 1 } }));
      resolveLoad({
        vertices: cachedVerts,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      });
      await vi.advanceTimersByTimeAsync(1);
    });

    // The cached mesh was for the pre-edit params — it must not paint.
    expect(useDesignerStore.getState().generation.mesh?.vertices).not.toBe(cachedVerts);

    // Resolve the held bridge inside act() so the mount effect's follow-on state
    // updates don't emit spurious act() warnings.
    await act(async () => {
      resolveAcquire(mockBridge);
      await vi.advanceTimersByTimeAsync(1);
    });
  });

  it('the persisted pre-draft is not overwritten by the Manifold pre-draft', async () => {
    const cachedVerts = new Float32Array([0, 0, 0, 3, 0, 0, 0, 3, 0]);
    const manifoldVerts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    mockLoadPersisted.mockResolvedValue({
      vertices: cachedVerts,
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      edgeVertices: new Float32Array(0),
      triangleCount: 1,
    });

    // Manifold preview bridge is available (flag on). Its pre-draft only fires
    // while the token is 0, so the cached mesh claiming the token must block it.
    const previewGenerate = vi.fn().mockResolvedValue({
      mesh: {
        vertices: manifoldVerts,
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs: 1,
    });
    mockAcquirePreview.mockResolvedValue({
      isDestroyed: false,
      generateImmediate: previewGenerate,
      destroy: vi.fn(),
    } as unknown as GenerationBridge);

    // Hold the exact bridge open so only the pre-drafts can paint.
    let resolveAcquire: (bridge: GenerationBridge) => void = () => {};
    mockAcquire.mockReturnValue(
      new Promise<GenerationBridge>((r) => {
        resolveAcquire = r;
      })
    );

    renderHook(() => useGeneration());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5);
    });

    // The cached (exact-quality) mesh is on screen; the Manifold pre-draft was
    // suppressed because the cache already claimed the token.
    expect(useDesignerStore.getState().generation.mesh?.vertices).toBe(cachedVerts);
    expect(previewGenerate).not.toHaveBeenCalled();

    await act(async () => {
      resolveAcquire(mockBridge);
      await vi.advanceTimersByTimeAsync(1);
    });
  });

  describe('undo while the undone edit still builds', () => {
    const meshOf = (x: number): { mesh: MeshData; timingMs: number } => ({
      mesh: {
        vertices: new Float32Array([0, 0, 0, x, 0, 0, 0, x, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      },
      timingMs: 5,
    });
    const settle = () => act(() => vi.advanceTimersByTimeAsync(1));

    /** Undoes an edit whose build, or draft, then ends with `end`. */
    const undoThen = async (
      slow: 'generate' | 'draft',
      end: (settleBuild: {
        resolve: (r: ReturnType<typeof meshOf>) => void;
        reject: (e: Error) => void;
      }) => void
    ): Promise<Float32Array | null | undefined> => {
      const generate = mockBridge.generate as ReturnType<typeof vi.fn>;
      const drafts = vi.fn().mockReturnValue(new Promise(() => {}));
      if (slow === 'draft') {
        mockAcquirePreview.mockResolvedValue({
          isDestroyed: false,
          generateImmediate: drafts,
        } as unknown as GenerationBridge);
      }
      // A scoop takes the bin off the direct mesh, so the Manifold draft runs.
      useDesignerStore.setState({
        params: { ...PRISTINE_PARAMS, scoop: { ...PRISTINE_PARAMS.scoop, enabled: true } },
      });
      generate.mockResolvedValue(meshOf(1));
      renderHook(() => useGeneration());
      await settle();
      const before = useDesignerStore.getState().generation.mesh?.vertices;
      const build = Promise.withResolvers<ReturnType<typeof meshOf>>();
      generate.mockReturnValue(slow === 'generate' ? build.promise : new Promise(() => {}));
      if (slow === 'draft') drafts.mockReturnValue(build.promise);
      act(() => useDesignerStore.getState().setParam('width', 5));
      await settle();
      act(() => useDesignerStore.getState().undo());
      end(build);
      await settle();
      return before;
    };

    it.each(['generate', 'draft'] as const)(
      'keeps the bin that undo brought back when the %s of the other lands',
      async (slow) => {
        const before = await undoThen(slow, ({ resolve }) => resolve(meshOf(9)));
        const { generation } = useDesignerStore.getState();
        expect(before).toBeDefined();
        expect(generation.mesh?.vertices).toBe(before);
        expect(generation).toMatchObject({ status: 'complete', isDraft: false });
        expect(generation.builtEpoch, 'nothing is left to wait for').toBe(generation.epoch);
      }
    );

    it('takes no error of the undone edit', async () => {
      const before = await undoThen('generate', ({ reject }) => reject(new Error('too deep')));
      const { generation } = useDesignerStore.getState();
      expect(generation.status).toBe('complete');
      expect(generation.mesh?.vertices).toBe(before);
    });

    it('leaves the model of the undone edit out of the history', async () => {
      const before = await undoThen('generate', ({ resolve }) => resolve(meshOf(9)));
      (mockBridge.generate as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));
      act(() => useDesignerStore.getState().setParam('width', 4));
      await settle();
      act(() => useDesignerStore.getState().undo());
      expect(useDesignerStore.getState().generation.mesh?.vertices).toBe(before);
    });

    it('leaves the timeout of the undone build running, for a worker that is stuck', async () => {
      const cancel = mockBridge.cancel as ReturnType<typeof vi.fn>;
      cancel.mockClear();
      await undoThen('generate', () => {});
      expect(cancel).not.toHaveBeenCalled();
    });

    describe('with a pocket that fits to the nozzle', () => {
      const generate = mockBridge.generate as ReturnType<typeof vi.fn>;
      const setNozzle = (nozzleSizeMm: number): void => {
        useSettingsStore.setState(({ settings }) => ({
          settings: { ...settings, printSettings: { ...settings.printSettings, nozzleSizeMm } },
        }));
      };
      const before = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
      afterEach(() => setNozzle(before));

      /** A bin of the 0.4 mm nozzle, edited to 5 wide and then set to 0.8 mm. */
      const editThenWiden = async (rebuilt: Promise<ReturnType<typeof meshOf>>): Promise<void> => {
        setNozzle(0.4);
        useDesignerStore.setState({
          params: {
            ...PRISTINE_PARAMS,
            label: { ...PRISTINE_PARAMS.label, enabled: true, mode: 'socket' },
          },
        });
        generate.mockResolvedValue(meshOf(1));
        renderHook(() => useGeneration());
        await settle();
        act(() => useDesignerStore.getState().setParam('width', 5));
        await settle();
        generate.mockReturnValue(rebuilt);
        act(() => setNozzle(0.8));
        await settle();
        generate.mockClear();
        generate.mockResolvedValue(meshOf(2));
      };

      it.each([
        ['still builds', () => new Promise<ReturnType<typeof meshOf>>(() => {})],
        ['is built', () => Promise.resolve(meshOf(9))],
      ])('builds what undo brings back for the new nozzle when that %s', async (_, rebuilt) => {
        await editThenWiden(rebuilt());
        act(() => useDesignerStore.getState().undo());
        await settle();
        const { width } = PRISTINE_PARAMS;
        expect(generate).toHaveBeenCalledOnce();
        expect(generate.mock.calls[0][0]).toMatchObject({ width, nozzleSizeMm: 0.8 });
        const { mesh, status } = useDesignerStore.getState().generation;
        expect(mesh?.vertices?.[3]).toBe(2);
        expect(status).toBe('complete');
      });

      it('builds nothing again when the nozzle is the same', async () => {
        await editThenWiden(Promise.resolve(meshOf(9)));
        act(() => useDesignerStore.getState().setParam('width', 4));
        await settle();
        generate.mockClear();
        act(() => useDesignerStore.getState().undo());
        await settle();
        expect(generate).not.toHaveBeenCalled();
      });
    });

    it('forgets what the undone bin reported for the lines of a label list', async () => {
      const generate = mockBridge.generate as ReturnType<typeof vi.fn>;
      generate.mockResolvedValue(meshOf(1));
      renderHook(() => useGeneration());
      await settle();
      act(() => useDesignerStore.getState().setParam('width', 5));
      await settle();
      const { epoch } = useDesignerStore.getState().generation;
      recordLabelListReport(epoch, ['too long'], [{ scope: 'compartment', index: 0 }]);
      act(() => useDesignerStore.getState().undo());
      expect(useDesignerStore.getState().generation.epoch).toBe(epoch);
      expect(useLabelListPreviewStore.getState()).toEqual(INITIAL_LABEL_LIST_PREVIEW_STATE);
    });

    it('builds what undo brings back with the previewed line of a label list', async () => {
      const generate = mockBridge.generate as ReturnType<typeof vi.fn>;
      useDesignerStore.setState({
        params: { ...PRISTINE_PARAMS, label: { ...PRISTINE_PARAMS.label, enabled: true } },
      });
      generate.mockResolvedValue(meshOf(1));
      renderHook(() => useGeneration());
      await settle();
      act(() => useDesignerStore.getState().setParam('width', 5));
      await settle();
      act(() => useLabelListPreviewStore.setState({ line: ['M3'] }));
      await settle();
      generate.mockClear();
      act(() => useDesignerStore.getState().undo());
      await settle();
      act(() => useLabelListPreviewStore.setState(INITIAL_LABEL_LIST_PREVIEW_STATE));
      expect(generate).toHaveBeenCalledOnce();
      expect(generate.mock.calls[0][0]).toMatchObject({
        width: PRISTINE_PARAMS.width,
        compartments: { compartmentTexts: ['M3'] },
      });
    });

    it('builds the next edit as ever', async () => {
      await undoThen('generate', ({ resolve }) => resolve(meshOf(9)));
      const next = meshOf(3);
      (mockBridge.generate as ReturnType<typeof vi.fn>).mockResolvedValue(next);
      act(() => useDesignerStore.getState().setParam('width', 4));
      await settle();
      expect(useDesignerStore.getState().generation.mesh?.vertices).toBe(next.mesh.vertices);
    });
  });

  it('keeps the error of compartments that are too small when an older build lands', async () => {
    const generate = mockBridge.generate as ReturnType<typeof vi.fn>;
    const settle = () => act(() => vi.advanceTimersByTimeAsync(1));
    renderHook(() => useGeneration());
    await settle();
    const built = await (generate.mock.results[0].value as Promise<unknown>);
    const older = Promise.withResolvers<unknown>();
    generate.mockReturnValue(older.promise);
    act(() => useDesignerStore.getState().setParam('height', 5));
    await settle();
    const cols = 30;
    act(() => {
      useDesignerStore.setState((s) => ({
        params: {
          ...s.params,
          compartments: {
            ...s.params.compartments,
            cols,
            rows: 1,
            cells: Array.from({ length: cols }, (_, i) => i),
          },
        },
        generation: { ...s.generation, epoch: s.generation.epoch + 1 },
      }));
    });
    await settle();
    expect(useDesignerStore.getState().generation.status).toBe('error');
    older.resolve(built);
    await settle();
    expect(useDesignerStore.getState().generation.status).toBe('error');
    expect(useDesignerStore.getState().generation.mesh?.vertices).toBeNull();
  });

  describe('builtEpoch', () => {
    it('records the epoch whose exact build landed', async () => {
      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(201);
      });
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(0);

      act(() => useDesignerStore.getState().setParam('width', 4));
      const epoch = useDesignerStore.getState().generation.epoch;
      expect(epoch).toBeGreaterThan(0);
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(0);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(201);
      });
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(epoch);
    });

    it('does not move on a draft that the exact build will replace', async () => {
      const previewGenerate = vi.fn().mockResolvedValue({
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          triangleCount: 1,
        },
        timingMs: 1,
      });
      mockAcquirePreview.mockResolvedValue({
        isDestroyed: false,
        generateImmediate: previewGenerate,
        destroy: vi.fn(),
      } as unknown as GenerationBridge);
      (mockBridge.generate as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));

      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      await act(async () => {
        useDesignerStore.setState((s) => ({
          params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
          generation: { ...s.generation, epoch: 1 },
        }));
        await vi.advanceTimersByTimeAsync(5);
      });

      expect(previewGenerate).toHaveBeenCalled();
      expect(useDesignerStore.getState().generation.isDraft).toBe(true);
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(-1);
    });

    it('moves on the draft-only path, where the draft is the final mesh', async () => {
      const previewGenerate = vi.fn().mockResolvedValue({
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          triangleCount: 1,
        },
        timingMs: 1,
      });
      mockAcquirePreview.mockResolvedValue({
        isDestroyed: false,
        generateImmediate: previewGenerate,
        destroy: vi.fn(),
      } as unknown as GenerationBridge);
      (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200_000);

      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      await act(async () => {
        useDesignerStore.setState((s) => ({
          params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
          generation: { ...s.generation, epoch: 3 },
        }));
        await vi.advanceTimersByTimeAsync(1);
      });

      expect(useDesignerStore.getState().generation.status).toBe('complete');
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(3);
    });

    it('records an error, not a finished mesh, when the draft-only build fails', async () => {
      const previewGenerate = vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('draft kernel failed'), { code: 'KERNEL_CRASHED' })
        );
      mockAcquirePreview.mockResolvedValue({
        isDestroyed: false,
        generateImmediate: previewGenerate,
        destroy: vi.fn(),
      } as unknown as GenerationBridge);
      (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200_000);

      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      await act(async () => {
        useDesignerStore.setState((s) => ({
          params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
          generation: { ...s.generation, epoch: 3 },
        }));
        await vi.advanceTimersByTimeAsync(1);
      });

      const { generation } = useDesignerStore.getState();
      expect(generation.status).toBe('error');
      expect(generation.mesh?.error).toBe('draft kernel failed');
      expect(generation.mesh?.errorCode).toBe('KERNEL_CRASHED');
      expect(generation.builtEpoch).toBe(3);
    });

    it('leaves a cancelled draft-only build unrecorded', async () => {
      const previewGenerate = vi.fn().mockRejectedValue(new Error('Generation cancelled'));
      mockAcquirePreview.mockResolvedValue({
        isDestroyed: false,
        generateImmediate: previewGenerate,
        destroy: vi.fn(),
      } as unknown as GenerationBridge);
      (mockBridge.estimateGenerate as ReturnType<typeof vi.fn>).mockResolvedValue(200_000);

      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      const builtBefore = useDesignerStore.getState().generation.builtEpoch;
      await act(async () => {
        useDesignerStore.setState((s) => ({
          params: { ...s.params, scoop: { ...s.params.scoop, enabled: true } },
          generation: { ...s.generation, epoch: 3 },
        }));
        await vi.advanceTimersByTimeAsync(1);
      });

      expect(useDesignerStore.getState().generation.builtEpoch).toBe(builtBefore);
    });

    it('moves on an error, so a reader waiting for the build is not stranded', async () => {
      (mockBridge.generate as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(201);
      });

      expect(useDesignerStore.getState().generation.status).toBe('error');
      expect(useDesignerStore.getState().generation.builtEpoch).toBe(0);
    });

    it('stays put on a cancelled build', async () => {
      renderHook(() => useGeneration());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(201);
      });
      (mockBridge.generate as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('Generation cancelled')
      );
      act(() => useDesignerStore.getState().setParam('width', 4));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(201);
      });

      expect(useDesignerStore.getState().generation.builtEpoch).toBe(0);
    });
  });
});
