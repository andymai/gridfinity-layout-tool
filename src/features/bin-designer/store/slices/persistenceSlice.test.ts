import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { saveMagnetClearance } from '@/shared/utils/magnetClearanceMemory';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types/base';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import {
  saveDefaultParams,
  clearDefaultParams,
} from '@/features/bin-designer/storage/defaultParamsStorage';
import { DEFAULT_PARAMS_STORAGE_KEY } from '@/core/storage/storageKeys';
import type { SavedDesign } from '@/features/bin-designer/types';
import type { CellMask } from '@/shared/utils/cellMask';
import type { DesignId } from '@/core/types';

function makeSaved(overrides: Partial<SavedDesign['params']> = {}): SavedDesign {
  return {
    id: 'test-design' as DesignId,
    name: 'Test',
    params: { ...DEFAULT_BIN_PARAMS, ...overrides },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    exportFileNameConfig: null,
  };
}

/** Build a mask from a 2D boolean array (row 0 = bottom, written visually top-first). */
function buildMask(rows: (0 | 1)[][]): CellMask {
  const bottomFirst = rows.slice().reverse();
  const cols = bottomFirst[0]?.length ?? 0;
  return { cols, rows: bottomFirst.length, cells: bottomFirst.flat() };
}

describe('persistenceSlice.loadDesign — UI derivation from params', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('reloads pull-tab settings and mirrored recesses from a saved design', () => {
    const pullTab = {
      ...DEFAULT_PULL_TAB,
      enabled: true,
      backRecess: true,
      widthMode: 'percent' as const,
      widthPercent: 80,
      recessInsideRadius: 2,
    };
    const saved = JSON.parse(JSON.stringify(makeSaved({ pullTab }))) as SavedDesign;
    useDesignerStore.getState().loadDesign(saved);
    expect(useDesignerStore.getState().params.pullTab).toEqual(pullTab);
  });

  it('enables halfGridMode when loading a design with fractional dimensions', () => {
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 1.5, depth: 1.5 }));
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(true);
  });

  it('enables halfGridMode when the cellMask has mixed half-bin detail', () => {
    // 2×2 bin (4×4 mask) with one half-cell cleared — mixed 1u block.
    const cells = new Array<0 | 1>(16).fill(1);
    cells[3] = 0;
    const cellMask = { cols: 4, rows: 4, cells };
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2, cellMask }));
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(true);
  });

  it('leaves halfGridMode off for a 1u-aligned preset mask', () => {
    // 3×3 L preset: cleared corner aligns to 1u, no half-bin detail.
    const cellMask = buildMask([
      [1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 0, 0],
      [1, 1, 1, 1, 0, 0],
    ]);
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 3, depth: 3, cellMask }));
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(false);
  });

  it('opens the shape editor when loading a custom-masked design', () => {
    const cellMask = buildMask([
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 0],
    ]);
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2, cellMask }));
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(true);
  });

  it('leaves the shape editor closed for a rectangular design', () => {
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2 }));
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('normalises toggles off when switching from a half-bin design to a rectangular one', () => {
    useDesignerStore.setState((s) => ({
      ui: { ...s.ui, halfGridMode: true, shapeEditorOpen: true },
    }));
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2 }));
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(false);
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('newDesign resets halfGridMode and shapeEditorOpen', () => {
    useDesignerStore.setState((s) => ({
      ui: { ...s.ui, halfGridMode: true, shapeEditorOpen: true },
    }));
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(false);
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('newDesign starts from the clearance that a person last set', () => {
    saveMagnetClearance(0.3);
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.base.magnetDiameter).toBe(6.3);
    localStorage.clear();
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.base.magnetDiameter).toBe(6.5);
  });

  it('newDesign gives the magnets of a saved Nesting default the remembered clearance', () => {
    saveDefaultParams({
      ...DEFAULT_BIN_PARAMS,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
      },
    });
    saveMagnetClearance(0.3);
    useDesignerStore.getState().newDesign();
    const { lid, base } = useDesignerStore.getState().params;
    expect(lid.retentionMagnet).toMatchObject({ diameter: 6.3, clearance: 0.3 });
    expect(base.trayBottom?.retentionMagnet).toMatchObject({ diameter: 6.3, clearance: 0.3 });
    localStorage.clear();
  });

  it('newDesign keeps the magnet size of a raised tray apart from the lid', () => {
    const retentionMagnet = { ...DEFAULT_TRAY_BOTTOM.retentionMagnet, diameter: 8.5, depth: 3 };
    saveDefaultParams({
      ...DEFAULT_BIN_PARAMS,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment: 'magnetic', retentionMagnet },
      },
    });
    saveMagnetClearance(0.3);
    useDesignerStore.getState().newDesign();
    const { lid, base } = useDesignerStore.getState().params;
    expect(lid.retentionMagnet).toMatchObject({ diameter: 6.3, clearance: 0.3 });
    expect(base.trayBottom?.retentionMagnet).toMatchObject({
      diameter: 8.3,
      clearance: 0.3,
      depth: 3,
    });
    localStorage.clear();
  });

  it('newDesign gives a lid that is still off the remembered clearance', () => {
    saveMagnetClearance(0.2);
    useDesignerStore.getState().newDesign();
    const { lid, base } = useDesignerStore.getState().params;
    expect(lid.retentionMagnet).toMatchObject({ diameter: 6.2, clearance: 0.2 });
    expect(base.trayBottom).toBeUndefined();
    localStorage.clear();
  });

  it('newDesign coerces a malformed kind to bin rather than crashing (#4032)', () => {
    // A mis-wired `onClick={onNewDesign}` forwards the click event as the kind;
    // it has no item descriptor, which used to throw and crash new-design.
    expect(() => useDesignerStore.getState().newDesign({} as never)).not.toThrow();
    expect(useDesignerStore.getState().itemKind).toBe('bin');
  });

  it('drops a structurally-invalid cellMask on load (defends against crafted shares)', () => {
    // Mask with a disconnected component — validateMask rejects this.
    // Two isolated cells with no 4-connected path between them.
    const cells: (0 | 1)[] = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2, cellMask: { cols: 4, rows: 4, cells } }));
    // Bad mask must be dropped — not handed to the generator.
    expect(useDesignerStore.getState().params.cellMask).toBeUndefined();
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('keeps a structurally-valid custom mask on load', () => {
    const cells: (0 | 1)[] = [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    const { loadDesign } = useDesignerStore.getState();
    loadDesign(makeSaved({ width: 2, depth: 2, cellMask: { cols: 4, rows: 4, cells } }));
    expect(useDesignerStore.getState().params.cellMask).toBeDefined();
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(true);
  });
});

