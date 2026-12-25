import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { designId } from '@/core/types';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { useDesignerStore } from '../store/designer';
import { useDesignPreviewStore } from '../store/designPreview';
import { getPendingMeshCache, _resetPendingMeshCache } from '../store/helpers';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_HISTORY,
  DEFAULT_UI_STATE,
} from '../constants/defaults';
import type { BinParams, GenerationResult, SavedDesign } from '../types';
import { _resetBridgeLease, acquireBridgeLease } from './bridgeLease';
import { setLiveExactSplit } from './splitPieces';
import { registerCanvasView, type CanvasView } from '../components/PreviewCanvas/canvasViews';
import {
  applyDesignPreview,
  clearDesignPreview,
  startDesignPreview,
  _resetDesignPreview,
} from './designPreview';
import { layoutCommands } from '@/test/layoutCommands';

const workerMesh = (marker: number) => ({
  mesh: {
    vertices: new Float32Array([marker, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    triangleCount: 1,
  },
  timingMs: 5,
});

const { bridge, draftBridge, manager } = vi.hoisted(() => {
  const bridge = {
    kernel: 'occt-wasm',
    init: vi.fn(() => Promise.resolve()),
    isDestroyed: false,
    currentRequestId: null as string | null,
    estimateGenerate: vi.fn(),
    generateImmediate: vi.fn(),
    generateSplitPreview: vi.fn(),
    cancel: vi.fn(),
  };
  const draftBridge = {
    kernel: 'manifold',
    init: vi.fn(() => Promise.resolve()),
    isDestroyed: false,
    currentRequestId: null as string | null,
    generateImmediate: vi.fn(),
    generateSplitPreview: vi.fn(),
    cancel: vi.fn(),
  };
  const manager = {
    acquire: vi.fn(() => Promise.resolve(bridge)),
    release: vi.fn(),
    acquirePreview: vi.fn(() => Promise.resolve(null as typeof draftBridge | null)),
    releasePreview: vi.fn(),
  };
  return { bridge, draftBridge, manager };
});

vi.mock('@/shared/generation/bridge', () => ({
  bridgeManager: manager,
  MAX_TIMEOUT_MS: 180_000,
  PREVIEW_TIMEOUT_SAFETY: 1.5,
}));

const { arrivals } = vi.hoisted(() => ({ arrivals: new Set<(hash: string) => void>() }));
vi.mock('@/shared/generation/meshStore', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  subscribeMeshFileArrivals: (listener: (hash: string) => void) => {
    arrivals.add(listener);
    return () => arrivals.delete(listener);
  },
}));

// The instant draft has its own tests; here every mesh comes from the bridge.
vi.mock('@/shared/generation/directMesh', () => ({
  canBinUseDirectMesh: () => false,
  generateBinDirect: vi.fn(),
}));

const LIVE: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2 };
const PROPOSED: BinParams = { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2 };

