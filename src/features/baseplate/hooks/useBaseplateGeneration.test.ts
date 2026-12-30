import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { mm, gridUnits } from '@gridfinity/branded-types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import type { Drawer, StoredBaseplateParams } from '@/core/types';
import type * as GenerationBridgeModule from '@/shared/generation/bridge';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { lacksPopOutHoles } from './generationMeshEntries';
import {
  useBaseplateGeneration,
  hasMeshOnScreen,
  selectGenerationTriggers,
} from './useBaseplateGeneration';

/** Kernels that land, and builds that finish, only when a test says so. */
const engine = vi.hoisted(() => {
  const state = {
    landExact: (): void => {},
    failLoad: (): void => {},
    release: vi.fn(),
    landDraft: (_available: boolean): void => {},
    exactBuilds: [] as unknown[],
    draftBuilds: [] as unknown[],
    finishDrafts: false,
    finishExact: false,
    failExact: false,
    /** Lands the drafts that were still building. */
    lateDrafts: [] as (() => void)[],
  };
  return state;
});

vi.mock('@/shared/generation/bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof GenerationBridgeModule>();
  const mesh = {
    vertices: new Float32Array(9).fill(7),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    triangleCount: 1,
  };
  const pending = new Promise<never>(() => {});
  const exact = {
    isDestroyed: false,
    generateBaseplate: (params: unknown) => {
      engine.exactBuilds.push(params);
      if (engine.failExact) return Promise.reject(new Error('Timed out'));
      return engine.finishExact ? Promise.resolve({ mesh, timingMs: 1 }) : pending;
    },
  };
  const draft = {
    isDestroyed: false,
    generateBaseplate: (params: unknown) => {
      engine.draftBuilds.push(params);
      if (engine.finishDrafts) return Promise.resolve({ mesh, timingMs: 1 });
      return new Promise((resolve) => {
        engine.lateDrafts.push(() => resolve({ mesh, timingMs: 1 }));
      });
    },
  };
  return {
    ...actual,
    bridgeManager: {
      acquire: () =>
        new Promise((resolve, reject) => {
          engine.landExact = () => resolve(exact);
          engine.failLoad = () => reject(new Error('Engine load failed'));
        }),
      acquirePreview: () =>
        new Promise((resolve) => {
          engine.landDraft = (available) => resolve(available ? draft : null);
        }),
      release: () => engine.release(),
      releasePreview: () => {},
    },
    workerPoolManager: { acquire: () => Promise.resolve(null), release: () => {} },
  };
});