describe('history restore normalises UI toggles', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2 },
    });
  });

  it('undoing across a custom-shape paint closes the shape editor', () => {
    const { setCellMask, undo } = useDesignerStore.getState();
    // Paint an L mask (creates a history entry with params = rectangle).
    setCellMask({
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
    });
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false); // not toggled by setCellMask
    useDesignerStore.setState((s) => ({ ui: { ...s.ui, shapeEditorOpen: true } }));
    undo();
    expect(useDesignerStore.getState().params.cellMask).toBeUndefined();
    // Restored params have no mask → editor should close.
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('undoing across a fractional dimension change turns halfGridMode off', () => {
    const { setParam, undo } = useDesignerStore.getState();
    // Go from 2×2 (integer) to 1.5×2 (fractional).
    useDesignerStore.setState((s) => ({ ui: { ...s.ui, halfGridMode: true } }));
    setParam('width', 1.5);
    expect(useDesignerStore.getState().params.width).toBe(1.5);
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(true);
    undo();
    expect(useDesignerStore.getState().params.width).toBe(2);
    // Restored params are integer → halfGridMode should be off.
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(false);
  });
});

describe('persistenceSlice.newDesign — layout half-grid mode leaves the feet alone', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useHalfGridModeStore.setState({ halfGridMode: true });
  });

  afterEach(() => {
    useHalfGridModeStore.setState({ halfGridMode: false });
  });

  it('starts a new design on full feet while half-grid mode is on', () => {
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.base.halfSockets).toBe(false);
  });

  it('resets to full feet while half-grid mode is on', () => {
    useDesignerStore.getState().newDesign();
    useDesignerStore.setState((s) => ({
      params: { ...s.params, base: { ...s.params.base, halfSockets: true } },
    }));
    useDesignerStore.getState().resetToDefaults();
    expect(useDesignerStore.getState().params.base.halfSockets).toBe(false);
  });
});

