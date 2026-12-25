import { describe, it, expect, beforeEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import { MAX_COMPARTMENT_FLOOR_RAISE_MM } from '@/features/bin-designer/types';
import type { BinParams } from '@/features/bin-designer/types';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';

describe('DesignerStore - compartment actions', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  describe('setCompartmentGrid', () => {
    it('creates correct cells array for uniform grid', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();
      setCompartmentGrid(3, 2);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cols).toBe(3);
      expect(params.compartments.rows).toBe(2);
      expect(params.compartments.cells).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('creates single cell for 1x1 grid', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cells).toEqual([0]);
    });

    it('creates correct cells array for non-square grid', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();
      setCompartmentGrid(4, 2);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cells).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });

    it('rejects a fractional grid, which would leave cells shorter than cols x rows', () => {
      const before = useDesignerStore.getState().params.compartments;
      useDesignerStore.getState().setCompartmentGrid(2.5, 3);

      const { compartments } = useDesignerStore.getState().params;
      expect(compartments.cols).toBe(before.cols);
      expect(compartments.cells).toHaveLength(before.cols * before.rows);
    });

    it('pushes current params to history', () => {
      const { setCompartmentGrid, history } = useDesignerStore.getState();
      expect(history.past).toHaveLength(0);

      setCompartmentGrid(2, 2);

      const newHistory = useDesignerStore.getState().history;
      expect(newHistory.past).toHaveLength(1);
      expect(newHistory.past[0].params).toEqual(DEFAULT_BIN_PARAMS);
    });

    it('clears future history', () => {
      const { setCompartmentGrid, undo } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      undo();

      // After undo, future should have one entry
      expect(useDesignerStore.getState().history.future).toHaveLength(1);

      // New action should clear future
      setCompartmentGrid(3, 3);
      expect(useDesignerStore.getState().history.future).toHaveLength(0);
    });

    it('preserves thickness when changing grid', () => {
      const { setParam, setCompartmentGrid } = useDesignerStore.getState();
      setParam('compartments', { cols: 1, rows: 1, thickness: 2.0, cells: [0] });

      setCompartmentGrid(2, 2);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.thickness).toBe(2.0);
    });

    it('enforces max history limit', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();

      // Create more than MAX_HISTORY entries
      for (let i = 0; i < DESIGNER_CONSTRAINTS.MAX_HISTORY + 5; i++) {
        setCompartmentGrid(2, 2);
      }

      const { history } = useDesignerStore.getState();
      expect(history.past.length).toBeLessThanOrEqual(DESIGNER_CONSTRAINTS.MAX_HISTORY);
    });
  });

  describe('mergeCells', () => {
    beforeEach(() => {
      // Set up a 3x3 grid for merge tests
      const { setCompartmentGrid } = useDesignerStore.getState();
      setCompartmentGrid(3, 3);
    });

    it('merges valid rectangular selection', () => {
      const { mergeCells } = useDesignerStore.getState();
      // Merge top-left 2x2 block (indices 0,1,3,4)
      mergeCells([0, 1, 3, 4]);

      const { params } = useDesignerStore.getState();
      // After normalization, merged cells should have same ID
      const mergedId = params.compartments.cells[0];
      expect(params.compartments.cells[1]).toBe(mergedId);
      expect(params.compartments.cells[3]).toBe(mergedId);
      expect(params.compartments.cells[4]).toBe(mergedId);
      // Other cells should be different
      expect(params.compartments.cells[2]).not.toBe(mergedId);
    });

    it('normalizes IDs after merge', () => {
      const { mergeCells } = useDesignerStore.getState();
      mergeCells([0, 1, 3, 4]);

      const { params } = useDesignerStore.getState();
      const uniqueIds = [...new Set(params.compartments.cells)];
      // Should have contiguous IDs starting from 0
      expect(uniqueIds.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('uses lowest existing ID as target', () => {
      const { mergeCells } = useDesignerStore.getState();
      // Initial grid is [0,1,2,3,4,5,6,7,8]
      // Merge indices 0,1 (IDs 0,1) should result in target ID 0
      mergeCells([0, 1]);

      const { params } = useDesignerStore.getState();
      const mergedId = params.compartments.cells[0];
      expect(params.compartments.cells[1]).toBe(mergedId);
      // After normalization, should still be 0 (lowest)
      expect(mergedId).toBe(0);
    });

    it('rejects non-rectangular selection (L-shape)', () => {
      const { mergeCells } = useDesignerStore.getState();
      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      // L-shaped selection: indices 0,1,3 (not rectangular)
      mergeCells([0, 1, 3]);

      const afterCells = useDesignerStore.getState().params.compartments.cells;
      expect(afterCells).toEqual(beforeCells);
    });

    it('rejects non-rectangular selection (diagonal)', () => {
      const { mergeCells } = useDesignerStore.getState();
      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      // Diagonal selection: indices 0,4,8 (not rectangular)
      mergeCells([0, 4, 8]);

      const afterCells = useDesignerStore.getState().params.compartments.cells;
      expect(afterCells).toEqual(beforeCells);
    });

    it('rejects selection with < 2 cells', () => {
      const { mergeCells } = useDesignerStore.getState();
      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      mergeCells([0]);

      const afterCells = useDesignerStore.getState().params.compartments.cells;
      expect(afterCells).toEqual(beforeCells);
    });

    it('rejects empty selection', () => {
      const { mergeCells } = useDesignerStore.getState();
      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      mergeCells([]);

      const afterCells = useDesignerStore.getState().params.compartments.cells;
      expect(afterCells).toEqual(beforeCells);
    });

    it('handles full row merge', () => {
      const { mergeCells } = useDesignerStore.getState();
      // Merge entire top row: indices 0,1,2
      mergeCells([0, 1, 2]);

      const { params } = useDesignerStore.getState();
      const mergedId = params.compartments.cells[0];
      expect(params.compartments.cells[1]).toBe(mergedId);
      expect(params.compartments.cells[2]).toBe(mergedId);
      expect(params.compartments.cells[3]).not.toBe(mergedId);
    });

    it('handles full column merge', () => {
      const { mergeCells } = useDesignerStore.getState();
      // Merge entire left column: indices 0,3,6
      mergeCells([0, 3, 6]);

      const { params } = useDesignerStore.getState();
      const mergedId = params.compartments.cells[0];
      expect(params.compartments.cells[3]).toBe(mergedId);
      expect(params.compartments.cells[6]).toBe(mergedId);
      expect(params.compartments.cells[1]).not.toBe(mergedId);
    });

    it('pushes history on successful merge', () => {
      const { mergeCells, history } = useDesignerStore.getState();
      const beforeHistoryLength = history.past.length;

      mergeCells([0, 1, 3, 4]);

      const afterHistory = useDesignerStore.getState().history;
      expect(afterHistory.past.length).toBe(beforeHistoryLength + 1);
    });

    it('does not push history on rejected merge', () => {
      const { mergeCells, history } = useDesignerStore.getState();
      const beforeHistoryLength = history.past.length;

      mergeCells([0]); // Invalid: < 2 cells

      const afterHistory = useDesignerStore.getState().history;
      expect(afterHistory.past.length).toBe(beforeHistoryLength);
    });

    it('clears future history on successful merge', () => {
      const { setCompartmentGrid, undo, mergeCells } = useDesignerStore.getState();
      setCompartmentGrid(3, 3);
      undo();

      expect(useDesignerStore.getState().history.future).toHaveLength(1);

      mergeCells([0, 1, 3, 4]);

      expect(useDesignerStore.getState().history.future).toHaveLength(0);
    });

    it('handles merging already-merged cells', () => {
      const { mergeCells } = useDesignerStore.getState();
      // First merge: top-left 2x2
      mergeCells([0, 1, 3, 4]);

      const afterFirst = [...useDesignerStore.getState().params.compartments.cells];

      // Second merge: try to merge same cells again
      mergeCells([0, 1, 3, 4]);

      const afterSecond = useDesignerStore.getState().params.compartments.cells;
      // Should still work (idempotent)
      expect(afterSecond).toEqual(afterFirst);
    });
  });

  describe('splitCompartment', () => {
    it('splits multi-cell compartment into individuals', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      // Merge all 4 cells
      mergeCells([0, 1, 2, 3]);

      const mergedCells = useDesignerStore.getState().params.compartments.cells;
      const mergedId = mergedCells[0];

      // All cells should have same ID after merge
      expect(mergedCells.every((id) => id === mergedId)).toBe(true);

      splitCompartment(mergedId);

      const splitCells = useDesignerStore.getState().params.compartments.cells;
      // After split, all cells should have unique IDs
      const uniqueIds = new Set(splitCells);
      expect(uniqueIds.size).toBe(4);
    });

    it('normalizes IDs after split', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const mergedId = useDesignerStore.getState().params.compartments.cells[0];
      splitCompartment(mergedId);

      const { params } = useDesignerStore.getState();
      const uniqueIds = [...new Set(params.compartments.cells)].sort((a, b) => a - b);
      // Should have contiguous IDs starting from 0
      expect(uniqueIds).toEqual([0, 1, 2, 3]);
    });

    it('keeps first cell with original ID', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const mergedId = useDesignerStore.getState().params.compartments.cells[0];
      splitCompartment(mergedId);

      const splitCells = useDesignerStore.getState().params.compartments.cells;
      // After normalization, first cell should still be ID 0
      expect(splitCells[0]).toBe(0);
      // Other cells should have different IDs
      expect(splitCells[1]).not.toBe(splitCells[0]);
      expect(splitCells[2]).not.toBe(splitCells[0]);
      expect(splitCells[3]).not.toBe(splitCells[0]);
    });

    it('handles splitting non-existent compartment gracefully', () => {
      const { setCompartmentGrid, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      // Split compartment ID that doesn't exist
      splitCompartment(999);

      const afterCells = useDesignerStore.getState().params.compartments.cells;
      // Cells should be normalized but structure unchanged
      expect(afterCells).toEqual(beforeCells);
    });

    it('handles splitting already-individual cells', () => {
      const { setCompartmentGrid, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      // Grid starts as [0,1,2,3] - all individual
      splitCompartment(0);

      const { params } = useDesignerStore.getState();
      // Should remain individual (no change except normalization)
      expect(params.compartments.cells).toEqual([0, 1, 2, 3]);
    });

    it('pushes history', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const beforeHistoryLength = useDesignerStore.getState().history.past.length;
      const mergedId = useDesignerStore.getState().params.compartments.cells[0];

      splitCompartment(mergedId);

      const afterHistory = useDesignerStore.getState().history;
      expect(afterHistory.past.length).toBe(beforeHistoryLength + 1);
    });

    it('clears future history', () => {
      const { setCompartmentGrid, mergeCells, undo, splitCompartment } =
        useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);
      undo();

      expect(useDesignerStore.getState().history.future).toHaveLength(1);

      const mergedId = useDesignerStore.getState().params.compartments.cells[0];
      splitCompartment(mergedId);

      expect(useDesignerStore.getState().history.future).toHaveLength(0);
    });

    it('splits partial compartment correctly', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      setCompartmentGrid(3, 3);

      // Merge only top-left 2x2 (indices 0,1,3,4)
      mergeCells([0, 1, 3, 4]);

      const mergedId = useDesignerStore.getState().params.compartments.cells[0];
      splitCompartment(mergedId);

      const { params } = useDesignerStore.getState();
      // The 4 merged cells should now be separate
      expect(params.compartments.cells[0]).not.toBe(params.compartments.cells[1]);
      expect(params.compartments.cells[0]).not.toBe(params.compartments.cells[3]);
      expect(params.compartments.cells[0]).not.toBe(params.compartments.cells[4]);
      // Other cells should remain unchanged (relative to each other)
      const allUnique = new Set(params.compartments.cells);
      expect(allUnique.size).toBe(9); // All 9 cells should be individual
    });
  });

  describe('resetCompartments', () => {
    it('resets to default compartments', () => {
      const { setCompartmentGrid, resetCompartments } = useDesignerStore.getState();
      setCompartmentGrid(4, 4);

      resetCompartments();

      const { params } = useDesignerStore.getState();
      expect(params.compartments).toEqual(DEFAULT_BIN_PARAMS.compartments);
    });

    it('resets to 1x1 grid with single cell', () => {
      const { setCompartmentGrid, resetCompartments } = useDesignerStore.getState();
      setCompartmentGrid(3, 3);

      resetCompartments();

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cols).toBe(1);
      expect(params.compartments.rows).toBe(1);
      expect(params.compartments.cells).toEqual([0]);
    });

    it('resets thickness to default', () => {
      const { setParam, resetCompartments } = useDesignerStore.getState();
      setParam('compartments', { cols: 2, rows: 2, thickness: 2.0, cells: [0, 1, 2, 3] });

      resetCompartments();

      const { params } = useDesignerStore.getState();
      expect(params.compartments.thickness).toBe(DEFAULT_BIN_PARAMS.compartments.thickness);
    });

    it('pushes history', () => {
      const { setCompartmentGrid, resetCompartments } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      const beforeHistoryLength = useDesignerStore.getState().history.past.length;

      resetCompartments();

      const afterHistory = useDesignerStore.getState().history;
      expect(afterHistory.past.length).toBe(beforeHistoryLength + 1);
    });

    it('clears future history', () => {
      const { setCompartmentGrid, undo, resetCompartments } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      undo();

      expect(useDesignerStore.getState().history.future).toHaveLength(1);

      resetCompartments();

      expect(useDesignerStore.getState().history.future).toHaveLength(0);
    });

    it('resets after complex merge operations', () => {
      const { setCompartmentGrid, mergeCells, resetCompartments } = useDesignerStore.getState();
      setCompartmentGrid(4, 4);
      mergeCells([0, 1, 4, 5]);
      mergeCells([2, 3, 6, 7]);

      resetCompartments();

      const { params } = useDesignerStore.getState();
      expect(params.compartments).toEqual(DEFAULT_BIN_PARAMS.compartments);
    });
  });

  describe('compartment size guards', () => {
    it('setCompartmentGrid rejects grid that would produce too-small cells', () => {
      const { setParam, setCompartmentGrid } = useDesignerStore.getState();
      // Set a 1x1 bin (smallest possible)
      setParam('width', 1);
      setParam('depth', 1);

      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];
      const beforeHistory = useDesignerStore.getState().history.past.length;

      // 8x8 grid on a 1-unit bin would create cells < 5mm
      setCompartmentGrid(8, 8);

      const after = useDesignerStore.getState();
      // Should be no-op: cells unchanged, no history entry added
      expect(after.params.compartments.cells).toEqual(beforeCells);
      expect(after.history.past.length).toBe(beforeHistory);
    });

    it('setCompartmentGrid accepts valid grid', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();
      // Default 2x2 bin supports 3x3 grid
      setCompartmentGrid(3, 3);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cols).toBe(3);
      expect(params.compartments.rows).toBe(3);
    });

    it('splitCompartment rejects split when cells would be too small', () => {
      const { setParam, setCompartmentGrid, mergeCells } = useDesignerStore.getState();
      // Set up 6-col grid with thick dividers on default 2-unit bin (valid: cells ~11.35mm)
      setCompartmentGrid(6, 1);
      setParam('compartments', {
        cols: 6,
        rows: 1,
        thickness: 2.4,
        cells: [0, 1, 2, 3, 4, 5],
      });
      // Merge all cells into one compartment
      mergeCells([0, 1, 2, 3, 4, 5]);
      // Shrink bin width (not guarded) — now individual cells would be ~4.5mm
      setParam('width', 1);

      const beforeHistory = useDesignerStore.getState().history.past.length;
      const beforeCells = [...useDesignerStore.getState().params.compartments.cells];

      // Splitting would create 6 individual cells on 1-unit bin → too small
      const { splitCompartment } = useDesignerStore.getState();
      splitCompartment(0);

      const after = useDesignerStore.getState();
      expect(after.params.compartments.cells).toEqual(beforeCells);
      expect(after.history.past.length).toBe(beforeHistory);
    });

    it('splitCompartment allows split when cells are viable', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment } = useDesignerStore.getState();
      // Default 2x2 bin, 2x2 grid — each cell is ~40mm
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const mergedId = useDesignerStore.getState().params.compartments.cells[0];
      splitCompartment(mergedId);

      const { params } = useDesignerStore.getState();
      const uniqueIds = new Set(params.compartments.cells);
      expect(uniqueIds.size).toBe(4);
    });

    it('setParam for compartments rejects thickness increase that makes cells too small', () => {
      const { setParam } = useDesignerStore.getState();
      // Set 1-unit bin with 6 cols and thin dividers (valid: cells ~6.2mm)
      setParam('width', 1);
      setParam('depth', 1);
      setParam('compartments', {
        cols: 6,
        rows: 1,
        thickness: 0.4,
        cells: [0, 1, 2, 3, 4, 5],
      });

      const beforeThickness = useDesignerStore.getState().params.compartments.thickness;

      // Increasing thickness to 2.4mm with 6 cols on 1-unit bin → cells ~4.5mm < 5mm
      setParam('compartments', {
        cols: 6,
        rows: 1,
        thickness: 2.4,
        cells: [0, 1, 2, 3, 4, 5],
      });

      // Should be no-op
      expect(useDesignerStore.getState().params.compartments.thickness).toBe(beforeThickness);
    });

    it('setParam for compartments accepts valid thickness', () => {
      const { setParam } = useDesignerStore.getState();
      // Default 2x2 bin with 2x2 grid — plenty of room for thick dividers
      setParam('compartments', {
        cols: 2,
        rows: 2,
        thickness: 2.4,
        cells: [0, 1, 2, 3],
      });

      expect(useDesignerStore.getState().params.compartments.thickness).toBe(2.4);
    });

    it('setParam for non-compartment keys is not affected by guard', () => {
      const { setParam } = useDesignerStore.getState();
      setParam('height', 5);
      expect(useDesignerStore.getState().params.height).toBe(5);
    });

    it('setParams rejects compartment changes that produce too-small cells', () => {
      const { setParams } = useDesignerStore.getState();
      // Try to set 1-unit bin with 8x8 grid in one call
      setParams({
        width: 1,
        depth: 1,
        compartments: {
          cols: 8,
          rows: 8,
          thickness: 1.2,
          cells: Array.from({ length: 64 }, (_, i) => i),
        },
      });

      // Should be no-op — compartments too small
      const { params } = useDesignerStore.getState();
      expect(params.compartments.cols).toBe(DEFAULT_BIN_PARAMS.compartments.cols);
    });

    it('setParams accepts valid compartment configuration', () => {
      const { setParams } = useDesignerStore.getState();
      setParams({
        width: 2,
        depth: 2,
        compartments: {
          cols: 3,
          rows: 3,
          thickness: 1.2,
          cells: Array.from({ length: 9 }, (_, i) => i),
        },
      });

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cols).toBe(3);
      expect(params.width).toBe(2);
    });

    it('setParams measures the bin that it writes, where a resize can clear the custom shape', () => {
      const { setCellMask, setParams } = useDesignerStore.getState();
      setParams({ width: 1, depth: 1, overhang: { left: 0, right: 21, front: 0, back: 0 } });
      setCellMask({ cols: 2, rows: 2, cells: [1, 1, 1, 0] });
      setParams({
        width: 0.5,
        compartments: { cols: 6, rows: 1, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5] },
      });

      const { params } = useDesignerStore.getState();
      expect(params.cellMask).toBeUndefined();
      expect(params.compartments.cols).toBe(6);
    });

    it('setParams without compartments is not affected by guard', () => {
      const { setParams } = useDesignerStore.getState();
      setParams({ width: 3, height: 5 });

      const { params } = useDesignerStore.getState();
      expect(params.width).toBe(3);
      expect(params.height).toBe(5);
    });
  });

  describe('history integration', () => {
    it('undo after merge reverts to previous state', () => {
      const { setCompartmentGrid, mergeCells, undo } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      const beforeMerge = [...useDesignerStore.getState().params.compartments.cells];

      mergeCells([0, 1, 2, 3]);
      undo();

      const afterUndo = useDesignerStore.getState().params.compartments.cells;
      expect(afterUndo).toEqual(beforeMerge);
    });

    it('redo after merge undo restores merged state', () => {
      const { setCompartmentGrid, mergeCells, undo, redo } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const afterMerge = [...useDesignerStore.getState().params.compartments.cells];

      undo();
      redo();

      const afterRedo = useDesignerStore.getState().params.compartments.cells;
      expect(afterRedo).toEqual(afterMerge);
    });

    it('undo after split reverts to merged state', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment, undo } =
        useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      mergeCells([0, 1, 2, 3]);

      const afterMerge = [...useDesignerStore.getState().params.compartments.cells];
      const mergedId = afterMerge[0];

      splitCompartment(mergedId);
      undo();

      const afterUndo = useDesignerStore.getState().params.compartments.cells;
      expect(afterUndo).toEqual(afterMerge);
    });

    it('undo after setCompartmentGrid reverts to previous grid', () => {
      const { setCompartmentGrid, undo } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);

      const after2x2 = { ...useDesignerStore.getState().params.compartments };

      setCompartmentGrid(3, 3);
      undo();

      const afterUndo = useDesignerStore.getState().params.compartments;
      expect(afterUndo).toEqual(after2x2);
    });

    it('undo after resetCompartments reverts to previous state', () => {
      const { setCompartmentGrid, resetCompartments, undo } = useDesignerStore.getState();
      setCompartmentGrid(3, 3);

      const after3x3 = { ...useDesignerStore.getState().params.compartments };

      resetCompartments();
      undo();

      const afterUndo = useDesignerStore.getState().params.compartments;
      expect(afterUndo).toEqual(after3x3);
    });

    it('multiple undo/redo operations maintain consistency', () => {
      const { setCompartmentGrid, mergeCells, splitCompartment, undo, redo } =
        useDesignerStore.getState();

      setCompartmentGrid(2, 2);
      const state1 = { ...useDesignerStore.getState().params.compartments };

      mergeCells([0, 1, 2, 3]);
      const state2 = { ...useDesignerStore.getState().params.compartments };

      const mergedId = state2.cells[0];
      splitCompartment(mergedId);
      const state3 = { ...useDesignerStore.getState().params.compartments };

      // Undo twice
      undo();
      expect(useDesignerStore.getState().params.compartments).toEqual(state2);

      undo();
      expect(useDesignerStore.getState().params.compartments).toEqual(state1);

      // Redo twice
      redo();
      expect(useDesignerStore.getState().params.compartments).toEqual(state2);

      redo();
      expect(useDesignerStore.getState().params.compartments).toEqual(state3);
    });

    it('history limit is enforced across compartment operations', () => {
      const { setCompartmentGrid } = useDesignerStore.getState();

      // Perform more than MAX_HISTORY operations
      for (let i = 1; i <= DESIGNER_CONSTRAINTS.MAX_HISTORY + 10; i++) {
        setCompartmentGrid(2, 2);
      }

      const { history } = useDesignerStore.getState();
      expect(history.past.length).toBeLessThanOrEqual(DESIGNER_CONSTRAINTS.MAX_HISTORY);
    });
  });

  describe('setCompartmentText', () => {
    it('stores text on the specified compartment', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentText(0, 'SCREWS');

      const { params } = useDesignerStore.getState();
      expect(params.compartments.compartmentTexts).toEqual(['SCREWS']);
    });

    it('clamps text to TEXT_MAX_LENGTH (50 chars)', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);
      setCompartmentText(0, 'x'.repeat(100));

      const { params } = useDesignerStore.getState();
      expect(params.compartments.compartmentTexts?.[0]).toHaveLength(50);
    });

    it('does not push history for a no-op write', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);
      setCompartmentText(0, 'A');
      const beforeHistoryLength = useDesignerStore.getState().history.past.length;

      // Same value again — must not push a history entry. This matters
      // because the UI calls setCompartmentText on every keystroke; without
      // this guard, pasting the same value would spawn one undo step per
      // character.
      setCompartmentText(0, 'A');
      expect(useDesignerStore.getState().history.past.length).toBe(beforeHistoryLength);
    });

    it('does not push history when re-clearing an already-empty slot', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);
      const beforeHistoryLength = useDesignerStore.getState().history.past.length;

      setCompartmentText(0, '');
      expect(useDesignerStore.getState().history.past.length).toBe(beforeHistoryLength);
    });

    it('carries labels by position when the grid grows (best-effort, #2337)', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(2, 2);
      setCompartmentText(0, 'SCREWS'); // (col0,row0)
      setCompartmentText(3, 'WASHERS'); // (col1,row1)

      // Growing to 3x3 keeps both anchors in-bounds → nothing dropped.
      const dropped = useDesignerStore.getState().setCompartmentGrid(3, 3);

      const { params } = useDesignerStore.getState();
      expect(dropped).toBe(0);
      expect(params.compartments.compartmentTexts?.[0]).toBe('SCREWS'); // (col0,row0) → id 0
      expect(params.compartments.compartmentTexts?.[4]).toBe('WASHERS'); // (col1,row1) → id 4
    });

    it('reports labels dropped when the grid shrinks past their position (#2337)', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(3, 1);
      setCompartmentText(0, 'KEEP'); // (col0,row0)
      setCompartmentText(2, 'LOSE'); // (col2,row0) — falls outside a 2-col grid

      const dropped = useDesignerStore.getState().setCompartmentGrid(2, 1);

      const { params } = useDesignerStore.getState();
      expect(dropped).toBe(1);
      expect(params.compartments.compartmentTexts?.[0]).toBe('KEEP');
      expect(params.compartments.compartmentTexts ?? []).not.toContain('LOSE');
    });

    it('drops trailing empty slots from the stored array', () => {
      const { setCompartmentGrid, setCompartmentText } = useDesignerStore.getState();
      setCompartmentGrid(3, 1);
      setCompartmentText(0, 'A');
      setCompartmentText(2, 'C');
      // Clear the last entry → trailing-empty trim should shrink the array.
      setCompartmentText(2, '');

      const { params } = useDesignerStore.getState();
      expect(params.compartments.compartmentTexts).toEqual(['A']);
    });
  });

  describe('clearLabelText', () => {
    it('drops every compartment caption in ONE history entry', () => {
      const { setCompartmentGrid, setCompartmentText, clearLabelText } =
        useDesignerStore.getState();
      setCompartmentGrid(3, 1);
      setCompartmentText(0, 'SCREWS');
      setCompartmentText(1, 'NUTS');
      setCompartmentText(2, 'BOLTS');
      const before = useDesignerStore.getState().history.past.length;

      clearLabelText('compartment');

      expect(useDesignerStore.getState().params.compartments.compartmentTexts).toBeUndefined();
      // One entry, so one undo brings the whole list back — clearing row by
      // row would bury the list under N undo steps.
      expect(useDesignerStore.getState().history.past.length).toBe(before + 1);

      useDesignerStore.getState().undo();
      expect(useDesignerStore.getState().params.compartments.compartmentTexts).toEqual([
        'SCREWS',
        'NUTS',
        'BOLTS',
      ]);
    });

    it('clears row captions without touching compartment captions', () => {
      const { setCompartmentGrid, setCompartmentText, setLabelRowText, clearLabelText } =
        useDesignerStore.getState();
      setCompartmentGrid(1, 2);
      setCompartmentText(0, 'SCREWS');
      setLabelRowText(0, 'TOP');

      clearLabelText('row');

      expect(useDesignerStore.getState().params.label.rowTexts).toBeUndefined();
      // Span is a display choice; switching it off must find the
      // per-compartment text still there.
      expect(useDesignerStore.getState().params.compartments.compartmentTexts).toEqual(['SCREWS']);
    });

    it('does not push history when there is nothing to clear', () => {
      const { setCompartmentGrid, clearLabelText } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      const before = useDesignerStore.getState().history.past.length;

      clearLabelText('compartment');
      clearLabelText('row');

      expect(useDesignerStore.getState().history.past.length).toBe(before);
    });
  });

  describe('setCompartmentPlateWidth (#2666)', () => {
    it('stores an override on the specified compartment', () => {
      const { setCompartmentGrid, setCompartmentPlateWidth } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateWidth(1, 2);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelPlateWidths).toEqual([null, 2]);
    });

    it('collapses to undefined when every entry returns to auto', () => {
      const { setCompartmentGrid, setCompartmentPlateWidth } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateWidth(0, 1);
      setCompartmentPlateWidth(0, null);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelPlateWidths).toBeUndefined();
    });

    it('does not push history for a no-op write', () => {
      const { setCompartmentGrid, setCompartmentPlateWidth } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);
      setCompartmentPlateWidth(0, 1);
      const beforeHistoryLength = useDesignerStore.getState().history.past.length;

      setCompartmentPlateWidth(0, 1);
      expect(useDesignerStore.getState().history.past.length).toBe(beforeHistoryLength);
    });

    it('remaps overrides in lockstep through a merge', () => {
      const { setCompartmentGrid, setCompartmentPlateWidth, mergeCells } =
        useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateWidth(0, 1);
      setCompartmentPlateWidth(1, 2);

      // Merge both cells: target ID 0 keeps its override; old ID 1's drops.
      mergeCells([0, 1]);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cells).toEqual([0, 0]);
      expect(params.compartments.labelPlateWidths).toEqual([1]);
    });

    it('drops overrides on a grid reset (no valid remap exists)', () => {
      const { setCompartmentGrid, setCompartmentPlateWidth } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateWidth(0, 2);

      useDesignerStore.getState().setCompartmentGrid(3, 1);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelPlateWidths).toBeUndefined();
    });
  });

  describe('setCompartmentPlateIcon (#2666 follow-up)', () => {
    it('stores an icon on the specified compartment', () => {
      const { setCompartmentGrid, setCompartmentPlateIcon } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateIcon(1, 'bolt');

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelIcons).toEqual([null, 'bolt']);
    });

    it('collapses to undefined when every icon is cleared', () => {
      const { setCompartmentGrid, setCompartmentPlateIcon } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateIcon(0, 'nut');
      setCompartmentPlateIcon(0, null);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelIcons).toBeUndefined();
    });

    it('does not push history for a no-op write', () => {
      const { setCompartmentGrid, setCompartmentPlateIcon } = useDesignerStore.getState();
      setCompartmentGrid(1, 1);
      setCompartmentPlateIcon(0, 'washer');
      const beforeHistoryLength = useDesignerStore.getState().history.past.length;

      setCompartmentPlateIcon(0, 'washer');
      expect(useDesignerStore.getState().history.past.length).toBe(beforeHistoryLength);
    });

    it('remaps icons in lockstep through a merge', () => {
      const { setCompartmentGrid, setCompartmentPlateIcon, mergeCells } =
        useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateIcon(0, 'screw');
      setCompartmentPlateIcon(1, 'nail');

      mergeCells([0, 1]);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.cells).toEqual([0, 0]);
      expect(params.compartments.labelIcons).toEqual(['screw']);
    });

    it('drops icons on a grid reset (no valid remap exists)', () => {
      const { setCompartmentGrid, setCompartmentPlateIcon } = useDesignerStore.getState();
      setCompartmentGrid(2, 1);
      setCompartmentPlateIcon(0, 'bolt');

      useDesignerStore.getState().setCompartmentGrid(3, 1);

      const { params } = useDesignerStore.getState();
      expect(params.compartments.labelIcons).toBeUndefined();
    });
  });

  describe('setCompartmentDividerHeight', () => {
    it('stores a numeric height on the compartments config', () => {
      const { setCompartmentDividerHeight } = useDesignerStore.getState();
      setCompartmentDividerHeight(12);
      expect(useDesignerStore.getState().params.compartments.dividerHeight).toBe(12);
    });

    it("omits the field entirely when set to 'auto' (tidy persisted JSON)", () => {
      const { setCompartmentDividerHeight } = useDesignerStore.getState();
      setCompartmentDividerHeight(12);
      setCompartmentDividerHeight('auto');
      expect(useDesignerStore.getState().params.compartments).not.toHaveProperty('dividerHeight');
    });

    it('pushes a history entry on a real change', () => {
      const { setCompartmentDividerHeight } = useDesignerStore.getState();
      setCompartmentDividerHeight(10);
      expect(useDesignerStore.getState().history.past).toHaveLength(1);
    });

    it('is a no-op when the value is unchanged (no history spam)', () => {
      const { setCompartmentDividerHeight } = useDesignerStore.getState();
      setCompartmentDividerHeight(10);
      setCompartmentDividerHeight(10);
      expect(useDesignerStore.getState().history.past).toHaveLength(1);
    });

    it("treats undefined and 'auto' as the same state (no redundant history)", () => {
      // Default has no dividerHeight (== auto); setting 'auto' must not record.
      const { setCompartmentDividerHeight } = useDesignerStore.getState();
      setCompartmentDividerHeight('auto');
      expect(useDesignerStore.getState().history.past).toHaveLength(0);
    });

    it('undoes, redoes and reloads a typed height above the auto height', () => {
      const { setCompartmentDividerHeight, undo, redo } = useDesignerStore.getState();
      setCompartmentDividerHeight(15.7);
      undo();
      expect(useDesignerStore.getState().params.compartments.dividerHeight).toBeUndefined();
      redo();
      const { params } = useDesignerStore.getState();
      expect(params.compartments.dividerHeight).toBe(15.7);
      const reloaded = migrateParams(JSON.parse(JSON.stringify(params)) as BinParams);
      expect(reloaded.compartments.dividerHeight).toBe(15.7);
    });
  });
});