describe('useBaseplateGeneration first load', () => {
  /** Splits on the bed, with pop-out magnets, eco reliefs and detached rails. */
  const POP_OUT_PLATE: Partial<StoredBaseplateParams> = {
    syncWithLayout: false,
    baseplateWidth: gridUnits(13),
    baseplateDepth: gridUnits(11.5),
    magnetHoles: true,
    magnetPopOutHoles: true,
    ecoPlate: true,
    paddingLeft: mm(15),
    paddingBack: mm(14),
    detachMargins: true,
  };

  const openPlate = (plate: Partial<StoredBaseplateParams>, drawer: Partial<Drawer> = {}): void => {
    const layout = createTestLayout();
    useLayoutStore.setState({
      layout: {
        ...layout,
        printBedSize: mm(285),
        drawer: { ...layout.drawer, ...drawer },
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...plate },
      },
    });
  };

  const land = async (kernel: () => void): Promise<void> => {
    await act(async () => {
      kernel();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const page = useBaseplatePageStore.getState;

  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
    engine.exactBuilds = [];
    engine.draftBuilds = [];
    engine.finishDrafts = false;
    engine.finishExact = false;
    engine.failExact = false;
    engine.lateDrafts = [];
    engine.release.mockReset();
  });

  describe('giving the engine back', () => {
    it('releases once when the page closes while the engine loads', async () => {
      const visit = renderHook(() => useBaseplateGeneration());
      visit.unmount();
      expect(engine.release).not.toHaveBeenCalled();

      await land(() => engine.landExact());

      expect(engine.release).toHaveBeenCalledTimes(1);
    });

    it('does not release when the page closes after a failed load', async () => {
      const visit = renderHook(() => useBaseplateGeneration());
      await land(() => engine.failLoad());
      expect(page().wasmStatus).toBe('error');

      visit.unmount();

      expect(engine.release).not.toHaveBeenCalled();
    });

    it('does not release when the load fails after the page closed', async () => {
      const visit = renderHook(() => useBaseplateGeneration());
      visit.unmount();

      await land(() => engine.failLoad());

      expect(engine.release).not.toHaveBeenCalled();
    });

    it('releases once when the page closes after the engine loaded', async () => {
      const visit = renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      expect(engine.release).not.toHaveBeenCalled();

      visit.unmount();

      expect(engine.release).toHaveBeenCalledTimes(1);
    });

    it('leaves no engine status of a closed page', async () => {
      const visit = renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      expect(page().wasmStatus).toBe('ready');

      visit.unmount();

      expect(page().wasmStatus).toBe('unloaded');
    });
  });

  it('paints a split pop-out plate before any kernel is up', () => {
    openPlate(POP_OUT_PLATE);
    renderHook(() => useBaseplateGeneration());

    expect(page().tiling?.isSplit).toBe(true);
    expect(page().pieceMeshes).toHaveLength(page().tiling?.pieces.length ?? 0);
    for (const piece of page().pieceMeshes) {
      expect(piece.mesh.vertices?.length).toBeGreaterThan(0);
    }
    expect(page().generation.status).toBe('generating');
  });

  it('paints an unsplit pop-out plate before any kernel is up', () => {
    openPlate({ ...POP_OUT_PLATE, baseplateWidth: gridUnits(4), baseplateDepth: gridUnits(4) });
    renderHook(() => useBaseplateGeneration());

    expect(page().tiling?.isSplit).toBe(false);
    expect(page().generation.mesh?.vertices?.length).toBeGreaterThan(0);
  });

  it('refines the first paint on the draft kernel while the exact build runs', async () => {
    engine.finishDrafts = true;
    openPlate(POP_OUT_PLATE);
    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    expect(engine.exactBuilds.length).toBeGreaterThan(0);

    await land(() => engine.landDraft(true));

    expect(engine.draftBuilds[0]).toMatchObject({ magnetPopOutHoles: true, ecoPlate: true });
    expect(page().pieceMeshes[0].mesh.vertices?.[0]).toBe(7);
    expect(page().generation.status).toBe('generating');
  });

  it('keeps the first paint when the draft kernel cannot load', async () => {
    openPlate(POP_OUT_PLATE);
    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(false));

    expect(engine.draftBuilds).toHaveLength(0);
    expect(page().pieceMeshes.length).toBeGreaterThan(0);
  });

  it('drafts no plate that the first paint already draws in full', async () => {
    openPlate({ ...POP_OUT_PLATE, magnetPopOutHoles: false, ecoPlate: false });
    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(true));

    expect(page().pieceMeshes.length).toBeGreaterThan(0);
    expect(engine.draftBuilds).toHaveLength(0);
  });

  it('drafts a plate that waits for the kernel once, not twice', async () => {
    openPlate({
      ...POP_OUT_PLATE,
      detachMargins: false,
      baseplateWidth: gridUnits(30),
      baseplateDepth: gridUnits(30),
    });
    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    expect(engine.exactBuilds).toHaveLength(0);

    await land(() => engine.landDraft(true));

    expect(engine.draftBuilds).toHaveLength(1);
    expect(engine.exactBuilds).toHaveLength(0);
  });

  describe('a plate too large for the exact build', () => {
    const LARGE: Partial<StoredBaseplateParams> = {
      syncWithLayout: false,
      baseplateWidth: gridUnits(30),
      baseplateDepth: gridUnits(30),
      magnetHoles: true,
      magnetPopOutHoles: false,
      ecoPlate: false,
      paddingLeft: mm(15),
      paddingBack: mm(14),
    };
    const firstVertex = (): number | undefined => page().pieceMeshes[0]?.mesh.vertices?.[0];

    it('settles on the draft that opens the underside', async () => {
      engine.finishDrafts = true;
      openPlate(LARGE);
      renderHook(() => useBaseplateGeneration());
      expect(page().pieceMeshes.length).toBeGreaterThan(0);

      await land(() => engine.landExact());
      await land(() => engine.landDraft(true));

      expect(firstVertex()).toBe(7);
      expect(page().generation.status).toBe('complete');
      expect(engine.exactBuilds).toHaveLength(0);
    });

    it('keeps the instant mesh when the draft kernel cannot load', async () => {
      openPlate(LARGE);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      await land(() => engine.landDraft(false));

      expect(page().pieceMeshes.length).toBeGreaterThan(0);
      expect(page().generation.status).toBe('complete');
      expect(engine.exactBuilds).toHaveLength(0);
    });

    it('drafts the plate as it is now when it was edited while the kernel loaded', async () => {
      engine.finishDrafts = true;
      openPlate(LARGE);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      act(() => openPlate({ ...LARGE, magnetDepth: mm(3) }));
      await land(() => engine.landDraft(true));

      expect(engine.draftBuilds.at(-1)).toMatchObject({ magnetDepth: 3 });
      expect(firstVertex()).toBe(7);
      expect(page().generation.status).toBe('complete');
    });

    it('keeps an exact build that was slow, but done before the draft kernel', async () => {
      engine.finishExact = true;
      engine.finishDrafts = true;
      openPlate({ ...LARGE, baseplateWidth: gridUnits(4), baseplateDepth: gridUnits(4) });
      renderHook(() => useBaseplateGeneration());
      let clock = 0;
      const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 60_000));
      await land(() => engine.landExact());
      now.mockRestore();
      expect(page().generation.status).toBe('complete');
      const finished = page().generation.mesh;

      await land(() => engine.landDraft(true));

      expect(engine.exactBuilds).toHaveLength(1);
      expect(engine.draftBuilds).toHaveLength(0);
      expect(page().generation.mesh).toBe(finished);
    });

    it('needs no draft with a solid floor, which the instant mesh draws', async () => {
      openPlate({ ...LARGE, solidFloor: true });
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      await land(() => engine.landDraft(true));

      expect(engine.draftBuilds).toHaveLength(0);
      expect(page().generation.status).toBe('complete');
    });
  });

  it('never paints a rectangle for a shaped plate', () => {
    openPlate(
      { magnetHoles: true, magnetPopOutHoles: true, syncWithLayout: true },
      {
        width: gridUnits(4),
        depth: gridUnits(4),
        outline: {
          vertices: [
            { x: 0, y: 0 },
            { x: 168, y: 0 },
            { x: 168, y: 84 },
            { x: 84, y: 168 },
            { x: 0, y: 168 },
          ],
        },
      }
    );
    renderHook(() => useBaseplateGeneration());

    expect(hasMeshOnScreen(page())).toBe(false);
  });

  it('repaints the stand-in when the plate changes before a kernel is up', () => {
    openPlate(POP_OUT_PLATE);
    renderHook(() => useBaseplateGeneration());
    const first = page().pieceMeshes;

    act(() => openPlate({ ...POP_OUT_PLATE, baseplateWidth: gridUnits(10) }));

    expect(page().pieceMeshes).not.toBe(first);
    expect(page().pieceMeshes).toHaveLength(page().tiling?.pieces.length ?? 0);
  });

  it('leaves a finished plate alone when the page opens again', async () => {
    engine.finishDrafts = true;
    engine.finishExact = true;
    openPlate(POP_OUT_PLATE);
    const firstVisit = renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    firstVisit.unmount();
    engine.finishExact = false;
    const finished = page().pieceMeshes;
    const rails = [{ id: 'rail' }] as unknown as ReturnType<typeof page>['marginMeshes'];
    page().setMarginMeshes(rails);

    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(true));

    expect(engine.draftBuilds).toHaveLength(0);
    expect(page().pieceMeshes).toBe(finished);
    expect(page().marginMeshes).toBe(rails);
  });

  it('still refines a stand-in left by a visit that ended early', async () => {
    engine.finishDrafts = true;
    openPlate(POP_OUT_PLATE);
    renderHook(() => useBaseplateGeneration()).unmount();

    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(true));

    expect(page().pieceMeshes[0].mesh.vertices?.[0]).toBe(7);
  });

  it('drops a draft that lands after the page has closed', async () => {
    openPlate({ ...POP_OUT_PLATE, baseplateWidth: gridUnits(4), baseplateDepth: gridUnits(4) });
    const visit = renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(true));
    expect(engine.lateDrafts).toHaveLength(1);

    visit.unmount();
    const left = page().generation.mesh;
    await land(() => engine.lateDrafts[0]());

    expect(page().generation.mesh).toBe(left);
  });

  describe('when the exact build fails', () => {
    beforeEach(() => {
      engine.failExact = true;
    });

    it('keeps the stand-in to export from, and still knows it is one', async () => {
      openPlate(POP_OUT_PLATE);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());

      expect(page().generation.status).toBe('complete');
      expect(page().keptFailure).toBe('Timed out');
      expect(hasMeshOnScreen(page())).toBe(true);
      expect(page().showsStandIn).toBe(true);
    });

    it('takes a draft that arrives later, and still reports the failure', async () => {
      engine.finishDrafts = true;
      openPlate(POP_OUT_PLATE);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      await land(() => engine.landDraft(true));

      expect(page().keptFailure).toBe('Timed out');
      expect(page().showsStandIn).toBe(false);
      expect(page().generation.status).toBe('complete');
      expect(hasMeshOnScreen(page())).toBe(true);
    });

    it('knows that a finished plate lacks holes that were turned on after it', async () => {
      engine.failExact = false;
      engine.finishExact = true;
      const plain = { ...POP_OUT_PLATE, magnetPopOutHoles: false, ecoPlate: false };
      openPlate(plain);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      expect(page().generation.status).toBe('complete');

      engine.failExact = true;
      await land(() => openPlate({ ...plain, magnetPopOutHoles: true }));

      expect(page().keptFailure).toBe('Timed out');
      expect(lacksPopOutHoles(page(), { magnetHoles: true, magnetPopOutHoles: true })).toBe(true);
    });

    it('keeps a draft that shows the pop-out holes', async () => {
      engine.failExact = false;
      engine.finishDrafts = true;
      openPlate(POP_OUT_PLATE);
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());
      await land(() => engine.landDraft(true));

      engine.failExact = true;
      engine.finishDrafts = false;
      await land(() => openPlate({ ...POP_OUT_PLATE, paddingLeft: mm(16) }));

      expect(page().generation.status).toBe('complete');
      expect(hasMeshOnScreen(page())).toBe(true);
    });

    it('keeps a plate whose first paint draws everything', async () => {
      openPlate({ ...POP_OUT_PLATE, magnetPopOutHoles: false, ecoPlate: false });
      renderHook(() => useBaseplateGeneration());
      await land(() => engine.landExact());

      expect(page().generation.status).toBe('complete');
      expect(hasMeshOnScreen(page())).toBe(true);
    });
  });

  /** The canvas reads split and unsplit meshes from different slots. */
  it('keeps a plate on screen when an edit makes it split', async () => {
    openPlate({ ...POP_OUT_PLATE, baseplateWidth: gridUnits(4), baseplateDepth: gridUnits(4) });
    renderHook(() => useBaseplateGeneration());
    await land(() => engine.landExact());
    await land(() => engine.landDraft(true));

    act(() => openPlate(POP_OUT_PLATE));

    expect(page().tiling?.isSplit).toBe(true);
    expect(page().pieceMeshes.length).toBeGreaterThan(0);
  });
});