describe('newDesign / resetToDefaults — custom "default for new bins"', () => {
  // This file runs in the node env (no DOM), so stub an in-memory
  // localStorage for the custom-default storage layer used by these tests.
  const memStore = new Map<string, string>();
  const localStorageMock: Storage = {
    getItem: (key) => memStore.get(key) ?? null,
    setItem: (key, value) => void memStore.set(key, value),
    removeItem: (key) => void memStore.delete(key),
    clear: () => memStore.clear(),
    key: (index) => [...memStore.keys()][index] ?? null,
    get length() {
      return memStore.size;
    },
  };

  beforeEach(() => {
    memStore.clear();
    vi.stubGlobal('localStorage', localStorageMock);
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    memStore.clear();
  });

  it('newDesign starts from the saved custom default (style carried, geometry reset)', () => {
    saveDefaultParams({
      ...DEFAULT_BIN_PARAMS,
      width: 1,
      depth: 5,
      wallThickness: 2.4,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      // Per-design geometry that must NOT carry into new bins.
      compartments: { cols: 2, rows: 2, thickness: 1.6, cells: [0, 1, 2, 3] },
    });

    useDesignerStore.getState().newDesign();
    const params = useDesignerStore.getState().params;

    expect(params.width).toBe(1);
    expect(params.depth).toBe(5);
    expect(params.wallThickness).toBe(2.4);
    expect(params.scoop.enabled).toBe(true);
    // Geometry reset to factory.
    expect(params.compartments).toEqual(DEFAULT_BIN_PARAMS.compartments);
  });

  it('newDesign keeps half sockets saved in the custom default', () => {
    saveDefaultParams({
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true },
    });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.base.halfSockets).toBe(true);
  });

  it('newDesign derives halfGridMode from a fractional custom default', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 2 });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(true);
    expect(useDesignerStore.getState().ui.shapeEditorOpen).toBe(false);
  });

  it('newDesign leaves halfGridMode off for an integer custom default', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 3, depth: 3 });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().ui.halfGridMode).toBe(false);
  });

  it('resetToDefaults applies the custom default and syncs halfGridMode', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 2 });
    useDesignerStore.getState().resetToDefaults();
    const state = useDesignerStore.getState();
    expect(state.params.width).toBe(1.5);
    expect(state.ui.halfGridMode).toBe(true);
    expect(state.ui.shapeEditorOpen).toBe(false);
  });

  it('applies saved wall thickness to a new bin', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, wallThickness: 2.0 });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.wallThickness).toBe(2.0);
  });

  it('falls back to 1.2 mm when defaults have no wall thickness', () => {
    const { wallThickness: _wallThickness, ...oldDefaults } = DEFAULT_BIN_PARAMS;
    localStorage.setItem(DEFAULT_PARAMS_STORAGE_KEY, JSON.stringify(oldDefaults));
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.wallThickness).toBe(1.2);
  });

  it.each([[0.05], [1.3], [99], ['2.0'], [null]])(
    'falls back to 1.2 mm when the saved wall thickness is %j',
    (wallThickness) => {
      localStorage.setItem(
        DEFAULT_PARAMS_STORAGE_KEY,
        JSON.stringify({ ...DEFAULT_BIN_PARAMS, wallThickness })
      );
      useDesignerStore.getState().newDesign();
      expect(useDesignerStore.getState().params.wallThickness).toBe(1.2);
    }
  );

  it('applies the saved grid size to a new bin', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, gridUnitMm: 21 });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.gridUnitMm).toBe(21);
  });

  it('falls back to factory defaults once the custom default is cleared', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 1, depth: 5 });
    clearDefaultParams();
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().params.width).toBe(DEFAULT_BIN_PARAMS.width);
    expect(useDesignerStore.getState().params.depth).toBe(DEFAULT_BIN_PARAMS.depth);
  });
});

describe('persistenceSlice — remix lineage lifting', () => {
  const lineage = {
    parentId: 'Parent123456',
    rootId: 'Parent123456',
    parentName: 'Screw Bin',
    parentAuthorName: 'Jo',
    rootAuthorName: 'Jo',
  };

  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('lifts lineage into live state on load', () => {
    useDesignerStore.getState().loadDesign({ ...makeSaved(), lineage });
    expect(useDesignerStore.getState().lineage).toEqual(lineage);
  });

  it('clears lineage when loading a design without one', () => {
    useDesignerStore.getState().loadDesign({ ...makeSaved(), lineage });
    useDesignerStore.getState().loadDesign(makeSaved());
    expect(useDesignerStore.getState().lineage).toBeNull();
  });

  it('newDesign resets lineage', () => {
    useDesignerStore.getState().loadDesign({ ...makeSaved(), lineage });
    useDesignerStore.getState().newDesign();
    expect(useDesignerStore.getState().lineage).toBeNull();
  });
});