describe('setCompartmentFloorRaise', () => {
  it('stores a raise per compartment and trims trailing nulls', () => {
    const { setCompartmentGrid, setCompartmentFloorRaise } = useDesignerStore.getState();
    setCompartmentGrid(2, 1);
    setCompartmentFloorRaise(1, 10);
    expect(useDesignerStore.getState().params.compartments.floorRaises).toEqual([null, 10]);
    setCompartmentFloorRaise(1, null);
    expect(useDesignerStore.getState().params.compartments.floorRaises).toBeUndefined();
  });

  it('clamps a raise into range and treats zero as none', () => {
    const { setCompartmentGrid, setCompartmentFloorRaise } = useDesignerStore.getState();
    setCompartmentGrid(2, 1);
    setCompartmentFloorRaise(0, 999);
    expect(useDesignerStore.getState().params.compartments.floorRaises?.[0]).toBe(
      MAX_COMPARTMENT_FLOOR_RAISE_MM
    );
    setCompartmentFloorRaise(0, 0);
    expect(useDesignerStore.getState().params.compartments.floorRaises).toBeUndefined();
  });

  it('follows the compartment through a merge', () => {
    const { setCompartmentGrid, setCompartmentFloorRaise, mergeCells } =
      useDesignerStore.getState();
    setCompartmentGrid(3, 1);
    setCompartmentFloorRaise(2, 7);
    mergeCells([0, 1]);
    expect(useDesignerStore.getState().params.compartments.cells).toEqual([0, 0, 1]);
    expect(useDesignerStore.getState().params.compartments.floorRaises).toEqual([null, 7]);
  });
});

