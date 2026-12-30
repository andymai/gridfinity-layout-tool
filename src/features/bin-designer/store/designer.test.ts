import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import type { GenerationResult, SavedDesign } from '../types';
import {
  DEFAULT_BIN_PARAMS,
  DESIGNER_CONSTRAINTS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '../constants';

const reconcileMock = vi.fn(async (_design: unknown): Promise<void> => undefined);
vi.mock('../sync/publishedIdReconcile', () => ({
  reconcilePublishedId: (design: unknown) => reconcileMock(design),
}));

import { useDesignerStore, _resetPendingMeshCache } from './designer';

describe('useDesignerStore', () => {
  beforeEach(() => {
    _resetPendingMeshCache();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
      history: { past: [], future: [] },
      wasmStatus: 'unloaded',
      ui: {
        ...DEFAULT_UI_STATE,
        exportDialogOpen: false,
        designListOpen: false,
        wireframeMode: false,
        halfGridMode: false,
      },
    });
  });

  describe('setParam', () => {
    it('regenerates pull tabs and restores their settings through undo and redo', () => {
      const tab = {
        ...DEFAULT_PULL_TAB,
        enabled: true,
        backRecess: true,
        widthMode: 'percent' as const,
        widthPercent: 80,
      };
      const before = useDesignerStore.getState().generation.epoch;
      useDesignerStore.getState().setParam('pullTab', tab);
      expect(useDesignerStore.getState().generation.epoch).toBeGreaterThan(before);
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.pullTab).toBeUndefined();
      useDesignerStore.getState().redo();
      expect(useDesignerStore.getState().params.pullTab).toEqual(tab);
    });
    it('should update a single param', () => {
      useDesignerStore.getState().setParam('width', 4);
      expect(useDesignerStore.getState().params.width).toBe(4);
    });

    it('should push current state to history as HistoryEntry', () => {
      useDesignerStore.getState().setParam('width', 4);
      const past = useDesignerStore.getState().history.past;
      expect(past).toHaveLength(1);
      expect(past[0].params.width).toBe(2); // original default
      expect(past[0].mesh).toBeNull(); // no mesh cached yet
    });

    it('should clear future on new change', () => {
      useDesignerStore.getState().setParam('width', 4);
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().history.future).toHaveLength(1);

      useDesignerStore.getState().setParam('depth', 3);
      expect(useDesignerStore.getState().history.future).toHaveLength(0);
    });

    it('should increment epoch on param change', () => {
      const before = useDesignerStore.getState().generation.epoch;
      useDesignerStore.getState().setParam('width', 4);
      expect(useDesignerStore.getState().generation.epoch).toBe(before + 1);
    });
  });

  describe('setParams', () => {
    it('should update multiple params', () => {
      useDesignerStore.getState().setParams({ width: 3, depth: 4, height: 6 });
      const { params } = useDesignerStore.getState();
      expect(params.width).toBe(3);
      expect(params.depth).toBe(4);
      expect(params.height).toBe(6);
    });

    it('should push history once for batch update', () => {
      useDesignerStore.getState().setParams({ width: 3, depth: 4 });
      expect(useDesignerStore.getState().history.past).toHaveLength(1);
    });
  });

  describe('label shelf following the extra wall height', () => {
    const savedWithTabs = (): void => {
      useDesignerStore.setState({
        params: {
          ...DEFAULT_BIN_PARAMS,
          height: 6,
          extraWallHeightMm: 4,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        },
      });
    };
    const follows = (): boolean | undefined =>
      useDesignerStore.getState().params.label.followsExtraWallHeight;

    it('marks the label when tabs are turned on', () => {
      useDesignerStore.getState().updateLabel({ enabled: true });
      expect(follows()).toBe(true);
    });

    it('marks the label when a first caption turns tabs on', () => {
      useDesignerStore.getState().setCompartmentText(0, 'SCREWS');
      const { label } = useDesignerStore.getState().params;
      expect(label.enabled).toBe(true);
      expect(follows()).toBe(true);
    });

    it('leaves a saved label unmarked when a caption changes', () => {
      savedWithTabs();
      useDesignerStore.getState().setCompartmentText(0, 'NUTS');
      expect(follows()).toBeUndefined();
    });

    it('marks the label when a height is written', () => {
      savedWithTabs();
      useDesignerStore.getState().updateLabel({ height: 38 });
      expect(follows()).toBe(true);
    });

    it('leaves a saved label unmarked through other tab edits', () => {
      savedWithTabs();
      useDesignerStore.getState().updateLabel({ width: 60 });
      useDesignerStore.getState().updateLabel({ enabled: true, depth: 10 });
      expect(follows()).toBeUndefined();
    });

    it('marks an enabled label when the extra wall height changes', () => {
      savedWithTabs();
      useDesignerStore.getState().setParam('extraWallHeightMm', 5);
      expect(follows()).toBe(true);
      useDesignerStore.getState().undo();
      expect(follows()).toBeUndefined();
    });

    it('leaves a label alone when tabs are off or the design loads whole', () => {
      useDesignerStore.getState().setParam('extraWallHeightMm', 5);
      expect(follows()).toBeUndefined();
      savedWithTabs();
      useDesignerStore.getState().setParams({ extraWallHeightMm: 6 });
      expect(follows()).toBeUndefined();
    });
  });

  describe('resetToDefaults', () => {
    it('should reset params to defaults', () => {
      useDesignerStore.getState().setParam('width', 5);
      useDesignerStore.getState().setParam('height', 10);
      useDesignerStore.getState().resetToDefaults();
      expect(useDesignerStore.getState().params).toEqual(DEFAULT_BIN_PARAMS);
    });

    it('should push history before reset', () => {
      useDesignerStore.getState().setParam('width', 5);
      useDesignerStore.getState().resetToDefaults();
      expect(useDesignerStore.getState().history.past.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('forgets on a reset what the editor remembered of the old settings', () => {
    const store = useDesignerStore.getState;
    store().setCompartmentGrid(2, 1);
    store().setDividerOverrides([
      { compartmentA: 0, compartmentB: 1, offsetStart: 5, offsetEnd: 5 },
    ]);
    store().setInteriorCard('bento');
    store().setBentoWorkspaceOpen(true);
    store().setHiddenParts(['lid']);
    store().setSelectedPartKey('body');

    store().resetToDefaults();
    expect(store().ui).toMatchObject({
      interiorCard: 'standard',
      bentoWorkspaceOpen: false,
      hiddenParts: [],
      selectedPartKey: null,
    });

    store().undo();
    expect(store().ui.interiorCard).toBe('bento');
  });

  describe('undo/redo', () => {
    it('should undo a change', () => {
      useDesignerStore.getState().setParam('width', 5);
      expect(useDesignerStore.getState().params.width).toBe(5);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.width).toBe(2); // default
    });

    it('should undo a wall-taper change (#2933)', () => {
      // Overhang is required for a taper; set it, then enable the taper.
      useDesignerStore.getState().updateOverhang({ left: 8, right: 0, front: 0, back: 0 });
      useDesignerStore.getState().updateOverhang({
        taper: {
          enabled: true,
          profile: 'chamfer',
          bandHeight: 5,
          left: 8,
          right: 0,
          front: 0,
          back: 0,
        },
      });
      expect(useDesignerStore.getState().params.overhang?.taper?.enabled).toBe(true);

      // One undo reverts the taper edit; the overhang set before it remains.
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.overhang?.taper).toBeUndefined();
      expect(useDesignerStore.getState().params.overhang?.left).toBe(8);
    });

    it('should redo an undone change', () => {
      useDesignerStore.getState().setParam('width', 5);
      useDesignerStore.getState().undo();
      useDesignerStore.getState().redo();
      expect(useDesignerStore.getState().params.width).toBe(5);
    });

    it('keeps the name of a step through undo and redo, and names a new edit anew', () => {
      const history = () => useDesignerStore.getState().history;
      const { setParam, undo, redo } = useDesignerStore.getState();
      setParam('width', 5);
      const step = history().past.at(-1)?.step;
      expect(step).toBeDefined();
      undo();
      expect(history().future[0]?.step).toBe(step);
      redo();
      expect(history().past.at(-1)?.step).toBe(step);
      undo();
      setParam('width', 6);
      expect(history().past.at(-1)?.step).not.toBe(step);
    });

    it('should not undo when history is empty', () => {
      const before = useDesignerStore.getState().params;
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params).toEqual(before);
    });

    it('should not redo when future is empty', () => {
      useDesignerStore.getState().setParam('width', 5);
      const before = useDesignerStore.getState().params;
      useDesignerStore.getState().redo();
      expect(useDesignerStore.getState().params).toEqual(before);
    });

    it('should support multiple undo steps', () => {
      useDesignerStore.getState().setParam('width', 3);
      useDesignerStore.getState().setParam('width', 4);
      useDesignerStore.getState().setParam('width', 5);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.width).toBe(4);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.width).toBe(3);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.width).toBe(2); // default
    });

    it('should cap history at max entries', () => {
      for (let i = 0; i < 55; i++) {
        useDesignerStore.getState().setParam('width', (i % 6) + 0.5);
      }
      expect(useDesignerStore.getState().history.past.length).toBeLessThanOrEqual(
        DESIGNER_CONSTRAINTS.MAX_HISTORY
      );
    });

    it('should restore cached mesh on undo without epoch change', () => {
      // Simulate a generation result
      const verts = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const norms = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
      const idxs = new Uint32Array([0, 1, 2]);
      useDesignerStore.getState().setGenerationResult({
        vertices: verts,
        normals: norms,
        indices: idxs,
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 100,
      });

      const epochBefore = useDesignerStore.getState().generation.epoch;
      // Make a change (pushes current state with cached mesh)
      useDesignerStore.getState().setParam('width', 5);
      const epochAfterChange = useDesignerStore.getState().generation.epoch;
      expect(epochAfterChange).toBe(epochBefore + 1);

      // Undo should restore the cached mesh and NOT increment epoch
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().generation.epoch).toBe(epochAfterChange);
      expect(useDesignerStore.getState().generation.mesh?.vertices).toBe(verts);
      expect(useDesignerStore.getState().generation.status).toBe('complete');
    });

    // The cache stands in for a whole generation, so it has to bring back every
    // part the worker built with the bin, not only the bin itself.
    it('restores the companion parts and colour groups on undo, not just the bin', () => {
      const part = {
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        triangleCount: 1,
      };
      const faceGroups = [{ start: 0, count: 3, tag: 4 }];
      useDesignerStore.getState().setGenerationResult({
        ...part,
        faceGroups,
        slantSupportMesh: part,
        lidMesh: part,
        error: null,
        timingMs: 100,
      });
      useDesignerStore.getState().setParam('width', 5);
      useDesignerStore.getState().undo();
      const mesh = useDesignerStore.getState().generation.mesh;
      expect(mesh?.slantSupportMesh).toBe(part);
      expect(mesh?.lidMesh).toBe(part);
      expect(mesh?.faceGroups).toEqual(faceGroups);
    });

    it('builds again on undo what was built for a label list line', () => {
      const verts = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      useDesignerStore.getState().setGenerationResult(
        {
          vertices: verts,
          normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 100,
        },
        { cacheable: false }
      );
      useDesignerStore.getState().setParam('width', 5);
      const epochAfterChange = useDesignerStore.getState().generation.epoch;
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().generation.epoch).toBe(epochAfterChange + 1);
    });

    it('takes the exact mesh that undo brings back for no draft', () => {
      const mesh = {
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 100,
      };
      useDesignerStore.getState().setGenerationResult(mesh);
      useDesignerStore.getState().setParam('width', 5);
      useDesignerStore.getState().setDraftResult(mesh);
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().generation).toMatchObject({
        status: 'complete',
        isDraft: false,
      });
    });

    it('builds again on undo what was built while the file of a pocket was missing', () => {
      useDesignerStore.getState().setGenerationResult({
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 100,
        pendingCutouts: ['cutout-1'],
      });
      useDesignerStore.getState().setParam('width', 5);
      const { epoch } = useDesignerStore.getState().generation;
      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().generation.epoch).toBe(epoch + 1);
    });

    it('should increment epoch on undo without cached mesh', () => {
      // No generation result set, so no cache
      useDesignerStore.getState().setParam('width', 5);
      const epochBefore = useDesignerStore.getState().generation.epoch;

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().generation.epoch).toBe(epochBefore + 1);
    });

    it('should restore cached mesh on redo', () => {
      useDesignerStore.getState().setParam('width', 5);
      const verts = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      const norms = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
      const idxs = new Uint32Array([0, 1, 2]);
      useDesignerStore.getState().setGenerationResult({
        vertices: verts,
        normals: norms,
        indices: idxs,
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 50,
      });

      useDesignerStore.getState().undo();
      const epochBeforeRedo = useDesignerStore.getState().generation.epoch;

      useDesignerStore.getState().redo();
      // Should have restored the mesh without epoch increment
      expect(useDesignerStore.getState().generation.epoch).toBe(epochBeforeRedo);
      expect(useDesignerStore.getState().generation.mesh?.vertices).toBe(verts);
    });
  });

  describe('the build of a transaction', () => {
    const { getState } = useDesignerStore;
    const epoch = () => getState().generation.epoch;

    it('covers the last step, and not only the first', () => {
      getState().startTransaction();
      getState().setParam('width', 3);
      const first = epoch();
      getState().setParam('width', 4);
      getState().setParam('width', 5);
      expect(epoch(), 'no build for each step of a drag').toBe(first);
      getState().commitTransaction();
      expect(epoch()).toBe(first + 1);
      expect(getState().history.past).toHaveLength(1);
    });

    it('does not start twice for a single step', () => {
      const before = epoch();
      getState().startTransaction();
      getState().setParam('width', 5);
      getState().commitTransaction();
      expect(epoch()).toBe(before + 1);
    });

    it('waits for a change of the geometry', () => {
      const before = epoch();
      getState().startTransaction();
      getState().setSplitToFitBed(false);
      getState().commitTransaction();
      expect(epoch(), 'an export setting is no geometry').toBe(before);

      getState().startTransaction();
      getState().setSplitToFitBed(true);
      getState().setParam('width', 5);
      getState().commitTransaction();
      expect(epoch()).toBe(before + 1);
    });

    it('waits for the outer one', () => {
      getState().startTransaction();
      getState().startTransaction();
      getState().setParam('width', 4);
      getState().setParam('width', 5);
      const inside = epoch();
      getState().commitTransaction();
      expect(epoch()).toBe(inside);
      getState().commitTransaction();
      expect(epoch()).toBe(inside + 1);
    });

    it('never keeps the mesh of the first step for the last', () => {
      const mesh = {
        vertices: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array(3),
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 1,
      };
      getState().startTransaction();
      getState().setParam('width', 4);
      getState().setGenerationResult(mesh);
      getState().setParam('width', 5);
      getState().commitTransaction();
      getState().setParam('height', 9);
      const before = epoch();
      getState().undo();
      expect(epoch(), 'nothing cached, so it builds').toBe(before + 1);
    });

    it('never redoes the mesh of an earlier step after an undo in the middle', () => {
      const mesh = {
        vertices: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array(3),
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 1,
      };
      getState().startTransaction();
      getState().setParam('width', 4);
      getState().setParam('width', 5);
      getState().setGenerationResult(mesh);
      getState().undo();
      expect(getState().history.future[0]).toMatchObject({ params: { width: 5 }, mesh: null });
    });

    it('ends when another design opens', () => {
      getState().startTransaction();
      getState().newDesign();
      const before = epoch();
      getState().setParam('width', 4);
      getState().setParam('width', 5);
      expect(epoch()).toBe(before + 2);
      expect(getState().history.past).toHaveLength(2);
    });
  });

  describe('generation actions', () => {
    it('should set generation status', () => {
      useDesignerStore.getState().setGenerationStatus('generating');
      expect(useDesignerStore.getState().generation.status).toBe('generating');
    });

    it('should set generation result and update status to complete', () => {
      const result = {
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 1, 0]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 42,
      };
      useDesignerStore.getState().setGenerationResult(result);
      expect(useDesignerStore.getState().generation.mesh).toBe(result);
      expect(useDesignerStore.getState().generation.status).toBe('complete');
    });

    it('should set status to error when result has error', () => {
      const result = {
        vertices: null,
        normals: null,
        indices: null,
        edgeVertices: null,
        error: 'Generation failed',
        timingMs: 10,
      };
      useDesignerStore.getState().setGenerationResult(result);
      expect(useDesignerStore.getState().generation.status).toBe('error');
    });

    describe('the last good build', () => {
      const FAILED = {
        vertices: null,
        normals: null,
        indices: null,
        edgeVertices: null,
        error: 'Generation failed',
        timingMs: 10,
      };
      const meshOf = (first: number) => ({
        ...FAILED,
        vertices: new Float32Array([first, 0, 0]),
        normals: new Float32Array([0, 1, 0]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array(0),
        error: null,
      });
      const finish = (result: GenerationResult): void => {
        useDesignerStore.getState().setGenerationResult(result);
        useDesignerStore.getState().setBuiltEpoch(useDesignerStore.getState().generation.epoch);
      };
      const lastGood = () => useDesignerStore.getState().generation.lastGood;

      it('outlives drafts and failures, also of a build that is no undo step', () => {
        const mesh = meshOf(1);
        finish(mesh);
        const { params, designSession: session } = useDesignerStore.getState();
        expect(lastGood()).toEqual({ params, mesh, isDraft: false, session });
        expect(lastGood()?.mesh.vertices).toBe(mesh.vertices);
        finish(FAILED);
        useDesignerStore.getState().setParam('width', 5);
        useDesignerStore.getState().setDraftResult(meshOf(2));
        finish(FAILED);
        expect(lastGood()?.mesh).toBe(mesh);
        expect(lastGood()?.params.width).toBe(params.width);
      });

      it('is a draft where no more than that is built', () => {
        const draft = meshOf(3);
        useDesignerStore.getState().setDraftResult(draft);
        expect(lastGood()).toBeNull();
        useDesignerStore.getState().setGenerationStatus('complete');
        useDesignerStore.getState().setBuiltEpoch(useDesignerStore.getState().generation.epoch);
        expect(lastGood()?.mesh).toBe(draft);
        expect(lastGood()?.isDraft).toBe(true);
      });

      it('is the bin that an undo brings back without a build', () => {
        const before = meshOf(4);
        finish(before);
        const { width } = useDesignerStore.getState().params;
        useDesignerStore.getState().setParam('width', width + 1);
        finish(meshOf(5));
        useDesignerStore.getState().undo();
        expect(lastGood()?.params.width).toBe(width);
        expect(lastGood()?.mesh.vertices).toBe(before.vertices);
      });

      it('is not a mesh that lands after the next edit', () => {
        const { epoch } = useDesignerStore.getState().generation;
        useDesignerStore.getState().setGenerationResult(meshOf(7));
        useDesignerStore.getState().setParam('width', 5);
        useDesignerStore.getState().setBuiltEpoch(epoch);
        expect(lastGood()).toBeNull();
      });

      it('goes with the settings of its own build in the middle of a drag', () => {
        const { params, setParam, setBuiltEpoch } = useDesignerStore.getState();
        useDesignerStore.getState().startTransaction();
        setParam('width', 4);
        const built = useDesignerStore.getState().params;
        setParam('width', 5);
        useDesignerStore.getState().setGenerationResult(meshOf(8));
        setBuiltEpoch(useDesignerStore.getState().generation.epoch, built);
        useDesignerStore.getState().commitTransaction();
        expect(params.width).not.toBe(4);
        expect(lastGood()?.params.width).toBe(4);
      });

      it('is no bin with a pocket that waits for its file', () => {
        const whole = meshOf(1);
        finish(whole);
        finish({ ...meshOf(2), pendingCutouts: ['cutout-1'] });
        expect(lastGood()?.mesh).toBe(whole);
      });

      it('is never another kind of item', () => {
        useDesignerStore.setState({ itemKind: 'importedMesh' });
        onTestFinished(() => useDesignerStore.setState({ itemKind: 'bin' }));
        finish(meshOf(6));
        expect(lastGood()).toBeNull();
      });
    });
  });

  describe('UI actions', () => {
    it('sets the active category', () => {
      useDesignerStore.getState().setActiveCategory('shape');
      expect(useDesignerStore.getState().ui.activeCategory).toBe('shape');
    });

    it('should toggle export dialog', () => {
      useDesignerStore.getState().setExportDialogOpen(true);
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
    });

    it('should toggle wireframe mode', () => {
      useDesignerStore.getState().setWireframeMode(true);
      expect(useDesignerStore.getState().ui.wireframeMode).toBe(true);
    });
  });

  describe('WASM status', () => {
    it('should set WASM status', () => {
      useDesignerStore.getState().setWasmStatus('loading');
      expect(useDesignerStore.getState().wasmStatus).toBe('loading');

      useDesignerStore.getState().setWasmStatus('ready');
      expect(useDesignerStore.getState().wasmStatus).toBe('ready');
    });
  });

  describe('setCellMask', () => {
    it('accepts a valid partial mask', () => {
      useDesignerStore.getState().setParam('width', 2);
      useDesignerStore.getState().setParam('depth', 2);
      const mask = {
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
      };
      useDesignerStore.getState().setCellMask(mask);
      expect(useDesignerStore.getState().params.cellMask).toBe(mask);
    });

    it('clears a fully-filled mask back to undefined (fast path)', () => {
      useDesignerStore.getState().setCellMask({
        cols: 4,
        rows: 4,
        cells: new Array(16).fill(1) as (0 | 1)[],
      });
      expect(useDesignerStore.getState().params.cellMask).toBeUndefined();
    });

    it('rejects an invalid mask (disconnected components) without throwing', () => {
      // Two isolated cells in opposite corners.
      useDesignerStore.getState().setCellMask({
        cols: 4,
        rows: 4,
        cells: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] as (0 | 1)[],
      });
      expect(useDesignerStore.getState().params.cellMask).toBeUndefined();
    });
  });

  describe('setSplitToFitBed', () => {
    it('stores splitting turned off, undoably, without regenerating the mesh', () => {
      const epoch = useDesignerStore.getState().generation.epoch;
      useDesignerStore.getState().setSplitToFitBed(false);
      expect(useDesignerStore.getState().params.splitToFitBed).toBe(false);
      expect(useDesignerStore.getState().generation.epoch).toBe(epoch);
      expect(useDesignerStore.getState().history.past).toHaveLength(1);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.splitToFitBed).toBeUndefined();
    });

    // `params` is hashed wholesale for the community duplicate guard, so turning
    // splitting back on must leave no key behind.
    it('removes the key when splitting is turned back on', () => {
      useDesignerStore.getState().setSplitToFitBed(false);
      useDesignerStore.getState().setSplitToFitBed(true);
      expect('splitToFitBed' in useDesignerStore.getState().params).toBe(false);
    });
  });

  describe('width/depth change auto-resizes cellMask', () => {
    it('preserves the existing mask shape when growing the bin', () => {
      useDesignerStore.getState().setParam('width', 2);
      useDesignerStore.getState().setParam('depth', 2);
      useDesignerStore.getState().setCellMask({
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
      });
      useDesignerStore.getState().setParam('width', 3);
      const mask = useDesignerStore.getState().params.cellMask;
      expect(mask).toBeDefined();
      expect(mask!.cols).toBe(6);
      expect(mask!.rows).toBe(4);
      // Original cleared cell must still be cleared.
      expect(mask!.cells[0 * 6 + 3]).toBe(0);
    });

    it('keeps the shape when a 2×2 bin grows to 2×12', () => {
      useDesignerStore.getState().setParam('width', 2);
      useDesignerStore.getState().setParam('depth', 2);
      useDesignerStore.getState().setCellMask({
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
      });
      useDesignerStore.getState().setParam('depth', 12);
      const mask = useDesignerStore.getState().params.cellMask;
      expect(mask?.rows).toBe(24);
      expect(mask?.cells[3]).toBe(0);
    });

    it('clears the mask when a resize would leave every cell filled', () => {
      useDesignerStore.getState().setParam('width', 2);
      useDesignerStore.getState().setParam('depth', 2);
      // Clear only the bottom-right cell at 2×2.
      useDesignerStore.getState().setCellMask({
        cols: 4,
        rows: 4,
        cells: [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
      });
      // Shrink back so the cleared cell falls outside the new bounds.
      useDesignerStore.getState().setParam('width', 1);
      expect(useDesignerStore.getState().params.cellMask).toBeUndefined();
    });

    it('setParams (bulk) also reshapes the mask — covers the dimension-swap path', () => {
      useDesignerStore.getState().setParam('width', 3);
      useDesignerStore.getState().setParam('depth', 2);
      // 3×2 bin = 6×4 mask. Clear the bottom-left corner cell — on the
      // boundary so no hole is created and validateMask accepts it. The
      // cell stays in-bounds after swap to 2×3 (new 4×6 mask).
      const cells = new Array<0 | 1>(24).fill(1);
      cells[0] = 0;
      useDesignerStore.getState().setCellMask({ cols: 6, rows: 4, cells });
      // Simulate DimensionsSection swap: width<->depth via setParams.
      useDesignerStore.getState().setParams({ width: 2, depth: 3 });
      const mask = useDesignerStore.getState().params.cellMask;
      expect(mask).toBeDefined();
      expect(mask!.cols).toBe(4);
      expect(mask!.rows).toBe(6);
      expect(mask!.cells[0]).toBe(0);
    });
  });

  describe('loadDesign publishedId reconcile wiring', () => {
    function saved(publishedId?: string): SavedDesign {
      return {
        id: designId('design_1_abc123'),
        name: 'Loaded',
        params: { ...DEFAULT_BIN_PARAMS },
        thumbnail: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        exportFileNameConfig: null,
        ...(publishedId !== undefined ? { publishedId } : {}),
      };
    }

    beforeEach(() => {
      reconcileMock.mockClear();
    });

    it('fires the reconcile with the loaded design after applying state', () => {
      const design = saved('PubLish12345');
      useDesignerStore.getState().loadDesign(design);
      expect(useDesignerStore.getState().currentDesignId).toBe(design.id);
      expect(reconcileMock).toHaveBeenCalledTimes(1);
      expect(reconcileMock).toHaveBeenCalledWith(design);
    });

    it('also passes never-published designs through (reconcile no-ops itself)', () => {
      useDesignerStore.getState().loadDesign(saved());
      expect(reconcileMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe('slant and the stacking lip', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('drops the lip once an edit clears the slant blocker', () => {
    const { setParams } = useDesignerStore.getState();
    setParams({
      slide: { ...useDesignerStore.getState().params.slide, enabled: true },
      slant: { angleDeg: 30, side: 'back' },
    });
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(true);
    setParams({ slide: { ...useDesignerStore.getState().params.slide, enabled: false } });
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(false);
  });

  it('drops the lip from a base merged back in from an earlier state', () => {
    const { setParams, updateBase } = useDesignerStore.getState();
    const earlier = useDesignerStore.getState().params.base;
    updateBase({ lowProfile: true });
    setParams({ base: earlier, slant: { angleDeg: 30, side: 'back' } });
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(false);
  });

  it('keeps the lip off on a slanted bin whatever the lip switch asks', () => {
    const { setParams, updateBase } = useDesignerStore.getState();
    setParams({ slant: { angleDeg: 30, side: 'back' } });
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(false);
    updateBase({ stackingLip: true });
    expect(useDesignerStore.getState().params.base.stackingLip).toBe(false);
  });
});