const LIVE_MESH: GenerationResult = {
  vertices: new Float32Array([9, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array(0),
  error: null,
  timingMs: 1,
};

function preview() {
  return useDesignPreviewStore.getState().session;
}

function nozzle(): number {
  return useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** A pending bridge call this test settles by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setLiveStatus(status: 'generating' | 'complete' | 'error'): void {
  useDesignerStore.getState().setGenerationStatus(status);
}

describe('design preview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A queued answer a test never used must not leak into the next one.
    for (const fn of [
      bridge.estimateGenerate,
      bridge.generateImmediate,
      bridge.generateSplitPreview,
      bridge.cancel,
      draftBridge.generateImmediate,
      draftBridge.generateSplitPreview,
      draftBridge.cancel,
    ]) {
      fn.mockReset();
    }
    _resetBridgeLease();
    _resetDesignPreview();
    _resetPendingMeshCache();
    bridge.estimateGenerate.mockResolvedValue(null);
    bridge.currentRequestId = null;
    draftBridge.currentRequestId = null;
    let requests = 0;
    bridge.generateImmediate.mockImplementation(() => {
      bridge.currentRequestId = `preview-${++requests}`;
      return Promise.resolve(workerMesh(1));
    });
    setLiveExactSplit(null);
    bridge.generateSplitPreview.mockResolvedValue({ pieces: [] });
    draftBridge.generateImmediate.mockResolvedValue(workerMesh(2));
    manager.acquirePreview.mockResolvedValue(null);
    layoutCommands.setPrintBedSize(256);
    useDesignerStore.setState({
      params: LIVE,
      itemKind: 'bin',
      envelope: null,
      structure: null,
      currentDesignId: 'live-design',
      history: { ...DEFAULT_HISTORY },
      transactionDepth: 0,
      ui: { ...DEFAULT_UI_STATE },
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: LIVE_MESH,
        epoch: 4,
        builtEpoch: 4,
      },
    });
  });

  afterEach(() => {
    _resetDesignPreview();
    _resetBridgeLease();
  });

  it('builds the proposal in the live request shape and writes nothing to the design', async () => {
    const before = useDesignerStore.getState();
    const cacheBefore = getPendingMeshCache(useDesignerStore.getState());
    const designerWrites = vi.fn();
    const stop = useDesignerStore.subscribe(designerWrites);

    expect(startDesignPreview(PROPOSED)).toBe(true);
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

    expect(bridge.generateImmediate).toHaveBeenCalledWith(
      withSocketNozzle(PROPOSED, nozzle()),
      undefined,
      true,
      0
    );
    expect(preview()?.params).toBe(PROPOSED);
    expect(preview()?.generation.mesh?.vertices?.[0]).toBe(1);

    clearDesignPreview();
    stop();
    expect(
      designerWrites,
      'no store write: no autosave, no history, no mesh'
    ).not.toHaveBeenCalled();
    expect(useDesignerStore.getState()).toBe(before);
    expect(
      getPendingMeshCache(useDesignerStore.getState()),
      'the undo mesh cache is untouched'
    ).toBe(cacheBefore);
    expect(preview()).toBeNull();
  });

  it('waits while the live design builds, then builds', async () => {
    setLiveStatus('generating');
    startDesignPreview(PROPOSED);
    await flush();
    expect(bridge.generateImmediate).not.toHaveBeenCalled();
    expect(preview()?.generation.status).toBe('generating');

    setLiveStatus('complete');
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
    expect(bridge.generateImmediate).toHaveBeenCalledTimes(1);
  });

  it('gives way to a live build that takes the bridge, then builds again', async () => {
    const first = deferred<ReturnType<typeof workerMesh>>();
    bridge.generateImmediate.mockReturnValueOnce(first.promise);
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(1));

    // The live build's request cancels the preview's.
    setLiveStatus('generating');
    first.reject(new Error('Generation cancelled'));
    await flush();
    expect(bridge.generateImmediate).toHaveBeenCalledTimes(1);
    expect(preview()?.generation.status).toBe('generating');

    setLiveStatus('complete');
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
    expect(bridge.generateImmediate).toHaveBeenCalledTimes(2);
  });

  it('never sends while a live build that started after the grant is running', async () => {
    const estimate = deferred<number | null>();
    bridge.estimateGenerate.mockReturnValueOnce(estimate.promise);
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(bridge.estimateGenerate).toHaveBeenCalledTimes(1));

    setLiveStatus('generating');
    estimate.resolve(null);
    await flush();
    expect(
      bridge.generateImmediate,
      'a send now would cancel the live build'
    ).not.toHaveBeenCalled();

    setLiveStatus('complete');
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
  });

  it('ends on a hand edit and drops the build in flight', async () => {
    const pending = deferred<ReturnType<typeof workerMesh>>();
    bridge.generateImmediate.mockReturnValueOnce(pending.promise);
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(1));

    useDesignerStore.getState().setParam('width', 4);
    expect(preview()).toBeNull();

    pending.resolve(workerMesh(1));
    await flush();
    expect(preview()).toBeNull();
  });

  it('ends on an undo that restores a cached mesh, which leaves the epoch alone', async () => {
    const store = useDesignerStore.getState();
    store.setGenerationResult(LIVE_MESH);
    store.setParam('height', 5);
    const editedEpoch = useDesignerStore.getState().generation.epoch;
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

    useDesignerStore.getState().undo();
    expect(useDesignerStore.getState().generation.epoch, 'a cache hit').toBe(editedEpoch);
    expect(useDesignerStore.getState().params.height).toBe(LIVE.height);
    expect(preview()).toBeNull();
  });

  it('ends when another design opens or a new one starts', async () => {
    startDesignPreview(PROPOSED);
    useDesignerStore.getState().newDesign();
    expect(preview()).toBeNull();

    useDesignerStore.setState({ currentDesignId: 'live-design', params: LIVE });
    startDesignPreview(PROPOSED);
    const other: SavedDesign = {
      id: designId('other'),
      name: 'Other',
      params: { ...DEFAULT_BIN_PARAMS, width: 5 },
      thumbnail: null,
      exportFileNameConfig: null,
      createdAt: '2026-01-22T00:00:00.000Z',
      updatedAt: '2026-01-22T00:00:00.000Z',
    };
    useDesignerStore.getState().loadDesign(other);
    expect(preview()).toBeNull();
  });

  it('refuses anything but a bin', () => {
    useDesignerStore.setState({ itemKind: 'assembly' });
    expect(startDesignPreview(PROPOSED)).toBe(false);
    expect(preview()).toBeNull();
  });

  describe('Apply', () => {
    function applyProposal(): boolean {
      return applyDesignPreview(() => {
        const store = useDesignerStore.getState();
        store.startTransaction();
        store.setParams(PROPOSED);
        store.commitTransaction();
      });
    }

    it('keeps the preview on top until the live build of the applied epoch lands', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      expect(applyProposal()).toBe(true);
      const applied = useDesignerStore.getState();
      expect(applied.params.width, 'Apply wrote the design').toBe(PROPOSED.width);
      expect(applied.history.past).toHaveLength(1);
      expect(preview()?.phase, 'Apply is not a hand edit').toBe('applied');

      // The old build finishing, or a draft, does not end it.
      useDesignerStore.getState().setBuiltEpoch(applied.generation.epoch - 1);
      expect(preview()?.phase).toBe('applied');

      useDesignerStore.getState().setGenerationResult(LIVE_MESH);
      useDesignerStore.getState().setBuiltEpoch(applied.generation.epoch);
      expect(preview()?.phase).toBe('leaving');
      await vi.waitFor(() => expect(preview()).toBeNull());
    });

    it('fades on a live error for the applied epoch', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      applyProposal();
      const epoch = useDesignerStore.getState().generation.epoch;

      setLiveStatus('error');
      useDesignerStore.getState().setBuiltEpoch(epoch);
      expect(preview()?.phase).toBe('leaving');
    });

    it('ends at once on a hand edit after Apply', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      applyProposal();

      useDesignerStore.getState().setParam('height', 9);
      expect(preview()).toBeNull();
    });

    it('waits for the live split pieces when the preview shows pieces', async () => {
      layoutCommands.setPrintBedSize(100);
      const big: BinParams = { ...DEFAULT_BIN_PARAMS, width: 6, depth: 2 };
      const piece = {
        col: 0,
        row: 0,
        label: 'A',
        widthUnits: 2,
        depthUnits: 2,
        offsetX: 0,
        offsetY: 0,
        vertices: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
      };
      bridge.generateSplitPreview.mockResolvedValue({ pieces: [piece, piece, piece] });
      startDesignPreview(big);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      expect(preview()?.splitPieceMeshes).toHaveLength(3);

      applyDesignPreview(() => useDesignerStore.getState().setParams(big));
      const epoch = useDesignerStore.getState().generation.epoch;
      useDesignerStore.getState().setBuiltEpoch(epoch);
      expect(preview()?.phase, 'the live canvas still shows the old pieces').toBe('applied');

      // Draft pieces land first; the preview waits for the exact cut.
      useDesignerStore.getState().setSplitPieceMeshes([]);
      expect(preview()?.phase).toBe('applied');

      setLiveExactSplit(useDesignerStore.getState().params);
      expect(preview()?.phase).toBe('leaving');
    });

    it('does nothing without an open preview', () => {
      const mutate = vi.fn();
      expect(applyDesignPreview(mutate)).toBe(false);
      expect(mutate).not.toHaveBeenCalled();
    });
  });

  it('shows the draft as the final mesh when the exact would pass the preview ceiling', async () => {
    manager.acquirePreview.mockResolvedValue(draftBridge);
    bridge.estimateGenerate.mockResolvedValue(200_000);
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

    expect(draftBridge.generateImmediate).toHaveBeenCalledWith(
      withSocketNozzle(PROPOSED, nozzle()),
      expect.any(Function)
    );
    expect(bridge.generateImmediate).not.toHaveBeenCalled();
    expect(preview()?.generation.isDraft).toBe(true);
  });

  it('reports a build error without a mesh from an earlier proposal', async () => {
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

    bridge.generateImmediate.mockRejectedValueOnce(new Error('kernel failed'));
    startDesignPreview({ ...PROPOSED, width: 4 });
    expect(
      preview()?.generation.mesh,
      'the last mesh stays while the next one builds'
    ).not.toBeNull();
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('error'));
    expect(preview()?.error).toBe('kernel failed');
    expect(preview()?.generation.mesh).toBeNull();
  });

  it('releases the bridges it took', async () => {
    manager.acquirePreview.mockResolvedValue(draftBridge);
    startDesignPreview(PROPOSED);
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
    await flush();
    expect(manager.release).toHaveBeenCalledTimes(manager.acquire.mock.calls.length);
    expect(manager.releasePreview).toHaveBeenCalledTimes(1);
  });

  describe('view hand-off', () => {
    const commands = {
      setCameraPreset: vi.fn(),
      resetView: vi.fn(),
      fitView: vi.fn(),
      toggleWireframe: vi.fn(),
      toggleXray: vi.fn(),
      toggleCut: vi.fn(),
      toggleProjection: vi.fn(),
    };
    const view: CanvasView = {
      pose: { position: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1] },
      center: [0, 0, 0],
      framedDistance: 100,
      projection: 'perspective',
      wireframe: false,
      xray: true,
      supportsShown: false,
      activePreset: null,
      atStart: false,
      lidOffsetMm: 0,
      feetOffsetMm: 0,
      restOffsetMm: 0,
      cutView: NO_CUT,
    };

    it('hands the preview view to the live canvas before it fades, and on discard', async () => {
      const liveWrite = vi.fn();
      const stopLive = registerCanvasView('live', { read: () => view, write: liveWrite, commands });
      const stopPreview = registerCanvasView('preview', {
        read: () => view,
        write: vi.fn(),
        commands,
      });

      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      applyDesignPreview(() => useDesignerStore.getState().setParams(PROPOSED));
      expect(liveWrite).not.toHaveBeenCalled();
      useDesignerStore.getState().setBuiltEpoch(useDesignerStore.getState().generation.epoch);
      expect(preview()?.phase).toBe('leaving');
      expect(liveWrite).toHaveBeenCalledWith(view);

      liveWrite.mockClear();
      startDesignPreview(PROPOSED);
      clearDesignPreview();
      expect(liveWrite).toHaveBeenCalledWith(view);
      stopLive();
      stopPreview();
    });
  });

  describe('a revision', () => {
    it('keeps the shown mesh with the params it was built from until the new mesh lands', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      const revision = { ...PROPOSED, width: 5 };
      const pending = deferred<ReturnType<typeof workerMesh>>();
      bridge.generateImmediate.mockReturnValueOnce(pending.promise);
      startDesignPreview(revision);

      expect(preview()?.proposal).toBe(revision);
      expect(preview()?.params, 'the old mesh shows with its own params').toBe(PROPOSED);
      expect(preview()?.generation.mesh?.vertices?.[0]).toBe(1);

      pending.resolve(workerMesh(7));
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      expect(preview()?.params).toBe(revision);
      expect(preview()?.generation.mesh?.vertices?.[0]).toBe(7);
    });

    it('ends at Apply when the shown mesh belongs to the proposal before it', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      bridge.generateImmediate.mockReturnValueOnce(new Promise(() => {}));
      const revision = { ...PROPOSED, width: 5 };
      startDesignPreview(revision);

      expect(applyDesignPreview(() => useDesignerStore.getState().setParams(revision))).toBe(true);
      expect(useDesignerStore.getState().params.width).toBe(5);
      expect(preview(), 'no old mesh held over the applied design').toBeNull();
    });
  });

  describe('inputs outside the design', () => {
    it('builds again when the nozzle changes', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      const nozzleBefore = nozzle();

      useSettingsStore.setState((s) => ({
        settings: {
          ...s.settings,
          printSettings: { ...s.settings.printSettings, nozzleSizeMm: nozzleBefore + 0.2 },
        },
      }));
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(2));
      expect(bridge.generateImmediate).toHaveBeenLastCalledWith(
        withSocketNozzle(PROPOSED, nozzleBefore + 0.2),
        undefined,
        true,
        0
      );
      useSettingsStore.setState((s) => ({
        settings: {
          ...s.settings,
          printSettings: { ...s.settings.printSettings, nozzleSizeMm: nozzleBefore },
        },
      }));
    });

    it('builds again when the app split mode changes, unless the proposal chose its own', async () => {
      const setSplitMode = (mode: 'equal' | 'gridLines'): void =>
        useSettingsStore.setState((s) => ({ settings: { ...s.settings, splitMode: mode } }));
      setSplitMode('equal');
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      setSplitMode('gridLines');
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      startDesignPreview({ ...PROPOSED, splitMode: 'gridLines' });
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(3));
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));
      setSplitMode('equal');
      await Promise.resolve();
      expect(bridge.generateImmediate).toHaveBeenCalledTimes(3);
    });

    it('builds again when the print bed changes', async () => {
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      layoutCommands.setPrintBedSize(220);
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(2));
    });

    it('builds again when a mesh file the proposal names arrives, and not for another', async () => {
      const withMesh: BinParams = {
        ...PROPOSED,
        meshAssets: { m1: { hash: 'hash-1' } } as unknown as BinParams['meshAssets'],
      };
      startDesignPreview(withMesh);
      await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

      arrivals.forEach((listener) => listener('another-hash'));
      await flush();
      expect(bridge.generateImmediate).toHaveBeenCalledTimes(1);

      arrivals.forEach((listener) => listener('hash-1'));
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(2));
    });
  });

  it('cuts split pieces on the draft path too', async () => {
    layoutCommands.setPrintBedSize(100);
    manager.acquirePreview.mockResolvedValue(draftBridge);
    bridge.estimateGenerate.mockResolvedValue(200_000);
    draftBridge.generateSplitPreview.mockResolvedValue({
      pieces: [
        {
          col: 0,
          row: 0,
          label: 'A',
          widthUnits: 2,
          depthUnits: 2,
          offsetX: 0,
          offsetY: 0,
          vertices: new Float32Array(9),
          normals: new Float32Array(9),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
        },
      ],
    });
    startDesignPreview({ ...DEFAULT_BIN_PARAMS, width: 6, depth: 2 });
    await vi.waitFor(() => expect(preview()?.generation.status).toBe('complete'));

    expect(draftBridge.generateSplitPreview).toHaveBeenCalled();
    expect(preview()?.generation.isDraft).toBe(true);
    expect(preview()?.splitPieceMeshes).toHaveLength(1);
  });

  describe('a discarded build', () => {
    it('cancels its own request and frees the bridge at once', async () => {
      const pending = deferred<ReturnType<typeof workerMesh>>();
      bridge.generateImmediate.mockImplementationOnce(() => {
        bridge.currentRequestId = 'preview-own';
        return pending.promise;
      });
      bridge.cancel.mockImplementation(() => pending.reject(new Error('Generation cancelled')));
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(1));

      clearDesignPreview();
      expect(bridge.cancel).toHaveBeenCalledTimes(1);
      const next = await acquireBridgeLease('background', undefined, 50);
      expect(next, 'the bridge is free for the next build').not.toBeNull();
      next?.release();
    });

    it('frees the bridge when discarded during its split, and cancels nothing', async () => {
      layoutCommands.setPrintBedSize(100);
      const split = deferred<{ pieces: [] }>();
      bridge.generateSplitPreview.mockReturnValueOnce(split.promise);
      startDesignPreview({ ...DEFAULT_BIN_PARAMS, width: 6, depth: 2 });
      await vi.waitFor(() => expect(bridge.generateSplitPreview).toHaveBeenCalledTimes(1));

      clearDesignPreview();
      expect(
        bridge.cancel,
        'a split slot holds no id to tell a live split apart'
      ).not.toHaveBeenCalled();
      const next = await acquireBridgeLease('background', undefined, 50);
      expect(next).not.toBeNull();
      next?.release();
    });

    it('claims no request when the result cache answered its send', async () => {
      const pending = deferred<ReturnType<typeof workerMesh>>();
      // A cache hit claims no request id; another request still owns the bridge.
      bridge.currentRequestId = 'live-draft';
      bridge.generateImmediate.mockImplementationOnce(() => pending.promise);
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(1));

      clearDesignPreview();
      expect(bridge.cancel).not.toHaveBeenCalled();
    });

    it('leaves alone a live request that took the bridge over', async () => {
      const pending = deferred<ReturnType<typeof workerMesh>>();
      bridge.generateImmediate.mockImplementationOnce(() => {
        bridge.currentRequestId = 'preview-own';
        return pending.promise;
      });
      startDesignPreview(PROPOSED);
      await vi.waitFor(() => expect(bridge.generateImmediate).toHaveBeenCalledTimes(1));

      // The live build's request replaced the preview's.
      bridge.currentRequestId = 'live-1';
      clearDesignPreview();
      expect(bridge.cancel).not.toHaveBeenCalled();
    });
  });
});