/** Mirror of `useShallow`'s comparison: top-level Object.is over every key. */
function shallowEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every((k) => Object.is(a[k], b[k]));
}

describe('selectGenerationTriggers', () => {
  const makeState = (
    connectorStyle: 'dovetail' | 'dovetailKey' | undefined,
    overrides: Partial<StoredBaseplateParams> = {}
  ): Parameters<typeof selectGenerationTriggers>[0] =>
    ({
      layout: {
        gridUnitMm: 42,
        printBedSize: 256,
        printBedDepth: 256,
        drawer: { width: 400, depth: 300, fractionalEdgeX: 'end', fractionalEdgeY: 'end' },
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: mm(6),
          magnetDepth: mm(2),
          paddingLeft: mm(0),
          paddingRight: mm(0),
          paddingFront: mm(0),
          paddingBack: mm(0),
          connectorNubs: true,
          syncWithLayout: true,
          baseplateWidth: gridUnits(10),
          baseplateDepth: gridUnits(10),
          cornerRadius: mm(0),
          invertDovetails: false,
          preferIdenticalPieces: false,
          connectorStyle,
          ...overrides,
        },
      },
    }) as unknown as Parameters<typeof selectGenerationTriggers>[0];

  /**
   * Regression: switching Dovetail -> Dovetail key changes only
   * `connectorStyle`. If that field is absent from the regeneration trigger set,
   * `useShallow` reports the selection unchanged and the piece meshes never
   * regenerate — the exploded preview keeps showing male dovetails while the
   * separately-generated dovetail keys appear. The trigger object MUST change.
   */
  it('produces a different trigger selection when connectorStyle changes', () => {
    const dovetail = selectGenerationTriggers(makeState('dovetail'));
    const dovetailKey = selectGenerationTriggers(makeState('dovetailKey'));
    expect(shallowEqual(dovetail, dovetailKey)).toBe(false);
  });

  it('produces an equal trigger selection when nothing changes', () => {
    const a = selectGenerationTriggers(makeState('dovetailKey'));
    const b = selectGenerationTriggers(makeState('dovetailKey'));
    expect(shallowEqual(a, b)).toBe(true);
  });

  /**
   * Regression: toggling half-grid margin fill changes only
   * `overTileHalfGrid`. If that field is absent from the trigger set, the
   * preview never regenerates and keeps the plain over-tile mesh.
   */
  it('produces a different trigger selection when overTileHalfGrid changes', () => {
    const makeFillState = (overTileHalfGrid: boolean) =>
      makeState(undefined, { overTile: true, overTileHalfGrid });
    const plain = selectGenerationTriggers(makeFillState(false));
    const halfGrid = selectGenerationTriggers(makeFillState(true));
    expect(shallowEqual(plain, halfGrid)).toBe(false);
  });

  /**
   * Regression: enabling the solid floor or dragging its thickness changes only
   * `solidFloor`/`solidFloorThickness`. If those are absent from the trigger set,
   * the preview never regenerates and the plate keeps its old height/underside.
   */
  it('produces a different trigger selection when solidFloor toggles', () => {
    const off = makeState(undefined);
    const on = makeState(undefined, { solidFloor: true });
    expect(shallowEqual(selectGenerationTriggers(off), selectGenerationTriggers(on))).toBe(false);
  });

  it('regenerates when magnet crush ribs or the chamfered mouth toggle', () => {
    const plain = selectGenerationTriggers(makeState(undefined, { magnetHoles: true }));
    for (const flag of ['magnetCrushRibs', 'magnetChamfer'] as const) {
      const on = selectGenerationTriggers(
        makeState(undefined, { magnetHoles: true, [flag]: true })
      );
      expect(shallowEqual(plain, on)).toBe(false);
    }
  });

  it('ignores the press-fit flags while magnet holes are off', () => {
    const a = selectGenerationTriggers(makeState(undefined));
    const b = selectGenerationTriggers(
      makeState(undefined, { magnetCrushRibs: true, magnetChamfer: true })
    );
    expect(shallowEqual(a, b)).toBe(true);
  });

  it('regenerates when eco plate mode toggles', () => {
    const off = makeState(undefined, { ecoPlate: false });
    const on = makeState(undefined, { ecoPlate: true });
    expect(shallowEqual(selectGenerationTriggers(off), selectGenerationTriggers(on))).toBe(false);
  });

  it('produces a different trigger selection when solidFloorThickness changes (floor on)', () => {
    const thin = makeState(undefined, { solidFloor: true, solidFloorThickness: mm(0.8) });
    const thick = makeState(undefined, { solidFloor: true, solidFloorThickness: mm(2) });
    expect(shallowEqual(selectGenerationTriggers(thin), selectGenerationTriggers(thick))).toBe(
      false
    );
  });

  it('ignores solidFloorThickness while the floor is off (no needless regen)', () => {
    const a = makeState(undefined, { solidFloor: false, solidFloorThickness: mm(0.8) });
    const b = makeState(undefined, { solidFloor: false, solidFloorThickness: mm(2) });
    expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
  });

  /**
   * Regression: toggling mount-down screws (or editing any screw field)
   * changed only `screwHoles`, which was absent from the trigger set — the
   * preview kept the stale plate until an unrelated param changed.
   */
  describe('mount-down screw params', () => {
    const screws = (over: Partial<StoredBaseplateParams['screwHoles'] & object> = {}) =>
      ({
        enabled: true,
        diameter: mm(3.4),
        headStyle: 'countersink',
        ...over,
      }) as StoredBaseplateParams['screwHoles'];

    it('produces a different trigger selection when screws toggle', () => {
      const off = makeState(undefined);
      const on = makeState(undefined, { screwHoles: screws() });
      expect(shallowEqual(selectGenerationTriggers(off), selectGenerationTriggers(on))).toBe(false);
    });

    it('produces a different trigger selection when the shaft diameter changes', () => {
      const a = makeState(undefined, { screwHoles: screws({ diameter: mm(3.4) }) });
      const b = makeState(undefined, { screwHoles: screws({ diameter: mm(4.5) }) });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('produces a different trigger selection when the head style changes', () => {
      const a = makeState(undefined, { screwHoles: screws({ headStyle: 'countersink' }) });
      const b = makeState(undefined, { screwHoles: screws({ headStyle: 'counterbore' }) });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('produces a different trigger selection when screws per piece changes', () => {
      const a = makeState(undefined, { screwHoles: screws({ screwsPerPiece: 4 }) });
      const b = makeState(undefined, { screwHoles: screws({ screwsPerPiece: 6 }) });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('produces a different trigger selection when the counterbore depth changes (counterbore head)', () => {
      const a = makeState(undefined, {
        screwHoles: screws({ headStyle: 'counterbore', counterboreDepth: mm(2) }),
      });
      const b = makeState(undefined, {
        screwHoles: screws({ headStyle: 'counterbore', counterboreDepth: mm(3) }),
      });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('ignores screw geometry fields while screws are disabled (no needless regen)', () => {
      const a = makeState(undefined, { screwHoles: screws({ enabled: false, diameter: mm(3.4) }) });
      const b = makeState(undefined, { screwHoles: screws({ enabled: false, diameter: mm(4.5) }) });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });

    it('ignores screw fields while stacking strips them (no needless regen)', () => {
      const stack = { enabled: true, gapMm: mm(0.2) } as const;
      const a = makeState(undefined, { stackPrint: stack, screwHoles: screws() });
      const b = makeState(undefined, {
        stackPrint: stack,
        screwHoles: screws({ diameter: mm(4.5) }),
      });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });
  });

  describe('mount magnet params', () => {
    const magnets = (over: Partial<StoredBaseplateParams['mountMagnets'] & object> = {}) =>
      ({
        enabled: true,
        diameter: mm(6.5),
        depth: mm(2),
        ...over,
      }) as StoredBaseplateParams['mountMagnets'];

    it.each([
      ['toggle', undefined, magnets()],
      ['depth', magnets(), magnets({ depth: mm(2.5) })],
      ['diameter', magnets(), magnets({ diameter: mm(6) })],
      ['count', magnets({ perPiece: 4 }), magnets({ perPiece: 6 })],
      ['chamfer', magnets(), magnets({ chamfer: true })],
      ['crush ribs', magnets(), magnets({ crushRibs: true })],
    ])('produces a different trigger selection when the %s changes', (_field, before, after) => {
      const a = makeState(undefined, { mountMagnets: before });
      const b = makeState(undefined, { mountMagnets: after });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('ignores magnet fields while stacking strips them (no needless regen)', () => {
      const stack = { enabled: true, gapMm: mm(0.2) } as const;
      const a = makeState(undefined, { stackPrint: stack, mountMagnets: magnets() });
      const b = makeState(undefined, {
        stackPrint: stack,
        mountMagnets: magnets({ depth: mm(2.5) }),
      });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });
  });

  /**
   * Regression: the connector fit offset shifts every connector clearance, but
   * was absent from the trigger set — stepping it left the exploded preview's
   * tongues and grooves at the old clearance until an unrelated param changed.
   */
  describe('connectorFitOffset', () => {
    it('produces a different trigger selection when the offset changes (connectors on)', () => {
      const a = makeState('dovetail', { connectorFitOffset: 0 });
      const b = makeState('dovetail', { connectorFitOffset: 0.2 });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('produces a different trigger selection when the offset changes (margin seam on, connectors off)', () => {
      const seam = {
        connectorNubs: false,
        detachMargins: true,
        detachMarginConnector: true,
      } as const;
      const a = makeState(undefined, { ...seam, connectorFitOffset: 0 });
      const b = makeState(undefined, { ...seam, connectorFitOffset: 0.2 });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('ignores the offset when nothing can consume it (no needless regen)', () => {
      const a = makeState(undefined, { connectorNubs: false, connectorFitOffset: 0 });
      const b = makeState(undefined, { connectorNubs: false, connectorFitOffset: 0.2 });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });
  });

  /**
   * Regression: `lightweight` reaches the generator (the underside cross
   * cutter) but was absent from the trigger set. No UI writes it today, but
   * synced/imported params can carry it.
   */
  describe('lightweight', () => {
    it('produces a different trigger selection when lightweight changes (magnets on)', () => {
      const a = makeState(undefined, { magnetHoles: true, lightweight: true });
      const b = makeState(undefined, { magnetHoles: true, lightweight: false });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('produces a different trigger selection when lightweight changes (screws on, magnets off)', () => {
      const screws = { enabled: true, diameter: mm(3.4), headStyle: 'countersink' } as const;
      const a = makeState(undefined, { magnetHoles: false, screwHoles: screws, lightweight: true });
      const b = makeState(undefined, {
        magnetHoles: false,
        screwHoles: screws,
        lightweight: false,
      });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(false);
    });

    it('ignores lightweight while magnets and screws are off (no needless regen)', () => {
      const a = makeState(undefined, { magnetHoles: false, lightweight: true });
      const b = makeState(undefined, { magnetHoles: false, lightweight: false });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });

    it('ignores lightweight while stacking strips magnets (no needless regen)', () => {
      const stack = { enabled: true, gapMm: mm(0.2) } as const;
      const a = makeState(undefined, { magnetHoles: true, stackPrint: stack, lightweight: true });
      const b = makeState(undefined, { magnetHoles: true, stackPrint: stack, lightweight: false });
      expect(shallowEqual(selectGenerationTriggers(a), selectGenerationTriggers(b))).toBe(true);
    });
  });
});

describe('hasMeshOnScreen', () => {
  /**
   * Regression: an earlier version used `mesh?.vertices !== null`, which
   * short-circuits to `undefined !== null === true` when `mesh` itself is
   * `null`. That caused BREP failures on a blank canvas to take the
   * "graceful preview" branch (toast only) instead of showing the red error
   * overlay — leaving the user with nothing visible AND no clear error.
   */
  it('reports false on a blank canvas (mesh is null, no pieces)', () => {
    expect(
      hasMeshOnScreen({
        pieceMeshes: { length: 0 },
        generation: { mesh: null },
      })
    ).toBe(false);
  });

  it('reports false when mesh exists but vertices are null', () => {
    expect(
      hasMeshOnScreen({
        pieceMeshes: { length: 0 },
        generation: { mesh: { vertices: null } },
      })
    ).toBe(false);
  });

  it('reports true when single-piece mesh has vertices', () => {
    expect(
      hasMeshOnScreen({
        pieceMeshes: { length: 0 },
        generation: { mesh: { vertices: new Float32Array([0, 0, 0]) } },
      })
    ).toBe(true);
  });

  it('reports true when split pieces are present', () => {
    expect(
      hasMeshOnScreen({
        pieceMeshes: { length: 4 },
        generation: { mesh: null },
      })
    ).toBe(true);
  });
});