describe('setCompartmentLabelTab', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('turns one tab off and back on, leaving no field when every tab is on', () => {
    const { setCompartmentGrid, setCompartmentLabelTab } = useDesignerStore.getState();
    setCompartmentGrid(3, 1);
    setCompartmentLabelTab(1, false);
    expect(useDesignerStore.getState().params.compartments.labelTabsOff).toEqual([null, true]);
    setCompartmentLabelTab(1, true);
    expect(useDesignerStore.getState().params.compartments.labelTabsOff).toBeUndefined();
  });

  it('pushes no history entry for an unchanged value', () => {
    const { setCompartmentGrid, setCompartmentLabelTab } = useDesignerStore.getState();
    setCompartmentGrid(2, 1);
    const before = useDesignerStore.getState().history.past.length;
    setCompartmentLabelTab(0, true);
    expect(useDesignerStore.getState().history.past).toHaveLength(before);
  });

  it('follows the compartment through a merge and a split, as its text does', () => {
    const { setCompartmentGrid, setCompartmentLabelTab, setCompartmentText, mergeCells } =
      useDesignerStore.getState();
    setCompartmentGrid(3, 1);
    setCompartmentText(2, 'TOOL');
    setCompartmentLabelTab(2, false);
    mergeCells([0, 1]);
    let { compartments } = useDesignerStore.getState().params;
    expect(compartments.cells).toEqual([0, 0, 1]);
    expect(compartments.compartmentTexts).toEqual(['', 'TOOL']);
    expect(compartments.labelTabsOff).toEqual([null, true]);

    useDesignerStore.getState().splitCompartment(0);
    compartments = useDesignerStore.getState().params.compartments;
    expect(compartments.cells).toEqual([0, 1, 2]);
    expect(compartments.compartmentTexts?.[2]).toBe('TOOL');
    expect(compartments.labelTabsOff).toEqual([null, null, true]);
  });

  it('keeps the setting through a reload', () => {
    const { setCompartmentGrid, setCompartmentLabelTab } = useDesignerStore.getState();
    setCompartmentGrid(2, 1);
    setCompartmentLabelTab(0, false);
    const { params } = useDesignerStore.getState();
    const reloaded = migrateParams(JSON.parse(JSON.stringify(params)) as BinParams);
    expect(reloaded.compartments.labelTabsOff).toEqual([true]);
  });
});
