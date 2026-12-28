// @vitest-environment jsdom

/**
 * Tests for the offscreen thumbnail regenerator.
 *
 * The full WebGL stack can't run under jsdom, so we mock `THREE.WebGLRenderer`
 * and the generation bridge, then assert the regenerator's *contract* against
 * the mesh data the worker provides:
 *   - calls `geometry.setIndex(...)` when `indices` is present (the bug fix
 *     for the corrupted-thumbnail issue — without it Three.js draws random
 *     triangles between consecutive vertices instead of using the worker's
 *     indexed topology)
 *   - bails early on empty meshes, abort signals, and bridge failures
 *   - releases the bridge ref + disposes the renderer in every exit path
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import type * as ThreeModule from 'three';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';

// vi.mock factories are hoisted above any test-file `const` declarations, so
// references to test-file locals don't work. vi.hoisted lifts these shared
// handles so the mocks can capture into them.
const { generateImmediate, rendererInstances } = vi.hoisted(() => ({
  generateImmediate: vi.fn(),
  rendererInstances: [] as Array<{
    render: ReturnType<typeof vi.fn>;
    setSize: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    forceContextLoss: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock('@/shared/generation/bridge', () => ({
  bridgeManager: {
    acquire: vi.fn().mockResolvedValue({
      generateImmediate,
    }),
    release: vi.fn(),
  },
}));

vi.mock('@/shared/hooks/useThreeColors', () => ({
  THREE_COLORS: {
    light: { gradientTop: '#ffffff', groundBounce: '#cccccc' },
    dark: { gradientTop: '#000000', groundBounce: '#222222' },
  },
}));

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof ThreeModule>('three');
  // Use a `function` (not arrow) so `new THREE.WebGLRenderer(...)` works —
  // Vitest 4 rejects `new` on an arrow-backed mock.
  return {
    ...actual,
    WebGLRenderer: vi.fn().mockImplementation(function () {
      const inst = {
        render: vi.fn(),
        setSize: vi.fn(),
        dispose: vi.fn(),
        forceContextLoss: vi.fn(),
      };
      rendererInstances.push(inst);
      return inst;
    }),
  };
});

// jsdom's HTMLCanvasElement.toDataURL returns an empty string when no 2D
// context is registered. Stub it to a non-null value so the regenerator
// treats the capture as successful.
function stubToDataURL(): void {
  HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue('data:image/webp;base64,FAKE');
}

import { regenerateThumbnail } from './thumbnailRegenerator';
import { useDesignerStore } from '../store/designer';
import { useDesignPreviewStore } from '../store/designPreview';
import { PREEMPTED_BY_EDITOR } from './editorIdle';
// Loaded up front so the render's own dynamic import of it is instant.
import { _resetBridgeLease } from './bridgeLease';
import { bridgeManager } from '@/shared/generation/bridge';

function makeMesh(
  overrides: {
    vertices?: Float32Array;
    normals?: Float32Array;
    indices?: Uint32Array;
    edgeVertices?: Float32Array;
  } = {}
) {
  return {
    vertices: overrides.vertices ?? new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: overrides.normals ?? new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: overrides.indices ?? new Uint32Array([0, 1, 2]),
    edgeVertices: overrides.edgeVertices ?? new Float32Array([0, 0, 0, 1, 0, 0]),
    triangleCount: 1,
  };
}

function makeParams(): BinParams {
  return { ...DEFAULT_BIN_PARAMS };
}

describe('regenerateThumbnail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rendererInstances.length = 0;
    stubToDataURL();
  });

  it('sets the index buffer on the geometry — the core bug fix', async () => {
    const indices = new Uint32Array([0, 1, 2, 1, 2, 0]);
    generateImmediate.mockResolvedValue({ mesh: makeMesh({ indices }) });

    const setIndexSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'setIndex');

    const result = await regenerateThumbnail(makeParams());

    expect(result).toBe('data:image/webp;base64,FAKE');
    expect(setIndexSpy).toHaveBeenCalled();
    const indexAttribute = setIndexSpy.mock.calls[0]?.[0] as THREE.BufferAttribute;
    // setIndex receives a BufferAttribute wrapping our Uint32Array.
    expect(indexAttribute.array).toBe(indices);
    expect(indexAttribute.itemSize).toBe(1);

    setIndexSpy.mockRestore();
  });

  it('draws nothing for a design with a setting of the wrong type', async () => {
    generateImmediate.mockResolvedValue({ mesh: makeMesh() });

    const result = await regenerateThumbnail({ ...makeParams(), wallThickness: 'abc' as never });

    expect(result).toBeNull();
    expect(generateImmediate).not.toHaveBeenCalled();
  });

  it('draws a design with a setting missing, with that part complete', async () => {
    generateImmediate.mockResolvedValue({ mesh: makeMesh() });
    const base = { ...DEFAULT_BIN_PARAMS.base, trayBottom: { attachment: 'friction' } as never };

    expect(await regenerateThumbnail({ ...makeParams(), base })).not.toBeNull();
    const { trayBottom } = (generateImmediate.mock.calls[0][0] as BinParams).base;
    expect(trayBottom).toMatchObject({ attachment: 'friction', extraHeightMm: 0 });
  });

  it("draws a slanted bin's end support beside it, and only when the design asks for one", async () => {
    const addSpy = vi.spyOn(THREE.Object3D.prototype, 'add');
    const meshesAdded = (): number =>
      addSpy.mock.calls.filter(([object]) => object instanceof THREE.Mesh).length;
    const slanted: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
      slant: { angleDeg: 45, side: 'back', endSupport: true },
    };
    generateImmediate.mockResolvedValue({
      mesh: { ...makeMesh(), slantSupportMesh: makeMesh() },
    });

    await regenerateThumbnail(slanted);
    expect(meshesAdded()).toBe(2);

    addSpy.mockClear();
    const { endSupport: _, ...noSupport } = slanted.slant ?? { angleDeg: 45, side: 'back' };
    await regenerateThumbnail({ ...slanted, slant: noSupport });
    expect(meshesAdded()).toBe(1);

    addSpy.mockRestore();
  });

  it('keeps a tall, steeply leaning bin inside the camera far plane', async () => {
    rendererInstances.length = 0;
    generateImmediate.mockResolvedValue({ mesh: { ...makeMesh(), slantSupportMesh: makeMesh() } });
    await regenerateThumbnail({
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      height: 40,
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
      slant: { angleDeg: 60, side: 'back', endSupport: true },
    });
    const [, camera] = rendererInstances[0].render.mock.calls[0] as [
      unknown,
      THREE.PerspectiveCamera,
    ];
    expect(camera.far).toBeGreaterThan(camera.position.length() + 40 * 7);
  });

  it('skips setIndex when the worker returns an empty index buffer', async () => {
    generateImmediate.mockResolvedValue({
      mesh: makeMesh({ indices: new Uint32Array(0) }),
    });
    const setIndexSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'setIndex');

    await regenerateThumbnail(makeParams());

    expect(setIndexSpy).not.toHaveBeenCalled();
    setIndexSpy.mockRestore();
  });

  it('returns null and skips rendering when vertices are empty', async () => {
    generateImmediate.mockResolvedValue({
      mesh: makeMesh({ vertices: new Float32Array(0) }),
    });

    const result = await regenerateThumbnail(makeParams());

    expect(result).toBeNull();
    // No renderer constructed — we bailed before the WebGL setup.
    expect(rendererInstances).toHaveLength(0);
  });

  it('returns null when the abort signal fires before mesh generation', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await regenerateThumbnail(makeParams(), { signal: controller.signal });

    expect(result).toBeNull();
    expect(generateImmediate).not.toHaveBeenCalled();
  });

  it('returns null when the bridge call rejects, and still releases the bridge', async () => {
    generateImmediate.mockRejectedValue(new Error('bridge failed'));

    const result = await regenerateThumbnail(makeParams());

    expect(result).toBeNull();
    // Bridge was acquired and must be released even on the error path.
    expect(bridgeManager.acquire).toHaveBeenCalled();
    expect(bridgeManager.release).toHaveBeenCalled();
  });

  it('disposes the renderer and releases the bridge on the happy path', async () => {
    generateImmediate.mockResolvedValue({ mesh: makeMesh() });

    await regenerateThumbnail(makeParams());

    expect(rendererInstances).toHaveLength(1);
    expect(rendererInstances[0]?.dispose).toHaveBeenCalled();
    expect(rendererInstances[0]?.forceContextLoss).toHaveBeenCalled();
    expect(bridgeManager.release).toHaveBeenCalled();
  });

  it('does NOT call release() when acquire() itself rejects', async () => {
    // BridgeManager.acquire() decrements its own refCount on init failure.
    // If the regenerator's finally also called release(), the count would
    // double-decrement — dropping any outer hold (e.g., the batch-wide
    // acquire in useBackgroundThumbnailRegen's runBatch).
    vi.mocked(bridgeManager.acquire).mockRejectedValueOnce(new Error('init failed'));

    const result = await regenerateThumbnail(makeParams());

    expect(result).toBeNull();
    expect(bridgeManager.acquire).toHaveBeenCalled();
    expect(bridgeManager.release).not.toHaveBeenCalled();
  });

  it('waits for a design preview that is building before it sends', async () => {
    _resetBridgeLease();
    generateImmediate.mockResolvedValue({ mesh: makeMesh() });
    const building = {
      id: 1,
      phase: 'open' as const,
      error: null,
      params: makeParams(),
      proposal: makeParams(),
      generation: { status: 'generating' as const, mesh: null, isDraft: false },
      splitPieceMeshes: [],
    };
    useDesignPreviewStore.setState({ session: building });

    const render = regenerateThumbnail(makeParams());
    // The render has reached the bridge; only the lease holds it now.
    await vi.waitFor(() => expect(bridgeManager.acquire).toHaveBeenCalled());
    // Room for the lease module to load and answer; a granted lease sends at once.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(generateImmediate).not.toHaveBeenCalled();

    useDesignPreviewStore.setState({
      session: { ...building, generation: { ...building.generation, status: 'complete' } },
    });
    await expect(render).resolves.toBe('data:image/webp;base64,FAKE');
    expect(generateImmediate).toHaveBeenCalledTimes(1);
    useDesignPreviewStore.setState({ session: null });
  });

  describe('a render that something else stops', () => {
    const setEditor = (status: 'idle' | 'generating'): void => {
      const { generation } = useDesignerStore.getState();
      useDesignerStore.setState({ generation: { ...generation, status } });
    };

    beforeEach(() => {
      _resetBridgeLease();
      setEditor('idle');
    });
    afterEach(() => {
      vi.useRealTimers();
      setEditor('idle');
      useDesignPreviewStore.setState({ session: null });
    });

    it('says that the editor took the bridge, though its build has ended by then', async () => {
      generateImmediate.mockImplementationOnce(() => {
        setEditor('generating');
        return Promise.reject(new Error('Generation cancelled'));
      });

      const render = regenerateThumbnail(makeParams());
      const outcome = await render.finally(() => setEditor('idle'));

      expect(outcome).toBe(PREEMPTED_BY_EDITOR);
    });

    it('says the same when a preview builds for longer than the wait for the bridge', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      useDesignPreviewStore.setState({
        session: {
          id: 1,
          phase: 'open',
          error: null,
          params: makeParams(),
          proposal: makeParams(),
          generation: { status: 'generating', mesh: null, isDraft: false },
          splitPieceMeshes: [],
        },
      });
      const settled = vi.fn();
      void regenerateThumbnail(makeParams()).then(settled);

      for (let turn = 0; turn < 50 && settled.mock.calls.length === 0; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(1_000);
      }

      expect(settled).toHaveBeenCalledWith(PREEMPTED_BY_EDITOR);
      expect(generateImmediate).not.toHaveBeenCalled();
    });

    it('returns null when another user of the bridge cancels it', async () => {
      generateImmediate.mockRejectedValueOnce(new Error('Generation cancelled'));

      await expect(regenerateThumbnail(makeParams())).resolves.toBeNull();
    });

    it('returns null for a design that cannot be built, whatever the editor does', async () => {
      generateImmediate.mockImplementationOnce(() => {
        setEditor('generating');
        return Promise.reject(new Error('Kernel refused the design'));
      });

      await expect(regenerateThumbnail(makeParams())).resolves.toBeNull();
    });
  });
});
